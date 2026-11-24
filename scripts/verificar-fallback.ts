/**
 * Prova que o painel continua entregando dado quando o banco falha.
 *
 * Roda com:  node --experimental-strip-types scripts/verificar-fallback.ts
 *
 * O teste não simula a falha por dentro do código: ele troca o binding DB por um que
 * lança em qualquer consulta, e substitui a Cache API por uma em memória. Se o
 * fallback não existisse, o segundo pedido devolveria 500.
 */
import worker from '../worker/index.ts';

const store = new Map<string, Response>();

// Cache API mínima, com a mesma semântica usada pela rota: match por URL e put que
// respeita o Cache-Control de longa duração usado pela cópia de segurança.
// SAFETY: no runtime do Workers existe um `caches` global; o tipo do Node não o
// declara. O objeto abaixo implementa o subconjunto que a rota usa: match, put e
// delete.
(globalThis as unknown as { caches: unknown }).caches = {
  default: {
    async match(req: Request) {
      const guardado = store.get(req.url);
      return guardado ? new Response(guardado.body, guardado) : undefined;
    },
    async put(req: Request, res: Response) {
      store.set(req.url, new Response(res.clone().body, res));
    },
    async delete(req: Request) {
      return store.delete(req.url);
    },
  },
};

const respostaVazia = () => new Response(JSON.stringify({ resultados: [] }), { status: 200 });

const envOk = () => ({
  ASSETS: { fetch: async () => respostaVazia() },
  COLLECT_TOKEN: 'x',
  DB: dbFalso(false),
});

const envQuebrado = () => ({
  ASSETS: { fetch: async () => respostaVazia() },
  COLLECT_TOKEN: 'x',
  DB: dbFalso(true),
});

/**
 * D1 de mentira. Responde às consultas que a rota do painel faz, com números
 * coerentes, e falha em tudo quando `quebrado` é verdadeiro.
 */
function dbFalso(quebrado: boolean) {
  const falhar = () => {
    throw new Error('D1 indisponível (simulado)');
  };

  const municipios = [
    { codigo: '3304557', nome: 'Rio de Janeiro', confirmados: 1506, notificacoes: 4799, populacao: 6747815, provaveis: 42, descartados: 2943, semClassificacao: 380, obitos: 4, hospitalizados: 67, emUti: 12, encerrados: 2001, encerrados60d: 1964, semEncerramento: 0, atualizadoEm: '2026-09-08' },
    { codigo: '3303302', nome: 'Niterói', confirmados: 110, notificacoes: 413, populacao: 515317, provaveis: 6, descartados: 273, semClassificacao: 24, obitos: 1, hospitalizados: 6, emUti: 1, encerrados: 165, encerrados60d: 159, semEncerramento: 0, atualizadoEm: '2026-09-08' },
  ];

  const respostas: Record<string, unknown> = {};
  respostas['sinan_municipios'] = municipios;
  respostas['sinan_estado'] = {
    confirmados: 2061,
    provaveis: 64,
    notificacoes: 7898,
    registrosNacionais: 75417,
    comLacunas: 0,
    concluidaEm: '2026-09-08T00:00:00Z',
    descartados: 5488,
    semClassificacao: 579,
    obitos: 5,
    hospitalizados: 107,
    emUti: 27,
    encerrados: 2715,
    encerrados60d: 2645,
    semEncerramento: 0,
  };
  respostas['sinan_sync'] = null;

  function prepare(sql: string) {
    const exec = () => {
      if (quebrado) falhar();
      if (sql.includes('FROM decisoes') || sql.includes('FROM ocorrencias') || sql.includes('FROM execucoes')) {
        return { results: [], first: () => null };
      }
      if (sql.includes('sinan_municipios')) return { results: municipios, first: () => municipios[0] };
      if (sql.includes('sinan_serie')) {
        return {
          results: [
            { ano: 2026, semana: 34, confirmados: 8, notificacoes: 21 },
            { ano: 2026, semana: 35, confirmados: 0, notificacoes: 12 },
          ],
          first: () => null,
        };
      }
      if (sql.includes('sinan_estado')) {
        return { results: [respostas['sinan_estado']], first: () => respostas['sinan_estado'] };
      }
      return { results: [], first: () => null };
    };

    // Fabrica em vez de objeto auto-referente: o stub ignora os valores passados a
    // bind, então devolver uma instrução equivalente é suficiente e evita um objeto
    // que só existe para se apontar.
    const criar = (): {
      bind: (...valores: unknown[]) => unknown;
      all: () => Promise<unknown>;
      first: () => Promise<unknown>;
      run: () => Promise<unknown>;
    } => ({
      bind: () => criar(),
      all: async () => exec(),
      first: async () => exec().first(),
      run: async () => {
        if (quebrado) falhar();
        return { meta: { changes: 1 } };
      },
    });

    return criar();
  }

  return {
    prepare: (sql: string) => {
      if (quebrado) falhar();
      return prepare(sql);
    },
    batch: async () => {
      if (quebrado) falhar();
      return [];
    },
  };
}

