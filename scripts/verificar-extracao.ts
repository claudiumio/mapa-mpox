/**
 * Prova, com títulos reais do D1, que a extração lê a contagem que a matéria publica
 * e devolve zero quando não há contagem nenhuma.
 *
 * Roda com:  pnpm test:extracao
 *
 * Cada título abaixo foi copiado de `ocorrencias` em 26/11, com o id ao lado. Onze
 * das 79 matérias zeradas tinham contagem no texto e saíam com zero porque a
 * heurística só conhecia "N casos"; o resto da amostra é matéria contextual (doses,
 * óbito, percentual) e precisa continuar zerada — reconhecer número onde não há
 * caso seria pior do que perder um.
 */
import {
  desembrulharLinkBing,
  extrairCasos,
  extrairNovos,
  extrairPorHeuristica,
  interpretarFeed,
  listarFontes,
  MODELO_EXTRACAO,
  MODELO_EXTRACAO_RESERVA,
  refinarComIA,
} from '../worker/coletor.ts';
import { avaliarPorRegras, julgar, listarDecisoes } from '../worker/decisoes.ts';
import { consolidarCamadaNoticias } from '../worker/consolidacao.ts';
import {
  avaliarSinaisPendentes,
  lerResumoValidacao,
  registrarSinaisDetectados,
  registrarSnapshotOficial,
} from '../worker/validacao.ts';

const falhas: string[] = [];
const conferir = (condicao: boolean, mensagem: string) => {
  if (!condicao) falhas.push(mensagem);
};

const casos: { id: string; texto: string; casos: number; novos: number; porque: string }[] = [
  {
    id: 'oc_101e66c8',
    texto: 'Rio de Janeiro atualiza diariamente casos de mpox com 396 confirmações - Metrô News Jornal',
    casos: 396,
    novos: 0,
    porque: '"confirmações" é como a matéria nomeia os casos confirmados',
  },
  {
    id: 'oc_f23f1ed9',
    texto: 'Maricá, Niterói e São Gonçalo 50 registram casos de Mpox - News',
    casos: 50,
    novos: 0,
    porque: 'o número vem antes do verbo',
  },
  {
    id: 'oc_546050e4',
    texto: 'mpox-niteroi-26-casos-metade-leste-fluminense-folha-do-leste-ia - Folha do Leste',
    casos: 26,
    novos: 0,
    porque: 'título em forma de slug separa o número do "casos" por hífen',
  },
  {
    id: 'oc_438da61b',
    texto: 'SP lidera casos de Mpox no Brasil, com mais de 400 registros; RJ já tem 395 - CNN Brasil',
    casos: 0,
    novos: 0,
    porque: 'a matéria cita o total nacional e o do RJ; cravar um deles no município erraria o número',
  },
  {
    id: 'oc_2c3777dd',
    texto: 'Campos dos Goytacazes confirma primeiro caso de mpox em 2026 em morador de 45 anos - Sudeste Agora',
    casos: 0,
    novos: 1,
    porque: '"primeiro caso" anuncia um caso novo; 2026 e 45 são ano e idade, não contagem',
  },
  {
    id: 'oc_60084956',
    texto: 'Três Rios confirma 1º caso de MPOX na cidade - G1',
    casos: 0,
    novos: 1,
    porque: '"1º caso" é o mesmo anúncio escrito em ordinal',
  },
  {
    id: 'oc_25bd73ea',
    texto: 'Reforço e prevenção: Rio de Janeiro recebe novas doses de vacina contra a mpox',
    casos: 0,
    novos: 0,
    porque: 'matéria de vacinação sem contagem de casos',
  },
  {
    id: 'oc_c9a7af34',
    texto: 'Rio de Janeiro esgota estoque de vacina contra mpox após 8 mil doses',
    casos: 0,
    novos: 0,
    porque: '"8 mil doses" é vacina, nunca caso',
  },
  {
    id: 'oc_a3b3d3a7',
    texto: 'Campos registra caso de Mpox; RJ tem alta de 219% nas confirmações da doença - G1',
    casos: 1,
    novos: 0,
    porque: '"registra caso" é um caso; o percentual não é contagem',
  },
  {
    id: 'oc_72406986',
    texto: 'Rio de Janeiro registra primeira morte por mpox no Brasil em 2026 em meio à alta de casos',
    casos: 0,
    novos: 0,
    porque: 'óbito e ano não são contagem de casos',
  },
  {
    id: 'oc_713db2b5',
    texto: 'Campos registra primeiro caso de mpox do ano; número de confirmações no RJ cresce 192% - Clique Diário',
    casos: 0,
    novos: 1,
    porque: 'o crescimento percentual não é total; o caso novo é um',
  },
];

