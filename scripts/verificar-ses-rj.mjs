import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import {
  julgarRetratoSesRj, lerPublicacaoSesRj, salvarPublicacaoSesRj,
} from '../worker/publicacao-ses-rj.ts';
import { serieDeSemanas } from '../worker/ses-rj.ts';
import {
  conferirSesRj, decisaoDeNovaTentativa, descreverConferencia, janelaDaConferencia,
  lerUltimaConferencia,
} from '../worker/conferencia-ses-rj.ts';

const agora = new Date('2026-11-25T18:00:00Z');
const sinan = { confirmados: 112, notificacoes: 508, atualizadoEm: '2026-11-24T03:53:50Z' };
const retrato = {
  ano: 2026,
  atualizadoEm: '2026-11-25T11:00:00-03:00',
  totais: { confirmados: 444, notificacoes: 1632, descartados: 583, provaveis: 13, investigacao: 592, obitos: 1 },
  municipios: [
    { codigo: '3304557', nome: 'Rio de Janeiro', confirmados: 315, populacao: 6730729, incidencia: 4.68 },
    { codigo: '3303302', nome: 'Niterói', confirmados: 30, populacao: 516787, incidencia: 5.81 },
    { codigo: '3304904', nome: 'São Gonçalo', confirmados: 23, populacao: 960196, incidencia: 2.4 },
  ],
  serie: [{ semana: 47, confirmados: 25, notificacoes: 60 }],
  indicadores: [{ id: 'sintomas', recorte: 'fonte', unidade: 'percentual', linhas: [{ grupo: 'Febre', valor: 52.5 }] }],
};

const publicacao = julgarRetratoSesRj(retrato, 2026, sinan, agora);
assert.equal(publicacao.totais.confirmados, 444);
assert.equal(publicacao.totais.notificacoes, 1632);
assert.equal(publicacao.atualizadoEm, '2026-11-25T14:00:00.000Z');
assert.equal(publicacao.decisao.diferencaMunicipios, 76);
assert.deepEqual(publicacao.decisao.sinan, sinan);
assert.throws(() => julgarRetratoSesRj(retrato, 2025, sinan, agora), /Recorte/);
assert.throws(() => julgarRetratoSesRj({ ...retrato, atualizadoEm: '2026-11-26T14:00:00Z' }, 2026, sinan, agora), /data/);
assert.throws(() => julgarRetratoSesRj({ ...retrato, totais: { ...retrato.totais, confirmados: 0 } }, 2026, sinan, agora), /Totais estaduais/);
assert.throws(() => julgarRetratoSesRj({ ...retrato, municipios: [] }, 2026, sinan, agora), /Subtotal/);
assert.throws(() => julgarRetratoSesRj({ ...retrato, municipios: [...retrato.municipios, retrato.municipios[0]] }, 2026, sinan, agora), /duplicado/);
assert.throws(() => julgarRetratoSesRj({ ...retrato, serie: [] }, 2026, sinan, agora), /Série/);
const zero = julgarRetratoSesRj({
  ...retrato,
  totais: { confirmados: 0, notificacoes: 0, descartados: 0, provaveis: 0, investigacao: 0, obitos: 0 },
  municipios: [], serie: [], indicadores: [],
}, 2026, null, agora);
assert.equal(zero.totais.confirmados, 0);
assert.equal(zero.decisao.sinan, null);

const sqlite = new DatabaseSync(':memory:');
sqlite.exec(readFileSync(new URL('../migrations/0012_ses_rj.sql', import.meta.url), 'utf8'));
const db = { prepare: (sql) => ({ bind: (...args) => ({
  run: async () => ({ meta: sqlite.prepare(sql).run(...args) }),
  first: async () => sqlite.prepare(sql).get(...args) ?? null,
}) }) };
assert.equal(await lerPublicacaoSesRj(db, null), null);
assert.equal(await lerPublicacaoSesRj(db, 2026), null);
assert.equal(await salvarPublicacaoSesRj(db, publicacao), true);
assert.equal(await salvarPublicacaoSesRj(db, { ...publicacao, atualizadoEm: '2026-11-24T00:00:00.000Z' }), false);
assert.deepEqual(await lerPublicacaoSesRj(db, 2026), publicacao);
const corrigida = { ...publicacao, conferidoEm: '2026-11-25T21:00:00.000Z' };
assert.equal(await salvarPublicacaoSesRj(db, corrigida), true);
assert.deepEqual(await lerPublicacaoSesRj(db, 2026), corrigida);
assert.equal(await lerPublicacaoSesRj(db, 2025), null);
sqlite.close();

