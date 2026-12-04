import type { Idioma } from './idioma';
import type { MunicipioRota } from './municipios';

export const SITE = 'https://mpox.aeglelabs.dev';

const AEGLE =
  'Iniciativa da Aegle Labs, dedicada a estudar e desenvolver aplicações de inteligência artificial e aprendizado de máquina para a transformação tecnológica no Brasil.';

export interface MetaRota {
  titulo: string;
  descricao: string;
}

export const POR_ROTA: Record<string, MetaRota> = {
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

export const POR_ROTA_EN: Record<string, MetaRota> = {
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

export function metaDoMunicipio(
  municipio: MunicipioRota,
  idioma: Idioma,
  casos: number | null,
  ano: number | null,
): MetaRota {
  if (idioma === 'en') {
    const sufixoAno = ano ? ` (${ano})` : '';
    const titulo =
      casos !== null
        ? `Mpox in ${municipio.nome}, RJ: ${casos.toLocaleString('en-US')} confirmed ${casos === 1 ? 'case' : 'cases'}${sufixoAno}`
        : `Mpox in ${municipio.nome}, RJ — cases and indicators`;
    const descricao =
      `Mpox surveillance in ${municipio.nome} (Rio de Janeiro state, IBGE ${municipio.codigo}), with SES-RJ municipal counts, e-SUS Sinan indicators, weekly series and monitored news.`;
    return { titulo, descricao };
  }

  const sufixoAno = ano ? ` (${ano})` : '';
  const titulo =
    casos !== null
      ? `Mpox em ${municipio.nome}, RJ: ${casos.toLocaleString('pt-BR')} ${casos === 1 ? 'caso confirmado' : 'casos confirmados'}${sufixoAno}`
      : `Mpox em ${municipio.nome}, RJ — casos e indicadores`;
  const descricao =
    `Monitoramento da mpox em ${municipio.nome} (RJ, código IBGE ${municipio.codigo}): casos confirmados da SES-RJ, indicadores do e-SUS Sinan, série semanal e notícias auditadas.`;
  return { titulo, descricao };
}
