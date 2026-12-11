import { decodificarEntidades } from '../src/entidades';
import { MUNICIPIOS_PRIORITARIOS, acharMunicipio, normalizar } from './municipios';

const BING_NEWS = 'https://www.bing.com/news/search';
const TERMOS = ['mpox', 'varíola dos macacos', 'monkeypox', 'varíola símia'];

export interface Fonte {
  id: string;
  nome: string;
  tipo: 'google_news' | 'bing_news' | 'rss';
  url: string;
}

/**
 * Agregador de notícias. O Google News passou a responder HTTP 503 sistematicamente
 * para os IPs de saída do Cloudflare Workers, então o Bing News RSS carrega as buscas.
 */
function buscaBing(termo: string, contexto: string): string {
  const q = encodeURIComponent(`${termo} ${contexto}`);
  return `${BING_NEWS}?q=${q}&format=RSS&setmkt=pt-BR`;
}

/**
 * Fontes monitoradas a cada execução. O Google News RSS passou a responder HTTP 503
 * sistematicamente para os IPs de saída do Cloudflare Workers, então as buscas por
 * agregador usam Bing News RSS e os feeds diretos cobrem os veículos principais.
 */
export function listarFontes(): Fonte[] {
  const fontes: Fonte[] = [
    {
      id: 'bing-estado',
      nome: 'Bing News — mpox no Rio de Janeiro',
      tipo: 'bing_news',
      url: buscaBing('mpox', 'Rio de Janeiro'),
    },
    {
      id: 'bing-brasil',
      nome: 'Bing News — mpox no Brasil',
      tipo: 'bing_news',
      url: buscaBing('mpox', 'Brasil casos'),
    },
    {
      id: 'bing-varia',
      nome: 'Bing News — varíola dos macacos no RJ',
      tipo: 'bing_news',
      url: buscaBing('"varíola dos macacos"', '"Rio de Janeiro"'),
    },
    {
      id: 'agencia-brasil',
      nome: 'Agência Brasil — Saúde',
      tipo: 'rss',
      url: 'https://agenciabrasil.ebc.com.br/rss/saude/feed.xml',
    },
    {
      id: 'g1-rio',
      nome: 'G1 — Rio de Janeiro',
      tipo: 'rss',
      url: 'https://g1.globo.com/rss/g1/rio-de-janeiro/',
    },
    {
      id: 'conass',
      nome: 'CONASS — Conselho Nacional de Secretários de Saúde',
      tipo: 'rss',
      url: 'https://www.conass.org.br/feed/',
    },
    // Conteúdo oficial que não publica RSS, captado pelo agregador.
    {
      id: 'bing-ses-rj',
      nome: 'Bing News — mpox na SES-RJ (site oficial)',
      tipo: 'bing_news',
      url: buscaBing('mpox', 'site:saude.rj.gov.br'),
    },
    {
      id: 'bing-ms',
      nome: 'Bing News — mpox no Ministério da Saúde (site oficial)',
      tipo: 'bing_news',
      url: buscaBing('mpox', 'site:gov.br/saude'),
    },
    {
      id: 'bing-rio',
      nome: 'Bing News — mpox na Prefeitura do Rio (site oficial)',
      tipo: 'bing_news',
      url: buscaBing('mpox', 'site:rio.gov.br'),
    },
    {
      id: 'bing-fiocruz',
      nome: 'Bing News — mpox na Fiocruz (site oficial)',
      tipo: 'bing_news',
      url: buscaBing('mpox', 'site:fiocruz.br'),
    },
  ];

  for (const m of MUNICIPIOS_PRIORITARIOS.slice(0, 12)) {
    fontes.push({
      id: `bing-${m.c}`,
      nome: `Bing News — mpox em ${m.n}`,
      tipo: 'bing_news',
      url: buscaBing('mpox', `"${m.n}"`),
    });
  }

  return fontes;
}

export interface ItemFeed {
  titulo: string;
  link: string;
  descricao: string;
  fonte: string;
  publicadoEm: string | null;
}

