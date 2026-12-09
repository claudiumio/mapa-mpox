import type { Veredito } from './decisoes';

/**
 * Segundo revisor.
 *
 * O juiz marca para revisão o número que ele não consegue fechar sozinho. Hoje essa
 * fila não tem segunda leitura: a linha fica em `revisar` para sempre. Este módulo lê
 * apenas a decisão vigente de cada ocorrência com veredito `revisar`, pede um parecer
 * a um modelo que não faz parte da cadeia do juiz e grava a segunda opinião como uma
 * linha nova, com escopo próprio (`revisao`), referenciando a decisão de origem.
 *
 * O juiz atual não muda e a linha revisada não é tocada. Sem UPDATE, sem DELETE.
 */

/**
 * Modelo da segunda opinião. Fica no binding `env.AI`, então não precisa de chave
 * externa e não cria provedor novo. Quando o juiz responde pelo provedor HTTP
 * (`d1.2-ultra`), este é um modelo de fato separado; se o juiz caiu no clef-flash,
 * a linha registra `modeloIndependente: false` para a leitura não exagerar a força
 * da segunda opinião.
 */
const MODELO_REVISOR = '@cf/cloudflare/clef-flash';

/** Escopo próprio: a segunda opinião vive na mesma tabela, fora da cadeia `ocorrencia`. */
const ESCOPO_REVISAO = 'revisao';

/** Teto por rodada: a fila escoa em algumas rodadas do cron, sem estourar a invocação. */
const LIMITE_POR_RODADA = 5;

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

/**
 * Mesmas perguntas tipadas do juiz, com o mesmo contrato do modelo de decisão: uma
 * probabilidade por pergunta, sem texto para interpretar. Repetir a pergunta é o que
 * torna as duas opiniões comparáveis.
 */
function perguntas(
  parcial: boolean,
  casos: number,
  municipio: string,
  ano: string,
): Record<string, { type: string; instructions: string }> {
  const mesmoAssunto = { type: 'noul', instructions: 'O texto trata de mpox (varíola dos macacos)?' };
  const mesmoAno = {
    type: 'noul',
    instructions: `Os casos mencionados referem-se ao ano de ${ano} (e não a um total histórico de anos anteriores)?`,
  };
  const atribuidoAFonteOficial = {
    type: 'noul',
    instructions:
      'O texto atribui esse número a uma fonte oficial de saúde (secretaria municipal ou estadual, prefeitura, boletim epidemiológico, Ministério da Saúde ou Fiocruz)?',
  };

  if (parcial) {
    return {
      mesmoAssunto,
      numeroConfere: {
        type: 'noul',
        instructions: `O número ${casos} aparece no texto associado a casos novos ou suspeitos de mpox em ${municipio}?`,
      },
      ehParcial: {
        type: 'noul',
        instructions: `O número ${casos} representa casos novos ou suspeitos, e NÃO o total acumulado?`,
      },
      mesmoAno,
      atribuidoAFonteOficial,
    };
  }

  return {
    mesmoAssunto,
    numeroConfere: {
      type: 'noul',
      instructions: `O número ${casos} aparece no texto associado a casos de mpox em ${municipio}?`,
    },
    totalAcumulado: {
      type: 'noul',
      instructions: `O número ${casos} representa o total acumulado de casos de ${municipio}, e não casos novos, descartados, vacinas ou outro número?`,
    },
    mesmoAno,
    atribuidoAFonteOficial,
  };
}

async function consultarModelo(
  env: AmbienteRevisor,
  estado: Record<string, unknown>,
  lista: Record<string, { type: string; instructions: string }>,
): Promise<Parecer | null> {
  if (!env.AI) return null;
  try {
    const resposta = (await env.AI.run(MODELO_REVISOR as never, {
      model: MODELO_REVISOR.split('/').pop() ?? 'clef-flash',
      state: estado,
      questions: lista,
    } as never)) as { answers?: Record<string, { noul?: number }> };

    const respostas = resposta?.answers;
    if (!respostas) return null;

    const lido: Record<string, boolean> = {};
    const probs: Record<string, number> = {};
    for (const name of Object.keys(lista)) {
      const valor = respostas[name]?.noul;
      if (typeof valor !== 'number') continue;
      probs[name] = valor;
      lido[name] = valor >= 0.5;
    }
    return Object.keys(lido).length > 0 ? { lido, probs } : null;
  } catch {
    return null;
  }
}

