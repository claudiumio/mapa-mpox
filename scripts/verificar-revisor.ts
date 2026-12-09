/**
 * Prova o comportamento do segundo revisor contra um banco SQLite de verdade.
 *
 * Roda com:  node --experimental-strip-types scripts/verificar-revisor.ts
 *
 * O teste usa a mesma DDL da migração e a mesma consulta de fila que rodam em produção,
 * com um `env.AI` de mentira. O que ele confere: só a linha vigente `revisar` é lida,
 * `confirmada` e `rejeitada` ficam intocadas, a segunda opinião carrega o id da decisão
 * de origem, e a segunda execução não grava nada.
 */
import { revisarPendentes } from '../worker/revisor.ts';

const falhas: string[] = [];
const conferir = (condicao: boolean, mensagem: string) => {
  if (!condicao) falhas.push(mensagem);
};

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

function bancoNovo() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(`
    CREATE TABLE ocorrencias (
      id TEXT PRIMARY KEY,
      titulo TEXT,
      trecho TEXT,
      municipio_nome TEXT,
      casos INTEGER NOT NULL DEFAULT 0,
      casos_novos INTEGER NOT NULL DEFAULT 0,
      casos_suspeitos INTEGER NOT NULL DEFAULT 0,
      publicado_em TEXT
    );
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
    CREATE UNIQUE INDEX idx_decisoes_revisao_origem
      ON decisoes(referencia)
      WHERE escopo = 'revisao';
  `);
  return sqlite;
}

const dbDe = (sqlite: ReturnType<typeof bancoNovo>) => ({
  prepare: (sql: string) => ({
    bind: (...args: unknown[]) => ({
      all: async () => ({ results: sqlite.prepare(sql).all(...(args as never[])) }),
      first: async () => sqlite.prepare(sql).get(...(args as never[])) ?? null,
      run: async () => ({ meta: sqlite.prepare(sql).run(...(args as never[])) }),
    }),
    all: async () => ({ results: sqlite.prepare(sql).all() }),
    first: async () => sqlite.prepare(sql).get() ?? null,
    run: async () => ({ meta: sqlite.prepare(sql).run() }),
  }),
});

const insOcorrencia = `
  INSERT INTO ocorrencias (id, titulo, trecho, municipio_nome, casos, casos_novos, casos_suspeitos, publicado_em)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?)`;
const insDecisao = `
  INSERT INTO decisoes (escopo, referencia, veredito, confianca, motivo, modelo, dados, criada_em)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?)`;

/** Modelo de mentira: responde por nome da pergunta, como o clef-flash responde. */
const aiCom = (valores: Record<string, number>) =>
  ({
    run: async (_modelo: unknown, entrada: unknown) => {
      const perguntas = (entrada as { questions: Record<string, unknown> }).questions;
      const answers: Record<string, { type: string; noul: number }> = {};
      for (const nome of Object.keys(perguntas)) {
        answers[nome] = { type: 'noul', noul: valores[nome] ?? 0.95 };
      }
      return { answers };
    },
  }) as unknown as Ai;

// --- Cenário 1: fila real, com os três vereditos e uma decisão superada ---
const sqlite = bancoNovo();
sqlite.prepare(insOcorrencia).run('oc_a', 'Niterói soma 14 casos', 'trecho A', 'Niterói', 14, 0, 0, '2026-12-01T10:00:00Z');
sqlite.prepare(insOcorrencia).run('oc_b', 'São Gonçalo tem 30 casos', 'trecho B', 'São Gonçalo', 30, 0, 0, '2026-12-01T10:00:00Z');
sqlite.prepare(insOcorrencia).run('oc_c', 'Matéria sem número', 'trecho C', 'Rio de Janeiro', 0, 0, 0, '2026-12-01T10:00:00Z');
sqlite.prepare(insOcorrencia).run('oc_d', 'Duque de Caxias confirma 9 casos', 'trecho D', 'Duque de Caxias', 9, 0, 0, '2026-12-01T10:00:00Z');