/**
 * Texto de feed em texto limpo. A decodificação vem antes da segunda passada de
 * tags porque o agregador escapa a marcação do próprio resumo
 * (`&lt;a href="…"&gt;`): o HTML só aparece depois de decodificar, e é essa
 * segunda passada que o remove. Sem ela, o trecho gravado guardava link e <font>
 * cru, como o D1 mostrou em 84 das 107 matérias.
 *
 * Exportada porque o backfill precisa do mesmo texto limpo na entrada — decodificar
 * sem remover tag deixaria a marcação que era para sair.
 */
export function limparTextoFeed(texto: string): string {
  return decodificarEntidades(
    texto.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, ' '),
  )
    // A segunda passada remove a marcação que só virou tag depois de decodificar. A
    // terceira remove tag aberta e nunca fechada, que existe nas linhas gravadas antes
    // desta correção: o trecho era cortado em 500 caracteres com a marcação ainda
    // dentro, e o corte podia cair no meio do `<font color=…`. Os dois padrões exigem
    // nome de tag, para um "&lt;" decodificado no meio do texto ("Taxa <100") ficar.
    .replace(/<[^>]+>/g, ' ')
    .replace(/<\/?([a-zA-Z][^>]*)?$/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extrairTag(bloco: string, tag: string): string {
  const m = bloco.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i'));
  return m ? limparTextoFeed(m[1]) : '';
}

/**
 * O Bing News RSS envolve o link do veículo num redirecionamento `apiclick.aspx`
 * cujo parâmetro `tid` muda a cada consulta. Extrair o parâmetro `url` devolve o
 * endereço canônico do veículo e estabiliza o `id` da ocorrência.
 */
export function desembrulharLinkBing(link: string): string {
  try {
    const parsed = new URL(link);
    if (!/(^|\.)bing\.com$/i.test(parsed.hostname) || !parsed.pathname.toLowerCase().includes('apiclick')) {
      return link;
    }
    const destino = parsed.searchParams.get('url');
    if (!destino) return link;
    const alvo = new URL(destino);
    if (alvo.protocol === 'http:' || alvo.protocol === 'https:') return alvo.toString();
    return link;
  } catch {
    return link;
  }
}

/** Interpreta um feed RSS/Atom sem dependências externas. */
export function interpretarFeed(xml: string, fontePadrao: string): ItemFeed[] {
  const itens: ItemFeed[] = [];
  const blocos = xml.match(/<(item|entry)[\s>][\s\S]*?<\/\1>/gi) ?? [];

  for (const bloco of blocos) {
    const titulo = extrairTag(bloco, 'title');
    let link = extrairTag(bloco, 'link');
    if (!link) {
      const href = bloco.match(/<link[^>]*href="([^"]+)"/i);
      link = href ? limparTextoFeed(href[1]) : '';
    }
    if (!titulo || !link) continue;
    link = desembrulharLinkBing(link);

    const descricao =
      extrairTag(bloco, 'description') ||
      extrairTag(bloco, 'summary') ||
      extrairTag(bloco, 'content');
    const dataBruta =
      extrairTag(bloco, 'pubDate') || extrairTag(bloco, 'published') || extrairTag(bloco, 'updated');
    const veiculo = extrairTag(bloco, 'News:Source') || extrairTag(bloco, 'source') || fontePadrao;

    const data = dataBruta ? new Date(dataBruta) : null;
    itens.push({
      titulo,
      link,
      descricao,
      fonte: veiculo || fontePadrao,
      publicadoEm: data && !Number.isNaN(data.getTime()) ? data.toISOString() : null,
    });
  }
  return itens;
}

const RELEVANTES = TERMOS.map((t) => normalizar(t));

export function ehSobreMpox(texto: string): boolean {
  const t = normalizar(texto);
  return RELEVANTES.some((termo) => t.includes(termo));
}

const MARCAS_RIO = [/\brio de janeiro\b/, /\brj\b/, /\bfluminense\b/, /\bcarioca\b/, /\bniteroi\b/];

