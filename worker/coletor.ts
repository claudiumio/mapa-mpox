import { MUNICIPIOS_PRIORITARIOS, acharMunicipio, normalizar } from './municipios';

const GOOGLE_NEWS = 'https://news.google.com/rss/search';
const BING_NEWS = 'https://www.bing.com/news/search';
const TERMOS = ['mpox', 'varíola dos macacos', 'monkeypox', 'varíola símia'];

export interface Fonte {
  id: string;
  nome: string;
  tipo: 'google_news' | 'bing_news' | 'rss';
  url: string;
}

function buscaGoogle(termo: string, contexto: string): string {
  const q = encodeURIComponent(`${termo} ${contexto} when:90d`);
  return `${GOOGLE_NEWS}?q=${q}&hl=pt-BR&gl=BR&ceid=BR:pt-419`;
}

/**
 * Agregador alternativo. O Google News passou a responder 503 para os IPs de saída do
 * Cloudflare, então o Bing carrega a mesma função e responde de outro provedor.
 */
function buscaBing(termo: string, contexto: string): string {
  const q = encodeURIComponent(`${termo} ${contexto}`);
  return `${BING_NEWS}?q=${q}&format=RSS&setmkt=pt-BR`;
}

/**
 * Fontes monitoradas a cada execução. O Google News agrega veículos de todo o país e é a via mais
 * confiável para captar matérias locais; os feeds diretos cobrem o que escapa do agregador.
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
      id: 'google-estado',
      nome: 'Google News — mpox no Rio de Janeiro',
      tipo: 'google_news',
      url: buscaGoogle('mpox', '"Rio de Janeiro"'),
    },
    {
      id: 'google-varia',
      nome: 'Google News — varíola dos macacos no RJ',
      tipo: 'google_news',
      url: buscaGoogle('"varíola dos macacos"', '"Rio de Janeiro"'),
    },
    {
      id: 'google-brasil',
      nome: 'Google News — mpox no Brasil',
      tipo: 'google_news',
      url: buscaGoogle('mpox', 'Brasil casos'),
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
      id: 'google-ses-rj',
      nome: 'Google News — mpox na SES-RJ (site oficial)',
      tipo: 'google_news',
      url: buscaGoogle('mpox', 'site:saude.rj.gov.br'),
    },
    {
      id: 'google-ms',
      nome: 'Google News — mpox no Ministério da Saúde (site oficial)',
      tipo: 'google_news',
      url: buscaGoogle('mpox', 'site:gov.br/saude'),
    },
    {
      id: 'google-rio',
      nome: 'Google News — mpox na Prefeitura do Rio (site oficial)',
      tipo: 'google_news',
      url: buscaGoogle('mpox', 'site:rio.gov.br'),
    },
    {
      id: 'google-fiocruz',
      nome: 'Google News — mpox na Fiocruz (site oficial)',
      tipo: 'google_news',
      url: buscaGoogle('mpox', 'site:fiocruz.br'),
    },
  ];

  for (const m of MUNICIPIOS_PRIORITARIOS.slice(0, 12)) {
    fontes.push({
      id: `google-${m.c}`,
      nome: `Google News — mpox em ${m.n}`,
      tipo: 'google_news',
      url: buscaGoogle('mpox', `"${m.n}"`),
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

function limparHtml(texto: string): string {
  return texto
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function extrairTag(bloco: string, tag: string): string {
  const m = bloco.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i'));
  return m ? limparHtml(m[1]) : '';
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
      link = href ? limparHtml(href[1]) : '';
    }
    if (!titulo || !link) continue;

    const descricao =
      extrairTag(bloco, 'description') ||
      extrairTag(bloco, 'summary') ||
      extrairTag(bloco, 'content');
    const dataBruta =
      extrairTag(bloco, 'pubDate') || extrairTag(bloco, 'published') || extrairTag(bloco, 'updated');
    const veiculo = extrairTag(bloco, 'source') || fontePadrao;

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
 * Extrai a contagem de casos do texto. Só aceita números colados em "caso(s)" com contexto de
 * contagem — a versão anterior capturava idade ("homem de 28 anos") e ano ("2026 casos").
 */
