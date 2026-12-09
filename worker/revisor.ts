import { PERGUNTAS } from './decisoes';

/**
 * Segundo revisor.
 *
 * O juiz marca para revisão o número que ele não consegue fechar sozinho. Hoje essa
 * fila não tem segunda leitura: a linha fica em `revisar` para sempre. Este módulo lê
 * apenas a decisão vigente de cada ocorrência com veredito `revisar`, pede um parecer
 * a um modelo que não faz parte da cadeia do juiz e grava a segunda opinião como uma
 * linha nova, com escopo próprio (`revisao`), referenciando a decisão de origem.
 *
 * O juiz atual não muda e a linha revisada não é tocada. Sem UPDATE, sem DELETE. A
 * segunda opinião não promove nem rebaixa nada: ela só registra se o outro modelo
 * corrobora a dúvida ou diverge dela, com teto baixo de confiança. Quem decide
 * continua sendo o juiz e, depois dele, a revisão humana.
 */

/**
 * Modelo da segunda opinião. Fica no binding `env.AI`, então não precisa de chave
 * externa e não cria provedor novo. Quando o juiz responde pelo provedor HTTP
 * (`d1.3-ultra`), este é um modelo de fato separado; se o juiz caiu no clef-flash,
 * a linha registra `modeloIndependente: false` para a leitura não exagerar a força
 * da segunda opinião.
 */
const MODELO_REVISOR = '@cf/cloudflare/clef-flash';

/** Escopo próprio: a segunda opinião vive na mesma tabela, fora da cadeia `ocorrencia`. */
const ESCOPO_REVISAO = 'revisao';

/** Teto por rodada: a fila escoa em algumas rodadas do cron, sem estourar a invocação. */
const LIMITE_POR_RODADA = 5;

/** Teto de confiança. A segunda opinião nunca chega perto de fechar um caso. */
const TETO_CONFIANCA = 0.5;

export interface AmbienteRevisor {
  DB: D1Database;
  AI?: Ai;
}

interface LinhaRevisar {
  id: number;
  referencia: string | null;
  confianca: number;
  motivo: string;
  modelo: string;
  dados: string | null;
  titulo: string | null;
  trecho: string | null;
  municipioNome: string | null;
  casos: number | null;
  casosNovos: number | null;
  casosSuspeitos: number | null;
  publicadoEm: string | null;
}

interface DadosOrigem {
  casos?: number;
  municipio?: string | null;
  titulo?: string;
}

interface Parecer {
  lido: Record<string, boolean>;
  probs: Record<string, number>;
}

async function consultarModelo(
  env: AmbienteRevisor,
  estado: Record<string, unknown>,
): Promise<Parecer | null> {
  if (!env.AI) return null;
  try {
    const resposta = (await env.AI.run(MODELO_REVISOR as never, {
      model: MODELO_REVISOR.split('/').pop() ?? 'clef-flash',
      state: estado,
      // Mesmas perguntas do juiz, sem redação paralela para as duas leituras divergirem.
      questions: PERGUNTAS,
    } as never)) as { answers?: Record<string, { noul?: number }> };

    const respostas = resposta?.answers;
    if (!respostas) return null;

    const lido: Record<string, boolean> = {};
    const probs: Record<string, number> = {};
    for (const chave of Object.keys(PERGUNTAS)) {
      const valor = respostas[chave]?.noul;
      if (typeof valor !== 'number') continue;
      probs[chave] = valor;
      lido[chave] = valor >= 0.5;
    }
    return Object.keys(lido).length > 0 ? { lido, probs } : null;
  } catch {
    return null;
  }
}

interface Revisao {
  concordaComJuiz: boolean;
  confianca: number;
  motivo: string;
}

/**
 * Lê o parecer como concordância ou divergência com o juiz.
 *
 * Concorda quem também não sustenta o número: texto de outro assunto, número ausente,
 * outro ano ou número que é casos novos. `totalAcumulado` só pesa em linha de total,
 * porque numa linha parcial o esperado é justamente ele ser falso.
 */
function avaliarParecer(parecer: Parecer, parcial: boolean): Revisao {
  const { lido, probs } = parecer;
  const media = Object.values(probs).reduce((s, p) => s + p, 0) / Math.max(Object.values(probs).length, 1);
  const discorda = (motivo: string, peso: number): Revisao => ({
    concordaComJuiz: true,
    confianca: Math.min(TETO_CONFIANCA, peso),
    motivo: `segunda opinião corrobora a dúvida do juiz: ${motivo}`,
  });

  if (lido.mesmoAssunto === false) return discorda('o texto não trata de mpox', 0.45);
  if (lido.numeroConfere === false) return discorda('o número não aparece associado a casos no texto', 0.45);
  if (lido.mesmoAno === false) return discorda('o número parece referir-se a outro ano ou acumulado histórico', 0.45);
  if (!parcial && lido.totalAcumulado === false) return discorda('o número parece ser de casos novos, não o acumulado do município', 0.4);

  const semFonteOficial = lido.atribuidoAFonteOficial === false;
  return {
    concordaComJuiz: false,
    confianca: Math.min(TETO_CONFIANCA, media),
    motivo: `segunda opinião diverge do juiz: o trecho sustenta o número para o município${semFonteOficial ? ' (sem citação expressa a órgão oficial)' : ''}; segue para revisão humana`,
  };
}