/**
 * A matéria precisa falar do Rio de Janeiro. Sem este corte, o agregador traz o noticiário
 * nacional de mpox (Piauí, Acre, Ceará) e o painel fluminense fica poluído.
 */
export function ehDoRio(titulo: string): boolean {
  const t = normalizar(limparTitulo(titulo));
  if (MARCAS_RIO.some((r) => r.test(t))) return true;
  // Citar qualquer município fluminense basta, mesmo quando a matéria é de âmbito estadual.
  return acharMunicipio(t).citados > 0;
}

/**
 * Números por extenso. A imprensa escreve "dois novos casos" sem dígito nenhum, e
 * sem isto a matéria chegava com casos=0 — exatamente o caso real que motivou a
 * mudança ("Rio das Ostras confirma dois novos casos", extraído como zero).
 * O texto já vem sem acento (normalizar), então as chaves também são sem acento.
 */
export const NUMEROS_POR_EXTENSO: Record<string, number> = {
  um: 1,
  uma: 1,
  dois: 2,
  duas: 2,
  tres: 3,
  quatro: 4,
  cinco: 5,
  seis: 6,
  sete: 7,
  oito: 8,
  nove: 9,
  dez: 10,
  onze: 11,
  doze: 12,
  treze: 13,
  quatorze: 14,
  catorze: 14,
  quinze: 15,
  dezesseis: 16,
  dezessete: 17,
  dezoito: 18,
  dezenove: 19,
  vinte: 20,
};

const ALTERNATIVA_NUMERO =
  '\\d{1,6}|um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|onze|doze|treze|quatorze|catorze|quinze|dezesseis|dezessete|dezoito|dezenove|vinte';

function numeroDoTrecho(trecho: string): number {
  const digito = trecho.match(/\d{1,6}/);
  if (digito) return Number(digito[0]);
  const palavra = trecho
    .toLowerCase()
    .match(
      /\b(um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|onze|doze|treze|quatorze|catorze|quinze|dezesseis|dezessete|dezoito|dezenove|vinte)\b/,
    );
  if (palavra) return NUMEROS_POR_EXTENSO[palavra[1]] ?? 0;
  return 0;
}

/** Trecho onde está o número de casos novos, para o total não o roubar. */
function trechoDosNovos(t: string): { numero: number; inicio: number; fim: number } | null {
  const padroes = [
    // "12 casos novos" é a mesma coisa com as palavras trocadas de lado. O `\b`
    // impede que o "um" do fim de "nenhum caso novo" vire o número.
    new RegExp(`\\b(${ALTERNATIVA_NUMERO})\\s+nov[oa]s?\\s+casos?`, 'i'),
    new RegExp(`\\b(${ALTERNATIVA_NUMERO})\\s+casos?\\s+nov[oa]s?\\b`, 'i'),
    new RegExp(`casos?\\s+nov[oa]s?(?:\\s+\\w+){0,3}\\s+(${ALTERNATIVA_NUMERO})`, 'i'),
  ];
  for (const padrao of padroes) {
    const m = t.match(padrao);
    if (!m || m.index === undefined) continue;
    const n = numeroDoTrecho(m[1]);
    if (n >= 1 && n <= 50000) return { numero: n, inicio: m.index, fim: m.index + m[0].length };
  }
  return null;
}

/**
 * "Primeiro caso" anuncia um caso novo sem citar quantidade — é um, não zero.
 * Exige a palavra "caso" (ou "confirmação") depois do ordinal, para "primeira
 * morte" e "1ª dose" não entrarem como caso, e recusa caso suspeito ou provável:
 * o número iria para `casos_novos` e a consolidação o somaria aos confirmados
 * (`efetivo = max(acum, oficial + novos)`), inflando o cartão com um suspeito.
 */
const PRIMEIRO_CASO =
  /(?<!nao\s)\b(?:primeir[oa]|1\s?[ºoª°])\s+(?:caso|confirmacao)\b(?!\s*(?:suspeit|provav|descart|possiv))/;