// A série chega do gráfico como uma barra por semana. Se a mesma semana vier duas
// vezes, a última venceria em silêncio e passaria pela validação como se fosse um
// único valor — por isso a captura recusa antes de montar o retrato.
const barras = (pares) => pares.map(([valor, rotulo]) => [rotulo, valor]);
const grafico = (confirmados, notificacoes) => ({
  xAxis: [{ data: confirmados.map(([, rotulo]) => rotulo) }],
  yAxis: [{}],
  series: [
    { name: 'Confirmados', data: barras(confirmados) },
    { name: 'Notificados', data: barras(notificacoes) },
  ],
});
assert.throws(
  () => serieDeSemanas(grafico([[1, '2026/47'], [2, '2026/47']], [[3, '2026/47']]), 2026),
  /repetiu a semana 47/,
);
assert.deepEqual(
  serieDeSemanas(grafico([[5, '2026/46'], [7, '2026/47']], [[9, '2026/46'], [11, '2026/47']]), 2026),
  [{ semana: 46, confirmados: 5, notificacoes: 9 }, { semana: 47, confirmados: 7, notificacoes: 11 }],
);
assert.deepEqual(serieDeSemanas(grafico([[7, '2025/47']], [[11, '2025/47']]), 2026), []);

console.log('OK: seleção da fonte, validação, recorte, série, retenção da publicação SES-RJ e registro da falha com janela e teto da nova tentativa');


// A conferência que estoura precisa deixar rastro. Antes de 27/11 ela morria dentro do
// `waitUntil` e sobrava só o painel parado, sem dizer qual passo falhou nem por quê.
const bancoDaConferencia = new DatabaseSync(':memory:');
bancoDaConferencia.exec(readFileSync(new URL('../migrations/0012_ses_rj.sql', import.meta.url), 'utf8'));
bancoDaConferencia.exec(readFileSync(new URL('../migrations/0013_ses_rj_conferencia.sql', import.meta.url), 'utf8'));
const dbConferencia = {
  prepare: (sql) => {
    const comArgumentos = (args) => ({
      run: async () => ({ meta: bancoDaConferencia.prepare(sql).run(...args) }),
      first: async () => bancoDaConferencia.prepare(sql).get(...args) ?? null,
    });
    return { ...comArgumentos([]), bind: (...args) => comArgumentos(args) };
  },
};
const linhasDaConferencia = () =>
  bancoDaConferencia.prepare('SELECT * FROM ses_rj_conferencia ORDER BY id').all();

assert.equal(await lerUltimaConferencia(dbConferencia), null);

// Sem binding do navegador a rodada morre no primeiro passo: a linha diz a etapa e a
// mensagem, e nada é publicado no lugar do retrato vigente.
await conferirSesRj({ DB: dbConferencia }, new Date('2026-11-27T03:37:00.000Z'));
const [falhaGravada] = linhasDaConferencia();
assert.equal(falhaGravada.ano, 2026);
assert.equal(falhaGravada.status, 'erro');
assert.equal(falhaGravada.etapa, 'coleta');
assert.match(falhaGravada.mensagem, /SES_BROWSER/);
assert.equal(falhaGravada.publicado, 0);
assert.ok(Number.isFinite(Date.parse(falhaGravada.finalizada_em)));
assert.equal(falhaGravada.iniciada_em.slice(0, 10), new Date().toISOString().slice(0, 10));
assert.equal(await lerPublicacaoSesRj(dbConferencia, 2026), null);