for (const caso of casos) {
  const obtido = extrairPorHeuristica({
    titulo: caso.texto,
    descricao: '',
    link: `https://exemplo.test/${caso.id}`,
    fonte: 'teste',
    publicadoEm: null,
  });
  conferir(
    obtido.casos === caso.casos && obtido.casosNovos === caso.novos,
    `${caso.id}: esperado casos=${caso.casos} novos=${caso.novos}, veio casos=${obtido.casos} novos=${obtido.casosNovos} (${caso.porque})`,
  );
}

// Fraseado que já funcionava não pode regredir com a ampliação dos padrões.
const preservados: [string, number, number][] = [
  ['Rio das Ostras confirma dois novos casos de mpox', 0, 2],
  ['Estado do Rio soma 382 casos confirmados da doença', 382, 0],
  ['Niterói registra 88 casos confirmados e investiga outros 119 suspeitos', 88, 0],
  ['Cidade registra 12 casos novos em uma semana', 0, 12],
  // O atalho de "registra caso" fica depois dos padrões numéricos: um total na mesma
  // frase continua vencendo o "1" do caso anunciado.
  ['Niterói registra caso de mpox e chega a 88 casos confirmados', 88, 0],
];

for (const [texto, esperadoCasos, esperadoNovos] of preservados) {
  conferir(
    extrairCasos(texto) === esperadoCasos && extrairNovos(texto) === esperadoNovos,
    `regressão em "${texto}": esperado casos=${esperadoCasos} novos=${esperadoNovos}, veio casos=${extrairCasos(texto)} novos=${extrairNovos(texto)}`,
  );
}

// O que NÃO é contagem continua zero: negação, caso suspeito e "nenhum".
const naoContagens: [string, string][] = [
  ['Estado não registra caso de mpox', 'negação não é um caso'],
  ['Niterói não confirma novo caso da doença', 'negação não é um caso'],
  ['Cidade investiga primeiro caso suspeito de mpox', 'suspeito não entra como caso novo confirmado'],
  ['Rio não registra nenhum caso novo de mpox', '"nenhum caso novo" não é um caso novo'],
];
for (const [texto, porque] of naoContagens) {
  conferir(
    extrairCasos(texto) === 0 && extrairNovos(texto) === 0,
    `"${texto}" deveria dar zero (${porque}); veio casos=${extrairCasos(texto)} novos=${extrairNovos(texto)}`,
  );
}

// Regressões das regras de auditoria (evitar falsos "revisar" em casos reais do D1).
const regrasCasos = [
  {
    nome: 'primeiro caso parcial (Nova Friburgo)',
    entrada: {
      ocorrenciaId: 'teste-1',
      municipioCodigo: '3303401',
      municipioNome: 'Nova Friburgo',
      escopo: 'municipal',
      casos: 1,
      titulo: 'Nova Friburgo confirma primeiro caso de mpox - EcoSerrano',
      trecho: 'Nova Friburgo confirma primeiro caso de mpox no município.',
      publicadoEm: '2026-12-03T12:00:00Z',
      parcial: true,
    },
    maximo: 10,
  },
  {
    nome: 'caso único sem dígito (Niterói)',
    entrada: {
      ocorrenciaId: 'teste-2',
      municipioCodigo: '3303302',
      municipioNome: 'Niterói',
      escopo: 'municipal',
      casos: 1,
      titulo: 'Mpox em Niterói: escola particular comunica diagnóstico de aluna',
      trecho: 'Escola particular de Niterói comunica diagnóstico de mpox em aluna.',
      publicadoEm: '2026-12-04T00:00:00Z',
      parcial: false,
    },
    maximo: 0,
  },
  {
    nome: 'recorte mensal explícito abaixo do acumulado (Rio)',
    entrada: {
      ocorrenciaId: 'teste-3',
      municipioCodigo: '3304557',
      municipioNome: 'Rio de Janeiro',
      escopo: 'municipal',
      casos: 45,
      titulo: 'Rio de Janeiro teve 45 casos de mpox no mês de setembro - Band',
      trecho: 'Rio de Janeiro teve 45 casos de mpox no mês de setembro.',
      publicadoEm: '2026-11-22T12:00:00Z',
      parcial: false,
    },
    maximo: 400,
  },
];
for (const r of regrasCasos) {
  const res = avaliarPorRegras(r.entrada, r.maximo);
  conferir(
    res.veredito === 'confirmada',
    `regra "${r.nome}" deveria confirmar, veio ${res.veredito} (${res.motivo})`,
  );
}