/**
 * Casos novos anunciados. "2 casos novos" não é total acumulado: somar como total
 * inventaria casos onde a matéria só disse que surgiram. Volta 0 quando a matéria
 * só dá o total.
 */
export function extrairNovos(texto: string): number {
  const t = normalizar(texto).replace(/\s+/g, ' ');
  const trecho = trechoDosNovos(t);
  if (trecho) return trecho.numero;
  return PRIMEIRO_CASO.test(t) ? 1 : 0;
}

/**
 * Casos suspeitos citados. "Investiga outros 119 suspeitos" não é confirmado, e sem
 * este campo o 119 sumia ou — pior — caía no balde de confirmado.
 */
export function extrairSuspeitos(texto: string): number {
  const t = normalizar(texto).replace(/\s+/g, ' ');
  const padroes = [
    new RegExp(`(${ALTERNATIVA_NUMERO})\\s+(?:casos?\\s+)?suspeit\\w*`, 'gi'),
    new RegExp(
      `suspeit\\w*(?:\\s+\\w+){0,3}\\s+(?:de\\s+)?(?:outr\\w+\\s+)?(${ALTERNATIVA_NUMERO})\\s+casos?`,
      'gi',
    ),
    new RegExp(`investiga\\w*\\s+(?:outr\\w+\\s+)?(${ALTERNATIVA_NUMERO})`, 'gi'),
    new RegExp(`(${ALTERNATIVA_NUMERO})\\s+casos?\\s+(?:sob\\s+)?investigacao`, 'gi'),
    new RegExp(`(${ALTERNATIVA_NUMERO})\\s+provave\\w*`, 'gi'),
  ];
  for (const padrao of padroes) {
    for (const m of t.matchAll(padrao)) {
      const n = numeroDoTrecho(m[1]);
      if (n >= 1 && n <= 50000) return n;
    }
  }
  return 0;
}

/**
 * Extrai a contagem de casos do texto. Só aceita números colados a uma palavra de
 * contagem com contexto — a versão anterior capturava idade ("homem de 28 anos") e
 * ano ("2026 casos").
 *
 * A imprensa nomeia a contagem de mais de uma forma, e só "N casos" deixava de fora
 * fraseado real: "Rio atualiza casos com 396 confirmações" (Metrô News), "Maricá,
 * Niterói e São Gonçalo 50 registram casos" (News) e o título em forma de slug do
 * agregador ("mpox-niteroi-26-casos"). Cada padrão abaixo nasceu de uma matéria
 * medida no D1, não de uma possibilidade imaginada; o teste em
 * `scripts/verificar-extracao.ts` guarda os casos reais.
 */