// O payload público não leva o texto do erro: a mensagem fica no banco e o painel publica
// etapa e resumo fixo — seletor, URL e erro de D1 nunca saem daqui.
const publica = descreverConferencia(await lerUltimaConferencia(dbConferencia));
assert.equal(publica.status, 'erro');
assert.equal(publica.etapa, 'coleta');
assert.equal(publica.resumo, 'o painel da SES-RJ não abriu ou não desenhou os totais');
assert.equal(publica.mensagem, undefined);
assert.ok(!JSON.stringify(publica).includes('SES_BROWSER'));

// Rodada morta pelo runtime: a linha fica aberta, o painel mostra "não terminou" e a
// rodada conta para o teto da janela mesmo sem desfecho.
bancoDaConferencia.prepare(
  `INSERT INTO ses_rj_conferencia (ano, iniciada_em, status, publicado)
   VALUES (2026, ?, 'em_andamento', 0)`,
).run(new Date(Date.parse(falhaGravada.iniciada_em) + 60_000).toISOString());
const aberta = await lerUltimaConferencia(dbConferencia);
assert.equal(aberta.status, 'em_andamento');
assert.equal(aberta.finalizadaEm, null);
assert.equal(descreverConferencia(aberta).resumo, 'a rodada não terminou');
assert.equal(linhasDaConferencia().length, 2);

// A janela é o minuto 37 das horas múltiplas de 3: a tentativa nova precisa cair dentro
// dela, e não na janela anterior nem na próxima.
assert.equal(janelaDaConferencia(new Date('2026-11-27T04:00:00Z')), '2026-11-27T03:37:00.000Z');
assert.equal(janelaDaConferencia(new Date('2026-11-27T03:52:00Z')), '2026-11-27T03:37:00.000Z');
assert.equal(janelaDaConferencia(new Date('2026-11-27T03:20:00Z')), '2026-11-27T00:37:00.000Z');
assert.equal(janelaDaConferencia(new Date('2026-11-27T06:37:00Z')), '2026-11-27T06:37:00.000Z');
assert.equal(janelaDaConferencia(new Date('2026-11-27T23:50:00Z')), '2026-11-27T21:37:00.000Z');

// O teto por janela: uma rodada que não fechou e já passou a espera pede nova tentativa; a
// segunda rodada encerra o orçamento, e janela com sucesso não gasta sessão de Browser Run.
const falhou = [{ status: 'erro', iniciadaEm: '2026-11-27T03:37:51.000Z' }];
assert.equal(decisaoDeNovaTentativa(new Date('2026-11-27T03:45:00Z'), falhou), false);
assert.equal(decisaoDeNovaTentativa(new Date('2026-11-27T04:00:00Z'), falhou), true);
assert.equal(
  decisaoDeNovaTentativa(new Date('2026-11-27T04:00:00Z'), [
    { status: 'em_andamento', iniciadaEm: '2026-11-27T03:37:51.000Z' },
  ]),
  true,
);
assert.equal(
  decisaoDeNovaTentativa(new Date('2026-11-27T04:15:00Z'), [
    { status: 'erro', iniciadaEm: '2026-11-27T04:00:00.000Z' },
    ...falhou,
  ]),
  false,
);
assert.equal(
  decisaoDeNovaTentativa(new Date('2026-11-27T04:00:00Z'), [
    { status: 'ok', iniciadaEm: '2026-11-27T03:37:51.000Z' },
  ]),
  false,
);
assert.deepEqual(decisaoDeNovaTentativa(new Date('2026-11-27T04:00:00Z'), []), false);
bancoDaConferencia.close();

// A sessão do Shiny que cai antes de desenhar.
//
// Em 03/12/2026 o painel das 16:00 UTC abriu e ficou sem valores. Reproduzido no
// site: `Shiny.app.onclose` chama `$removeSocket()`, que zera `$socket`, e
// `isConnected()` é só `!!this.$socket`. Como `$allowReconnect` é falso neste
// painel, o cliente não recria o socket, e `painelCarregado` nunca fica verdadeiro.
// Medido a cada 250 ms, o socket ficou zerado dos 5 s aos 90 s. A espera de 60 s
// queimava a rodada por um estado que não podia chegar.
//
// A página falsa abaixo segue o contrato do cliente de verdade: o app nasce com
// socket, o socket morre no `onclose` com o overlay na tela, e `reconnect()` abre
// um socket novo que passa a entregar os números. As funções de página são as de
// produção, chamadas com um DOM falso.