const fontes = listarFontes();
conferir(
  fontes.every((f) => f.tipo !== 'google_news'),
  'listarFontes() não deve incluir fontes google_news (HTTP 503 sistemático na Cloudflare)',
);
conferir(
  fontes.filter((f) => f.id.startsWith('bing-33')).length === 12,
  'listarFontes() deve cobrir os 12 municípios prioritários via Bing News',
);

// Negativos de casoUnicoExplicito e primeiroCaso: negação, suspeita e vacinação devem cair em revisar.
const negativosRegras = [
  {
    nome: 'negação de caso único',
    entrada: {
      ocorrenciaId: 'neg-1',
      municipioCodigo: '3303302',
      municipioNome: 'Niterói',
      escopo: 'municipal',
      casos: 1,
      titulo: 'Niterói não confirma caso de mpox em escola',
      trecho: 'Prefeitura de Niterói não confirma caso de mpox.',
      publicadoEm: '2026-12-04T00:00:00Z',
      parcial: false,
    },
  },
  {
    nome: 'caso suspeito sem dígito',
    entrada: {
      ocorrenciaId: 'neg-2',
      municipioCodigo: '3303302',
      municipioNome: 'Niterói',
      escopo: 'municipal',
      casos: 1,
      titulo: 'Niterói registra caso suspeito de mpox',
      trecho: 'Niterói registra caso suspeito de mpox em investigação.',
      publicadoEm: '2026-12-04T00:00:00Z',
      parcial: false,
    },
  },
  {
    nome: 'caso único misturado com vacinação',
    entrada: {
      ocorrenciaId: 'neg-3',
      municipioCodigo: '3303302',
      municipioNome: 'Niterói',
      escopo: 'municipal',
      casos: 1,
      titulo: 'Niterói comunica diagnóstico e inicia vacina contra mpox',
      trecho: 'Campanha de vacina contra mpox com novas doses.',
      publicadoEm: '2026-12-04T00:00:00Z',
      parcial: false,
    },
  },
  {
    nome: 'descarte de primeiro caso parcial',
    entrada: {
      ocorrenciaId: 'neg-4',
      municipioCodigo: '3303401',
      municipioNome: 'Nova Friburgo',
      escopo: 'municipal',
      casos: 1,
      titulo: 'Nova Friburgo descarta primeiro caso de mpox',
      trecho: 'Exame negativo descarta primeiro caso de mpox.',
      publicadoEm: '2026-12-04T00:00:00Z',
      parcial: true,
    },
  },
];
for (const n of negativosRegras) {
  const res = avaliarPorRegras(n.entrada, 0);
  conferir(
    res.veredito === 'revisar',
    `negativo "${n.nome}" deveria ir para revisar, veio ${res.veredito} (${res.motivo})`,
  );
}

// Parser do Bing News RSS: desembrulhar apiclick.aspx e ler <News:Source>.
const xmlBing = `<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0" xmlns:News="http://www.bing.com/news/search">
  <channel>
    <item>
      <title>RJ soma 634 casos de mpox em 2026</title>
      <link>http://www.bing.com/news/apiclick.aspx?ref=FexRss&amp;aid=&amp;tid=67a1b2c3&amp;url=https%3a%2f%2foglobo.globo.com%2frio%2fmpox-634.ghtml&amp;c=123</link>
      <description>Balanço estadual atualiza casos de mpox.</description>
      <pubDate>Fri, 05 Dec 2026 12:00:00 GMT</pubDate>
      <News:Source>O GLOBO</News:Source>
    </item>
  </channel>
</rss>`;
const itensBing = interpretarFeed(xmlBing, 'Bing News — mpox no Rio de Janeiro');
conferir(itensBing.length === 1, `XML do Bing deveria gerar 1 item, veio ${itensBing.length}`);
if (itensBing[0]) {
  conferir(
    itensBing[0].link === 'https://oglobo.globo.com/rio/mpox-634.ghtml',
    `link do Bing deveria ser desembrulhado, veio ${itensBing[0].link}`,
  );
  conferir(
    itensBing[0].fonte === 'O GLOBO',
    `fonte do Bing deveria vir de <News:Source>, veio ${itensBing[0].fonte}`,
  );
}
conferir(
  desembrulharLinkBing('https://g1.globo.com/rj/mpox.ghtml') === 'https://g1.globo.com/rj/mpox.ghtml',
  'desembrulharLinkBing não deve alterar URLs comuns',
);

