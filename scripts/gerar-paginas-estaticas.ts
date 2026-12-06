import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MUNICIPIOS_RJ, montarRedirectsMunicipios, type MunicipioRota } from '../src/municipios';
import { metaDoMunicipio, POR_ROTA, SITE } from '../src/rotas-seo';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = resolve(RAIZ, 'dist');
const SITEMAP = resolve(RAIZ, 'public/sitemap.xml');
const REDIRECTS = resolve(RAIZ, 'public/_redirects');

interface RotaEditorial {
  caminho: '/noticias' | '/prevencao' | '/metodologia' | '/termos' | '/privacidade';
  arquivo: string;
  changefreq: 'hourly' | 'monthly' | 'yearly';
  priority: string;
  h1: string;
  resumo: string;
}

const ROTAS_EDITORIAIS: readonly RotaEditorial[] = [
  {
    caminho: '/noticias',
    arquivo: 'noticias.html',
    changefreq: 'hourly',
    priority: '0.8',
    h1: 'Notícias e boletins sobre mpox no Rio de Janeiro',
    resumo:
      'Monitoramento automático de 22 fontes de notícia e boletim sobre a mpox no estado do Rio de Janeiro, com busca, filtro por município e veredito de auditoria separado das bases oficiais.',
  },
  {
    caminho: '/prevencao',
    arquivo: 'prevencao.html',
    changefreq: 'monthly',
    priority: '0.7',
    h1: 'Como se proteger da mpox',
    resumo:
      'Orientações sobre transmissão, proteção no dia a dia, cuidados em casa, sintomas, vacinação, grupos de maior risco, tratamento e atendimento de referência no Rio de Janeiro, exclusivamente a partir do Ministério da Saúde e da Fiocruz.',
  },
  {
    caminho: '/metodologia',
    arquivo: 'metodologia.html',
    changefreq: 'monthly',
    priority: '0.7',
    h1: 'Metodologia do painel de mpox no RJ',
    resumo:
      'Documentação da coleta da SES-RJ e do e-SUS Sinan, fórmulas dos seis indicadores de vigilância epidemiológica, auditoria automática das notícias e limitações declaradas.',
  },
  {
    caminho: '/termos',
    arquivo: 'termos.html',
    changefreq: 'yearly',
    priority: '0.3',
    h1: 'Termos de uso do Painel Mpox RJ',
    resumo:
      'Regras de uso do painel de mpox do Rio de Janeiro, origem dos números, limites de responsabilidade, licença de uso dos dados e canal para apontar erros.',
  },
  {
    caminho: '/privacidade',
    arquivo: 'privacidade.html',
    changefreq: 'yearly',
    priority: '0.3',
    h1: 'Política de privacidade do Painel Mpox RJ',
    resumo:
      'Política de privacidade do Painel Mpox RJ: registros técnicos de acesso, ausência de dados pessoais nos microdados exibidos e direitos previstos na LGPD.',
  },
];

const DESTAQUES = ['rio-de-janeiro', 'niteroi', 'sao-goncalo', 'macae', 'nova-iguacu', 'duque-de-caxias'];