export function extrairCasos(texto: string): number {
  const t = normalizar(texto).replace(/\s+/g, ' ');
  // O número que modifica "novos" pertence aos casos novos, não ao total. Sem este
  // desconto, "soma 382, 12 novos" correria o risco de parar no número errado.
  const novos = trechoDosNovos(t);
  const dentroDosNovos = (inicio: number, fim: number) =>
    novos !== null && inicio < novos.fim && fim > novos.inicio;

  const padroes = [
    /(\d{1,6})\s*casos?\s+(?:confirmados?|notificados?|registrados?)/g,
    /(?:registra|registrou|totaliza|totalizou|soma|somam|chega a|chegaram a|acumula|confirma|confirmou)\s+(\d{1,6})\s*casos?/g,
    /(\d{1,6})[-\s]+casos?\b(?!\s*(?:suspeitos?|descartados?|possiveis?|em investigacao|nov[oa]s?))/g,
    /(\d{1,6})\s*(?:registra(?:m|ou)|confirma(?:m|ou)|soma(?:m)?|totaliza(?:m|ou))\s+(?:novos?\s+)?casos?\b/g,
    /(\d{1,6})\s*(?:casos?\s+)?confirma(?:cao|coes)\b/g,
  ];

  for (const padrao of padroes) {
    for (const m of t.matchAll(padrao)) {
      const n = Number(m[1]);
      const inicio = m.index ?? 0;
      const fim = inicio + m[0].length;
      if (dentroDosNovos(inicio, fim)) continue;
      const depois = t.slice(fim, fim + 14).toLowerCase();
      const antes = t.slice(Math.max(0, inicio - 24), inicio).toLowerCase();

      if (!Number.isFinite(n) || n < 1 || n > 50000) continue;
      if (n >= 1900 && n <= 2100) continue;
      if (/^\s*(anos?|meses|dias|%|mil|mortes?|obitos?)/.test(depois)) continue;
      if (/de\s+\d+\s*$/.test(antes) && /^\s*anos?/.test(depois)) continue;
      return n;
    }
  }

  // Nenhum número: sobra o anúncio de um caso sem quantidade. O atalho fica depois
  // dos padrões de propósito — "registra caso e chega a 88 casos confirmados" tem
  // total, e o atalho não pode roubá-lo. Recusa negação ("não registra caso") e
  // caso suspeito, que não é contagem de confirmado.
  if (
    /(?<!nao\s)\b(?:confirma(?:m|do|da)?|registra(?:m|ou)?)\s+(?:um\s+)?caso\b(?!\s*(?:suspeit|provav|descart|possiv))/.test(
      t,
    )
  ) {
    return 1;
  }

  return 0;
}

const MARCADORES_BOLETIM = [
  'boletim',
  'secretaria de saude',
  'secretaria municipal de saude',
  'secretaria de estado de saude',
  'vigilancia epidemiologica',
  'ministerio da saude',
  'nota tecnica',
  'informe epidemiologico',
  'painel epidemiologico',
];

export function classificarTipo(texto: string): 'boletim' | 'noticia' {
  const t = normalizar(texto);
  return MARCADORES_BOLETIM.some((m) => t.includes(m)) ? 'boletim' : 'noticia';
}

/**
 * Natureza do número que a matéria afirma: confirmado, suspeito ou indefinido.
 *
 * É isto que separa "88 casos confirmados em Niterói" de "12 casos suspeitos em
 * investigação". Sem a distinção, um número de caso suspeito entraria no total de
 * confirmados e inflaria o indicador.
 *
 * O padrão é CONFIRMADO, e a razão é a forma como a imprensa brasileira escreve: a
 * manchete diz "estado soma 382 casos", "casos crescem 77%", sem adjetivo nenhum.
 * Caso suspeito, ao contrário, é sempre nomeado — "12 suspeitos", "em investigação".
 * Tratar o silêncio como suspeito esvaziaria a camada: numa amostra de 86 matérias,
 * 76 tinham número e nenhuma palavra de classificação.
 *
 * Então: marcador de suspeito vence; na ausência dele, o número é confirmado. A
 * matéria que diz "eram 12 suspeitos, 3 confirmados" cai em confirmado, que é o lado
 * certo — o número citado ali é o confirmado.
 */
export type Natureza = 'confirmado' | 'suspeito' | 'indefinido';

const MARCADORES_CONFIRMADO = [
  'caso confirmado',
  'casos confirmados',
  'confirmado',
  'confirmados',
  'confirmou',
  'confirmam',
  'diagnosticado',
  'diagnosticados',
  'resultado positivo',
];

const MARCADORES_SUSPEITO = [
  'caso suspeito',
  'casos suspeitos',
  'suspeito',
  'suspeitos',
  'suspeita',
  'em investigacao',
  'sob investigacao',
  'aguardando resultado',
  'aguardam resultado',
  'nao confirmado',
  'nao confirmados',
  'provavel',
  'provaveis',
  'monitorados',
];

export function classificarNatureza(texto: string): Natureza {
  const t = normalizar(texto);
  const confirmado = MARCADORES_CONFIRMADO.some((m) => t.includes(m));
  const suspeito = MARCADORES_SUSPEITO.some((m) => t.includes(m));

  // "não confirmado" contém "confirmado" — por isso a negação é checada antes.
  if (/nao confirmad/.test(t)) return 'suspeito';
  if (confirmado) return 'confirmado';
  if (suspeito) return 'suspeito';

  return 'confirmado';
}

