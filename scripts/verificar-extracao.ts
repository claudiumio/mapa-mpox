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
} from '../worker/coletor.ts';
import { avaliarPorRegras, listarDecisoes } from '../worker/decisoes.ts';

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

if (falhas.length > 0) {
  console.error(`\nFALHOU em ${falhas.length} verificação(ões):`);
  for (const f of falhas) console.error('  ' + f);
  process.exit(1);
}

console.log(`OK: ${casos.length} títulos reais, ${preservados.length} fraseados preservados e ${naoContagens.length} não-contagens conferidos.`);