// listarDecisoes: resumo isola escopo = 'ocorrencia', deduplica por MAX(id) e oculta dados de coleta.
const moduloSqlite = 'node:sqlite';
const { DatabaseSync } = (await import(moduloSqlite)) as {
  DatabaseSync: new (path: string) => {
    exec: (sql: string) => void;
    prepare: (sql: string) => {
      run: (...args: unknown[]) => unknown;
      all: (...args: unknown[]) => unknown[];
      get: (...args: unknown[]) => unknown;
    };
  };
};
const sqlite = new DatabaseSync(':memory:');
sqlite.exec(`
  CREATE TABLE decisoes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    escopo TEXT NOT NULL,
    referencia TEXT,
    veredito TEXT NOT NULL,
    confianca REAL NOT NULL,
    motivo TEXT NOT NULL,
    modelo TEXT NOT NULL,
    dados TEXT,
    criada_em TEXT NOT NULL
  );
`);
const ins = sqlite.prepare(
  'INSERT INTO decisoes (escopo, referencia, veredito, confianca, motivo, modelo, dados, criada_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
);
ins.run('coleta', '1', 'revisar', 0.6, '4 de 8 fontes falharam', 'regras', '{"fontesComErro":["x"]}', '2026-12-05T10:00:00Z');
ins.run('auditoria', '1', 'revisar', 0.6, 'auditoria antiga', 'regras', '{}', '2026-12-05T10:00:01Z');
ins.run('ocorrencia', 'oc_1', 'revisar', 0.55, 'revisar antigo', 'regras', '{"casos":10}', '2026-12-05T10:00:02Z');
ins.run('ocorrencia', 'oc_1', 'confirmada', 0.9, 'reconciliada', 'regras+d1.2-ultra', '{"casos":10,"municipioCodigo":"3304557"}', '2026-12-05T10:00:03Z');
ins.run('ocorrencia', 'oc_2', 'confirmada', 0.8, 'ok', 'regras+d1.2-ultra', '{"casos":5}', '2026-12-05T10:00:04Z');

const dbFake = {
  prepare: (sql: string) => ({
    bind: (...args: unknown[]) => ({
      all: async () => ({ results: sqlite.prepare(sql).all(...(args as never[])) }),
      first: async () => sqlite.prepare(sql).get(...(args as never[])) ?? null,
    }),
    all: async () => ({ results: sqlite.prepare(sql).all() }),
    first: async () => sqlite.prepare(sql).get() ?? null,
  }),
};
const saidaDecisoes = await listarDecisoes({ DB: dbFake as unknown as D1Database }, 20);
conferir(
  saidaDecisoes.resumo.total === 2 &&
    saidaDecisoes.resumo.confirmadas === 2 &&
    saidaDecisoes.resumo.revisar === 0,
  `resumo deveria isolar ocorrencias e deduplicar por MAX(id): ${JSON.stringify(saidaDecisoes.resumo)}`,
);
const itemColeta = (saidaDecisoes.itens as { escopo: string; dados: unknown }[]).find((i) => i.escopo === 'coleta');
conferir(Boolean(itemColeta) && itemColeta?.dados === null, 'item de coleta deve vir em itens com dados=null');

// Consolidação anti-duplicação (Opção 2 + fallback Opção 1):
const oficialBase = new Map([
  ['3303302', { nome: 'Niterói', confirmados: 12 }],
  ['3304524', { nome: 'Rio das Ostras', confirmados: 5 }],
  ['3302700', { nome: 'Maricá', confirmados: 3 }],
]);
const acumuladoBase = new Map([
  ['3303302', 200],
  ['3304524', 80],
  ['3302700', 50],
]);
const ocorrenciasTeste = [
  // Dois jornais dando o mesmo acumulado em Niterói (14): deve usar MAX = 14 (+2), nunca somar
  { id: 'oc-nit-1', codigo: '3303302', nome: 'Niterói', natureza: 'confirmado', casos: 14, novos: 0, suspeitos: 0, publicadoEm: '2026-12-03T10:00:00Z', fonte: 'G1', confianca: 0.9 },
  { id: 'oc-nit-2', codigo: '3303302', nome: 'Niterói', natureza: 'confirmado', casos: 14, novos: 0, suspeitos: 0, publicadoEm: '2026-12-03T12:00:00Z', fonte: 'O Globo', confianca: 0.88 },
  // Incremento ANTIGO (mesmo dia ou anterior ao corte 2026-12-04): deve expirar e NÃO duplicar
  { id: 'oc-ro-old', codigo: '3304524', nome: 'Rio das Ostras', natureza: 'confirmado', casos: 0, novos: 2, suspeitos: 0, publicadoEm: '2026-12-04T15:00:00Z', fonte: 'Portal Local', confianca: 0.85 },
  // Dois jornais dando incremento NOVO (após corte 2026-12-04) em Maricá: deve usar MAX = 2 (+2), nunca 4
  { id: 'oc-mar-1', codigo: '3302700', nome: 'Maricá', natureza: 'confirmado', casos: 0, novos: 2, suspeitos: 0, publicadoEm: '2026-12-05T09:00:00Z', fonte: 'Prefeitura', confianca: 0.91 },
  { id: 'oc-mar-2', codigo: '3302700', nome: 'Maricá', natureza: 'confirmado', casos: 0, novos: 2, suspeitos: 0, publicadoEm: '2026-12-05T11:00:00Z', fonte: 'Jornal B', confianca: 0.84 },
];

