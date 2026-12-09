import { NUMEROS_POR_EXTENSO } from './coletor';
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
  /**
   * Verdadeiro quando `casos` não é um total acumulado, e sim casos novos ou
   * suspeitos (matéria sem total). As perguntas ao modelo e as comparações com o
   * maior total conhecido mudam: seria errado cobrar acumulado de um número que a
   * própria matéria apresenta como parcial.
   */
  parcial?: boolean;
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

/** Minúsculas e sem acento, para comparar termos sem depender da grafia da fonte. */
function normalizar(texto: string): string {
  return texto
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/**
 * Posição do número como valor isolado, sem regex construída dinamicamente.
 * Retorna -1 quando o número não aparece (ou só aparece colado em outro dígito).
 */
function posicaoDoNumero(texto: string, casos: number): number {
  const alvo = String(Math.trunc(casos));
  let inicio = 0;
  for (;;) {
    const i = texto.indexOf(alvo, inicio);
    if (i < 0) return -1;
    const antes = i === 0 ? '' : texto[i - 1];
    const depois = texto[i + alvo.length] ?? '';
    const colado = /[0-9]/.test(antes) || /[0-9]/.test(depois);
    if (!colado) return i;
    inicio = i + 1;
  }
}

/**
 * Trecho ao redor de onde o número aparece, para distinguir "269 casos" de
 * "3 mil doses". A janela preserva os espaços: removê-los cria palavras falsas
 * ("confirmados em dois" viraria "...odos em dois" e casaria com "dose").
 */
function contextoDoNumero(texto: string, casos: number): string {
  const limpo = texto.replace(/(\d)\.(\d{3})/g, '$1$2');
  const posicao = posicaoDoNumero(limpo, casos);
  if (posicao < 0) return '';
  return limpo.slice(Math.max(0, posicao - 90), posicao + 90);
}

/**
 * Regras que não dependem de modelo. Barram o impossível e separam repetição de
 * acumulado (boletim que repete o total) de número novo.
 */
/**
 * Regras para números parciais: casos novos ou suspeitos sem total acumulado.
 * Mesmas barreiras de sanidade do total (população, escala, formato de ano, assunto
 * trocado, contexto de vacina), mas sem as comparações com o maior total conhecido —
 * e aceitando número por extenso ("dois novos casos"), que é como a imprensa escreve.
 */
function avaliarParcial(entrada: Entrada): VereditoParcial {
  const populacao =
    entrada.municipioCodigo ? (POPULACAO_POR_CODIGO.get(entrada.municipioCodigo)?.pop ?? 0) : 0;

  if (populacao > 0 && entrada.casos > populacao) {
    return {
      veredito: 'rejeitada',
      confianca: 0.95,
      motivo: `número acima da população do município (${populacao.toLocaleString('pt-BR')} habitantes)`,
    };
  }

  if (entrada.casos > 5_000_000) {
    return { veredito: 'rejeitada', confianca: 0.9, motivo: 'número incompatível com a escala do agravo' };
  }

  const texto = normalizar(`${entrada.titulo} ${entrada.trecho}`);

  const citaMpox = /mpox|variola dos macacos|monkeypox|variola simia/.test(texto);
  if (!citaMpox && /dengue|zika|chikungunya|influenza|covid|sarampo/.test(texto)) {
    return {
      veredito: 'rejeitada',
      confianca: 0.9,
      motivo: 'a matéria trata de outro agravo e não menciona mpox',
    };
  }

  if (entrada.casos >= 1990 && entrada.casos <= 2100) {
    return {
      veredito: 'revisar',
      confianca: 0.6,
      motivo: 'o número tem formato de ano, não de contagem de casos',
    };
  }

  // Parcial vale por extenso ou ordinal ("primeiro caso", "1º caso"): não tem dígito
  // cardinal e nem por isso deixa de ser número publicado.
  const emDigitos =
    posicaoDoNumero(texto.replace(/(\d)\.(\d{3})/g, '$1$2'), entrada.casos) >= 0;
  const porExtenso = new RegExp(
    `\\b(${Object.keys(NUMEROS_POR_EXTENSO).join('|')})\\b`,
  ).test(texto);
  const primeiroCaso =
    entrada.casos === 1 &&
    /(?<!nao\s)(?<!descarta\s)(?<!descartou\s)\b(?:primeir[oa]|1\s?[ºoª°])\s+(?:caso|confirmacao)\b(?!\s*(?:suspeit|provav|descart|possiv))/.test(
      texto,
    );
  if (!emDigitos && !porExtenso && !primeiroCaso) {
    return {
      veredito: 'revisar',
      confianca: 0.55,
      motivo: 'o número não aparece no texto, nem em dígitos nem por extenso',
    };
  }

  // Vacina no mesmo texto contamina número parcial com mais facilidade, porque não
  // há como ancorar o contexto nos dígitos. Exige a palavra perto do começo, onde
  // ficam título e lead — é onde a matéria declara do que está falando.
  if (/\b(doses?|vacina|vacinad[oa]s?|imuniz\w*)\b/.test(texto.slice(0, 400))) {
    return {
      veredito: 'revisar',
      confianca: 0.55,
      motivo: 'o número aparece associado a vacinação, não a casos',
    };
  }

  return { veredito: 'confirmada', confianca: 0.7, motivo: 'casos novos ou suspeitos dentro da faixa esperada' };
}

export function avaliarPorRegras(entrada: Entrada, maximoConhecido: number): VereditoParcial {
  if (!Number.isFinite(entrada.casos) || entrada.casos <= 0) {
    return { veredito: 'rejeitada', confianca: 0.9, motivo: 'o texto não traz um total de casos numérico' };
  }

  // Números parciais ("dois novos casos", "119 suspeitos") passam pelas mesmas
  // barreiras de sanidade, mas nunca pelas comparações com o acumulado: comparar
  // 2 casos novos com o maior total já noticiado sempre daria "bem abaixo", e o
  // veredito viraria revisão eterna para um número legítimo.
  if (entrada.parcial) return avaliarParcial(entrada);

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

  const texto = normalizar(`${entrada.titulo} ${entrada.trecho}`);

  // Assunto trocado: o modelo de decisão às vezes aceita matéria de dengue quando o
  // número existe no texto. Sem menção a mpox, não há o que auditar neste painel.
  const citaMpox = /mpox|variola dos macacos|monkeypox|variola simia/.test(texto);
  if (!citaMpox && /dengue|zika|chikungunya|influenza|covid|sarampo/.test(texto)) {
    return {
      veredito: 'rejeitada',
      confianca: 0.9,
      motivo: 'a matéria trata de outro agravo e não menciona mpox',
    };
  }

  // Número com formato de ano ("desde 2022"), que não é contagem de casos.
  if (entrada.casos >= 1990 && entrada.casos <= 2100) {
    return {
      veredito: 'revisar',
      confianca: 0.6,
      motivo: 'o número tem formato de ano, não de contagem de casos',
    };
  }

  // O número precisa existir em dígitos no texto. Exceção: anúncio explícito de um
  // único caso confirmado ("registra caso", "comunica diagnóstico"), sem negação nem
  // suspeita, cujo valor 1 ainda passa pela confirmação do modelo de decisão.
  const casoUnicoExplicito =
    entrada.casos === 1 &&
    /(?<!nao\s)(?<!descarta\s)(?<!descartou\s)\b(?:confirma(?:m|ou|do|da)?|registra(?:m|ou)?|comunica(?:m|ou|do|da)?)\s+(?:um\s+|o\s+)?(?:caso|diagnostico)\b(?!\s*(?:suspeit|provav|descart|possiv|negativ))/.test(
      texto,
    );
  if (
    posicaoDoNumero(texto.replace(/(\d)\.(\d{3})/g, '$1$2'), entrada.casos) < 0 &&
    !casoUnicoExplicito
  ) {
    return {
      veredito: 'revisar',
      confianca: 0.55,
      motivo: 'o número não aparece em dígitos no texto; pode estar por extenso ou ter sido inferido',
    };
  }

  // O número pode estar associado a doses de vacina em vez de casos. Quando o caso
  // único não traz dígito, usa o início do texto (título e lead) como janela.
  const contexto = contextoDoNumero(texto, entrada.casos) || (casoUnicoExplicito ? texto.slice(0, 400) : '');
  if (/\b(doses?|vacina|vacinad[oa]s?|imuniz\w*)\b/.test(contexto)) {
    return {
      veredito: 'revisar',
      confianca: 0.55,
      motivo: 'o número aparece associado a vacinação, não a casos',
    };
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
    const recorteTemporal =
      /\b(?:no mes de|nesta semana|na ultima semana|em (?:dois|tres|quatro|\d+)\s+(?:meses|semanas|dias)|nos ultimos \d+\s+(?:dias|meses|semanas))\b/.test(
        texto,
      );
    if (entrada.casos < maximoConhecido * 0.5 && !recorteTemporal) {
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
  /** Chave do provedor de modelos de decisão por HTTP (opcional). */
  JUIZ_API_KEY?: string;
  JUIZ_URL?: string;
  JUIZ_MODELO?: string;
}

const URL_DECISAO_PADRAO = 'https://api.cheaperinference.com/v1/decisions';
const MODELO_DECISAO_HTTP_PADRAO = 'd1.3-ultra';

interface RespostaDecisaoHTTP {
  answers?: { name?: string | null; type?: string; probability?: number }[];
}

/**
 * Modelo de decisão servido por HTTP. Recebe o estado como texto e perguntas
 * tipadas (`predicate`), e devolve uma probabilidade por pergunta — sem gerar
 * texto. É o mesmo contrato dos modelos de decisão da Cloudflare, então o resto
 * do juiz não muda.
 */
async function julgarPorDecisaoHTTP(
  entrada: Entrada,
  env: AmbienteJuiz,
): Promise<{ lido: Record<string, boolean>; probs: Record<string, number> } | null> {
  if (!env.JUIZ_API_KEY) return null;

  const anoPublicacao = entrada.publicadoEm ? entrada.publicadoEm.slice(0, 4) : String(new Date().getUTCFullYear());
  const estado = [
    `Título: ${entrada.titulo}`,
    `Trecho: ${entrada.trecho.slice(0, 1800)}`,
    `Número proposto: ${entrada.casos}`,
    `Município: ${entrada.municipioNome ?? 'não identificado'}`,
    `Ano de publicação: ${anoPublicacao}`,
  ].join('\n');

  // Linha parcial ("2 casos novos", "119 suspeitos"): o número não é acumulado, então
  // a pergunta muda — cobrar acumulado de um número parcial seria reprovar por definição.
  const perguntas = entrada.parcial
    ? [
        {
          name: 'mesmoAssunto',
          type: 'predicate',
          instructions: 'O texto trata de mpox (varíola dos macacos)?',
        },
        {
          name: 'numeroConfere',
          type: 'predicate',
          instructions: `O número ${entrada.casos} aparece no texto associado a casos novos ou suspeitos de mpox em ${entrada.municipioNome ?? 'território não identificado'}?`,
        },
        {
          name: 'ehParcial',
          type: 'predicate',
          instructions: `O número ${entrada.casos} representa casos novos ou suspeitos, e NÃO o total acumulado?`,
        },
        {
          name: 'mesmoAno',
          type: 'predicate',
          instructions: `Os casos mencionados referem-se ao ano de ${anoPublicacao} (e não a um total histórico de anos anteriores)?`,
        },
        {
          name: 'atribuidoAFonteOficial',
          type: 'predicate',
          instructions:
            'O texto atribui esse número a uma fonte oficial de saúde (secretaria municipal ou estadual, prefeitura, boletim epidemiológico, Ministério da Saúde ou Fiocruz)?',
        },
      ]
    : [
        {
          name: 'mesmoAssunto',
          type: 'predicate',
          instructions: 'O texto trata de mpox (varíola dos macacos)?',
        },
        {
          name: 'numeroConfere',
          type: 'predicate',
          // Citar o município na pergunta é o que separa "110 casos em Niterói" de
          // "110 casos em São Gonçalo" quando a matéria cita as duas cidades.
          instructions: `O número ${entrada.casos} aparece no texto associado a casos de mpox em ${entrada.municipioNome ?? 'território não identificado'}?`,
        },
        {
          name: 'totalAcumulado',
          type: 'predicate',
          instructions: `O número ${entrada.casos} representa o total acumulado de casos de ${entrada.municipioNome ?? 'daquele território'}, e não casos novos, descartados, vacinas ou outro número?`,
        },
        {
          name: 'mesmoAno',
          type: 'predicate',
          instructions: `O total de ${entrada.casos} casos refere-se ao ano de ${anoPublicacao} (e não a um acumulado histórico desde 2022 ou de anos anteriores)?`,
        },
        {
          name: 'atribuidoAFonteOficial',
          type: 'predicate',
          instructions:
            'O texto atribui esse número a uma fonte oficial de saúde (secretaria municipal ou estadual, prefeitura, boletim epidemiológico, Ministério da Saúde ou Fiocruz)?',
        },
      ];

  try {
    const resposta = await fetch(env.JUIZ_URL ?? URL_DECISAO_PADRAO, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.JUIZ_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: env.JUIZ_MODELO ?? MODELO_DECISAO_HTTP_PADRAO,
        input: estado,
        questions: perguntas,
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (!resposta.ok) return null;

    const corpo = (await resposta.json()) as RespostaDecisaoHTTP;
    const respostas = corpo?.answers;
    if (!Array.isArray(respostas) || respostas.length === 0) return null;

    const lido: Record<string, boolean> = {};
    const probs: Record<string, number> = {};
    // A API devolve por posição; o nome vem preenchido quando a pergunta o traz.
    respostas.forEach((item, indice) => {
      const nome = item.name ?? perguntas[indice]?.name;
      if (!nome || typeof item.probability !== 'number') return;
      probs[nome] = item.probability;
      lido[nome] = item.probability >= 0.5;
    });

    return Object.keys(lido).length > 0 ? { lido, probs } : null;
  } catch {
    return null;
  }
}

export const PERGUNTAS = {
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
  mesmoAno: {
    type: 'noul',
    instructions:
      'Os casos mencionados referem-se ao ano de publicação da matéria, e não a um acumulado histórico de anos anteriores?',
  },
  atribuidoAFonteOficial: {
    type: 'noul',
    instructions:
      'O texto atribui o número a uma fonte oficial de saúde (secretaria, prefeitura, boletim epidemiológico, Ministério da Saúde ou Fiocruz)?',
  },
};

interface RespostaDecisao {
  answers?: Record<string, { type?: string; noul?: number }>;
}

const INSTRUCAO_CHAT = `Você audita dados de um painel de mpox do Rio de Janeiro.
Receberá um título e um trecho de notícia e um número de casos proposto.
Responda SOMENTE com um JSON de uma linha, sem texto em volta:
{"mesmoAssunto":true|false,"totalAcumulado":true|false,"numeroConfere":true|false,"mesmoAno":true|false,"atribuidoAFonteOficial":true|false}
Regras: mesmoAssunto é falso se o texto não trata de mpox. totalAcumulado é verdadeiro
só se o número representa o total acumulado de casos, não casos novos de uma semana.
numeroConfere é verdadeiro só se o número aparece no texto associado a casos.
mesmoAno é falso se o número se refere a anos anteriores ou acumulado histórico desde 2022.
atribuidoAFonteOficial é verdadeiro se o texto cita secretaria, prefeitura, boletim, Ministério da Saúde ou Fiocruz.`;

/**
 * Modelo de decisão servido pelo binding de IA da Cloudflare. Dispensa chave externa
 * e é a reserva natural quando o provedor por HTTP não está configurado.
 */
async function julgarPorClef(
  entrada: Entrada,
  env: AmbienteJuiz,
): Promise<{ lido: Record<string, boolean>; probs: Record<string, number> } | null> {
  if (!env.AI) return null;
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
        anoPublicacao: entrada.publicadoEm ? entrada.publicadoEm.slice(0, 4) : String(new Date().getUTCFullYear()),
      },
      questions: PERGUNTAS,
    } as never)) as RespostaDecisao;

    const respostas = resposta?.answers;
    if (!respostas) return null;

    const lido: Record<string, boolean> = {};
    const probs: Record<string, number> = {};
    for (const chave of ['mesmoAssunto', 'totalAcumulado', 'numeroConfere', 'mesmoAno', 'atribuidoAFonteOficial'] as const) {
      const item = respostas[chave];
      if (typeof item?.noul !== 'number') continue;
      probs[chave] = item.noul;
      lido[chave] = item.noul >= 0.5;
    }
    return Object.keys(lido).length > 0 ? { lido, probs } : null;
  } catch {
    return null;
  }
}