const { etapaDoPainel, esperarPainel } = await import('../worker/ses-rj.ts');

const IDS_SES_RJ = [
  'casos_confirmados', 'casos_notificados', 'casos_descartados',
  'casos_provaveis', 'casos_em_investigacao', 'obitos',
];
const GRAFICOS_SES_RJ = ['gg1', 'gg3', 'gg4', 'gg_sint', 'treemap'];

function paginaShiny({ morreDepois = null, reconecta = true, elementos = true, semTreemap = false }) {
  let sondagens = 0;
  let socket = {};
  let reanimacoes = 0;
  let caiu = false;
  const corpo = { overlay: false, valores: {}, graficos: false };
  const documento = {
    getElementById: (id) => {
      if (!elementos) return null;
      if (IDS_SES_RJ.includes(id)) return { id, textContent: corpo.valores[id] ?? '' };
      if (GRAFICOS_SES_RJ.includes(id)) return { id };
      return null;
    },
    querySelector: (seletor) =>
      seletor === '#shiny-disconnected-overlay' && corpo.overlay ? { id: 'overlay' } : null,
  };
  const app = {
    get $socket() {
      return socket;
    },
    reconnect() {
      reanimacoes += 1;
      if (!reconecta) return;
      socket = {};
      corpo.overlay = false;
    },
  };
  const janela = {
    echarts: {
      getInstanceByDom: (elemento) => {
        if (!corpo.graficos || !elemento) return undefined;
        if (semTreemap && elemento.id === 'treemap') return undefined;
        return { id: elemento.id };
      },
    },
    Shiny: { shinyapp: app },
  };
  const envelhecer = () => {
    sondagens += 1;
    // A queda é um evento único: quem abre sessão nova depois pega socket vivo.
    if (!caiu && morreDepois !== null && sondagens > morreDepois) {
      caiu = true;
      socket = null;
      corpo.overlay = true;
    }
    if (socket && reanimacoes > 0) {
      for (const id of IDS_SES_RJ) corpo.valores[id] = '7';
      corpo.graficos = true;
    }
  };
  return {
    corpo,
    get reanimacoes() {
      return reanimacoes;
    },
    async evaluate(fn) {
      envelhecer();
      const anteriorDocumento = globalThis.document;
      const anteriorJanela = globalThis.window;
      globalThis.document = documento;
      globalThis.window = janela;
      try {
        return fn();
      } finally {
        globalThis.document = anteriorDocumento;
        globalThis.window = anteriorJanela;
      }
    },
  };
}

// A sondagem capturada no site: os dez elementos existem, nenhum tem valor e o
// socket caiu. Era exatamente esta a página em que se esperava 60 s.
assert.equal(
  etapaDoPainel({ semElemento: [], semValor: [...IDS_SES_RJ, ...GRAFICOS_SES_RJ], socketCaido: true }),
  'caido',
);
// Elemento ausente é layout alterado, e não sessão caída.
assert.equal(etapaDoPainel({ semElemento: ['#gg1'], semValor: [], socketCaido: false }), 'aguardando');
assert.equal(etapaDoPainel({ semElemento: [], semValor: [], socketCaido: true }), 'pronto');

// A reprodução da falha: a página perde o socket antes de desenhar. Antes, a rodada
// gastava o prazo inteiro e a leitura falhava; agora a mesma página reconecta e desenha.
const caida = paginaShiny({ morreDepois: 1 });
const comeco = Date.now();
await esperarPainel(caida, 10_000);
assert.equal(caida.reanimacoes, 1, 'reconectou a sessão do Shiny uma vez');
assert.equal(caida.corpo.valores.casos_confirmados, '7', 'os totais desenharam depois da reconexão');
assert.ok(caida.corpo.graficos, 'os gráficos desenharam depois da reconexão');
assert.equal(caida.corpo.overlay, false, 'o overlay de desconexão saiu');
assert.ok(Date.now() - comeco < 10_000, 'a espera terminou antes do prazo');