const consOp2 = consolidarCamadaNoticias({
  ocorrencias: ocorrenciasTeste,
  oficialPorMunicipio: oficialBase,
  acumuladoPorMunicipio: acumuladoBase,
  ano: 2026,
  dataCorteOficial: '2026-12-04',
  politica: 'somar_na_janela',
});
conferir(
  consOp2.confirmados.total === 4 && consOp2.confirmados.municipios.length === 2,
  `opção 2 deveria somar +2 (Niterói acum) +2 (Maricá inc) = 4 em 2 municípios, veio ${consOp2.confirmados.total} em ${consOp2.confirmados.municipios.length}`,
);
conferir(
  !consOp2.confirmados.municipios.some((m) => m.codigo === '3304524'),
  'incremento anterior/igual à data de corte oficial (Rio das Ostras) não deve ser duplicado',
);
const linhaMarica = consOp2.confirmados.municipios.find((m) => m.codigo === '3302700');
conferir(
  linhaMarica?.diferenca === 2 && linhaMarica?.origemSinal === 'incremento',
  `Maricá deveria ter diferenca=2 e origemSinal=incremento, veio ${JSON.stringify(linhaMarica)}`,
);

// Fallback Opção 1 (apenas_alerta): não soma incrementos, mantém apenas acumulados
const consOp1 = consolidarCamadaNoticias({
  ocorrencias: ocorrenciasTeste,
  oficialPorMunicipio: oficialBase,
  acumuladoPorMunicipio: acumuladoBase,
  ano: 2026,
  dataCorteOficial: '2026-12-04',
  politica: 'apenas_alerta',
});
conferir(
  consOp1.confirmados.total === 2 && consOp1.confirmados.municipios.length === 1,
  `fallback opção 1 deveria manter apenas Niterói (+2), veio ${consOp1.confirmados.total} em ${consOp1.confirmados.municipios.length}`,
);

// Validação retrospectiva no SQLite em memória:
sqlite.exec(`
  CREATE TABLE snapshots_oficiais (
    dia TEXT NOT NULL,
    ano INTEGER NOT NULL,
    municipio_codigo TEXT NOT NULL,
    fonte TEXT NOT NULL,
    confirmados INTEGER NOT NULL,
    capturado_em TEXT NOT NULL,
    PRIMARY KEY (dia, ano, municipio_codigo)
  );
  CREATE TABLE sinais_validacao (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ocorrencia_id TEXT NOT NULL,
    municipio_codigo TEXT NOT NULL,
    municipio_nome TEXT NOT NULL,
    ano INTEGER NOT NULL,
    tipo_sinal TEXT NOT NULL,
    valor_noticiado INTEGER NOT NULL,
    oficial_na_deteccao INTEGER NOT NULL,
    delta_detectado INTEGER NOT NULL,
    confianca REAL NOT NULL,
    fonte TEXT,
    data_noticia TEXT NOT NULL,
    detectado_em TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pendente',
    oficial_validacao INTEGER,
    validado_em TEXT,
    lead_time_dias REAL,
    UNIQUE (ocorrencia_id, tipo_sinal)
  );
`);
const dbValidacao = {
  prepare: (sql: string) => ({
    bind: (...args: unknown[]) => ({
      _run: () => sqlite.prepare(sql).run(...(args as never[])),
      all: async () => ({ results: sqlite.prepare(sql).all(...(args as never[])) }),
      first: async () => sqlite.prepare(sql).get(...(args as never[])) ?? null,
    }),
    all: async () => ({ results: sqlite.prepare(sql).all() }),
    first: async () => sqlite.prepare(sql).get() ?? null,
  }),
  batch: async (stmts: { _run?: () => unknown }[]) => stmts.map((s) => s._run?.()),
} as unknown as D1Database;