// oc_a: revisar (id 1) superada por outro revisar (id 2). Só a 2 é vigente.
sqlite.prepare(insDecisao).run('ocorrencia', 'oc_a', 'revisar', 0.4, 'revisar antigo', 'regras+d1.2-ultra', '{"casos":14}', '2026-12-01T10:00:01Z');
sqlite.prepare(insDecisao).run('ocorrencia', 'oc_a', 'revisar', 0.45, 'número não aparece', 'regras+d1.2-ultra', '{"casos":14}', '2026-12-01T10:00:02Z');
// oc_b: revisar (id 3) superada por confirmada (id 4). Não pode ser tocada.
sqlite.prepare(insDecisao).run('ocorrencia', 'oc_b', 'revisar', 0.5, 'revisar antigo', 'regras+d1.2-ultra', '{"casos":30}', '2026-12-01T10:00:03Z');
sqlite.prepare(insDecisao).run('ocorrencia', 'oc_b', 'confirmada', 0.9, 'reconciliada', 'regras+d1.2-ultra', '{"casos":30}', '2026-12-01T10:00:04Z');
// oc_c: rejeitada (id 5). Intocada.
sqlite.prepare(insDecisao).run('ocorrencia', 'oc_c', 'rejeitada', 0.9, 'sem número', 'regras', '{"casos":0}', '2026-12-01T10:00:05Z');
// oc_d: revisar (id 6) vigente, mas o juiz já caiu no clef-flash.
sqlite.prepare(insDecisao).run('ocorrencia', 'oc_d', 'revisar', 0.5, 'número ambíguo', 'regras+@cf/cloudflare/clef-flash', '{"casos":9}', '2026-12-01T10:00:06Z');

const db = dbDe(sqlite);
const saida = await revisarPendentes({ DB: db as unknown as D1Database, AI: aiCom({ numeroConfere: 0.9 }) }, 20);
conferir(saida.revisadas === 2, `deveria revisar 2 decisões vigentes em revisar, revisou ${saida.revisadas}`);

const linhas = sqlite
  .prepare(`SELECT referencia, veredito, confianca, modelo, dados FROM decisoes WHERE escopo = 'revisao' ORDER BY id`)
  .all() as { referencia: string; veredito: string; confianca: number; modelo: string; dados: string }[];
conferir(linhas.length === 2, `deveria haver 2 linhas de revisão, há ${linhas.length}`);
conferir(
  linhas.map((l) => l.referencia).sort().join(',') === '2,6',
  `a revisão deveria apontar para as decisões vigentes 2 e 6: ${linhas.map((l) => l.referencia).join(',')}`,
);
conferir(
  linhas.every((l) => l.modelo === 'revisor+@cf/cloudflare/clef-flash'),
  `o modelo da revisão deveria ser próprio: ${linhas.map((l) => l.modelo).join(',')}`,
);
conferir(
  linhas.every((l) => l.veredito === 'revisar' && l.confianca <= 0.5),
  `revisão nunca promove: veredito revisar com confiança<=0.5: ${JSON.stringify(linhas.map((l) => [l.veredito, l.confianca]))}`,
);
const dadosA = JSON.parse((linhas.find((l) => l.referencia === '2') ?? { dados: '{}' }).dados);
conferir(dadosA.revisadoDe === 2, `dados.revisadoDe deveria ser o id 2: ${dadosA.revisadoDe}`);
conferir(dadosA.parcial === false, `a decisão de total acumulado não é parcial: ${dadosA.parcial}`);
conferir(
  dadosA.concordaComJuiz === false,
  `parecer que sustenta o número diverge do juiz: ${dadosA.concordaComJuiz}`,
);
const dadosD = JSON.parse((linhas.find((l) => l.referencia === '6') ?? { dados: '{}' }).dados);
conferir(
  dadosD.modeloIndependente === false,
  `quando o juiz já usa clef-flash a linha precisa dizer que o modelo não é independente: ${dadosD.modeloIndependente}`,
);

