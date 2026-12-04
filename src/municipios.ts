import { POPULACAO } from '../worker/populacao';

export interface MunicipioRota {
  codigo: string;
  nome: string;
  slug: string;
  populacao: number;
}

export type RotaMunicipio =
  | { tipo: 'estado' }
  | { tipo: 'municipio'; municipio: MunicipioRota }
  | { tipo: 'redirecionar'; destino: string }
  | { tipo: 'invalido'; slug: string };

/** Slug ASCII em minúsculas a partir de um nome. Só serve para gerar e normalizar; o slug publicado vem de SLUG_POR_CODIGO. */
export function slugDeNome(nome: string): string {
  return nome
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Slug publicado de cada município, fixado por código IBGE. A URL é indexada pelos
 * buscadores, então ela não pode mudar sozinha se o nome oficial mudar: quem renomear
 * um município troca o slug aqui e registra o antigo em REDIRECIONAMENTOS_SLUG.
 */
export const SLUG_POR_CODIGO: Readonly<Record<string, string>> = {
  '3300100': 'angra-dos-reis',
  '3300159': 'aperibe',
  '3300209': 'araruama',
  '3300225': 'areal',
  '3300233': 'armacao-dos-buzios',
  '3300258': 'arraial-do-cabo',
  '3300308': 'barra-do-pirai',
  '3300407': 'barra-mansa',
  '3300456': 'belford-roxo',
  '3300506': 'bom-jardim',
  '3300605': 'bom-jesus-do-itabapoana',
  '3300704': 'cabo-frio',
  '3300803': 'cachoeiras-de-macacu',
  '3300902': 'cambuci',
  '3300936': 'carapebus',
  '3300951': 'comendador-levy-gasparian',
  '3301009': 'campos-dos-goytacazes',
  '3301108': 'cantagalo',
  '3301157': 'cardoso-moreira',
  '3301207': 'carmo',
  '3301306': 'casimiro-de-abreu',
  '3301405': 'conceicao-de-macabu',
  '3301504': 'cordeiro',
  '3301603': 'duas-barras',
  '3301702': 'duque-de-caxias',
  '3301801': 'engenheiro-paulo-de-frontin',
  '3301850': 'guapimirim',
  '3301876': 'iguaba-grande',
  '3301900': 'itaborai',
  '3302007': 'itaguai',
  '3302056': 'italva',
  '3302106': 'itaocara',
  '3302205': 'itaperuna',
  '3302254': 'itatiaia',
  '3302270': 'japeri',
  '3302304': 'laje-do-muriae',
  '3302403': 'macae',
  '3302452': 'macuco',
  '3302502': 'mage',
  '3302601': 'mangaratiba',
  '3302700': 'marica',
  '3302809': 'mendes',
  '3302858': 'mesquita',
  '3302908': 'miguel-pereira',
  '3303005': 'miracema',
  '3303104': 'natividade',
  '3303203': 'nilopolis',
  '3303302': 'niteroi',
  '3303401': 'nova-friburgo',
  '3303500': 'nova-iguacu',
  '3303609': 'paracambi',
  '3303708': 'paraiba-do-sul',
  '3303807': 'paraty',
  '3303856': 'paty-do-alferes',
  '3303906': 'petropolis',
  '3303955': 'pinheiral',
  '3304003': 'pirai',
  '3304102': 'porciuncula',
  '3304110': 'porto-real',
  '3304128': 'quatis',
  '3304144': 'queimados',
  '3304151': 'quissama',
  '3304201': 'resende',
  '3304300': 'rio-bonito',
  '3304409': 'rio-claro',
  '3304508': 'rio-das-flores',
  '3304524': 'rio-das-ostras',
  '3304557': 'rio-de-janeiro',
  '3304607': 'santa-maria-madalena',
  '3304706': 'santo-antonio-de-padua',
  '3304755': 'sao-francisco-de-itabapoana',
  '3304805': 'sao-fidelis',
  '3304904': 'sao-goncalo',
  '3305000': 'sao-joao-da-barra',
  '3305109': 'sao-joao-de-meriti',
  '3305133': 'sao-jose-de-uba',
  '3305158': 'sao-jose-do-vale-do-rio-preto',
  '3305208': 'sao-pedro-da-aldeia',
  '3305307': 'sao-sebastiao-do-alto',
  '3305406': 'sapucaia',
  '3305505': 'saquarema',
  '3305554': 'seropedica',
  '3305604': 'silva-jardim',
  '3305703': 'sumidouro',
  '3305752': 'tangua',
  '3305802': 'teresopolis',
  '3305901': 'trajano-de-moraes',
  '3306008': 'tres-rios',
  '3306107': 'valenca',
  '3306156': 'varre-sai',
  '3306206': 'vassouras',
  '3306305': 'volta-redonda',
};

/**
 * Slugs que já foram publicados e hoje apontam para outro (`slugAntigo: slugNovo`).
 * Vira `public/_redirects` com 301 no build e redireciona também na navegação do cliente.
 */
export const REDIRECIONAMENTOS_SLUG: Readonly<Record<string, string>> = {};

export const MUNICIPIOS_RJ: readonly MunicipioRota[] = [...POPULACAO]
  .map((m) => {
    const slug = SLUG_POR_CODIGO[m.c];
    if (!slug) throw new Error(`SLUG_POR_CODIGO não tem o município ${m.c} (${m.n}).`);
    return { codigo: m.c, nome: m.n, slug, populacao: m.pop };
  })
  .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));

