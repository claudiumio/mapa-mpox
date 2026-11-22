import { POPULACAO_POR_CODIGO } from './populacao';

/**
 * Auditoria dos números que entram no painel.
 *
 * O painel só ajuda a decidir se o gestor souber em que dado pode confiar. Cada
 * número extraído de notícia passa por duas instâncias: um conjunto de regras
 * determinísticas, que barra o que é impossível, e um modelo de linguagem, que
 * confirma se o trecho realmente afirma aquele total para aquele município. O
 * resultado vira uma decisão com veredito, confiança e motivo.
 */

export interface Entrada {
  ocorrenciaId: string;
  municipioCodigo: string | null;
  municipioNome: string | null;
  escopo: string;
  casos: number;
  titulo: string;
  trecho: string;
  publicadoEm: string | null;
}

export type Veredito = 'confirmada' | 'revisar' | 'rejeitada';

export interface Decisao {
  escopo: string;
  referencia: string | null;
  veredito: Veredito;
  confianca: number;
  motivo: string;
  modelo: string;
  dados: Record<string, unknown>;
}

interface VereditoParcial {
  veredito: Veredito;
  confianca: number;
  motivo: string;
}

/**
 * Regras que não dependem de modelo. Barram o impossível e separam repetição de
 * acumulado (boletim que repete o total) de número novo.
 */
export function avaliarPorRegras(entrada: Entrada, maximoConhecido: number): VereditoParcial {
  if (!Number.isFinite(entrada.casos) || entrada.casos <= 0) {
    return { veredito: 'rejeitada', confianca: 0.9, motivo: 'o texto não traz um total de casos numérico' };
  }

  const populacao =
    entrada.municipioCodigo ? (POPULACAO_POR_CODIGO.get(entrada.municipioCodigo)?.pop ?? 0) : 0;

  if (populacao > 0 && entrada.casos > populacao) {
    return {
      veredito: 'rejeitada',
      confianca: 0.95,
      motivo: `total acima da população do município (${populacao.toLocaleString('pt-BR')} habitantes)`,
    };
  }

  if (entrada.casos > 5_000_000) {
    return { veredito: 'rejeitada', confianca: 0.9, motivo: 'total incompatível com a escala do agravo' };
  }

  const ano = entrada.publicadoEm ? Number(entrada.publicadoEm.slice(0, 4)) : null;
  const anoNoTitulo = entrada.titulo.match(/\b(20\d{2})\b/);
  if (ano !== null && anoNoTitulo && Number(anoNoTitulo[1]) !== ano) {
    return {
      veredito: 'revisar',
      confianca: 0.6,
      motivo: `o título cita ${anoNoTitulo[1]} e a matéria é de ${ano}`,
    };
  }

  if (maximoConhecido > 0) {
    if (entrada.casos === maximoConhecido) {
      return {
        veredito: 'confirmada',
        confianca: 0.85,
        motivo: 'repete o maior total já registrado para o município, como fazem os boletins acumulados',
      };
    }
    if (entrada.casos < maximoConhecido * 0.5) {
      return {
        veredito: 'revisar',
        confianca: 0.55,
        motivo: `total bem abaixo do já noticiado (${maximoConhecido}), pode ser parcial ou de outro recorte`,
      };
    }
  }

  if (entrada.escopo === 'estadual' && !entrada.municipioCodigo) {
    return { veredito: 'confirmada', confianca: 0.7, motivo: 'total estadual sem município associado' };
  }

  return { veredito: 'confirmada', confianca: 0.7, motivo: 'total dentro da faixa esperada para o município' };
}

const INSTRUCAO = `Você audita dados de um painel de mpox do Rio de Janeiro.
Receberá um título e um trecho de notícia e um número de casos proposto.
Responda SOMENTE com um JSON de uma linha, sem texto em volta:
{"mesmoAssunto":true|false,"totalAcumulado":true|false,"numeroConfere":true|false,"confianca":0.0-1.0}
Regras: mesmoAssunto é falso se o texto não trata de mpox. totalAcumulado é verdadeiro
só se o número representa o total acumulado de casos, não casos novos de uma semana.
numeroConfere é verdadeiro só se o número aparece no texto associado a casos.`;

export interface ResultadoJuiz {
  decisao: Decisao;
  fonte: 'regras' | 'regras+ia';
}

/**
 * Combina as regras com o modelo. O modelo só pode rebaixar a confiança ou marcar
 * para revisão; nunca promove acima do que as regras permitem, para que uma
 * alucinação não transforme dado ruim em dado confiável.
 */