await registrarSnapshotOficial(
  dbValidacao,
  2026,
  'ses-rj',
  [
    { codigo: '3303302', confirmados: 12 },
    { codigo: '3302700', confirmados: 3 },
  ],
  new Date('2026-12-05T12:00:00Z'),
);
await registrarSinaisDetectados(
  dbValidacao,
  2026,
  consOp2.confirmados.municipios,
  new Date('2026-12-05T12:00:00Z'),
);
// 4 dias depois: Niterói oficial sobe para 15 (confirma acumulado 14), Maricá sobe para 5 (confirma incremento +2)
const aval = await avaliarSinaisPendentes(
  dbValidacao,
  2026,
  new Map([
    ['3303302', 15],
    ['3302700', 5],
  ]),
  new Date('2026-12-09T12:00:00Z'),
);
conferir(
  aval.confirmados === 2 && aval.naoConfirmados === 0,
  `validação deveria confirmar 2 sinais (acumulado + incremento), veio ${JSON.stringify(aval)}`,
);
const resumoVal = await lerResumoValidacao(dbValidacao, 10);
conferir(
  resumoVal.totalSinais === 2 &&
    resumoVal.confirmados === 2 &&
    resumoVal.precisao === 1 &&
    (resumoVal.leadTimeMedioDias ?? 0) > 0,
  `resumoValidacao deveria retornar precisão 1 e lead time positivo: ${JSON.stringify(resumoVal)}`,
);

// Igualdade exata (>= vs >), expiração de município ausente do oficial e virada de ano:
await registrarSinaisDetectados(
  dbValidacao,
  2026,
  [
    {
      codigo: '3304904',
      nome: 'São Gonçalo',
      oficial: 10,
      noticiado: 14,
      diferenca: 4,
      fonte: 'Portal SG',
      publicadoEm: '2026-12-01T10:00:00Z',
      origemSinal: 'acumulado',
      novosNaJanela: 0,
      confianca: 0.9,
      ocorrenciaId: 'oc-sg-exact',
    },
    {
      codigo: '3301009',
      nome: 'Campos dos Goytacazes',
      oficial: 0,
      noticiado: 3,
      diferenca: 3,
      fonte: 'Portal Norte',
      publicadoEm: '2026-11-10T10:00:00Z',
      origemSinal: 'incremento',
      novosNaJanela: 3,
      confianca: 0.85,
      ocorrenciaId: 'oc-campos-ausente',
    },
  ],
  new Date('2026-12-02T12:00:00Z'),
);
const avalExata = await avaliarSinaisPendentes(
  dbValidacao,
  2026,
  // São Gonçalo atinge EXATAMENTE 14; Campos não aparece no oficial (ausente da planilha)
  new Map([['3304904', 14]]),
  new Date('2026-12-05T12:00:00Z'),
);
conferir(
  avalExata.confirmados === 1 && avalExata.naoConfirmados === 1,
  `validação deveria confirmar acumulado exato (=14) e expirar município ausente após 21 dias: ${JSON.stringify(avalExata)}`,
);
// Virada de ano: sinal pendente de 2026 expira em 2027 mesmo sem novo dado para 2026
await registrarSinaisDetectados(
  dbValidacao,
  2026,
  [
    {
      codigo: '3301702',
      nome: 'Duque de Caxias',
      oficial: 5,
      noticiado: 9,
      diferenca: 4,
      fonte: 'Portal Baixada',
      publicadoEm: '2026-12-10T10:00:00Z',
      origemSinal: 'acumulado',
      novosNaJanela: 0,
      confianca: 0.9,
      ocorrenciaId: 'oc-caxias-2026',
    },
  ],
  new Date('2026-12-11T12:00:00Z'),
);
const avalVirada = await avaliarSinaisPendentes(
  dbValidacao,
  2027,
  new Map([['3301702', 0]]),
  new Date('2027-01-05T12:00:00Z'),
);
conferir(
  avalVirada.naoConfirmados === 1,
  `sinal do ano anterior deveria expirar na virada de ano (>21 dias): ${JSON.stringify(avalVirada)}`,
);

// Tetos de proteção contra total estadual atribuído a município e histórico acima do acumulado:
const consTetos = consolidarCamadaNoticias({
  ocorrencias: [
    // Capital oficial 80 >= 50, noticiado 300 > 80*3 (240): deve descartar
    { id: 'oc-rio-teto', codigo: '3304557', nome: 'Rio de Janeiro', natureza: 'confirmado', casos: 300, novos: 0, suspeitos: 0, publicadoEm: '2026-12-05T10:00:00Z', fonte: 'Jornal X', confianca: 0.9 },
    // Município oficial 10 (<50), noticiado 40 passa do acumulado histórico (25): deve descartar em ano=2026
    { id: 'oc-mag-acum', codigo: '3302502', nome: 'Magé', natureza: 'confirmado', casos: 40, novos: 0, suspeitos: 0, publicadoEm: '2026-12-05T10:00:00Z', fonte: 'Jornal Y', confianca: 0.9 },
  ],
  oficialPorMunicipio: new Map([
    ['3304557', { nome: 'Rio de Janeiro', confirmados: 80 }],
    ['3302502', { nome: 'Magé', confirmados: 10 }],
  ]),
  acumuladoPorMunicipio: new Map([
    ['3304557', 2000],
    ['3302502', 25],
  ]),
  ano: 2026,
  dataCorteOficial: '2026-12-04',
  politica: 'somar_na_janela',
});
conferir(
  consTetos.confirmados.municipios.length === 0,
  `tetos de 3x e acumulado histórico deveriam descartar desvios: ${JSON.stringify(consTetos.confirmados.municipios)}`,
);