export const MUNICIPIO_POR_SLUG: ReadonlyMap<string, MunicipioRota> = new Map(
  MUNICIPIOS_RJ.map((m) => [m.slug, m]),
);

export const MUNICIPIO_POR_CODIGO: ReadonlyMap<string, MunicipioRota> = new Map(
  MUNICIPIOS_RJ.map((m) => [m.codigo, m]),
);

/** Caminho canônico da página municipal a partir do código IBGE de 7 dígitos. */
export function caminhoMunicipio(codigo: string): string | null {
  const municipio = MUNICIPIO_POR_CODIGO.get(codigo);
  return municipio ? `/municipio/${municipio.slug}` : null;
}

/** Slug atual para um slug publicado, antigo ou só diferente em acento e caixa; null se não existe. */
function slugAtual(segmento: string): string | null {
  if (MUNICIPIO_POR_SLUG.has(segmento)) return segmento;
  const antigo = REDIRECIONAMENTOS_SLUG[segmento];
  if (antigo && MUNICIPIO_POR_SLUG.has(antigo)) return antigo;
  const normalizado = slugDeNome(segmento);
  if (normalizado === segmento) return null;
  if (MUNICIPIO_POR_SLUG.has(normalizado)) return normalizado;
  const viaNormalizado = REDIRECIONAMENTOS_SLUG[normalizado];
  return viaNormalizado && MUNICIPIO_POR_SLUG.has(viaNormalizado) ? viaNormalizado : null;
}

/**
 * Resolve o recorte territorial a partir do caminho da URL. Mantém o código
 * inválido isolado do estado para nunca exibir totais estaduais numa rota falsa.
 */
export function resolverRotaMunicipio(pathname: string): RotaMunicipio {
  const caminho = pathname.length > 1 ? pathname.replace(/\/+$/, '') : '/';
  if (!caminho.startsWith('/municipio/')) return { tipo: 'estado' };

  const bruto = caminho.slice('/municipio/'.length);
  let segmento = bruto;
  try {
    segmento = decodeURIComponent(bruto);
  } catch {
    return { tipo: 'invalido', slug: bruto };
  }

  if (!segmento || segmento.includes('/')) {
    return { tipo: 'invalido', slug: segmento };
  }

  const municipio = MUNICIPIO_POR_SLUG.get(segmento);
  if (municipio) return { tipo: 'municipio', municipio };

  const atual = slugAtual(segmento);
  if (atual) return { tipo: 'redirecionar', destino: `/municipio/${atual}` };

  return { tipo: 'invalido', slug: segmento };
}

/**
 * Conteúdo do `_redirects` do Workers Assets: `/municipio` e `/municipio/` voltam ao painel
 * do estado, e cada slug antigo vai para o atual com 301, em ordem alfabética para a saída
 * ser a mesma a cada build.
 */
export function montarRedirectsMunicipios(
  mapa: Readonly<Record<string, string>> = REDIRECIONAMENTOS_SLUG,
): string {
  const linhas = [
    '# Gerado por scripts/gerar-paginas-estaticas.ts a partir de REDIRECIONAMENTOS_SLUG.',
    '/municipio / 301',
    '/municipio/ / 301',
    ...Object.keys(mapa)
      .sort()
      .map((antigo) => `/municipio/${antigo} /municipio/${mapa[antigo]} 301`),
  ];
  return `${linhas.join('\n')}\n`;
}