function escaparHtml(texto: string): string {
  return texto
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function serializarJsonLd(grafo: unknown[]): string {
  return JSON.stringify({ '@context': 'https://schema.org', '@graph': grafo }).replace(
    /</g,
    '\\u003c',
  );
}

function substituirMeta(html: string, chave: string, atributo: 'name' | 'property', valor: string): string {
  const escaped = escaparHtml(valor);
  const padrao = new RegExp(`<meta\\s+${atributo}="${chave}"[\\s\\S]*?\\/>`);
  const novaTag = `<meta ${atributo}="${chave}" content="${escaped}" />`;
  if (!padrao.test(html)) {
    throw new Error(`Meta ${atributo}="${chave}" não encontrada no HTML base.`);
  }
  return html.replace(padrao, novaTag);
}

function removerMeta(html: string, chave: string, atributo: 'name' | 'property'): string {
  return html.replace(new RegExp(`\\n?[ \\t]*<meta\\s+${atributo}="${chave}"[\\s\\S]*?\\/>`), '');
}

const ROBOTS_INDEXAVEL = 'index, follow, max-image-preview:large, max-snippet:-1';

function aplicarCabecalho(
  htmlBase: string,
  opcoes: {
    tituloCompleto: string;
    tituloOg: string;
    descricao: string;
    /** null = página sem canonical nem og:url, como o 404. */
    canonical: string | null;
    /** Padrão: indexável. O 404 sai com noindex. */
    robots?: string;
    /** null = sem dados estruturados. */
    jsonLd: unknown[] | null;
    noscriptHtml: string;
  },
): string {
  let html = htmlBase;
  html = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${escaparHtml(opcoes.tituloCompleto)}</title>`);
  html = substituirMeta(html, 'description', 'name', opcoes.descricao);
  html = substituirMeta(html, 'og:title', 'property', opcoes.tituloOg);
  html = substituirMeta(html, 'og:description', 'property', opcoes.descricao);
  html = substituirMeta(html, 'twitter:title', 'name', opcoes.tituloOg);
  html = substituirMeta(html, 'twitter:description', 'name', opcoes.descricao);
  html = substituirMeta(html, 'robots', 'name', opcoes.robots ?? ROBOTS_INDEXAVEL);

  const padraoCanonical = /<link\s+rel="canonical"[^>]*>\n?[ \t]*/;
  if (opcoes.canonical === null) {
    html = html.replace(padraoCanonical, '');
    html = removerMeta(html, 'og:url', 'property');
  } else {
    html = substituirMeta(html, 'og:url', 'property', opcoes.canonical);
    const tagCanonical = `<link rel="canonical" href="${escaparHtml(opcoes.canonical)}" />\n    `;
    if (padraoCanonical.test(html)) {
      html = html.replace(padraoCanonical, tagCanonical);
    } else {
      html = html.replace(/<meta name="robots"/, `${tagCanonical}<meta name="robots"`);
    }
  }

  const padraoJsonLd = /\n?[ \t]*<script type="application\/ld\+json">[\s\S]*?<\/script>/;
  if (!padraoJsonLd.test(html)) {
    throw new Error('Bloco JSON-LD não encontrado no HTML base.');
  }
  if (opcoes.jsonLd === null) {
    html = html.replace(padraoJsonLd, '');
  } else {
    const blocoJsonLd = `\n    <script type="application/ld+json">\n      ${serializarJsonLd(opcoes.jsonLd)}\n    </script>`;
    html = html.replace(padraoJsonLd, blocoJsonLd);
  }

  if (!/<noscript>[\s\S]*?<\/noscript>/.test(html)) {
    throw new Error('Bloco <noscript> não encontrado no HTML base.');
  }
  html = html.replace(/<noscript>[\s\S]*?<\/noscript>/, `<noscript>\n      ${opcoes.noscriptHtml}\n    </noscript>`);
  return html;
}

function blocoOrgEWebSite() {
  return [
    {
      '@type': 'Organization',
      '@id': `${SITE}/#aegle-labs`,
      name: 'Aegle Labs',
      url: `${SITE}/`,
      description:
        'Aegle Labs estuda e desenvolve aplicações de inteligência artificial e aprendizado de máquina para a transformação tecnológica no Brasil.',
      sameAs: ['https://instagram.com/claudioorjunior', 'https://x.com/claudioorjunior'],
    },
    {
      '@type': 'WebSite',
      '@id': `${SITE}/#site`,
      name: 'Painel de mpox no Rio de Janeiro',
      alternateName: 'Mpox RJ',
      url: `${SITE}/`,
      inLanguage: 'pt-BR',
      publisher: { '@id': `${SITE}/#aegle-labs` },
      about: { '@id': `${SITE}/#dataset` },
    },
  ];
}

function linksMunicipiosHtml(itens: readonly MunicipioRota[]): string {
  return itens
    .map((m) => `<li><a href="/municipio/${m.slug}">Mpox em ${escaparHtml(m.nome)}</a></li>`)
    .join('\n          ');
}

