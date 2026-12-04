import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  centroideDoMunicipio,
  limitesDoMunicipio,
  pontoNoAnelDominante,
} from '../src/geometria';
import {
  MUNICIPIO_POR_CODIGO,
  MUNICIPIO_POR_SLUG,
  MUNICIPIOS_RJ,
  REDIRECIONAMENTOS_SLUG,
  SLUG_POR_CODIGO,
  montarRedirectsMunicipios,
  resolverRotaMunicipio,
} from '../src/municipios';
import { POR_ROTA, SITE } from '../src/rotas-seo';
import { MUNICIPIOS } from '../worker/municipios';
import { POPULACAO } from '../worker/populacao';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = resolve(RAIZ, 'dist');

assert.equal(MUNICIPIOS_RJ.length, 92, 'o estado do Rio de Janeiro tem 92 municípios');
assert.equal(MUNICIPIO_POR_SLUG.size, 92, 'cada município precisa de um slug único');
assert.equal(MUNICIPIO_POR_CODIGO.size, 92, 'cada município precisa de um código IBGE único');

const codigosRota = new Set(MUNICIPIOS_RJ.map((m) => m.codigo));
const codigosWorker = new Set(MUNICIPIOS.map((m) => m.c));
const codigosPopulacao = new Set(POPULACAO.map((m) => m.c));
assert.deepEqual(codigosRota, codigosWorker, 'os 92 códigos devem bater com worker/municipios.ts');
assert.deepEqual(codigosRota, codigosPopulacao, 'os 92 códigos devem bater com worker/populacao.ts');
assert.deepEqual(
  new Set(Object.keys(SLUG_POR_CODIGO)),
  codigosRota,
  'SLUG_POR_CODIGO deve congelar exatamente os 92 códigos do RJ',
);
assert.equal(new Set(Object.values(SLUG_POR_CODIGO)).size, 92, 'SLUG_POR_CODIGO não pode ter slugs repetidos');

for (const [antigo, novo] of Object.entries(REDIRECIONAMENTOS_SLUG)) {
  assert.equal(MUNICIPIO_POR_SLUG.has(antigo), false, `redirect antigo colide com slug ativo: ${antigo}`);
  assert.equal(MUNICIPIO_POR_SLUG.has(novo), true, `redirect aponta para slug inexistente: ${novo}`);
}

const exemploRedirects = montarRedirectsMunicipios({ parati: 'paraty' });
assert.ok(exemploRedirects.includes('/municipio / 301\n'));
assert.ok(exemploRedirects.includes('/municipio/parati /municipio/paraty 301\n'));

const esperadoRedirects = montarRedirectsMunicipios();
assert.equal(
  readFileSync(resolve(RAIZ, 'public/_redirects'), 'utf8'),
  esperadoRedirects,
  'public/_redirects precisa bater com montarRedirectsMunicipios()',
);
assert.equal(
  readFileSync(resolve(DIST, '_redirects'), 'utf8'),
  esperadoRedirects,
  'dist/_redirects precisa bater com montarRedirectsMunicipios()',
);

for (const m of MUNICIPIOS_RJ) {
  assert.match(m.slug, /^[a-z0-9]+(?:-[a-z0-9]+)*$/, `slug inválido: ${m.slug}`);
}

assert.deepEqual(resolverRotaMunicipio('/'), { tipo: 'estado' });
assert.deepEqual(resolverRotaMunicipio('/noticias'), { tipo: 'estado' });

const novaIguacu = resolverRotaMunicipio('/municipio/nova-iguacu');
assert.equal(novaIguacu.tipo, 'municipio');
if (novaIguacu.tipo === 'municipio') assert.equal(novaIguacu.municipio.codigo, '3303500');

const comBarra = resolverRotaMunicipio('/municipio/nova-iguacu/');
assert.equal(comBarra.tipo, 'municipio');
if (comBarra.tipo === 'municipio') assert.equal(comBarra.municipio.codigo, '3303500');

const buzios = resolverRotaMunicipio('/municipio/armacao-dos-buzios');
assert.equal(buzios.tipo, 'municipio');
if (buzios.tipo === 'municipio') assert.equal(buzios.municipio.codigo, '3300233');

