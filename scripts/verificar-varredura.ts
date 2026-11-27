/**
 * Confere que a página da varredura do Sinan é gravada num batch só.
 *
 * Roda com:  pnpm test:varredura
 *
 * A contagem da página em `sinan_serie_nova` é SOMA: cada página acrescenta os
 * registros dela ao preparo, porque a série publicada só é trocada no fim da
 * passagem. Enquanto a série era gravada antes e o progresso (`sinan_sync.pagina`)
 * depois, uma falha na gravação do progresso deixava a página somada sem avançar a
 * página: a invocação seguinte lia o mesmo offset, somava de novo, e a série passava a
 * contar mais casos que o acumulado — sem erro nenhum no caminho.
 *
 * O teste roda `sincronizarPagina` contra um D1 falso que apenas anota o que foi
 * enviado, e exige que a contagem da página e o avanço do progresso cheguem no mesmo
 * `batch`. Também confere que a última página entra no batch da publicação.
 */
import { sincronizarPagina } from '../worker/sinan.ts';

interface Instrucao {
  sql: string;
  parametros: unknown[];
}

/** D1 falso: registra instruções e batches, sem executar SQL. */
function bancoFalso(estadoInicial: Record<string, unknown> | null) {
  const batches: Instrucao[][] = [];
  const soltas: Instrucao[] = [];

  const preparar = (sql: string) => {
    const pronto = {
      sql,
      parametros: [] as unknown[],
      bind: (...parametros: unknown[]) => {
        pronto.parametros = parametros;
        return pronto;
      },
      first: async () => {
        if (sql.includes('FROM sinan_sync')) return estadoInicial;
        if (sql.includes('FROM sinan_estado')) return { lidos: 0 };
        if (sql.includes('sqlite_master')) return { name: 'sinan_perfil' };
        return null;
      },
      all: async () => ({ results: [] }),
      run: async () => {
        soltas.push(pronto);
        return { meta: { changes: 1 } };
      },
    };
    return pronto;
  };

  return {
    db: {
      prepare: preparar,
      batch: async (instrucoes: Instrucao[]) => {
        batches.push(instrucoes);
        return instrucoes.map(() => ({ meta: { changes: 1 } }));
      },
    } as unknown as D1Database,
    batches,
    soltas,
  };
}

const falhas: string[] = [];
function conferir(condicao: boolean, mensagem: string): void {
  if (!condicao) falhas.push(mensagem);
}

const registro = (municipio: string, notificacao: string) => ({
  co_uf_res: '33',
  id_mn_resi: municipio,
  classi_fin: '1',
  dt_sin_pri: notificacao,
  dt_notific: notificacao,
});

/** Página cheia: a varredura avança e o progresso é gravado com a série. */
let paginaServida = 0;
const urlsPedidas: string[] = [];
const paginaCheia = Array.from({ length: 1000 }, () => registro('330455', '2026-05-06'));

const meio = bancoFalso({
  passagem: 'passagem-de-teste',
  pagina: 3,
  acumulado: '{}',
  por_ano: '{}',
  por_perfil: '{}',
  notificacoes_rj: 0,
  registros_lidos: 3000,
  tentativas: 0,
  lacunas: 0,
});

globalThis.fetch = (async (entrada: RequestInfo | URL) => {
  paginaServida += 1;
  urlsPedidas.push(String(entrada));
  return new Response(JSON.stringify({ mpox: paginaCheia }), { status: 200 });
}) as typeof fetch;

const resultadoMeio = await sincronizarPagina({ DB: meio.db });

const offsetPedido = new URL(urlsPedidas[0] ?? 'http://x').searchParams.get('offset');
conferir(
  offsetPedido === '3000',
  `a página 3 devia pedir offset=3000 (offset da API é linha, não página), pediu ${offsetPedido}`,
);