function faqPrevencaoJsonLd() {
  return {
    '@type': 'FAQPage',
    mainEntity: [
      {
        '@type': 'Question',
        name: 'Como a mpox é transmitida?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'Segundo o Ministério da Saúde e a Fiocruz, a transmissão ocorre por contato próximo e direto com lesões na pele, crostas ou fluidos corporais de pessoa infectada, contato íntimo prolongado, gotículas em contato próximo face a face e objetos contaminados como roupas de cama e toalhas.',
        },
      },
      {
        '@type': 'Question',
        name: 'Quais são os principais sintomas da mpox?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'Conforme orientações do Ministério da Saúde, os sintomas incluem erupções ou lesões na pele, inchaço de gânglios linfáticos (ínguas), febre, dor de cabeça, dores musculares, calafrios e fraqueza.',
        },
      },
      {
        '@type': 'Question',
        name: 'Quem tem indicação de vacina contra mpox no SUS?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'A vacinação contra a mpox no SUS segue notas técnicas do Ministério da Saúde para públicos prioritários definidos pelo programa federal e atendimento em unidades de referência conforme disponibilidade estadual e municipal.',
        },
      },
      {
        '@type': 'Question',
        name: 'Onde procurar atendimento de referência no Rio de Janeiro?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'Em caso de suspeita clínica, a orientação oficial é buscar avaliação em unidade básica de saúde ou centro de referência, incluindo o INI/Fiocruz no Rio de Janeiro.',
        },
      },
    ],
  };
}

function atualizarHome(htmlBase: string, destaques: readonly MunicipioRota[]): string {
  const meta = POR_ROTA['/'];
  const noscript = `<div style="max-width: 68ch; margin: 40px auto; padding: 0 24px; font-family: Georgia, serif; line-height: 1.6; color: #17150f; background: #f7f5f0">
        <h1 style="font-size: 30px; font-weight: 600">Mpox no Rio de Janeiro</h1>
        <p>Painel público de monitoramento da mpox nos 92 municípios do estado do Rio de Janeiro, combinando publicação estadual da SES-RJ, microdados oficiais do e-SUS Sinan e monitoramento automático de notícias e boletins.</p>
        <h2 style="font-size: 20px; font-weight: 600">Seções</h2>
        <ul>
          <li><a href="/prevencao">Prevenção</a></li>
          <li><a href="/metodologia">Metodologia</a></li>
          <li><a href="/noticias">Notícias e boletins</a></li>
          <li><a href="/termos">Termos de uso</a></li>
          <li><a href="/privacidade">Política de privacidade</a></li>
        </ul>
        <h2 style="font-size: 20px; font-weight: 600">Municípios em destaque</h2>
        <ul>
          ${linksMunicipiosHtml(destaques)}
        </ul>
        <p>Versão em texto em <a href="/llms-full.txt">/llms-full.txt</a> e dados em <a href="/api/painel">/api/painel</a>.</p>
      </div>`;

  return aplicarCabecalho(htmlBase, {
    tituloCompleto: `${meta.titulo} | Aegle Labs`,
    tituloOg: meta.titulo,
    descricao: meta.descricao,
    canonical: `${SITE}/`,
    jsonLd: [
      ...blocoOrgEWebSite(),
      {
        '@type': 'Dataset',
        '@id': `${SITE}/#dataset`,
        name: 'Mpox no estado do Rio de Janeiro — casos por município, indicadores e série semanal',
        description:
          'Casos confirmados, notificações, óbitos e internações de mpox por município de residência nos 92 municípios fluminenses, com dados da SES-RJ e do e-SUS Sinan.',
        url: `${SITE}/`,
        creator: { '@id': `${SITE}/#aegle-labs` },
        isAccessibleForFree: true,
        inLanguage: 'pt-BR',
        spatialCoverage: { '@type': 'Place', name: 'Estado do Rio de Janeiro, Brasil' },
        distribution: [
          {
            '@type': 'DataDownload',
            name: 'Painel em JSON',
            encodingFormat: 'application/json',
            contentUrl: `${SITE}/api/painel`,
          },
          {
            '@type': 'DataDownload',
            name: 'Trilha de auditoria das notícias',
            encodingFormat: 'application/json',
            contentUrl: `${SITE}/api/decisions`,
          },
        ],
      },
    ],
    noscriptHtml: noscript,
  });
}