// Juiz (worker/decisoes.ts): mesmoAno=false rebaixa para revisar<=0.5; sem fonte oficial limita confiança em 0.75:
const aiMock = (answers: Record<string, { type: string; noul: number }>) =>
  ({
    run: async () => ({ answers }),
  }) as unknown as Ai;

const entradaJuiz = {
  ocorrenciaId: 'j-1',
  municipioCodigo: '3303302',
  municipioNome: 'Niterói',
  escopo: 'municipal',
  casos: 14,
  titulo: 'Niterói soma 14 casos confirmados de mpox neste ano',
  trecho: 'Segundo levantamento, Niterói soma 14 casos confirmados de mpox.',
  publicadoEm: '2026-12-05T10:00:00Z',
  parcial: false,
};
const resOutroAno = await julgar(entradaJuiz, 0, {
  AI: aiMock({
    mesmoAssunto: { type: 'noul', noul: 0.98 },
    numeroConfere: { type: 'noul', noul: 0.96 },
    totalAcumulado: { type: 'noul', noul: 0.95 },
    mesmoAno: { type: 'noul', noul: 0.1 },
    atribuidoAFonteOficial: { type: 'noul', noul: 0.9 },
  }),
});
conferir(
  resOutroAno.decisao.veredito === 'revisar' && resOutroAno.decisao.confianca <= 0.5,
  `mesmoAno=false deveria levar para revisar com confiança<=0.5: ${JSON.stringify(resOutroAno.decisao)}`,
);
const resSemFonte = await julgar(entradaJuiz, 0, {
  AI: aiMock({
    mesmoAssunto: { type: 'noul', noul: 0.98 },
    numeroConfere: { type: 'noul', noul: 0.96 },
    totalAcumulado: { type: 'noul', noul: 0.95 },
    mesmoAno: { type: 'noul', noul: 0.95 },
    atribuidoAFonteOficial: { type: 'noul', noul: 0.2 },
  }),
});
conferir(
  resSemFonte.decisao.veredito === 'confirmada' && resSemFonte.decisao.confianca <= 0.75,
  `atribuidoAFonteOficial=false deveria limitar confiança em 0.75: ${JSON.stringify(resSemFonte.decisao)}`,
);

// Caminho HTTP da extração, sem rede: modelo sem prefixo @cf/ vai para o contrato
// chat/completions na URL recebida; falha do principal cai na reserva; falha das duas
// mantém a heurística e a rodada segue.
const fetchRede = globalThis.fetch;

function simularModelo(resposta: (modelo: string) => Response) {
  const chamadas: { modelo: string; url: string; temperatura?: number }[] = [];
  (globalThis as unknown as { fetch: typeof fetch }).fetch = async (url, init) => {
    const corpo = JSON.parse(String(init?.body ?? '{}')) as {
      model?: string;
      temperature?: number;
    };
    chamadas.push({ modelo: corpo.model ?? '', url: String(url), temperatura: corpo.temperature });
    return resposta(corpo.model ?? '');
  };
  return chamadas;
}

const respostaChat = (dados: Record<string, unknown>) =>
  new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(dados) } }] }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });

const credenciaisTeste = { chave: 'chave-de-teste', url: 'https://exemplo.test/v1/chat/completions' };
const itemHttp = {
  titulo: 'Cidade registra casos de mpox sem dizer quantos',
  descricao: 'Município do interior confirma casos da doença.',
  link: 'https://exemplo.test/http',
  fonte: 'teste',
  publicadoEm: null,
};

// Os nomes ficam presos aqui de propósito: a página de metodologia e o llms-full.txt
// os publicam, então trocar a constante sem atualizar esses textos quebra o teste.
conferir(
  MODELO_EXTRACAO === 'subq-savant-1.4',
  `MODELO_EXTRACAO deveria ser subq-savant-1.4, veio ${MODELO_EXTRACAO}`,
);
conferir(
  MODELO_EXTRACAO_RESERVA === 'llama-4-scout',
  `MODELO_EXTRACAO_RESERVA deveria ser llama-4-scout, veio ${MODELO_EXTRACAO_RESERVA}`,
);
conferir(
  !MODELO_EXTRACAO.startsWith('@cf/'),
  `MODELO_EXTRACAO (${MODELO_EXTRACAO}) sem prefixo @cf/ é o que força o caminho HTTP`,
);