// Sem reconexão possível, a rodada falha depressa em vez de esperar o prazo inteiro.
// Este é o ganho que importa: a janela não perde três minutos numa página morta.
const semReconexao = paginaShiny({ morreDepois: 1, reconecta: false });
const comeco2 = Date.now();
await assert.rejects(() => esperarPainel(semReconexao, 30_000), /Sessão do painel SES-RJ caiu/);
assert.ok(
  Date.now() - comeco2 < 5_000,
  `falhou em ${Date.now() - comeco2}ms, sem gastar o prazo de 30 s`,
);

// Layout alterado continua subindo na hora, sem nova tentativa.
const semElementos = paginaShiny({ elementos: false });
await assert.rejects(() => esperarPainel(semElementos, 2_000), /Layout do painel SES-RJ sem #casos_confirmados/);

// Página viva que não desenha continua sendo render incompleto, e a mensagem segue
// nomeando os blocos que faltaram.
const vivaSemDesenho = { evaluate: async (fn) => {
  const anteriorDocumento = globalThis.document;
  const anteriorJanela = globalThis.window;
  globalThis.document = { getElementById: (id) => ({ id, textContent: '' }), querySelector: () => null };
  globalThis.window = { echarts: { getInstanceByDom: () => undefined }, Shiny: { shinyapp: { $socket: {} } } };
  try {
    return fn();
  } finally {
    globalThis.document = anteriorDocumento;
    globalThis.window = anteriorJanela;
  }
} };
await assert.rejects(() => esperarPainel(vivaSemDesenho, 1_200), /Painel SES-RJ não desenhou #casos_confirmados/);

console.log('OK: sessão do Shiny caída antes de desenhar é reconectada, e layout alterado continua recusado');

// A leitura vazia não é leitura.
//
// O Revisor pegou o par errado no head 9565000: quando `pagina.evaluate` estourava, o
// `catch` devolvia arrays vazios e `etapaDoPainel` lia isso como "tudo desenhado". Era
// o mesmo erro do socket morto, um andar acima. Ausência de evidência não prova que o
// Shiny desenhou os totais, e `typeof lido !== 'string'` agora é `sem-leitura`, nunca
// pronto. Os dois testes espelho abaixo fixam os dois lados, e o bloco anterior segue
// guardando `caido` e o retry.

const { sondagemSesRj } = await import('../worker/ses-rj.ts');

// O erro de transporte é reconhecido pelo nome e pelo texto, e o de conteúdo não é.
const quedaDoTransporte = Object.assign(new Error('Connection closed.'), {
  name: 'ConnectionClosedError',
});

// Espelho 1: probe que falha não vira pronto. Nenhuma das formas de não-leitura
// pode resultar em estado lido, e portanto nenhuma pode chegar a `pronto`.
for (const semLeitura of [null, undefined, '', false, 0, '{"semElemento":', '"texto"', '[]', '{}', '{"semValor":[]}']) {
  const sondagem = sondagemSesRj(semLeitura);
  assert.equal(
    sondagem.tipo,
    'sem-leitura',
    `leitura ${JSON.stringify(semLeitura)} não pode contar como leitura`,
  );
}

// Espelho 2: probe com o texto certo vira pronto.
const leituraBoa = sondagemSesRj(
  JSON.stringify({ semElemento: [], semValor: [], socketCaido: false }),
);
assert.equal(leituraBoa.tipo, 'lido', 'o retrato completo é leitura');
assert.equal(etapaDoPainel(leituraBoa.estado), 'pronto', 'o retrato completo é pronto');

// Ponta a ponta: a página que não responde faz a rodada falhar, em vez de passar em
// branco. Este é o caminho que o Revisor pediu para fechar. A página devolve texto
// sem retrato, sem erro nenhum — é o caso que ainda espera o prazo.
const semResposta = { evaluate: async () => null };
const comecoMudo = Date.now();
await assert.rejects(
  () => esperarPainel(semResposta, 1_200),
  /não respondeu à sondagem em 1\.2 s; sem leitura não há como afirmar/,
);
assert.ok(Date.now() - comecoMudo < 5_000, 'falhou depressa, sem esperar o prazo de 30 s de produção');

// O outro lado da leitura vazia: quando a sondagem falha porque o transporte fechou,
// não há o que esperar — a sessão se foi. Medido antes: essa página queimava 60 s de
// prazo e só então falhava, e a nova tentativa abria em cima de sessão morta.
const comTransporteMorto = { evaluate: async () => { throw quedaDoTransporte; } };
const comecoMorto = Date.now();
await assert.rejects(
  () => esperarPainel(comTransporteMorto, 30_000),
  /Sessão do navegador caiu antes de desenhar o painel SES-RJ: Connection closed\./,
);
assert.ok(
  Date.now() - comecoMorto < 5_000,
  `falhou em ${Date.now() - comecoMorto}ms, sem gastar o prazo de 30 s numa sessão morta`,
);

// Ponta a ponta do outro lado: a mesma página, com o retrato certo, sai pronta na
// primeira sondagem. Sem isso, o conserto poderia passar o espelho 1 e quebrar o caso bom.
let sondagensBoas = 0;
const paginaBoa = {
  async evaluate() {
    sondagensBoas += 1;
    return JSON.stringify({ semElemento: [], semValor: [], socketCaido: false });
  },
};
await esperarPainel(paginaBoa, 2_000);
assert.equal(sondagensBoas, 1, 'saiu pronto na primeira sondagem, sem laço');

// O terceiro ponto do mesmo caminho: o treemap é gráfico que o retrato lê, mas não
// estava na lista que a espera exige. A página desenhava tudo menos ele, `clados`
// saía vazio e o retrato publicava sem o indicador. Agora o widget ausente é
// `semValor`, a espera não fica pronta e a rodada falha nomeando o bloco.
const semTreemap = paginaShiny({ morreDepois: 1, semTreemap: true });
await assert.rejects(
  () => esperarPainel(semTreemap, 2_000),
  /não desenhou #treemap/,
  'treemap que não desenhou não pode passar por retrato pronto',
);

console.log('OK: probe que falha não vira pronto, probe com o retrato certo vira pronto, treemap ausente não passa, e caido com retry segue preservado');

// A sessão do navegador que morre não pode matar a nova tentativa.
//
// Em 03:37 e 04:00 UTC as linhas de `execucoes` gravaram `etapa: coleta`,
// `mensagem: Connection closed.`, 71 s. Medido: `navegador.newPage` num transporte
// fechado devolve `ConnectionClosedError` com exatamente esse texto, e o navegador
// nascia uma vez só, fora do laço. A tentativa 1 queimava os 60 s de espera, a
// pausa de 4 s corria e a tentativa 2 estourava no `newPage` da sessão morta — 71 s
// contados, nenhuma segunda chance. Agora cada tentativa abre a própria sessão.

const { sessaoMorreu, coletarSesRj } = await import('../worker/ses-rj.ts');

assert.equal(sessaoMorreu(quedaDoTransporte), true, 'ConnectionClosedError é sessão morta');
assert.equal(sessaoMorreu(new Error('Connection closed.')), true, 'o texto cru também é');
assert.equal(sessaoMorreu(new Error('Target closed')), true, 'alvo fechado também é');
assert.equal(sessaoMorreu(new Error('Layout do painel SES-RJ sem #gg1; a coleta recusa')), false);
assert.equal(sessaoMorreu(new Error('Painel SES-RJ não publica o ano 2027')), false);
assert.equal(sessaoMorreu('Connection closed.'), false, 'texto solto não é erro');

function navegadorFalso({ aoAbrirPagina }) {
  return {
    async newPage() {
      return aoAbrirPagina();
    },
    async close() {},
  };
}

function paginaDeLayout() {
  return {
    ...paginaShiny({ elementos: false }),
    async goto() {},
    async close() {},
    async waitForFunction() {
      return true;
    },
  };
}

// Sessão morta na primeira tentativa, página viva na segunda: a rodada repete numa
// sessão nova em vez de estourar. O layout ausente da segunda tentativa sobe na
// hora, que é a regra que não pode afrouxar.
const aberturas = [];
const duasSessoes = async () => {
  aberturas.push(aberturas.length + 1);
  if (aberturas.length === 1) {
    return navegadorFalso({
      aoAbrirPagina: () => {
        throw quedaDoTransporte;
      },
    });
  }
  return navegadorFalso({ aoAbrirPagina: paginaDeLayout });
};
await assert.rejects(() => coletarSesRj(null, 2026, duasSessoes), /Layout do painel SES-RJ sem/);
assert.equal(aberturas.length, 2, 'a segunda tentativa abriu sessão nova depois da queda');

// Sessão que morre sempre: três sessões abertas, e o que sobe é a classificação da
// queda, não o `Connection closed.` cru que a produção gravou.
const sempreMortas = [];
await assert.rejects(
  () =>
    coletarSesRj(null, 2026, async () => {
      sempreMortas.push(sempreMortas.length + 1);
      return navegadorFalso({
        aoAbrirPagina: () => {
          throw quedaDoTransporte;
        },
      });
    }),
  /Sessão do navegador caiu durante a coleta da SES-RJ: Connection closed\./,
);
assert.equal(sempreMortas.length, 3, 'parou no teto de tentativas, sem laço');

console.log('OK: sessão do navegador morta é classificada e a nova tentativa abre sessão nova; layout continua subindo na hora');

// CLA-87: a leitura do retrato também é um estado, não um erro solto.
//
// `pagina.evaluate(lerPainel)` era chamado direto, então uma leitura que não vinha
// só existia como exceção. Aqui a página passa a espera (a sondagem diz pronto) e
// falha na leitura, nos dois modos que importam: transporte morto e retrato que não
// veio. Nenhum dos dois pode virar retrato nem passar em branco.

const prontoParaSondagem = JSON.stringify({ semElemento: [], semValor: [], socketCaido: false });

function paginaQueFalhaNaLeitura({ erroNaLeitura = null, leitura = undefined } = {}) {
  return {
    async goto() {},
    async close() {},
    async waitForFunction() {
      return true;
    },
    async evaluate(fn) {
      if (fn.name === 'estadoDoPainel') return prontoParaSondagem;
      if (fn.name === 'lerPainel') {
        if (erroNaLeitura) throw erroNaLeitura;
        return leitura;
      }
      return undefined;
    },
  };
}

function abridorDe(pagina) {
  const aberturas = [];
  return {
    aberturas,
    async abrir() {
      aberturas.push(aberturas.length + 1);
      return {
        async newPage() {
          return pagina;
        },
        async close() {},
      };
    },
  };
}

// Transporte morto na leitura: estado nomeado, e a rodada repete em sessão nova.
const mortaNaLeitura = abridorDe(paginaQueFalhaNaLeitura({ erroNaLeitura: quedaDoTransporte }));
await assert.rejects(
  () => coletarSesRj(null, 2026, mortaNaLeitura.abrir),
  /Sessão do navegador caiu ao ler o painel SES-RJ: Connection closed\./,
);
assert.equal(mortaNaLeitura.aberturas.length, 3, 'três sessões, como manda o teto de tentativas');

// Retrato que não veio: recusa na hora, uma sessão só. A leitura vazia não pode
// virar retrato, e repetir não muda o que a fonte entregou.
const lixoNaLeitura = abridorDe(paginaQueFalhaNaLeitura({ leitura: undefined }));
await assert.rejects(
  () => coletarSesRj(null, 2026, lixoNaLeitura.abrir),
  /Leitura do painel SES-RJ em formato inesperado: Leitura do painel SES-RJ não é texto \(undefined\)/,
);
assert.equal(lixoNaLeitura.aberturas.length, 1, 'recusa sobe na hora, sem nova tentativa');

console.log('OK: leitura que não veio é estado nomeado — transporte morto repete em sessão nova, retrato vazio sobe na hora');