conferir(resultadoMeio.acao === 'processada', `página cheia devia processar, veio ${resultadoMeio.acao}`);
conferir(meio.batches.length === 1, `esperado 1 batch na página do meio, veio ${meio.batches.length}`);
conferir(meio.soltas.length === 0, `nada devia ser gravado fora do batch, veio ${meio.soltas.length} instrução(ões)`);

const batchMeio = meio.batches[0] ?? [];
const serieNoMeio = batchMeio.filter((i) => i.sql.includes('INSERT INTO sinan_serie_nova'));
const progressoNoMeio = batchMeio.filter((i) => i.sql.includes('INSERT INTO sinan_sync'));
conferir(serieNoMeio.length > 0, 'a página do meio não gravou a série no batch');
conferir(
  progressoNoMeio.length === 1,
  `esperado 1 gravação de progresso no batch, veio ${progressoNoMeio.length}`,
);
conferir(
  batchMeio[batchMeio.length - 1] === progressoNoMeio[0],
  'o progresso não fechou o batch: a série podia ser gravada sem ele',
);
conferir(
  Number(progressoNoMeio[0]?.parametros[1]) === 4,
  `o progresso devia avançar para a página 4, veio ${progressoNoMeio[0]?.parametros[1]}`,
);

/** Última página: a contagem dela entra no batch da publicação, não em outro. */
let paginaCurta = 0;
const paginaFinal = Array.from({ length: 12 }, () => registro('330455', '2026-05-06'));
const fim = bancoFalso({
  passagem: 'passagem-de-teste',
  pagina: 7,
  acumulado: JSON.stringify({ '330455': { c: 2000, p: 0, d: 0, a: 0, n: 7800, o: 0, h: 0, u: 0, enc: 0, enc60: 0, aber: 0 } }),
  por_ano: JSON.stringify({
    '330455|2026': { ano: 2026, c: 2000, p: 0, d: 0, a: 0, n: 7800, o: 0, h: 0, u: 0, enc: 0, enc60: 0, aber: 0 },
  }),
  por_perfil: JSON.stringify({ '330455|2026|M|30-39': 1200 }),
  notificacoes_rj: 7800,
  registros_lidos: 75000,
  tentativas: 0,
  lacunas: 0,
});
globalThis.fetch = (async () => {
  paginaCurta += 1;
  return new Response(JSON.stringify({ mpox: paginaFinal }), { status: 200 });
}) as typeof fetch;

const resultadoFim = await sincronizarPagina({ DB: fim.db });

conferir(resultadoFim.acao === 'finalizada', `última página devia finalizar, veio ${resultadoFim.acao}`);
conferir(fim.batches.length === 1, `esperado 1 batch na publicação, veio ${fim.batches.length}`);
// Fora do batch só pode ficar a limpeza do progresso, depois de publicado.
conferir(
  fim.soltas.every((i) => i.sql.includes('DELETE FROM sinan_sync')),
  `a publicação gravou fora do batch: ${fim.soltas.map((i) => i.sql.split('\n')[0]).join(' | ')}`,
);
const batchFim = fim.batches[0] ?? [];
conferir(
  batchFim.some((i) => i.sql.includes('INSERT INTO sinan_serie_nova')),
  'a última página não entrou no batch da publicação',
);
conferir(
  batchFim.some((i) => i.sql.includes('INSERT INTO sinan_estado_ano SELECT')),
  'a publicação não trocou as tabelas por ano',
);
conferir(
  batchFim.some((i) => i.sql.includes('INSERT INTO sinan_estado ')),
  'a publicação não gravou o estado acumulado',
);

console.log(`páginas servidas: ${paginaServida + paginaCurta}`);
console.log(`instruções no batch da última publicação: ${batchFim.length}`);

if (falhas.length > 0) {
  console.error(`\nFALHOU em ${falhas.length} verificação(ões):`);
  for (const falha of falhas) console.error('  ' + falha);
  process.exit(1);
}

console.log('\nOK: página, progresso e publicação são gravados no mesmo batch.');