function idDe(url: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < url.length; i++) {
    h ^= url.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `oc_${h.toString(16)}`;
}

function hash(texto: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < texto.length; i++) {
    h ^= texto.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16);
}

/**
 * Chave de deduplicação da matéria. O Google News entrega a mesma notícia com URLs diferentes e
 * sufixo " - Veículo" no título, então a URL não serve como identidade.
 */
export function limparTitulo(titulo: string): string {
  return titulo
    .replace(/\s+[-–—|]\s+[^-–—|]{2,40}$/, '')
    .replace(/<[^>]+>/g, '')
    .trim();
}

export function chaveTitulo(titulo: string): string {
  return `t_${hash(normalizar(limparTitulo(titulo)).replace(/[^a-z0-9]+/g, ' ').trim())}`;
}

export interface Extracao {
  municipioCodigo: string | null;
  municipioNome: string | null;
  escopo: 'municipal' | 'estadual';
  casos: number;
  /** Casos novos anunciados ("dois novos casos"), zero se a matéria só dá o total. */
  casosNovos: number;
  /** Suspeitos citados ("investiga outros 119 suspeitos"), zero se não houver. */
  casosSuspeitos: number;
  tipo: 'noticia' | 'boletim';
  /** Se a matéria fala de caso confirmado ou suspeito. */
  natureza: Natureza;
  metodo: 'heuristica' | 'ia';
}

/** Interpretação sem IA: reconhece município, casos e tipo a partir do título e do resumo. */
export function extrairPorHeuristica(item: ItemFeed): Extracao {
  const texto = `${limparTitulo(item.titulo)}. ${item.descricao}`;
  const local = acharMunicipio(texto);
  return {
    municipioCodigo: local.municipio?.c ?? null,
    municipioNome: local.municipio?.n ?? null,
    escopo: local.escopo,
    casos: extrairCasos(texto),
    casosNovos: extrairNovos(texto),
    casosSuspeitos: extrairSuspeitos(texto),
    tipo: classificarTipo(texto),
    natureza: classificarNatureza(texto),
    metodo: 'heuristica',
  };
}

/**
 * Modelo que lê a notícia. Servido por HTTP no contrato chat/completions: o nome não
 * tem o prefixo "@cf/", então `lerExtracao` o manda por HTTP com a chave de extração
 * já existente. A troca não pede secret novo.
 *
 * Escolhido por benchmark de 14 casos reais em 11/12/2026 com o prompt de produção:
 * concordou com a extração vigente em 13, não inventou número e omitiu uma contagem,
 * com latência de 1,8 s a 28 s.
 *
 * Volta fácil: a var MODELO_EXTRACAO em wrangler.jsonc sobrepõe esta constante, e
 * reverter é trocar a var para "llama-4-scout" e publicar, sem mexer no código.
 */
export const MODELO_EXTRACAO = 'subq-savant-1.4';

/**
 * Reserva: o modelo anterior, que acertou os 3 de 3 casos reais que falharam em
 * produção, em ~1,5 s por chamada, também por HTTP. Só entra quando o principal não
 * devolve JSON utilizável. Com a var apontando para ele, a segunda tentativa é pulada.
 */
export const MODELO_EXTRACAO_RESERVA = 'llama-4-scout';

export interface CredenciaisExtracao {
  chave?: string;
  url?: string;
}

const URL_CHAT_PADRAO = 'https://api.cheaperinference.com/v1/chat/completions';

interface RespostaExtracao {
  response?: string | object;
  choices?: { message?: { content?: string } }[];
}

interface DadosExtraidos {
  municipio?: string | null;
  casos?: number;
  casos_novos?: number;
  casos_suspeitos?: number;
  natureza?: string;
  escopo?: string;
}