function lerDados(texto: string | null): DadosOrigem {
  if (!texto) return {};
  try {
    return JSON.parse(texto) as DadosOrigem;
  } catch {
    return {};
  }
}

export interface ResultadoRevisao {
  revisadas: number;
  semParecer: number;
}

/**
 * Lê a fila e grava a segunda opinião de cada item. Idempotente: a linha de revisão
 * carrega o id da decisão de origem em `referencia` e em `dados.revisadoDe`, e a
 * consulta descarta a decisão que já tem segunda opinião.
 *
 * Item sem parecer não entra na cabeça da fila para sempre: ocorrência sem número para
 * auditar, ou sem linha correspondente, fica fora da consulta. Só a falha do modelo
 * segura o item, e isso é retentativa, não bloqueio — a fila continua avançando.
 *
 * A fila usa MAX(id) numa passada só. Com subconsulta correlacionada ela era O(n²):
 * 1,84 s com 11,4 mil decisões e 48,9 s com 34,3 mil.
 */
export async function revisarPendentes(
  env: AmbienteRevisor,
  limite = LIMITE_POR_RODADA,
): Promise<ResultadoRevisao> {
  const { results } = await env.DB.prepare(
    `SELECT d.id, d.referencia, d.confianca, d.motivo, d.modelo, d.dados,
            o.titulo AS titulo, o.trecho AS trecho, o.municipio_nome AS municipioNome,
            o.casos AS casos, o.casos_novos AS casosNovos, o.casos_suspeitos AS casosSuspeitos,
            o.publicado_em AS publicadoEm
     FROM decisoes d
     JOIN ocorrencias o ON o.id = d.referencia
     WHERE d.escopo = 'ocorrencia'
       AND d.veredito = 'revisar'
       AND (o.casos > 0 OR o.casos_novos > 0 OR o.casos_suspeitos > 0)
       AND d.id IN (
         SELECT MAX(v.id) FROM decisoes v
         WHERE v.escopo = 'ocorrencia'
         GROUP BY COALESCE(v.referencia, CAST(v.id AS TEXT))
       )
       AND NOT EXISTS (
         SELECT 1 FROM decisoes r
         WHERE r.escopo = '${ESCOPO_REVISAO}' AND r.referencia = CAST(d.id AS TEXT)
       )
     ORDER BY d.id DESC
     LIMIT ?`,
  )
    .bind(limite)
    .all<LinhaRevisar>();

  let revisadas = 0;
  let semParecer = 0;

  for (const linha of results ?? []) {
    const dados = lerDados(linha.dados);
    // A mesma distinção que o juiz faz: total acumulado (casos) ou número parcial
    // (casos novos ou suspeitos sem total). Ela vem da ocorrência, não do parecer.
    const parcial = (linha.casos ?? 0) <= 0;
    const casos = parcial
      ? Math.max(linha.casosNovos ?? 0, linha.casosSuspeitos ?? 0) || (dados.casos ?? 0)
      : (linha.casos ?? dados.casos ?? 0);
    if (casos <= 0) continue;

    const municipio = linha.municipioNome ?? dados.municipio ?? 'território não identificado';
    const estado = {
      titulo: linha.titulo ?? dados.titulo ?? '',
      trecho: (linha.trecho ?? '').slice(0, 1800),
      numeroProposto: casos,
      municipio,
      anoPublicacao: linha.publicadoEm ? linha.publicadoEm.slice(0, 4) : String(new Date().getUTCFullYear()),
    };

    const parecer = await consultarModelo(env, estado);
    if (!parecer) {
      semParecer++;
      continue;
    }

    const revisao = avaliarParecer(parecer, parcial);
    const dadosRevisao = {
      revisadoDe: linha.id,
      casos,
      municipio: linha.municipioNome ?? dados.municipio ?? null,
      titulo: (linha.titulo ?? dados.titulo ?? '').slice(0, 200),
      vereditoOrigem: 'revisar' as const,
      confiancaOrigem: linha.confianca,
      motivoOrigem: linha.motivo.slice(0, 300),
      modeloOrigem: linha.modelo,
      modeloIndependente: !linha.modelo.includes('clef-flash'),
      parcial,
      concordaComJuiz: revisao.concordaComJuiz,
      probabilidades: parecer.probs,
    };

    // A linha nasce em `revisar` nos dois casos: a segunda opinião não fecha o item.
    // O que muda é `dados.concordaComJuiz`, que diz para onde a leitura humana deve ir.
    await env.DB.prepare(
      `INSERT INTO decisoes (escopo, referencia, veredito, confianca, motivo, modelo, dados, criada_em)
       VALUES (?, ?, 'revisar', ?, ?, ?, ?, ?)
       ON CONFLICT DO NOTHING`,
    )
      .bind(
        ESCOPO_REVISAO,
        String(linha.id),
        revisao.confianca,
        revisao.motivo,
        `revisor+${MODELO_REVISOR}`,
        JSON.stringify(dadosRevisao),
        new Date().toISOString(),
      )
      .run();
    revisadas++;
  }

  console.log(`[revisor] revisadas=${revisadas} semParecer=${semParecer} naFila=${results?.length ?? 0}`);
  return { revisadas, semParecer };
}