/** Reserva: usado apenas se o modelo de decisão não estiver disponível na conta. */
async function julgarPorChat(
  entrada: Entrada,
  env: AmbienteJuiz,
): Promise<{
  mesmoAssunto?: boolean;
  totalAcumulado?: boolean;
  numeroConfere?: boolean;
  mesmoAno?: boolean;
  atribuidoAFonteOficial?: boolean;
} | null> {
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
      municipioCodigo: entrada.municipioCodigo,
      escopoOriginal: entrada.escopo,
      titulo: entrada.titulo.slice(0, 200),
    },
  };

  if (base.veredito === 'rejeitada') return { decisao, fonte: 'regras' };
  if (!env.AI && !env.JUIZ_API_KEY) return { decisao, fonte: 'regras' };

  // Ordem de preferência: modelo de decisão por HTTP (melhor acurácia medida),
  // modelo de decisão da Cloudflare (dispensa chave) e, por último, chat.
  const doHTTP = await julgarPorDecisaoHTTP(entrada, env);
  const doClef = doHTTP ? null : await julgarPorClef(entrada, env);
  const doModelo = doHTTP ?? doClef;

  let parecer: {
    mesmoAssunto?: boolean;
    totalAcumulado?: boolean;
    numeroConfere?: boolean;
    ehParcial?: boolean;
    mesmoAno?: boolean;
    atribuidoAFonteOficial?: boolean;
  } | null = doModelo ? doModelo.lido : null;
  const probabilidades: Record<string, number> | null = doModelo ? doModelo.probs : null;
  let usado = doHTTP
    ? (env.JUIZ_MODELO ?? MODELO_DECISAO_HTTP_PADRAO)
    : (env.MODELO_DECISAO ?? MODELO_DECISAO);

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

  if (parecer.mesmoAno === false) {
    decisao.veredito = 'revisar';
    decisao.confianca = Math.min(decisao.confianca, 0.5);
    decisao.motivo = 'o número parece referir-se a outro ano ou acumulado histórico';
    return { decisao, fonte: 'regras+ia' };
  }

  // Sem atribuição a órgão oficial, a confiança fica limitada a 0,75: o dado ainda pode
  // constar na trilha se os demais predicados fecharem, mas fica abaixo do patamar alto.
  const semFonteOficial = parecer.atribuidoAFonteOficial === false;

  // Linha parcial: 'acumulado = falso' é o esperado, não motivo de revisão. Se o
  // modelo diz que o número parcial é na verdade um acumulado, algo está trocado
  // na extração e o caso pede olho humano.
  if (entrada.parcial) {
    if (parecer.ehParcial === false && parecer.totalAcumulado !== false) {
      decisao.veredito = 'revisar';
      decisao.confianca = Math.min(decisao.confianca, 0.5);
      decisao.motivo = 'o número parece ser acumulado, não casos novos ou suspeitos';
      return { decisao, fonte: 'regras+ia' };
    }
    const confiancaIA = probabilidades
      ? Object.values(probabilidades).reduce((s, p) => s + p, 0) / Object.values(probabilidades).length
      : 0.7;
    const teto = semFonteOficial ? 0.75 : 0.85;
    decisao.confianca = Math.min(teto, (decisao.confianca + confiancaIA) / 2 + 0.08);
    decisao.motivo = `${decisao.motivo}; o modelo confirma os casos novos ou suspeitos na matéria${semFonteOficial ? ' (sem citação expressa a órgão oficial)' : ''}`;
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
  const teto = semFonteOficial ? 0.75 : 0.95;
  decisao.confianca = Math.min(teto, (decisao.confianca + confiancaIA) / 2 + 0.08);
  decisao.motivo = `${decisao.motivo}; o modelo confirma que o trecho sustenta o total${semFonteOficial ? ' (sem citação expressa a órgão oficial)' : ''}`;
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

/** Quantas decisões vigentes em `revisar` a rota devolve, além da janela recente. */
const LIMITE_REVISAR = 40;

export async function listarDecisoes(
  env: { DB: D1Database },
  limite: number,
): Promise<{ itens: unknown[]; resumo: ResumoDecisoes }> {
  const teto = Math.min(Math.max(limite, 1), 200);
  const [ultimasOcorrencias, ultimaColeta, ultimaAuditoria, agregado, pendentes] = await Promise.all([
    env.DB.prepare(
      `SELECT id, escopo, referencia, veredito, confianca, motivo, modelo, dados, criada_em AS criadaEm
       FROM decisoes WHERE escopo = 'ocorrencia' ORDER BY id DESC LIMIT ?`,
    )
      .bind(teto)
      .all<LinhaDecisao>(),
    env.DB.prepare(
      `SELECT id, escopo, referencia, veredito, confianca, motivo, modelo, dados, criada_em AS criadaEm
       FROM decisoes WHERE escopo = 'coleta' ORDER BY id DESC LIMIT 1`,
    ).first<LinhaDecisao>(),
    env.DB.prepare(
      `SELECT id, escopo, referencia, veredito, confianca, motivo, modelo, dados, criada_em AS criadaEm
       FROM decisoes WHERE escopo = 'auditoria' ORDER BY id DESC LIMIT 1`,
    ).first<LinhaDecisao>(),
    // O índice de confiança mede apenas a última decisão de cada ocorrência (deduplicada
    // por referencia, alinhado com consolidarNoticias). Falhas de coleta RSS e checagens
    // periódicas de auditoria entram como status operacional separado.
    env.DB.prepare(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN veredito = 'confirmada' THEN 1 ELSE 0 END) AS confirmadas,
              SUM(CASE WHEN veredito = 'revisar' THEN 1 ELSE 0 END) AS revisar,
              SUM(CASE WHEN veredito = 'rejeitada' THEN 1 ELSE 0 END) AS rejeitadas,
              AVG(confianca) AS confiancaMedia
       FROM decisoes
       WHERE id IN (
         SELECT MAX(id)
         FROM decisoes
         WHERE escopo = 'ocorrencia'
         GROUP BY COALESCE(referencia, CAST(id AS TEXT))
       )`,
    ).first<ResumoDecisoes>(),
    // Decisões vigentes em `revisar`, independente da recência. A janela recente só
    // mostra o que acabou de chegar; sem isto, um item em revisão de matéria antiga
    // some da trilha justamente quando a segunda opinião dele existe e o leitor
    // precisa dela. Resolvidas não entram: `confirmada` e `rejeitada` continuam fora.
    // Uma passada, como o agregado logo acima: a subconsulta correlacionada refazia o
    // MAX por linha, e a rota é pública. Medido em SQLite com a DDL real: 11,4 mil linhas
    // 1800 ms → 6 ms; 34,3 mil linhas 51,7 s → 78 ms.
    env.DB.prepare(
      `SELECT id, escopo, referencia, veredito, confianca, motivo, modelo, dados, criada_em AS criadaEm
       FROM decisoes
       WHERE escopo = 'ocorrencia' AND veredito = 'revisar'
         AND id IN (
           SELECT MAX(id)
           FROM decisoes
           WHERE escopo = 'ocorrencia'
           GROUP BY COALESCE(referencia, CAST(id AS TEXT))
         )
       ORDER BY id DESC
       LIMIT ?`,
    )
      .bind(LIMITE_REVISAR)
      .all<LinhaDecisao>(),
  ]);

  // Janela recente mais as pendentes de revisão, sem repetir decisão que está nas duas.
  const ocorrencias = new Map<number, LinhaDecisao>();
  for (const linha of [...(ultimasOcorrencias.results ?? []), ...(pendentes.results ?? [])]) {
    ocorrencias.set(linha.id, linha);
  }

  // O JSON sai do banco como texto; a API devolve objeto para o painel ler os campos.
  // Decisão de coleta vai sem `dados`: aquele bloco é diagnóstico interno do coletor,
  // e esta rota é pública. O painel daquela decisão só mostra veredito, motivo e data.
  const linhas: LinhaDecisao[] = [
    ...(ultimaColeta ? [ultimaColeta] : []),
    ...(ultimaAuditoria ? [ultimaAuditoria] : []),
    ...[...ocorrencias.values()].sort((a, b) => b.id - a.id),
  ];

  // Segunda opinião das decisões que esta resposta de fato devolve. O resumo acima
  // continua medindo só a cadeia `ocorrencia`, e revisão não entra em portão nenhum.
  // `referencia` guarda o id da decisão como texto; o JSON precisa dos mesmos tipos.
  const ids = JSON.stringify([...ocorrencias.keys()].map(String));
  const { results: revisoes } = await env.DB.prepare(
    `SELECT id, referencia, veredito, confianca, motivo, modelo, dados, criada_em AS criadaEm
     FROM decisoes
     WHERE escopo = 'revisao' AND referencia IN (SELECT value FROM json_each(?))
     ORDER BY id DESC`,
  )
    .bind(ids)
    .all<LinhaDecisao>();
  const lerDados = (texto: string | null): Record<string, unknown> | null => {
    if (!texto) return null;
    try {
      return JSON.parse(texto) as Record<string, unknown>;
    } catch {
      return null;
    }
  };

  // Uma revisão por decisão (índice único da migração 0015); o mapa é só conveniência.
  const porOrigem = new Map((revisoes ?? []).map((linha) => [linha.referencia, linha]));

  const itens = linhas.map((linha) => {
    const dados = linha.escopo === 'coleta' ? null : lerDados(linha.dados);
    const revisao = linha.escopo === 'ocorrencia' ? porOrigem.get(String(linha.id)) : undefined;
    return {
      ...linha,
      dados,
      revisao: revisao
        ? {
            veredito: revisao.veredito,
            confianca: revisao.confianca,
            motivo: revisao.motivo,
            modelo: revisao.modelo,
            dados: lerDados(revisao.dados),
            criadaEm: revisao.criadaEm,
          }
        : null,
    };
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
