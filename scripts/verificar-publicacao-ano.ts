/**
 * Confere o recorte por ano da publicação do Sinan.
 *
 * Roda com:  pnpm test:publicacao-ano
 *
 * Em 26/11/2026 02:05 UTC o painel perdeu 2025 e 2026: o progresso da varredura
 * (`sinan_sync.por_ano`) congelou nas primeiras páginas enquanto o acumulado ia até
 * o fim, e a publicação trocou as tabelas por ano por esse retrato parcial — 58
 * notificações contra 7.898 acumuladas. O teste monta os dois estados direto (um
 * completo, com 2022 a 2026, e um parcial) e verifica o que a publicação faria com
 * cada um: as linhas por ano do estado completo e a recusa do parcial, que antes
 * substituía o que estava no ar sem nenhuma checagem.
 */
import { MUNICIPIOS } from '../worker/municipios.ts';
import { planejarAnual, podePublicar } from '../worker/sinan.ts';

type Contagem = {
  c: number;
  p: number;
  d: number;
  a: number;
  n: number;
  o: number;
  h: number;
  u: number;
  enc: number;
  enc60: number;
  aber: number;
};

const vazio = (): Contagem => ({ c: 0, p: 0, d: 0, a: 0, n: 0, o: 0, h: 0, u: 0, enc: 0, enc60: 0, aber: 0 });

/** Municípios com caso em cada ano; o resto precisa aparecer com zero. */
const CASOS_POR_ANO: Record<number, { codigo6: string; c: number; n: number }[]> = {
  2022: [
    { codigo6: '330455', c: 3, n: 40 },
    { codigo6: '330330', c: 1, n: 12 },
  ],
  2023: [{ codigo6: '330455', c: 5, n: 25 }],
  2024: [
    { codigo6: '330455', c: 8, n: 60 },
    { codigo6: '330490', c: 200, n: 700 },
  ],
  2025: [
    { codigo6: '330455', c: 60, n: 300 },
    { codigo6: '330490', c: 40, n: 120 },
  ],
  2026: [
    { codigo6: '330455', c: 70, n: 320 },
    { codigo6: '330330', c: 30, n: 90 },
    { codigo6: '330490', c: 12, n: 98 },
  ],
};

const falhas: string[] = [];

function conferir(condicao: boolean, mensagem: string): void {
  if (!condicao) falhas.push(mensagem);
}

const porAno: Record<string, Contagem & { ano: number }> = {};
const total = vazio();

for (const [anoTexto, casos] of Object.entries(CASOS_POR_ANO)) {
  const ano = Number(anoTexto);
  for (const caso of casos) {
    const contagem = { ...vazio(), ano, c: caso.c, n: caso.n };
    porAno[`${caso.codigo6}|${ano}`] = contagem;
    total.c += caso.c;
    total.n += caso.n;
  }
}

// Acumulado completo: as mesmas notificações do recorte por ano, mais as sem data de
// início de sintomas, que entram no acumulado mas não em ano nenhum.
total.n += 7;
total.c += 1;

const plano = planejarAnual(porAno, total);
if (!plano) {
  console.error('FALHOU: o recorte completo foi recusado pela guarda de publicação.');
  process.exit(1);
}

conferir(
  plano.anos.join(',') === '2022,2023,2024,2025,2026',
  `anos publicados: esperado 2022..2026, veio ${plano.anos.join(',') || '(nenhum)'}`,
);

const estadoPorAno = new Map(plano.estado.map((linha) => [linha.ano, linha.contagem]));
for (const [anoTexto, casos] of Object.entries(CASOS_POR_ANO)) {
  const ano = Number(anoTexto);
  const esperadoC = casos.reduce((soma, caso) => soma + caso.c, 0);
  const esperadoN = casos.reduce((soma, caso) => soma + caso.n, 0);
  const publicado = estadoPorAno.get(ano);
  conferir(
    publicado?.c === esperadoC && publicado?.n === esperadoN,
    `estado ${ano}: esperado ${esperadoC} confirmados e ${esperadoN} notificações, veio ` +
      `${publicado?.c ?? 'sem linha'}/${publicado?.n ?? 'sem linha'}`,
  );
  const linhasDoAno = plano.municipios.filter((linha) => linha.ano === ano);
  conferir(
    linhasDoAno.length === MUNICIPIOS.length,
    `municípios de ${ano}: esperado ${MUNICIPIOS.length} (inclusive sem caso), veio ${linhasDoAno.length}`,
  );
}

// Município sem caso no ano corrente precisa existir com zero: sem a linha ele some
// do seletor e fica sem denominador populacional.
const semCasoEm2026 = plano.municipios.find(
  (linha) => linha.ano === 2026 && !CASOS_POR_ANO[2026].some((caso) => linha.codigo.endsWith(caso.codigo6)),
);
conferir(
  semCasoEm2026 !== undefined && semCasoEm2026.contagem.c === 0 && semCasoEm2026.contagem.n === 0,
  'município sem caso em 2026 não foi publicado com zero',
);