const intocadas = sqlite
  .prepare(`SELECT id, veredito FROM decisoes WHERE escopo <> 'revisao' ORDER BY id`)
  .all() as { id: number; veredito: string }[];
conferir(
  intocadas.length === 6 && intocadas[3].veredito === 'confirmada' && intocadas[4].veredito === 'rejeitada',
  `nenhuma decisão do juiz pode ser alterada: ${JSON.stringify(intocadas)}`,
);

// --- Cenário 2: idempotência ---
const segunda = await revisarPendentes({ DB: db as unknown as D1Database, AI: aiCom({ numeroConfere: 0.9 }) }, 20);
const total = (sqlite.prepare(`SELECT COUNT(*) AS n FROM decisoes WHERE escopo = 'revisao'`).get() as { n: number }).n;
conferir(segunda.revisadas === 0 && total === 2, `a segunda execução não pode gravar nada: revisadas=${segunda.revisadas}, total=${total}`);

// --- Cenário 3: parecer que corrobora a dúvida fica em revisar com confiança baixa ---
const sqlite2 = bancoNovo();
sqlite2.prepare(insOcorrencia).run('oc_e', 'Niterói: 44 casos', 'trecho E', 'Niterói', 44, 0, 0, '2026-12-02T10:00:00Z');
sqlite2.prepare(insDecisao).run('ocorrencia', 'oc_e', 'revisar', 0.45, 'número não aparece', 'regras+d1.2-ultra', '{"casos":44}', '2026-12-02T10:00:01Z');
const db2 = dbDe(sqlite2);
await revisarPendentes({ DB: db2 as unknown as D1Database, AI: aiCom({ numeroConfere: 0.1 }) }, 20);
const divergente = sqlite2
  .prepare(`SELECT veredito, confianca, dados FROM decisoes WHERE escopo = 'revisao'`)
  .get() as { veredito: string; confianca: number; dados: string } | undefined;
conferir(
  divergente?.veredito === 'revisar' && divergente.confianca <= 0.5,
  `numeroConfere baixo deveria manter revisar com confiança<=0.5: ${JSON.stringify(divergente)}`,
);
conferir(
  JSON.parse(divergente?.dados ?? '{}').concordaComJuiz === true,
  `manter revisar concorda com o juiz: ${divergente?.dados}`,
);

// --- Cenário 4: sem binding de IA não grava segunda opinião inventada ---
const sqlite3 = bancoNovo();
sqlite3.prepare(insOcorrencia).run('oc_f', 'Niterói: 12 casos', 'trecho F', 'Niterói', 12, 0, 0, '2026-12-03T10:00:00Z');
sqlite3.prepare(insDecisao).run('ocorrencia', 'oc_f', 'revisar', 0.45, 'número não aparece', 'regras+d1.2-ultra', '{"casos":12}', '2026-12-03T10:00:01Z');
const db3 = dbDe(sqlite3);
const semIA = await revisarPendentes({ DB: db3 as unknown as D1Database }, 20);
conferir(
  semIA.revisadas === 0 && semIA.semParecer === 1 &&
    (sqlite3.prepare(`SELECT COUNT(*) AS n FROM decisoes WHERE escopo = 'revisao'`).get() as { n: number }).n === 0,
  `sem IA não pode haver linha de revisão: ${JSON.stringify(semIA)}`,
);

