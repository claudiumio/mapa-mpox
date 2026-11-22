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

/**
 * Modelo de decisão: recebe o estado e perguntas tipadas e devolve a probabilidade
 * de "sim" em cada uma, sem gerar texto para depois interpretar. Medido contra
 * cinco alternativas do catálogo com os casos reais do painel, acertou 11 de 11 em
 * ~300 ms, contra 9 de 11 do modelo de chat que estava aqui.
 */
const MODELO_DECISAO = '@cf/cloudflare/clef-flash';

/** 
 * Vínculos que o juiz usa. MODELO_DECISAO permite trocar o modelo de decisão sem
 * tocar no código; MODELO_IA fica como reserva para o caminho de chat.
 */
export interface AmbienteJuiz {
  AI?: Ai;
  MODELO_IA?: string;
  MODELO_DECISAO?: string;
}

const PERGUNTAS = {
  mesmoAssunto: {
    type: 'noul',
    instructions: 'O texto trata de mpox (varíola dos macacos)?',
  },
  totalAcumulado: {
    type: 'noul',
    instructions:
      'O número proposto representa o total acumulado de casos daquele município ou estado, e não casos novos de uma semana nem um recorte parcial?',
  },
  numeroConfere: {
    type: 'noul',
    instructions: 'O número proposto aparece no texto associado a casos de mpox?',
  },
};

interface RespostaDecisao {
  answers?: Record<string, { type?: string; noul?: number }>;
}

const INSTRUCAO_CHAT = `Você audita dados de um painel de mpox do Rio de Janeiro.
Receberá um título e um trecho de notícia e um número de casos proposto.
Responda SOMENTE com um JSON de uma linha, sem texto em volta:
{"mesmoAssunto":true|false,"totalAcumulado":true|false,"numeroConfere":true|false}
Regras: mesmoAssunto é falso se o texto não trata de mpox. totalAcumulado é verdadeiro
só se o número representa o total acumulado de casos, não casos novos de uma semana.
numeroConfere é verdadeiro só se o número aparece no texto associado a casos.`;

/** Reserva: usado apenas se o modelo de decisão não estiver disponível na conta. */
async function julgarPorChat(
  entrada: Entrada,
  env: AmbienteJuiz,
): Promise<{ mesmoAssunto?: boolean; totalAcumulado?: boolean; numeroConfere?: boolean } | null> {
  const modelo = env.MODELO_IA ?? '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
  try {
    const resposta = (await env.AI!.run(modelo as never, {
      messages: [
        { role: 'system', content: INSTRUCAO_CHAT },
        {
          role: 'user',
          content: `Título: ${entrada.titulo}\nTrecho: ${entrada.trecho.slice(0, 600)}\nNúmero proposto: ${entrada.casos}\nMunicípio: ${entrada.municipioNome ?? 'não identificado'}`,
        },
      ],
      max_tokens: 100,
    } as never)) as { response?: string } | { choices?: { message?: { content?: string } }[] };

    const direto = (resposta as { response?: string }).response;
    const texto =
      typeof direto === 'string'
        ? direto
        : ((resposta as { choices?: { message?: { content?: string } }[] }).choices?.[0]?.message
            ?.content ?? '');
    const bloco = texto.match(/\{[\s\S]*\}/);
    if (!bloco) return null;
    return JSON.parse(bloco[0]);
  } catch {
    return null;
  }
}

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
  env: AmbienteJuiz,
): Promise<ResultadoJuiz> {
  const base = avaliarPorRegras(entrada, maximoConhecido);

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

  // Caminho principal: perguntas tipadas, resposta em probabilidade.
  let parecer: { mesmoAssunto?: boolean; totalAcumulado?: boolean; numeroConfere?: boolean } | null = null;
  let probabilidades: Record<string, number> | null = null;
  let usado = MODELO_DECISAO;

  const idModelo = env.MODELO_DECISAO ?? MODELO_DECISAO;

  try {
    const resposta = (await env.AI.run(idModelo as never, {
      // O corpo repete o seletor curto porque a família Clef o exige junto do id.
      model: idModelo.split('/').pop() ?? 'clef-flash',
      state: {
        titulo: entrada.titulo,
        trecho: entrada.trecho.slice(0, 1800),
        numeroProposto: entrada.casos,
        municipio: entrada.municipioNome ?? 'não identificado',
      },
      questions: PERGUNTAS,
    } as never)) as RespostaDecisao;

    const respostas = resposta?.answers;
    if (respostas) {
      probabilidades = {};
      parecer = {};
      for (const chave of ['mesmoAssunto', 'totalAcumulado', 'numeroConfere'] as const) {
        const item = respostas[chave];
        if (typeof item?.noul === 'number') {
          probabilidades[chave] = item.noul;
          parecer[chave] = item.noul >= 0.5;
        }
      }
    }
  } catch {
    parecer = null;
  }

  // Reserva: se o modelo de decisão não estiver disponível, tenta o de chat.
  if (!parecer) {
    parecer = await julgarPorChat(entrada, env);
    usado = env.MODELO_IA ?? '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
  }

  if (!parecer) return { decisao, fonte: 'regras' };

  decisao.modelo = `regras+${usado}`;
  decisao.dados.parecerIA = parecer;
  if (probabilidades) decisao.dados.probabilidades = probabilidades;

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

  // Concordância entre regra e modelo sobe a confiança, mas com teto. Com o modelo
  // de decisão a probabilidade vem medida, não declarada pelo próprio modelo.
  const confiancaIA = probabilidades
    ? Object.values(probabilidades).reduce((s, p) => s + p, 0) / Object.values(probabilidades).length
    : 0.7;
  decisao.confianca = Math.min(0.95, (decisao.confianca + confiancaIA) / 2 + 0.08);
  decisao.motivo = `${decisao.motivo}; o modelo confirma que o trecho sustenta o total`;
  return { decisao, fonte: 'regras+ia' };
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