/**
 * Contexto de execução de mentira, que guarda as promessas passadas a waitUntil para
 * o teste poder esperá-las. Devolve `esperar` separado justamente para o teste não
 * precisar converter o contexto de volta a cada uso.
 */
function contexto(): { ctx: ExecutionContext; esperar: () => Promise<unknown> } {
  const tarefas: Promise<unknown>[] = [];
  // SAFETY: o Worker só usa `waitUntil`; os demais campos existem para o tipo bater.
  const ctx = {
    waitUntil: (p: Promise<unknown>) => tarefas.push(p),
    passThroughOnException: () => {},
    props: {},
  } as unknown as ExecutionContext;
  return { ctx, esperar: () => Promise.allSettled(tarefas) };
}

const falhas: string[] = [];
const conferir = (condicao: boolean, mensagem: string) => {
  if (!condicao) falhas.push(mensagem);
};

// 1. Pedido com banco funcionando: deve popular a cópia de segurança.
const c1 = contexto();
const ok = await worker.fetch(
  new Request('https://mpox.aeglelabs.dev/api/painel'),
  envOk() as never,
  c1.ctx,
);
await c1.esperar();

conferir(ok.status === 200, `pedido normal deveria dar 200, deu ${ok.status}`);
conferir(ok.headers.get('X-Dados') === null, 'pedido normal não deveria vir marcado como último válido');
const corpoOk = (await ok.json()) as { oficial?: { estado?: { confirmados?: number } } };
conferir(corpoOk.oficial?.estado?.confirmados === 2061, 'pedido normal deveria trazer 2.061 confirmados');

const copias = [...store.keys()].filter((k) => k.includes('__ultimo-painel'));
conferir(copias.length === 1, `esperava uma cópia de segurança, achei ${copias.length}`);

// Expira só o cache curto, preservando a cópia de segurança. Sem isso, o segundo
// pedido nem toca no banco: o cache de 60 s responde antes, e o teste não exercita
// o caminho de contingência.
for (const chave of [...store.keys()]) {
  if (!chave.includes('__ultimo-painel')) store.delete(chave);
}

// 2. Pedido com o banco fora: deve servir a cópia, não 500.
const c2 = contexto();
const quebrado = await worker.fetch(
  new Request('https://mpox.aeglelabs.dev/api/painel'),
  envQuebrado() as never,
  c2.ctx,
);

conferir(quebrado.status === 200, `com banco fora deveria dar 200, deu ${quebrado.status}`);
conferir(
  quebrado.headers.get('X-Dados') === 'ultimo-valido',
  'a resposta de contingência deveria vir marcada com X-Dados: ultimo-valido',
);
conferir(
  quebrado.headers.get('Cache-Control') === 'no-store',
  'a resposta de contingência não pode ser cacheada',
);

const corpoQuebrado = (await quebrado.json()) as { oficial?: { estado?: { confirmados?: number } } };
conferir(
  corpoQuebrado.oficial?.estado?.confirmados === 2061,
  `a contingência deveria repetir os 2.061, veio ${corpoQuebrado.oficial?.estado?.confirmados}`,
);

// 3. Sem cópia de segurança, o erro precisa aparecer — não pode inventar dado.
store.clear();
const c3 = contexto();
const semCopia = await worker.fetch(
  new Request('https://mpox.aeglelabs.dev/api/painel'),
  envQuebrado() as never,
  c3.ctx,
);
conferir(
  semCopia.status === 500,
  `sem cópia deveria dar 500, deu ${semCopia.status}`,
);

// 4. Método errado continua sendo recusado com Allow.
const c4 = contexto();
const metodo = await worker.fetch(
  new Request('https://mpox.aeglelabs.dev/api/painel', { method: 'POST' }),
  envOk() as never,
  c4.ctx,
);
conferir(metodo.status === 405, `POST deveria dar 405, deu ${metodo.status}`);
conferir(metodo.headers.get('Allow') === 'GET', 'o 405 precisa dizer qual método é aceito');

if (falhas.length > 0) {
  console.error(`\nFALHOU em ${falhas.length} verificação(ões):`);
  for (const f of falhas) console.error('  ' + f);
  process.exit(1);
}

console.log('OK: com o banco fora, o painel serve o último válido e se identifica;');
console.log('    sem cópia de segurança, devolve 500 em vez de inventar número.');