export async function julgar(
  entrada: Entrada,
  maximoConhecido: number,
  env: { AI?: Ai; MODELO_IA?: string },
): Promise<ResultadoJuiz> {
  const base = avaliarPorRegras(entrada, maximoConhecido);
  const modelo = env.MODELO_IA ?? '@cf/meta/llama-3.1-8b-instruct';

  const decisao: Decisao = {
    escopo: 'ocorrencia',
    referencia: entrada.ocorrenciaId,
    veredito: base.veredito,
    confianca: base.confianca,
    motivo: base.motivo,
    modelo: 'regras',
    dados: {
      casos: entrada.casos,
      municipio: entrada.municipioNome,
      escopoOriginal: entrada.escopo,
      titulo: entrada.titulo.slice(0, 200),
    },
  };

  if (!env.AI || base.veredito === 'rejeitada') return { decisao, fonte: 'regras' };

  try {
    const pergunta = `Título: ${entrada.titulo}\nTrecho: ${entrada.trecho.slice(0, 600)}\nNúmero proposto: ${entrada.casos}\nMunicípio: ${entrada.municipioNome ?? 'não identificado'}`;
    const resposta = (await env.AI.run(modelo as never, {
      messages: [
        { role: 'system', content: INSTRUCAO },
        { role: 'user', content: pergunta },
      ],
      max_tokens: 120,
 accompaniment: false,
    } as never)) as { response?: string };

    const texto = resposta?.response ?? '';
    const bloco = texto.match(/\{[\s\S]*\}/);
    if (!bloco) return { decisao, fonte: 'regras' };

    const parecer = JSON.parse(bloco[0]) as {
      mesmoAssunto?: boolean;
      totalAcumulado?: boolean;
      numeroConfere?: boolean;
      confianca?: number;
    };

    decisao.modelo = `regras+${modelo}`;
    decisao.dados.parecerIA = parecer;

    if (parecer.mesmoAssunto === false) {
      decisao.veredito = 'rejeitada';
      decisao.confianca = 0.9;
      decisao.motivo = 'o modelo não reconhece a matéria como sendo sobre mpox';
      return { decisao, fonte: 'regras+ia' };
    }

    if (parecer.numeroConfere === false) {
      decisao.veredito = 'revisar';
      decisao.confianca = Math.min(decisao.confianca, 0.45);
      decisao.motivo = 'o número proposto não aparece associado a casos no texto';
      return { decisao, fonte: 'regras+ia' };
    }

    if (parecer.totalAcumulado === false) {
      decisao.veredito = 'revisar';
      decisao.confianca = Math.min(decisao.confianca, 0.5);
      decisao.motivo = 'o número parece ser de casos novos, não o acumulado do município';
      return { decisao, fonte: 'regras+ia' };
    }

    // Concordância entre regra e modelo sobe a confiança, mas com teto.
    const confiancaIA = typeof parecer.confianca === 'number' ? parecer.confianca : 0.6;
    decisao.confianca = Math.min(0.95, (decisao.confianca + confiancaIA) / 2 + 0.08);
    decisao.motivo = `${decisao.motivo}; o modelo confirma que o trecho sustenta o total`;
    return { decisao, fonte: 'regras+ia' };
  } catch {
    return { decisao, fonte: 'regras' };
  }
}

export async function registrarDecisao(env: { DB: D1Database }, decisao: Decisao): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO decisoes (escopo, referencia, veredito, confianca, motivo, modelo, dados, criada_em)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      decisao.escopo,
      decisao.referencia,
      decisao.veredito,
      decisao.confianca,
      decisao.motivo,
      decisao.modelo,
      JSON.stringify(decisao.dados),
      new Date().toISOString(),
    )
    .run();
}

export interface ResumoDecisoes {
  total: number;
  confirmadas: number;
  revisar: number;
  rejeitadas: number;
  confiancaMedia: number | null;
}

interface LinhaDecisao {
  id: number;
  escopo: string;
  referencia: string | null;
  veredito: Veredito;
  confianca: number;
  motivo: string;
  modelo: string;
  dados: string | null;
  criadaEm: string;
}

export async function listarDecisoes(
  env: { DB: D1Database },
  limite: number,
): Promise<{ itens: unknown[]; resumo: ResumoDecisoes }> { 
  const [ultimas, agregado] = await Promise.all([
    env.DB.prepare(
      `SELECT id, escopo, referencia, veredito, confianca, motivo, modelo, dados, criada_em AS criadaEm
       FROM decisoes ORDER BY id DESC LIMIT ?`,
    )
      .bind(Math.min(Math.max(limite, 1), 200))
      .all<LinhaDecisao>(),
    env.DB.prepare(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN veredito = 'confirmada' THEN 1 ELSE 0 END) AS confirmadas,
              SUM(CASE WHEN veredito = 'revisar' THEN 1 ELSE 0 END) AS revisar,
              SUM(CASE WHEN veredito = 'rejeitada' THEN 1 ELSE 0 END) AS rejeitadas,
              AVG(confianca) AS confiancaMedia
       FROM decisoes`,
    ).first<ResumoDecisoes>(),
  ]);

  // O JSON sai do banco como texto; a API devolve objeto para o painel ler os campos.
  const itens = (ultimas.results ?? []).map((linha) => {
    let dados: Record<string, unknown> | null = null;
    if (linha.dados) {
      try {
        dados = JSON.parse(linha.dados) as Record<string, unknown>;
      } catch {
        dados = null;
      }
    }
    return { ...linha, dados };
  });

  return {
    itens,
    resumo: {
      total: agregado?.total ?? 0,
      confirmadas: agregado?.confirmadas ?? 0,
      revisar: agregado?.revisar ?? 0,
      rejeitadas: agregado?.rejeitadas ?? 0,
      confiancaMedia: agregado?.confiancaMedia ?? null,
    },
  };
}
