import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { useIdioma, type Idioma } from './idioma';
import { resolverRotaMunicipio } from './municipios';
import { metaDoMunicipio, POR_ROTA, POR_ROTA_EN, SITE } from './rotas-seo';
import { situacaoSesRj } from './ses';
import type { Painel } from './types';

function definirMeta(seletor: string, atributo: 'name' | 'property', chave: string, valor: string) {
  let el = document.head.querySelector<HTMLMetaElement>(seletor);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(atributo, chave);
    document.head.appendChild(el);
  }
  el.setAttribute('content', valor);
}

function definirCanonical(href: string | null) {
  let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!href) {
    canonical?.remove();
    return;
  }
  if (!canonical) {
    canonical = document.createElement('link');
    canonical.rel = 'canonical';
    document.head.appendChild(canonical);
  }
  canonical.href = href;
}

const ROBOTS_INDEX = 'index, follow, max-image-preview:large, max-snippet:-1';

function resolverMetas(
  caminho: string,
  idioma: Idioma,
  painel: Painel | null,
): { titulo: string; descricao: string; url: string; robots: string; canonical: string | null } {
  const rotaMunicipio = resolverRotaMunicipio(caminho);

  if (rotaMunicipio.tipo === 'redirecionar') {
    return {
      titulo: idioma === 'en' ? 'Redirecting' : 'Redirecionando',
      descricao:
        idioma === 'en'
          ? 'This municipality address moved to its current page.'
          : 'Este endereço de município mudou para a página atual.',
      url: `${SITE}${rotaMunicipio.destino}`,
      robots: 'noindex, follow',
      canonical: null,
    };
  }

  if (rotaMunicipio.tipo === 'invalido') {
    return {
      titulo: idioma === 'en' ? 'Municipality not found' : 'Município não encontrado',
      descricao:
        idioma === 'en'
          ? 'The requested path does not match any of the 92 municipalities in Rio de Janeiro state.'
          : 'O endereço pedido não corresponde a nenhum dos 92 municípios do estado do Rio de Janeiro.',
      url: `${SITE}${caminho}`,
      robots: 'noindex, follow',
      canonical: null,
    };
  }

  if (rotaMunicipio.tipo === 'municipio') {
    const { municipio } = rotaMunicipio;
    const ses = painel ? situacaoSesRj(painel.sesRj, painel.ano)?.publicacao ?? null : null;
    const casos =
      painel && painel.municipioFoco === municipio.codigo
        ? (ses?.municipios.find((m) => m.codigo === municipio.codigo)?.confirmados ??
          painel.oficial?.porMunicipio.find((m) => m.codigo === municipio.codigo)?.confirmados ??
          null)
        : null;
    const meta = metaDoMunicipio(municipio, idioma, casos, painel?.ano ?? null);
    const url = `${SITE}/municipio/${municipio.slug}`;
    return { ...meta, url, robots: ROBOTS_INDEX, canonical: url };
  }

  const rotas = idioma === 'en' ? POR_ROTA_EN : POR_ROTA;
  if (!rotas[caminho]) {
    return {
      titulo: idioma === 'en' ? 'Page not found' : 'Página não encontrada',
      descricao:
        idioma === 'en'
          ? 'The requested address does not match any page of the dashboard.'
          : 'O endereço pedido não corresponde a nenhuma página do painel.',
      url: `${SITE}${caminho}`,
      robots: 'noindex, nofollow',
      canonical: null,
    };
  }
  const meta = rotas[caminho];
  const url = `${SITE}${caminho}`;
  return { ...meta, url, robots: ROBOTS_INDEX, canonical: url };
}

/**
 * Metadados por rota. As rotas conhecidas saem com HTML próprio no build, e
 * esta atualização mantém título, descrição, canonical e robôs alinhados após
 * navegação no cliente e após carregar as contagens ao vivo do município.
 */
export function useMetaRota(painel: Painel | null = null) {
  const { pathname } = useLocation();
  const caminho = pathname.length > 1 ? pathname.replace(/\/+$/, '') : '/';
  const { idioma } = useIdioma();

  useEffect(() => {
    const metas = resolverMetas(caminho, idioma, painel);

    document.title = `${metas.titulo} | Aegle Labs`;
    definirMeta('meta[name="robots"]', 'name', 'robots', metas.robots);
    definirMeta('meta[name="description"]', 'name', 'description', metas.descricao);
    definirMeta('meta[property="og:title"]', 'property', 'og:title', metas.titulo);
    definirMeta('meta[property="og:description"]', 'property', 'og:description', metas.descricao);
    definirMeta('meta[property="og:url"]', 'property', 'og:url', metas.url);
    definirMeta('meta[property="og:locale"]', 'property', 'og:locale', idioma === 'en' ? 'en_GB' : 'pt_BR');
    definirMeta('meta[name="twitter:title"]', 'name', 'twitter:title', metas.titulo);
    definirMeta('meta[name="twitter:description"]', 'name', 'twitter:description', metas.descricao);
    definirCanonical(metas.canonical);
  }, [caminho, idioma, painel]);
}