/**
 * Uma chamada ao modelo. Devolve os campos já interpretados ou null quando a
 * resposta não traz JSON utilizável.
 */
async function lerComModelo(ia: Ai, modelo: string, prompt: string): Promise<DadosExtraidos | null> {
  try {
    const resposta = (await ia.run(modelo as never, {
      messages: [
        { role: 'system', content: 'Você responde apenas JSON válido.' },
        { role: 'user', content: prompt },
      ],
      max_tokens: 400,
    } as never)) as RespostaExtracao;

    // Modelos antigos devolvem `response` como string; os de chat completions
    // devolvem `choices[0].message.content`; o llama-3.3 devolve `response` como
    // objeto já parseado. Ler só a string quebrava a extração sem erro visível.
    const direto = resposta?.response;
    const texto =
      typeof direto === 'string'
        ? direto
        : Array.isArray(resposta?.choices)
          ? (resposta.choices[0]?.message?.content ?? '')
          : '';

    const json =
      texto.match(/\{[\s\S]*\}/)?.[0] ?? (typeof direto === 'object' ? JSON.stringify(direto) : null);
    if (!json) return null;
    return JSON.parse(json) as DadosExtraidos;
  } catch {
    return null;
  }
}

/**
 * A mesma leitura, por HTTP, para modelos fora do binding da Cloudflare. Só é
 * usada quando o nome do modelo não começa com "@cf/".
 */
async function lerComModeloHTTP(
  modelo: string,
  prompt: string,
  credenciais: CredenciaisExtracao,
): Promise<DadosExtraidos | null> {
  if (!credenciais.chave) return null;
  try {
    const resposta = await fetch(credenciais.url ?? URL_CHAT_PADRAO, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${credenciais.chave}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: modelo,
        messages: [
          { role: 'system', content: 'Você responde apenas JSON válido.' },
          { role: 'user', content: prompt },
        ],
        max_tokens: 600,
        temperature: 0,
      }),
      // O savant medido em 11/12 levou até 28 s; o teto de 25 s abortava a cauda.
      signal: AbortSignal.timeout(32000),
    });
    if (!resposta.ok) return null;

    const corpo = (await resposta.json()) as RespostaExtracao;
    const texto = corpo?.choices?.[0]?.message?.content ?? '';
    const json = texto.match(/\{[\s\S]*\}/)?.[0];
    if (!json) return null;
    return JSON.parse(json) as DadosExtraidos;
  } catch {
    return null;
  }
}

/**
 * Escolhe o caminho pelo nome do modelo: prefixo "@cf/" é binding da Cloudflare;
 * o resto é catálogo externo, por HTTP.
 */
async function lerExtracao(
  ia: Ai | undefined,
  modelo: string,
  prompt: string,
  credenciais: CredenciaisExtracao,
): Promise<DadosExtraidos | null> {
  if (!modelo.startsWith('@cf/')) return lerComModeloHTTP(modelo, prompt, credenciais);
  return ia ? lerComModelo(ia, modelo, prompt) : null;
}

/**
 * Refina a leitura quando a heurística não encontrou município ou casos. Se o
 * principal falhar, tenta a reserva no binding. Qualquer falha das duas mantém o
 * resultado heurístico.
 */