function gerarEditorial(htmlBase: string, rota: RotaEditorial, destaques: readonly MunicipioRota[]): string {
  const meta = POR_ROTA[rota.caminho];
  const canonical = `${SITE}${rota.caminho}`;
  const grafo: unknown[] = [
    ...blocoOrgEWebSite(),
    {
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Painel RJ', item: `${SITE}/` },
        { '@type': 'ListItem', position: 2, name: rota.h1, item: canonical },
      ],
    },
  ];
  if (rota.caminho === '/prevencao') {
    grafo.push(faqPrevencaoJsonLd());
  }

  const noscript = `<div style="max-width: 68ch; margin: 40px auto; padding: 0 24px; font-family: Georgia, serif; line-height: 1.6; color: #17150f; background: #f7f5f0">
        <h1 style="font-size: 30px; font-weight: 600">${escaparHtml(rota.h1)}</h1>
        <p>${escaparHtml(rota.resumo)}</p>
        <p><a href="/">Voltar ao painel do estado do Rio de Janeiro</a> · <a href="/llms-full.txt">Versão em texto (/llms-full.txt)</a></p>
        <ul>
          ${linksMunicipiosHtml(destaques)}
        </ul>
      </div>`;

  return aplicarCabecalho(htmlBase, {
    tituloCompleto: `${meta.titulo} | Aegle Labs`,
    tituloOg: meta.titulo,
    descricao: meta.descricao,
    canonical,
    jsonLd: grafo,
    noscriptHtml: noscript,
  });
}

function gerarMunicipio(
  htmlBase: string,
  municipio: MunicipioRota,
  vizinhos: readonly MunicipioRota[],
): string {
  const meta = metaDoMunicipio(municipio, 'pt-BR', null, null);
  const canonical = `${SITE}/municipio/${municipio.slug}`;
  const populacaoTexto = municipio.populacao.toLocaleString('pt-BR');
  const apiMunicipio = `${SITE}/api/painel?municipio=${municipio.codigo}`;

  const grafo = [
    ...blocoOrgEWebSite(),
    {
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Painel RJ', item: `${SITE}/` },
        { '@type': 'ListItem', position: 2, name: municipio.nome, item: canonical },
      ],
    },
    {
      '@type': 'Dataset',
      '@id': `${canonical}#dataset`,
      name: `Mpox em ${municipio.nome}, RJ — casos, indicadores e série semanal`,
      description: meta.descricao,
      url: canonical,
      creator: { '@id': `${SITE}/#aegle-labs` },
      isAccessibleForFree: true,
      inLanguage: 'pt-BR',
      spatialCoverage: {
        '@type': 'Place',
        name: `${municipio.nome}, Rio de Janeiro, Brasil`,
      },
      distribution: [
        {
          '@type': 'DataDownload',
          name: `Dados de ${municipio.nome} em JSON`,
          encodingFormat: 'application/json',
          contentUrl: apiMunicipio,
        },
      ],
    },
  ];

  const noscript = `<div style="max-width: 68ch; margin: 40px auto; padding: 0 24px; font-family: Georgia, serif; line-height: 1.6; color: #17150f; background: #f7f5f0">
        <h1 style="font-size: 30px; font-weight: 600">Mpox em ${escaparHtml(municipio.nome)}, RJ</h1>
        <p>Monitoramento epidemiológico da mpox no município de ${escaparHtml(municipio.nome)} (código IBGE ${municipio.codigo}, população estimada de ${populacaoTexto} habitantes), com casos confirmados da SES-RJ, indicadores do e-SUS Sinan, série por semana epidemiológica e notícias auditadas.</p>
        <p>Este painel exige JavaScript para exibir os números atualizados. Os dados diretos do município estão em <a href="/api/painel?municipio=${municipio.codigo}">/api/painel?municipio=${municipio.codigo}</a> e o resumo estadual em <a href="/llms-full.txt">/llms-full.txt</a>.</p>
        <ul>
          <li><a href="/">Painel completo do estado do Rio de Janeiro</a></li>
          <li><a href="/prevencao">Prevenção e orientações de atendimento</a></li>
          <li><a href="/metodologia">Metodologia e fórmulas dos indicadores</a></li>
          <li><a href="/noticias">Notícias e boletins monitorados</a></li>
        </ul>
        <h2 style="font-size: 20px; font-weight: 600">Outros municípios do RJ</h2>
        <ul>
          ${linksMunicipiosHtml(vizinhos)}
        </ul>
      </div>`;

  return aplicarCabecalho(htmlBase, {
    tituloCompleto: `${meta.titulo} | Aegle Labs`,
    tituloOg: meta.titulo,
    descricao: meta.descricao,
    canonical,
    jsonLd: grafo,
    noscriptHtml: noscript,
  });
}

