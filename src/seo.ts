import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { useIdioma } from './idioma';

/**
 * Metadados por rota. O site é uma SPA servida pelo mesmo index.html em todos os
 * caminhos: com um canonical fixo no HTML, todo buscador entenderia /prevencao e
 * /metodologia como duplicatas da raiz e as descartaria do índice. Por isso o
 * canonical, o título e a descrição são ajustados a cada troca de rota, e o
 * index.html não declara canonical nenhum.
 *
 * O que isto não resolve: robô que não executa JavaScript continua recebendo o
 * HTML da raiz. Para esse caso existe /llms.txt e /llms-full.txt, e o bloco de
 * noscript do index.html.
 */

const SITE = 'https://mpox.aeglelabs.dev';
const AEGLE =
  'Iniciativa da Aegle Labs, dedicada a estudar e desenvolver aplicações de inteligência artificial e aprendizado de máquina para a transformação tecnológica no Brasil.';

interface Meta {
  titulo: string;
  descricao: string;
}

const POR_ROTA: Record<string, Meta> = {
  '/': {
    titulo: 'Mpox no Rio de Janeiro — painel de monitoramento',
    descricao: `Painel da mpox nos 92 municípios do Rio de Janeiro, com dados oficiais do e-SUS Sinan e notícias monitoradas. ${AEGLE}`,
  },
  '/noticias': {
    titulo: 'Notícias e boletins sobre mpox no Rio de Janeiro',
    descricao:
      'Monitoramento de 24 fontes de notícia e boletim sobre a mpox no estado do Rio de Janeiro, com busca, filtro por município e veredito de auditoria para cada número citado.',
  },
  '/prevencao': {
    titulo: 'Como se proteger da mpox — prevenção e proteção',
    descricao:
      'Orientações de prevenção e proteção contra a mpox, exclusivamente a partir do Ministério da Saúde, de notas técnicas federais e da Fiocruz, com a fonte declarada em cada bloco.',
  },
  '/metodologia': {
    titulo: 'Metodologia do painel de mpox — coleta, cálculo e auditoria',
    descricao:
      'Como o painel de mpox do Rio de Janeiro é feito: coleta dos microdados do e-SUS Sinan, processamento, fórmulas dos seis indicadores, controle de qualidade, modelos de IA e limitações.',
  },
  '/termos': {
    titulo: 'Termos de uso do Painel Mpox RJ',
    descricao:
      'Regras de uso do painel de mpox do Rio de Janeiro: de onde vem o número, o que o painel não é, o que pode ser feito com o dado, como apontar erro e como falar com o responsável.',
  },
  '/privacidade': {
    titulo: 'Política de privacidade do Painel Mpox RJ',
    descricao:
      'O que o painel de mpox registra de quem visita, com que finalidade, por quanto tempo e como exercer seus direitos sob a LGPD.',
  },
};

const POR_ROTA_EN: Record<string, Meta> = {
  '/': {
    titulo: 'Mpox in Rio de Janeiro — monitoring dashboard',
    descricao: 'Track mpox across all 92 municipalities in Rio de Janeiro state using official e-SUS Sinan data and monitored news sources.',
  },
  '/noticias': {
    titulo: 'Mpox news and bulletins in Rio de Janeiro',
    descricao: 'Browse monitored mpox news and bulletins, filter by municipality, and see how reported figures were checked. Items stay in their source language.',
  },
  '/prevencao': {
    titulo: 'How to protect yourself from mpox — prevention and protection',
    descricao: 'Mpox prevention guidance based on sources from the Brazilian Ministry of Health and Fiocruz.',
  },
  '/metodologia': {
    titulo: 'Mpox dashboard methodology — data collection, calculations and auditing',
    descricao: 'How Rio de Janeiro’s mpox dashboard collects and processes e-SUS Sinan data, calculates indicators, and checks data quality.',
  },
  '/termos': {
    titulo: 'Mpox RJ Dashboard — terms of use',
    descricao:
      'Rules for using Rio de Janeiro’s mpox dashboard: where each figure comes from, what the dashboard is not, what may be done with the data, and how to report an error.',
  },
  '/privacidade': {
    titulo: 'Mpox RJ Dashboard — privacy policy',
    descricao:
      'What Rio de Janeiro’s mpox dashboard records about visitors, for which purpose, for how long, and how to exercise your rights under the LGPD.',
  },
};

function definirMeta(seletor: string, atributo: 'name' | 'property', chave: string, valor: string) {
  let el = document.head.querySelector<HTMLMetaElement>(seletor);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(atributo, chave);
    document.head.appendChild(el);
  }
  el.setAttribute('content', valor);
}

export function useMetaRota() {
  const { pathname } = useLocation();
  // A barra final é opcional na URL, e /termos/ precisa cair na mesma entrada
  // de /termos: sem normalizar, o título e o canonical viravam os da raiz.
  const caminho = pathname.length > 1 ? pathname.replace(/\/+$/, '') : '/';
  const { idioma } = useIdioma();

  useEffect(() => {
    const rotas = idioma === 'en' ? POR_ROTA_EN : POR_ROTA;
    const meta = rotas[caminho] ?? rotas['/'];
    const url = `${SITE}${caminho}`;

    document.title = `${meta.titulo} | Aegle Labs`;

    definirMeta('meta[name="description"]', 'name', 'description', meta.descricao);
    definirMeta('meta[property="og:title"]', 'property', 'og:title', meta.titulo);
    definirMeta('meta[property="og:description"]', 'property', 'og:description', meta.descricao);
    definirMeta('meta[property="og:url"]', 'property', 'og:url', url);
    definirMeta('meta[property="og:locale"]', 'property', 'og:locale', idioma === 'en' ? 'en_GB' : 'pt_BR');
    definirMeta('meta[name="twitter:title"]', 'name', 'twitter:title', meta.titulo);
    definirMeta('meta[name="twitter:description"]', 'name', 'twitter:description', meta.descricao);

    let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.rel = 'canonical';
      document.head.appendChild(canonical);
    }
    canonical.href = url;
  }, [pathname, idioma]);
}