// --- Cenário 5: /api/decisions devolve a segunda opinião junto da decisão de origem ---
const { listarDecisoes } = await import('../worker/decisoes.ts');
const api = await listarDecisoes({ DB: db as unknown as D1Database }, 50);
type Item = { id: number; escopo: string; referencia: string | null; revisao: { dados: Record<string, unknown> | null; modelo: string } | null };
const itens = api.itens as Item[];
const origemA = itens.find((i) => i.escopo === 'ocorrencia' && i.referencia === 'oc_a');
conferir(Boolean(origemA?.revisao), `a decisão vigente de oc_a deveria vir com revisao: ${JSON.stringify(origemA)}`);
conferir(
  origemA?.revisao?.dados?.revisadoDe === 2 && origemA?.revisao?.modelo === 'revisor+@cf/cloudflare/clef-flash',
  `a revisão anexada deveria ser a da decisão 2: ${JSON.stringify(origemA?.revisao)}`,
);
const origemB = itens.find((i) => i.escopo === 'ocorrencia' && i.referencia === 'oc_b');
conferir(origemB?.revisao === null, `decisão vigente confirmada não tem segunda opinião: ${JSON.stringify(origemB?.revisao)}`);
conferir(
  api.resumo.total === 4 && api.resumo.revisar === 2 && api.resumo.confirmadas === 1 && api.resumo.rejeitadas === 1,
  `o resumo continua medindo só a cadeia ocorrencia: ${JSON.stringify(api.resumo)}`,
);

// --- Cenário 6: segunda opinião de decisão fora da janela recente continua na API ---
// `limite = 2` devolve só as duas últimas ocorrências; a decisão 1 (revisar, antiga) fica
// fora da janela e, mesmo assim, precisa aparecer com a segunda opinião anexada.
const sqlite4 = bancoNovo();
sqlite4.prepare(insOcorrencia).run('oc_g', 'Velha matéria: 21 casos', 'trecho G', 'Niterói', 21, 0, 0, '2026-11-10T10:00:00Z');
sqlite4.prepare(insOcorrencia).run('oc_h', 'Nova matéria: 3 casos', 'trecho H', 'Niterói', 3, 0, 0, '2026-12-05T10:00:00Z');
sqlite4.prepare(insOcorrencia).run('oc_i', 'Outra nova: 4 casos', 'trecho I', 'Magé', 4, 0, 0, '2026-12-06T10:00:00Z');
sqlite4.prepare(insDecisao).run('ocorrencia', 'oc_g', 'revisar', 0.45, 'número não aparece', 'regras+d1.2-ultra', '{"casos":21}', '2026-11-10T10:00:01Z');
sqlite4.prepare(insDecisao).run('ocorrencia', 'oc_h', 'confirmada', 0.9, 'ok', 'regras+d1.2-ultra', '{"casos":3}', '2026-12-05T10:00:01Z');
sqlite4.prepare(insDecisao).run('ocorrencia', 'oc_i', 'confirmada', 0.9, 'ok', 'regras+d1.2-ultra', '{"casos":4}', '2026-12-06T10:00:01Z');
const db4 = dbDe(sqlite4);
await revisarPendentes({ DB: db4 as unknown as D1Database, AI: aiCom({ numeroConfere: 0.1 }) }, 20);
const apiJanela = await listarDecisoes({ DB: db4 as unknown as D1Database }, 2);
const itensJanela = apiJanela.itens as Item[];
const antiga = itensJanela.find((i) => i.id === 1);
conferir(Boolean(antiga), `a decisão vigente em revisar fora da janela precisa aparecer: ${JSON.stringify(itensJanela.map((i) => i.id))}`);
conferir(Boolean(antiga?.revisao), `a segunda opinião dela precisa vir anexada: ${JSON.stringify(antiga)}`);
conferir(
  itensJanela.length === 3,
  `a janela de 2 não pode inflar: deveria devolver 2 recentes mais a pendente: ${JSON.stringify(itensJanela.map((i) => [i.id, i.referencia]))}`,
);
conferir(
  apiJanela.resumo.total === 3 && apiJanela.resumo.revisar === 1,
  `o resumo não muda com a janela: ${JSON.stringify(apiJanela.resumo)}`,
);

if (falhas.length > 0) {
  console.error(`\nFALHOU em ${falhas.length} verificação(ões):`);
  for (const f of falhas) console.error('  ' + f);
  process.exit(1);
}
console.log('OK: fila vigente `revisar`, guarda de veredito, idempotência, parecer divergente e ausência de IA conferidos.');