interface Revisao {
  veredito: Veredito;
  confianca: number;
  motivo: string;
}

/** Traduz as probabilidades em veredito, com o mesmo critério do juiz. */
function avaliarParecer(parecer: Parecer, parcial: boolean): Revisao {
  const { lido, probs } = parecer;
  const media = Object.values(probs).reduce((s, p) => s + p, 0) / Math.max(Object.values(probs).length, 1);
  const semFonteOficial = lido.atribuidoAFonteOficial === false;

  if (lido.mesmoAssunto === false) {
    return { veredito: 'rejeitada', confianca: 0.9, motivo: 'segunda opinião: o texto não trata de mpox' };
  }
  if (lido.numeroConfere === false) {
    return { veredito: 'revisar', confianca: 0.45, motivo: 'segunda opinião: o número não aparece associado a casos no texto' };
  }
  if (lido.mesmoAno === false) {
    return { veredito: 'revisar', confianca: 0.5, motivo: 'segunda opinião: o número parece referir-se a outro ano ou acumulado histórico' };
  }
  if (parcial && lido.ehParcial === false) {
    return { veredito: 'revisar', confianca: 0.5, motivo: 'segunda opinião: o número parece ser acumulado, não casos novos ou suspeitos' };
  }
  if (!parcial && lido.totalAcumulado === false) {
    return { veredito: 'revisar', confianca: 0.5, motivo: 'segunda opinião: o número parece ser de casos novos, não o acumulado do município' };
  }

  const teto = semFonteOficial ? 0.75 : 0.9;
  return {
    veredito: 'confirmada',
    confianca: Math.min(teto, media),
    motivo: `segunda opinião: o trecho sustenta o número para o município${semFonteOficial ? ' (sem citação expressa a órgão oficial)' : ''}`,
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

/**
 * Lê a fila e grava a segunda opinião de cada item. Idempotente: a linha de revisão
 * carrega o id da decisão de origem em `referencia` e em `dados.revisadoDe`, e a
 * consulta descarta a decisão que já tem segunda opinião.
 */
export async function revisarPendentes(
  env: AmbienteRevisor,
  limite = LIMITE_POR_RODADA,
): Promise<{ revisadas: number; semParecer: number }> {
  const { results } = await env.DB.prepare(
    `SELECT d.id, d.referencia, d.confianca, d.motivo, d.modelo, d.dados,
            o.titulo AS titulo, o.trecho AS trecho, o.municipio_nome AS municipioNome,
            o.casos AS casos, o.casos_novos AS casosNovos, o.casos_suspeitos AS casosSuspeitos,
            o.publicado_em AS publicadoEm
     FROM decisoes d
     LEFT JOIN ocorrencias o ON o.id = d.referencia
     WHERE d.escopo = 'ocorrencia'
       AND d.veredito = 'revisar'
       AND d.id = (
         SELECT MAX(v.id) FROM decisoes v
         WHERE v.escopo = 'ocorrencia'
           AND COALESCE(v.referencia, CAST(v.id AS TEXT)) = COALESCE(d.referencia, CAST(d.id AS TEXT))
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

    const parecer = await consultarModelo(env, estado, perguntas(parcial, casos, municipio, estado.anoPublicacao));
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
      concordaComJuiz: revisao.veredito === 'revisar',
      probabilidades: parecer.probs,
    };

    await env.DB.prepare(
      `INSERT INTO decisoes (escopo, referencia, veredito, confianca, motivo, modelo, dados, criada_em)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT DO NOTHING`,
    )
      .bind(
        ESCOPO_REVISAO,
        String(linha.id),
        revisao.veredito,
        revisao.confianca,
        revisao.motivo,
        `revisor+${MODELO_REVISOR}`,
        JSON.stringify(dadosRevisao),
        new Date().toISOString(),
      )
      .run();
    revisadas++;
  }

  return { revisadas, semParecer };
}