export async function refinarComIA(
  item: ItemFeed,
  base: Extracao,
  ia: Ai | undefined,
  modelo: string,
  credenciais: CredenciaisExtracao = {},
): Promise<Extracao> {
  if (!ia && !credenciais.chave) return base;
  if (base.municipioCodigo && base.casos > 0 && base.casosSuspeitos === 0) return base;

  const prompt = [
    'Você extrai dados de notícias sobre mpox no estado do Rio de Janeiro.',
    'Responda SOMENTE um objeto JSON, sem explicação, com as chaves:',
    'municipio (nome exato de um município do RJ ou null),',
    'casos (total acumulado de casos confirmados noticiados; 0 se a matéria não der total),',
    'casos_novos (casos novos anunciados, inclusive por extenso como "dois"; 0 se não houver),',
    'casos_suspeitos (total de suspeitos citado; 0 se não houver),',
    'natureza ("confirmado" se os números são de confirmados, "suspeito" se são de suspeitos; o padrão é "confirmado" quando a matéria não qualifica),',
    'escopo ("municipal" ou "estadual" quando a notícia tratar o estado todo).',
    '',
    'Regras que você deve seguir:',
    '- O município é o do caso, não o que a matéria cita como sem registros ou como comparação.',
    '- "Rio de Janeiro" sozinho é ambíguo: use null e escopo "estadual" quando o texto falar do estado.',
    '- Se a matéria soma vários municípios num único total, use municipio null.',
    '- Doses de vacina não contam como casos.',
    '',
    `TÍTULO: ${item.titulo}`,
    `RESUMO: ${item.descricao.slice(0, 900)}`,
  ].join('\n');

  let dados = await lerExtracao(ia, modelo, prompt, credenciais);
  if (!dados && modelo !== MODELO_EXTRACAO_RESERVA) {
    // A reserva vai pelo mesmo roteador: funciona seja ela binding (@cf/) ou HTTP.
    dados = await lerExtracao(ia, MODELO_EXTRACAO_RESERVA, prompt, credenciais);
  }
  if (!dados) return base;

  const nome = typeof dados.municipio === 'string' ? acharMunicipio(dados.municipio) : null;
  const casos = Number(dados.casos);
  const novos = Number(dados.casos_novos);
  const suspeitos = Number(dados.casos_suspeitos);
  const municipio = nome?.municipio ?? null;
  const dentro = (n: number, reserva: number) =>
    Number.isInteger(n) && n >= 0 && n < 200000 ? n : reserva;
  let natureza: Natureza = base.natureza;
  if (dados.natureza === 'suspeito' || dados.natureza === 'confirmado') natureza = dados.natureza;

  return {
    municipioCodigo: municipio?.c ?? base.municipioCodigo,
    municipioNome: municipio?.n ?? base.municipioNome,
    escopo: dados.escopo === 'estadual' ? 'estadual' : municipio ? 'municipal' : base.escopo,
    casos: dentro(casos, base.casos),
    casosNovos: dentro(novos, base.casosNovos),
    casosSuspeitos: dentro(suspeitos, base.casosSuspeitos),
    tipo: base.tipo,
    // Quando o modelo lê, a natureza vem dele: só ele viu a matéria inteira e pode
    // dizer se o número citado é de confirmados ou de suspeitos. A heurística decide
    // sozinha apenas quando o modelo não é chamado.
    natureza,
    metodo: 'ia',
  };
}

export interface OcorrenciaNova {
  id: string;
  tituloChave: string;
  municipioCodigo: string | null;
  municipioNome: string | null;
  escopo: 'municipal' | 'estadual';
  tipo: 'noticia' | 'boletim';
  natureza: Natureza;
  casos: number;
  casosNovos: number;
  casosSuspeitos: number;
  titulo: string;
  fonte: string;
  url: string;
  trecho: string | null;
  publicadoEm: string | null;
  coletadoEm: string;
  metodo: 'heuristica' | 'ia';
}

export function montarOcorrencia(
  item: ItemFeed,
  extracao: Extracao,
  coletadoEm: string,
): OcorrenciaNova {
  return {
    id: idDe(item.link),
    tituloChave: chaveTitulo(item.titulo),
    municipioCodigo: extracao.municipioCodigo,
    municipioNome: extracao.municipioNome,
    escopo: extracao.escopo,
    tipo: extracao.tipo,
    natureza: extracao.natureza,
    casos: extracao.casos,
    casosNovos: extracao.casosNovos,
    casosSuspeitos: extracao.casosSuspeitos,
    titulo: item.titulo,
    fonte: item.fonte,
    url: item.link,
    trecho: item.descricao ? item.descricao.slice(0, 500) : null,
    publicadoEm: item.publicadoEm,
    coletadoEm,
    metodo: extracao.metodo,
  };
}
