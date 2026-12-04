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
  | { tipo: 'invalido'; slug: string };

/** Slug ASCII em minúsculas para URL permanente de cada município fluminense. */
export function slugDeNome(nome: string): string {
  return nome
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export const MUNICIPIOS_RJ: readonly MunicipioRota[] = [...POPULACAO]
  .map((m) => ({
    codigo: m.c,
    nome: m.n,
    slug: slugDeNome(m.n),
    populacao: m.pop,
  }))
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
  if (!municipio) {
    return { tipo: 'invalido', slug: segmento };
  }

  return { tipo: 'municipio', municipio };
}