export function extrairCasos(texto: string): number {
  const t = texto.replace(/\s+/g, ' ');
  const padroes = [
    /(\d{1,6})\s*(?:novos\s+)?casos?\s+(?:confirmados?|notificados?|registrados?)/gi,
    /(?:registra|registrou|totaliza|totalizou|soma|somam|chega a|chegaram a|acumula|confirma|confirmou)\s+(\d{1,6})\s*(?:novos\s+)?casos?/gi,
    /(\d{1,6})\s*(?:novos\s+)?casos?\b(?!\s*(?:suspeitos?|descartados?|possiveis?|em investigacao))/gi,
  ];

  if (/\bconfirma(m|do|da)?\s+(?:um\s+)?(?:novo\s+)?caso\b/i.test(t)) {
    return 1;
  }

  for (const padrao of padroes) {
    for (const m of t.matchAll(padrao)) {
      const n = Number(m[1]);
      const inicio = m.index ?? 0;
      const depois = t.slice(inicio + m[0].length, inicio + m[0].length + 14).toLowerCase();
      const antes = t.slice(Math.max(0, inicio - 24), inicio).toLowerCase();

      if (!Number.isFinite(n) || n < 1 || n > 50000) continue;
      if (n >= 1900 && n <= 2100) continue;
      if (/^\s*(anos?|meses|dias|%|mil|mortes?|obitos?)/.test(depois)) continue;
      if (/de\s+\d+\s*$/.test(antes) && /^\s*anos?/.test(depois)) continue;
      return n;
    }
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
    tipo: classificarTipo(texto),
    natureza: classificarNatureza(texto),
    metodo: 'heuristica',
  };
}

/**
 * Modelo que lê a notícia. Escolhido por medição contra 15 notícias com gabarito
 * declarado: 14 de 15 em município e 15 de 15 em casos, em 0,9 s por chamada —
 * melhor combinação de acerto e latência do catálogo. O llama-3.3 (antigo) fazia
 * 15 e 14, mas o erro dele inventa um caso a mais; aqui o erro é só um município
 * com zero casos, inofensivo para as cores do mapa.
 * No catálogo da Cheaper Inference, o ampersand-v0.1 acertou 23 de 24 campos no
 * mesmo gabarito (12 notícias, município e casos): 12 de 12 em casos e 11 de 12 em
 * município, sem nenhuma falha de chamada, em ~2 s. O único erro é atribuir um
 * município a uma matéria sobre doses de vacina, com casos 0 — o juiz rejeita esse
 * registro logo depois, então não muda o painel.
 *
 * É um modelo gratuito, servido por HTTP. Se ele desaparecer do catálogo, a reserva
 * no binding da Cloudflare assume sem mudar nada aqui.
 */
export const MODELO_EXTRACAO = 'ampersand-v0.1';

/**
 * Reserva: roda no binding da Cloudflare, sem depender do catálogo externo. Acerta
 * 29 de 30 no gabarito antigo, com 15 de 15 em casos, mas leva ~5,6 s. Só entra
 * quando o principal não devolve JSON utilizável.
 */
export const MODELO_EXTRACAO_RESERVA = '@cf/meta/llama-4-scout-17b-16e-instruct';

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
      signal: AbortSignal.timeout(25000),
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
  if (base.municipioCodigo && base.casos > 0) return base;

  const prompt = [
    'Você extrai dados de notícias sobre mpox no estado do Rio de Janeiro.',
    'Responda SOMENTE um objeto JSON, sem explicação, com as chaves:',
    'municipio (nome exato de um município do RJ ou null), casos (inteiro de casos confirmados noticiados, 0 se não houver),',
    'escopo ("municipal" ou "estadual" quando a notícia tratar o estado todo).',
    '',
    'Regras que você deve seguir:',
    '- O município é o do caso, não o que a matéria cita como sem registros ou como comparação.',
    '- "Rio de Janeiro" sozinho é ambíguo: use null e escopo "estadual" quando o texto falar do estado.',
    '- Se a matéria soma vários municípios num único total, use municipio null.',
    '- casos é o total acumulado de casos confirmados; doses de vacina e casos suspeitos não contam.',
    '- Se não houver número de casos, use 0.',
    '',
    `TÍTULO: ${item.titulo}`,
    `RESUMO: ${item.descricao.slice(0, 900)}`,
  ].join('\n');

  let dados = await lerExtracao(ia, modelo, prompt, credenciais);
  if (!dados && ia && modelo !== MODELO_EXTRACAO_RESERVA) {
    dados = await lerComModelo(ia, MODELO_EXTRACAO_RESERVA, prompt);
  }
  if (!dados) return base;

  const nome = typeof dados.municipio === 'string' ? acharMunicipio(dados.municipio) : null;
  const casos = Number(dados.casos);
  const municipio = nome?.municipio ?? null;

  return {
    municipioCodigo: municipio?.c ?? base.municipioCodigo,
    municipioNome: municipio?.n ?? base.municipioNome,
    escopo: dados.escopo === 'estadual' ? 'estadual' : municipio ? 'municipal' : base.escopo,
    casos: Number.isInteger(casos) && casos >= 0 && casos < 200000 ? casos : base.casos,
    tipo: base.tipo,
    // O modelo lê município e total; a natureza (confirmado ou suspeito) continua
    // sendo decidida pelas palavras da matéria, para a regra não depender do modelo.
    natureza: base.natureza,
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
    titulo: item.titulo,
    fonte: item.fonte,
    url: item.link,
    trecho: item.descricao ? item.descricao.slice(0, 500) : null,
    publicadoEm: item.publicadoEm,
    coletadoEm,
    metodo: extracao.metodo,
  };
}