const varreSai = resolverRotaMunicipio('/municipio/varre-sai');
assert.equal(varreSai.tipo, 'municipio');
if (varreSai.tipo === 'municipio') assert.equal(varreSai.municipio.codigo, '3306156');

assert.deepEqual(resolverRotaMunicipio('/municipio/cidade-falsa'), {
  tipo: 'invalido',
  slug: 'cidade-falsa',
});
assert.deepEqual(resolverRotaMunicipio('/municipio/nova-iguacu/extra'), {
  tipo: 'invalido',
  slug: 'nova-iguacu/extra',
});
assert.deepEqual(resolverRotaMunicipio('/municipio/Maricá'), {
  tipo: 'redirecionar',
  destino: '/municipio/marica',
});

assert.deepEqual(
  limitesDoMunicipio({
    type: 'Polygon',
    coordinates: [
      [
        [-43.5, -22.9],
        [-43.1, -22.7],
        [-43.5, -22.7],
        [-43.5, -22.9],
      ],
    ],
  }),
  [
    [-22.9, -43.5],
    [-22.7, -43.1],
  ],
);

const multi = {
  type: 'MultiPolygon',
  coordinates: [
    [
      [
        [-44.0, -23.1],
        [-43.99, -23.1],
        [-43.99, -23.09],
        [-44.0, -23.09],
        [-44.0, -23.1],
      ],
    ],
    [
      [
        [-43.6, -22.9],
        [-43.4, -22.9],
        [-43.4, -22.7],
        [-43.6, -22.7],
        [-43.6, -22.9],
      ],
    ],
  ],
};
assert.deepEqual(limitesDoMunicipio(multi), [
  [-23.1, -44.0],
  [-22.7, -43.4],
]);
const centroMulti = centroideDoMunicipio(multi);
assert.ok(centroMulti && pontoNoAnelDominante(multi, centroMulti), 'MultiPolygon deve posicionar o rótulo no anel dominante');

// O IBGE traz o Rio de Janeiro como um Polygon cujo primeiro anel é uma ilha minúscula.
// O enquadramento precisa cobrir o território inteiro, não essa ilha.
const geojson = JSON.parse(readFileSync(resolve(RAIZ, 'public/rj-municipios.geojson'), 'utf8')) as {
  features: { properties: { id: string }; geometry: unknown }[];
};
const rio = geojson.features.find((f) => f.properties.id === '3304557');
assert.ok(rio, 'o GeoJSON precisa conter o Rio de Janeiro (3304557)');
const limitesRio = limitesDoMunicipio(rio.geometry);
assert.ok(limitesRio, 'o Rio de Janeiro precisa ter caixa envolvente');
assert.ok(
  limitesRio[1][1] - limitesRio[0][1] > 0.5,
  'a caixa do Rio de Janeiro deve cobrir o território inteiro em longitude, não só uma ilha',
);
assert.ok(
  limitesRio[1][0] - limitesRio[0][0] > 0.25,
  'a caixa do Rio de Janeiro deve cobrir o território inteiro em latitude, não só uma ilha',
);
const centroRio = centroideDoMunicipio(rio.geometry);
assert.ok(centroRio, 'o Rio de Janeiro precisa ter ponto de rótulo');
assert.ok(
  centroRio.lng < -43.25 && centroRio.lat > -23.02,
  'o rótulo do Rio de Janeiro deve cair no continente',
);

for (const feature of geojson.features) {
  const centro = centroideDoMunicipio(feature.geometry);
  assert.ok(centro, `${feature.properties.id} precisa ter ponto de rótulo`);
  assert.ok(
    pontoNoAnelDominante(feature.geometry, centro),
    `rótulo de ${feature.properties.id} caiu fora do anel dominante`,
  );
}