// O retrato que estava no ar em 26/11: 58 notificações nas primeiras páginas, contra
// 7.898 acumuladas. A guarda tem que recusar, e a publicação anterior fica intacta.
const parcial: Record<string, Contagem & { ano: number }> = {
  '330455|2022': { ...vazio(), ano: 2022, c: 11, n: 52 },
  '330455|2023': { ...vazio(), ano: 2023, n: 3, a: 3 },
  '330455|2024': { ...vazio(), ano: 2024, n: 3, a: 3 },
};
const acumuladoReal = { ...vazio(), c: 2061, n: 7898 };
conferir(
  planejarAnual(parcial, acumuladoReal) === null,
  'o recorte parcial de 58 notificações contra 7.898 acumuladas foi aceito para publicação',
);

// Logo acima do piso a publicação passa: 90% é mínimo, não teto.
const acimaDoPiso = { ...vazio(), ano: 2026, c: 90, n: 950 };
const cobertura = { ...vazio(), n: 1000 };
conferir(
  planejarAnual({ '330455|2026': acimaDoPiso }, cobertura) !== null,
  'o recorte com cobertura acima da fração mínima foi recusado',
);

console.log(`anos conferidos: ${plano.anos.length}`);
console.log(`linhas municipais conferidas: ${plano.municipios.length}`);
console.log(`notificações no acumulado sintético: ${total.n}`);

// Guarda da publicação: a varredura só substitui a anterior se o que ela viu for
// compatível com o que está no ar. O caso de 27/11/2026 lia 84.000 registros (a fonte
// tem 75.417, com páginas cheias servidas além do fim) e ao mesmo tempo acumulava
// 7.056 notificações do RJ contra 7.898 na fonte: passava pelo critério antigo, que só
// olhava o total nacional, e publicaria a perda de 842 notificações e 206 confirmados.
const publicada = { lidos: 75417, rj: 7898, concluidaEm: new Date(Date.now() - 3600000).toISOString() };
/** Mesmo patamar, publicado há dois dias e meio: o teto já cedeu. */
const publicadaAntiga = { ...publicada, concluidaEm: new Date(Date.now() - 60 * 3600000).toISOString() };

const bancoCom = (anterior: { lidos: number; rj: number; concluidaEm: string } | null) =>
  ({
    DB: {
      prepare: () => ({ first: async () => anterior }),
    },
  }) as unknown as { DB: D1Database };

const guarda = async (
  anterior: { lidos: number; rj: number; concluidaEm: string } | null,
  varredura: { registrosLidos: number; notificacoesRj: number },
) => podePublicar(bancoCom(anterior), varredura);

conferir(
  (await guarda(publicada, { registrosLidos: 84000, notificacoesRj: 7056 })) === false,
  'a varredura de 84.000 registros com 7.056 notificações do RJ foi aceita, e ela perde 842 notificações',
);
// O mesmo CDN que apaga páginas pode repeti-las: 84.000 registros contra uma base de
// 75.417 é leitura além do fim, e também não pode substituir o que está no ar.
conferir(
  (await guarda(publicada, { registrosLidos: 84000, notificacoesRj: 7898 })) === false,
  'a varredura que leu 84.000 registros de uma base de 75.417 foi aceita',
);
conferir(
  (await guarda(publicada, { registrosLidos: 75417, notificacoesRj: 9200 })) === false,
  'a varredura com 9.200 notificações do RJ contra 7.898 publicadas foi aceita',
);
conferir(
  (await guarda(publicada, { registrosLidos: 75417, notificacoesRj: 7898 })) === true,
  'a varredura que reproduz exatamente a fonte foi recusada',
);
conferir(
  (await guarda(publicada, { registrosLidos: 80000, notificacoesRj: 7600 })) === true,
  'a varredura com crescimento normal (96% das notificações) foi recusada',
);
conferir(
  (await guarda(null, { registrosLidos: 10, notificacoesRj: 1 })) === true,
  'a primeira publicação, sem dado anterior, foi recusada',
);

// Nenhum dos dois lados cede sozinho: crescer de uma vez (lote atrasado entrando) ou
// encolher (duplicados removidos na origem) só se resolve com alguém conferindo a fonte.
// O congelamento não é silencioso: cada passagem recusada deixa uma linha
// `[publicacao] varredura descartada` no log, e a vigilância da data publicada é a
// CLA-11 (PR #17).
conferir(
  (await guarda(publicadaAntiga, { registrosLidos: 90000, notificacoesRj: 9200 })) === false,
  'a varredura acima do teto foi aceita só porque a publicação estava velha',
);
conferir(
  (await guarda(publicadaAntiga, { registrosLidos: 60000, notificacoesRj: 6500 })) === false,
  'a varredura que perdeu 18% dos registros foi aceita só porque a publicação estava velha',
);
conferir(
  (await guarda(publicada, { registrosLidos: 60000, notificacoesRj: 6500 })) === false,
  'a varredura que perdeu 18% dos registros foi aceita com a publicação de ontem no ar',
);

if (falhas.length > 0) {
  console.error(`\nFALHOU em ${falhas.length} verificação(ões):`);
  for (const falha of falhas) console.error('  ' + falha);
  process.exit(1);
}

console.log('\nOK: o recorte por ano publica os anos do progresso e recusa retrato incompleto.');