function gerar404(htmlBase: string): string {
  const noscript = `<div style="max-width: 68ch; margin: 40px auto; padding: 0 24px; font-family: Georgia, serif; line-height: 1.6; color: #17150f; background: #f7f5f0">
        <h1 style="font-size: 30px; font-weight: 600">Página não encontrada</h1>
        <p>O endereço pedido não corresponde a nenhuma página do Painel Mpox RJ.</p>
        <p><a href="/">Voltar ao painel do estado do Rio de Janeiro</a></p>
      </div>`;

  return aplicarCabecalho(htmlBase, {
    tituloCompleto: 'Página não encontrada | Aegle Labs',
    tituloOg: 'Página não encontrada',
    descricao: 'O endereço pedido não corresponde a nenhuma página do Painel Mpox RJ.',
    canonical: null,
    robots: 'noindex, nofollow',
    jsonLd: null,
    noscriptHtml: noscript,
  });
}

export function montarSitemapXml(): string {
  const entradas: { loc: string; changefreq: string; priority: string }[] = [
    { loc: `${SITE}/`, changefreq: 'hourly', priority: '1.0' },
    ...ROTAS_EDITORIAIS.map((r) => ({
      loc: `${SITE}${r.caminho}`,
      changefreq: r.changefreq,
      priority: r.priority,
    })),
    ...MUNICIPIOS_RJ.map((m) => ({
      loc: `${SITE}/municipio/${m.slug}`,
      changefreq: 'daily',
      priority: '0.7',
    })),
  ];

  const urls = entradas
    .map(
      (e) =>
        `  <url>\n    <loc>${e.loc}</loc>\n    <changefreq>${e.changefreq}</changefreq>\n    <priority>${e.priority}</priority>\n  </url>`,
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

function executar() {
  if (process.argv.includes('--sitemap')) {
    writeFileSync(SITEMAP, montarSitemapXml());
    writeFileSync(REDIRECTS, montarRedirectsMunicipios());
    console.log(
      `OK: sitemap atualizado com ${1 + ROTAS_EDITORIAIS.length + MUNICIPIOS_RJ.length} URLs e _redirects regenerado.`,
    );
    return;
  }

  const indexPath = resolve(DIST, 'index.html');
  const htmlBase = readFileSync(indexPath, 'utf8');
  const destaques = DESTAQUES.map((s) => MUNICIPIOS_RJ.find((m) => m.slug === s)).filter(
    (m): m is MunicipioRota => Boolean(m),
  );

  writeFileSync(indexPath, atualizarHome(htmlBase, destaques));
  writeFileSync(resolve(DIST, '404.html'), gerar404(htmlBase));
  writeFileSync(resolve(DIST, '_redirects'), montarRedirectsMunicipios());

  for (const rota of ROTAS_EDITORIAIS) {
    writeFileSync(resolve(DIST, rota.arquivo), gerarEditorial(htmlBase, rota, destaques));
  }

  const dirMunicipios = resolve(DIST, 'municipio');
  mkdirSync(dirMunicipios, { recursive: true });

  for (const municipio of MUNICIPIOS_RJ) {
    const vizinhos = destaques.filter((d) => d.codigo !== municipio.codigo).slice(0, 5);
    writeFileSync(
      resolve(dirMunicipios, `${municipio.slug}.html`),
      gerarMunicipio(htmlBase, municipio, vizinhos),
    );
  }

  console.log(
    `OK: gerados dist/index.html, dist/404.html, ${ROTAS_EDITORIAIS.length} rotas editoriais e ${MUNICIPIOS_RJ.length} páginas municipais em dist/municipio/*.html.`,
  );
}

executar();