const sitemap = readFileSync(resolve(RAIZ, 'public/sitemap.xml'), 'utf8');
const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
assert.equal(locs.length, 98, 'sitemap.xml deve listar 6 rotas base + 92 municípios = 98 URLs');
assert.equal(new Set(locs).size, 98, 'sitemap.xml não pode ter URLs repetidas');
for (const rota of Object.keys(POR_ROTA)) {
  assert.ok(locs.includes(`${SITE}${rota}`), `sitemap.xml perdeu ${rota}`);
}
for (const m of MUNICIPIOS_RJ) {
  assert.ok(locs.includes(`${SITE}/municipio/${m.slug}`), `sitemap.xml perdeu /municipio/${m.slug}`);
}

function conferirHtmlGerado(arquivo: string, canonicalEsperado: string, trechoTitulo: string, trechoNoscript: string) {
  const caminho = resolve(DIST, arquivo);
  assert.ok(existsSync(caminho), `arquivo estático ausente: dist/${arquivo}`);
  const html = readFileSync(caminho, 'utf8');

  assert.ok(
    html.includes(`<link rel="canonical" href="${canonicalEsperado}" />`),
    `canonical errado ou ausente em dist/${arquivo}`,
  );
  const titulo = /<title>([^<]+)<\/title>/.exec(html)?.[1] ?? '';
  assert.ok(titulo.includes(trechoTitulo), `título inesperado em dist/${arquivo}: ${titulo}`);

  const noscript = /<noscript>([\s\S]*?)<\/noscript>/.exec(html)?.[1] ?? '';
  assert.ok(noscript.includes(trechoNoscript), `noscript inesperado em dist/${arquivo}`);
  assert.match(html, /\/assets\/index-/, `dist/${arquivo} perdeu o bundle do Vite`);

  for (const tag of html.matchAll(/<script\b([^>]*)>/g)) {
    const attrs = tag[1];
    if (/\bsrc=/.test(attrs)) continue;
    assert.match(
      attrs,
      /type=["']application\/ld\+json["']/,
      `script inline executável proibido pelo CSP encontrado em dist/${arquivo}`,
    );
  }
}

function conferir404() {
  const caminho = resolve(DIST, '404.html');
  assert.ok(existsSync(caminho), 'arquivo estático ausente: dist/404.html');
  const html = readFileSync(caminho, 'utf8');
  assert.ok(html.includes('<meta name="robots" content="noindex, nofollow" />'), 'dist/404.html precisa de noindex, nofollow');
  assert.equal(/rel=["']canonical["']/.test(html), false, 'dist/404.html não pode declarar canonical');
  assert.equal(/property=["']og:url["']/.test(html), false, 'dist/404.html não pode declarar og:url');
  assert.equal(/application\/ld\+json/.test(html), false, 'dist/404.html não deve ter JSON-LD');
  assert.match(html, /\/assets\/index-/, 'dist/404.html perdeu o bundle do Vite');
  for (const tag of html.matchAll(/<script\b([^>]*)>/g)) {
    assert.match(tag[1], /\bsrc=/, 'script inline encontrado em dist/404.html');
  }
}

conferir404();
conferirHtmlGerado('index.html', `${SITE}/`, 'Mpox no Rio de Janeiro', 'Mpox no Rio de Janeiro');
conferirHtmlGerado('prevencao.html', `${SITE}/prevencao`, 'Como se proteger da mpox', 'Como se proteger da mpox');
conferirHtmlGerado('metodologia.html', `${SITE}/metodologia`, 'Metodologia do painel', 'Metodologia do painel');
conferirHtmlGerado('noticias.html', `${SITE}/noticias`, 'Notícias e boletins', 'Notícias e boletins');
conferirHtmlGerado('termos.html', `${SITE}/termos`, 'Termos de uso', 'Termos de uso');
conferirHtmlGerado('privacidade.html', `${SITE}/privacidade`, 'Política de privacidade', 'Política de privacidade');

for (const m of MUNICIPIOS_RJ) {
  conferirHtmlGerado(
    `municipio/${m.slug}.html`,
    `${SITE}/municipio/${m.slug}`,
    `Mpox em ${m.nome}, RJ`,
    m.codigo,
  );
}

console.log(
  `OK: 92 municípios, 98 URLs no sitemap, dist/404.html, _redirects e ${1 + 5 + MUNICIPIOS_RJ.length} arquivos HTML estáticos validados sem script inline executável.`,
);