// Caminho HTTP da extração, sem rede. O finally devolve o fetch real mesmo quando uma
// verificação lança, para não deixar o mock instalado no resto do arquivo.
try {
  let chamadas = simularModelo(() =>
    respostaChat({
      municipio: 'Niterói',
      casos: 88,
      casos_novos: 2,
      casos_suspeitos: 0,
      natureza: 'confirmado',
      escopo: 'municipal',
    }),
  );
  const leituraHttp = await refinarComIA(
    itemHttp,
    extrairPorHeuristica(itemHttp),
    undefined,
    MODELO_EXTRACAO,
    credenciaisTeste,
  );
  conferir(
    chamadas.length === 1 &&
      chamadas[0]?.modelo === MODELO_EXTRACAO &&
      chamadas[0]?.url === credenciaisTeste.url &&
      chamadas[0]?.temperatura === 0,
    `modelo sem prefixo @cf/ deveria sair por HTTP na EXTRACAO_URL, com temperatura 0: ${JSON.stringify(chamadas)}`,
  );
  conferir(
    leituraHttp.metodo === 'ia' &&
      leituraHttp.casos === 88 &&
      leituraHttp.casosNovos === 2 &&
      leituraHttp.municipioCodigo === '3303302',
    `leitura HTTP deveria trazer 88 casos e 2 novos de Niterói: ${JSON.stringify(leituraHttp)}`,
  );

  chamadas = simularModelo((modelo) =>
    modelo === MODELO_EXTRACAO
      ? new Response('indisponível', { status: 503 })
      : respostaChat({
          municipio: 'Maricá',
          casos: 77,
          casos_novos: 0,
          casos_suspeitos: 0,
          natureza: 'confirmado',
          escopo: 'municipal',
        }),
  );
  const comReserva = await refinarComIA(
    itemHttp,
    extrairPorHeuristica(itemHttp),
    undefined,
    MODELO_EXTRACAO,
    credenciaisTeste,
  );
  conferir(
    chamadas.length === 2 && chamadas[1]?.modelo === MODELO_EXTRACAO_RESERVA,
    `falha do principal deveria cair na reserva ${MODELO_EXTRACAO_RESERVA}: ${JSON.stringify(chamadas)}`,
  );
  conferir(
    comReserva.casos === 77 && comReserva.municipioCodigo === '3302700',
    `reserva deveria entregar 77 casos de Maricá sem quebrar a rodada: ${JSON.stringify(comReserva)}`,
  );

  chamadas = simularModelo(() => new Response('indisponível', { status: 503 }));
  const baseHttp = extrairPorHeuristica(itemHttp);
  const semModelo = await refinarComIA(itemHttp, baseHttp, undefined, MODELO_EXTRACAO, credenciaisTeste);
  conferir(
    chamadas.length === 2,
    `principal e reserva deveriam ser tentados uma vez cada: ${JSON.stringify(chamadas)}`,
  );
  conferir(
    semModelo.metodo === 'heuristica' && semModelo.casos === baseHttp.casos,
    `com as duas chamadas fora, a heurística vale e nada quebra: ${JSON.stringify(semModelo)}`,
  );

  // Sem chave nenhuma requisição sai. Quem barra é o `if (!credenciais.chave)` de
  // lerComModeloHTTP, e a guarda de refinarComIA faz o mesmo curto-circuito antes.
  // As duas não se distinguem por comportamento, então o teste prende o efeito.
  chamadas = simularModelo(() => respostaChat({ casos: 1 }));
  const semChave = await refinarComIA(itemHttp, extrairPorHeuristica(itemHttp), undefined, MODELO_EXTRACAO, {});
  conferir(
    chamadas.length === 0 && semChave.metodo === 'heuristica',
    'sem chave de extração nenhuma chamada HTTP deve sair',
  );
} finally {
  globalThis.fetch = fetchRede;
}

if (falhas.length > 0) {
  console.error(`\nFALHOU em ${falhas.length} verificação(ões):`);
  for (const f of falhas) console.error('  ' + f);
  process.exit(1);
}

console.log(`OK: ${casos.length} títulos reais, ${preservados.length} fraseados preservados, ${naoContagens.length} não-contagens e o caminho HTTP da extração (com reserva) conferidos.`);
