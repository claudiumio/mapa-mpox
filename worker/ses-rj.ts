import puppeteer, { type Browser, type Page } from '@cloudflare/puppeteer';
import readXlsxFile from 'read-excel-file/web-worker';
import type {
  IndicadorSesRj,
  MunicipioSesRj,
  PontoSesRj,
  RetratoSesRj,
  TotaisSesRj,
} from '../src/ses-rj';
import { MUNICIPIOS } from './municipios';

/**
 * Captura dos agregados oficiais do painel de mpox da SES-RJ, publicado em Shiny.
 *
 * O painel não oferece API: os totais são saídas de texto que a sessão Shiny
 * atualiza, as séries e perfis são gráficos ECharts e a planilha municipal é um
 * download cujo caminho nasce com a sessão. Por isso a coleta abre a página num
 * navegador (Cloudflare Browser Run) e lê o que o site entregaria a qualquer
 * visitante, sem recalcular agregado nem preencher lacunas: o que o painel não
 * publica — município fora da planilha, semana sem barra, perfil vazio — fica de
 * fora em vez de virar zero.
 *
 * Filtros: o ano vem do argumento; região e hospitalização ficam no padrão do
 * site (todas as regiões, todas as situações), que é o recorte estadual. Os
 * painéis marcados como "não reage aos filtros" (sintomas) são recorte da fonte.
 */

const URL_PAINEL = 'https://cisshiny.saude.rj.gov.br/mpox/';
const ESPERA_CARGA_MS = 60_000;
const ESPERA_ANO_MS = 30_000;
const ESPERA_TABELA_MS = 20_000;
/** O painel publica horário de Brasília; o Brasil não usa mais horário de verão. */
const FUSO_PAINEL = '-03:00';

const IDS_TOTAIS = [
  'casos_confirmados',
  'casos_notificados',
  'casos_descartados',
  'casos_provaveis',
  'casos_em_investigacao',
  'obitos',
] as const;

const NOME_POR_CODIGO6 = new Map(MUNICIPIOS.map((m) => [m.c.slice(0, 6), m]));

interface Grafico {
  xAxis: unknown[];
  yAxis: unknown[];
  series: { name: string; data: unknown }[];
}

interface Leitura {
  anos: string[];
  selecionado: string[];
  valores: Record<string, string | null>;
  atualizado: string | null;
  planilha: string | null;
  graficos: Record<string, Grafico | null>;
  orientacao: string[][];
}

/**
 * Página abriu, painel não terminou de renderizar. É instabilidade de render da
 * fonte, não mudança de layout: o erro que a leitura anterior gravou em
 * `execucoes.erro` nomeava só o bloco "tipos de clados" — os valores de casos ainda
 * não tinham sido desenhados quando ela leu.
 */
class PainelIncompleto extends Error {}

/**
 * A sessão do navegador morreu no meio da coleta. Não é o painel: é o nosso lado, e
 * a diferença importa no registro — antes isso escapava como erro comum, com a
 * mensagem crua `Connection closed.` e sem nova tentativa.
 */
class SessaoPerdida extends Error {}

/**
 * Sinais de que a sessão do navegador se foi, e não de que o painel não desenhou.
 *
 * `pagina.evaluate` num transporte fechado devolve `ConnectionClosedError` com
 * `Connection closed.`; o mesmo acontece em `navegador.newPage`, que é a chamada
 * que abria a página da tentativa seguinte — medida, é ela que gravou
 * `Connection closed.` em `execucoes.erro` nas rodadas de 03:37 e 04:00 UTC.
 */
const SINAIS_DE_SESSAO_MORTA = [
  'Connection closed',
  'Target closed',
  'Session closed',
  'Attempted to use detached Frame',
  'Execution context was destroyed',
];

/** Decisão, a partir do erro, se a rodada perdeu a sessão do navegador. */
export function sessaoMorreu(erro: unknown): boolean {
  if (!(erro instanceof Error)) return false;
  if (erro.name === 'ConnectionClosedError' || erro.name === 'TargetCloseError') return true;
  return SINAIS_DE_SESSAO_MORTA.some((sinal) => erro.message.includes(sinal));
}

/** Uma nova tentativa custa segundos; publicar um retrato velho custa o dia. */
const TENTATIVAS = 3;
const ESPERA_ENTRE_TENTATIVAS_MS = [4_000, 12_000];

/**
 * Captura com nova tentativa para falha de render.
 *
 * O painel é um app Shiny: os totais chegam por socket depois do `load`, e sob
 * concorrência a primeira sessão às vezes recebe a página pela metade. Recarregar
 * numa sessão nova resolve. Falha que não é de render — ano que a fonte não publica,
 * seletor de ano ausente — sobe na hora: repetir não muda o fato, e a regra de
 * publicação segue sendo a única a decidir o que substitui o retrato vigente.
 *
 * Cada tentativa abre a própria sessão. Antes o navegador nascia uma vez, fora do
 * laço, e uma sessão morta matava a nova tentativa na porta: `newPage` estourava
 * `Connection closed.` sem catch e a rodada terminava em 71 s, contados como
 * `etapa: coleta`, sem a segunda chance que o laço prometia. Sessão nova é o que
 * faz a nova tentativa existir.
 */
export async function coletarSesRj(
  browser: Fetcher,
  ano: number,
  abrir: (binding: Fetcher) => Promise<Browser> = (binding) => puppeteer.launch(binding),
): Promise<RetratoSesRj> {
  for (let tentativa = 1; ; tentativa++) {
    let falha: unknown;
    let navegador: Browser | null = null;
    try {
      navegador = await abrir(browser);
      const pagina = await navegador.newPage();
      try {
        return await coletarDaPagina(pagina, ano);
      } finally {
        await pagina.close().catch(() => {});
      }
    } catch (erro) {
      falha = sessaoMorreu(erro)
        ? new SessaoPerdida(
            `Sessão do navegador caiu durante a coleta da SES-RJ: ${erro instanceof Error ? erro.message : String(erro)}`,
          )
        : erro;
    } finally {
      await navegador?.close().catch(() => {});
    }

    const repetivel = falha instanceof PainelIncompleto || falha instanceof SessaoPerdida;
    if (!repetivel || tentativa >= TENTATIVAS) throw falha;
    console.warn(`[ses-rj] tentativa ${tentativa} falhou: ${String(falha)}`);
    await new Promise((r) => setTimeout(r, ESPERA_ENTRE_TENTATIVAS_MS[tentativa - 1] ?? 12_000));
  }
}

interface EstadoPainelSesRj {
  semElemento: string[];
  semValor: string[];
  /** O app do Shiny existe, o socket sumiu e o overlay de desconexão está na tela. */
  socketCaido: boolean;
}

/** Decide, a partir de uma sondagem, se vale continuar esperando, reanimar ou desistir. */
export function etapaDoPainel(estado: EstadoPainelSesRj): 'pronto' | 'caido' | 'aguardando' {
  if (estado.semElemento.length === 0 && estado.semValor.length === 0) return 'pronto';
  return estado.socketCaido ? 'caido' : 'aguardando';
}

/**
 * Uma sondagem custa um ida e volta ao navegador; 400 ms é mais fino que o intervalo
 * em que o Shiny troca de estado depois do `load`.
 */
const INTERVALO_SONDAGEM_MS = 400;

/** Três reanimações cobrem a queda repetida sem transformar a espera em laço infinito. */
const REANIMACOES_POR_PAGINA = 3;

/**
 * O que uma sondagem rendeu. Leitura que falhou não é leitura, e o tipo carrega a
 * diferença: sem esta separação a página que não responde virava "tudo desenhado",
 * que é o mesmo erro do socket morto, ausência de evidência lida como prova.
 */
type SondagemSesRj =
  | { tipo: 'lido'; estado: EstadoPainelSesRj }
  | { tipo: 'sem-leitura'; erro?: unknown };

/** Traduz o retorno do navegador. Texto que não é o retrato esperado não conta como leitura. */
export function sondagemSesRj(lido: unknown): SondagemSesRj {
  if (typeof lido !== 'string') return { tipo: 'sem-leitura' };

  let bruto: unknown;
  try {
    bruto = JSON.parse(lido);
  } catch {
    return { tipo: 'sem-leitura' };
  }
  if (typeof bruto !== 'object' || bruto === null) return { tipo: 'sem-leitura' };

  const { semElemento, semValor, socketCaido } = bruto as Partial<EstadoPainelSesRj>;
  if (!Array.isArray(semElemento) || !Array.isArray(semValor)) return { tipo: 'sem-leitura' };
  return {
    tipo: 'lido',
    estado: {
      semElemento: semElemento.map(String),
      semValor: semValor.map(String),
      socketCaido: socketCaido === true,
    },
  };
}

/**
 * A sondagem guarda o erro junto: `sem-leitura` por texto estranho pede paciência,
 * `sem-leitura` por transporte fechado pede sessão nova. Engolir o erro aqui é o que
 * fazia a sessão morta queimar o prazo inteiro antes de a nova tentativa começar.
 */
async function sondarPainel(pagina: Page): Promise<SondagemSesRj> {
  try {
    return sondagemSesRj(await pagina.evaluate(estadoDoPainel));
  } catch (erro) {
    return { tipo: 'sem-leitura', erro };
  }
}

/** O que a leitura do retrato rendeu. Mesma união da sondagem, sem terceiro estado. */
type LeituraSesRj =
  | { tipo: 'lido'; leitura: Leitura }
  | { tipo: 'sem-leitura'; erro: unknown };

/**
 * Lê o retrato da página com o erro junto. A causa decide o destino: transporte
 * fechado é sessão perdida, com nova tentativa; retrato que não veio inteiro é
 * recusa, e sobe na hora porque repetir não muda o que a fonte entregou.
 */
async function lerPainelDaPagina(pagina: Page): Promise<LeituraSesRj> {
  try {
    return { tipo: 'lido', leitura: interpretarLeitura(await pagina.evaluate(lerPainel)) };
  } catch (erro) {
    return { tipo: 'sem-leitura', erro };
  }
}

/** Leitura que não veio vira estado nomeado, nunca retrato pela metade. */
function leituraOuFalha(leitura: LeituraSesRj): Leitura {
  if (leitura.tipo === 'lido') return leitura.leitura;
  const detalhe = leitura.erro instanceof Error ? leitura.erro.message : String(leitura.erro);
  if (sessaoMorreu(leitura.erro)) {
    throw new SessaoPerdida(`Sessão do navegador caiu ao ler o painel SES-RJ: ${detalhe}`);
  }
  throw new Error(`Leitura do painel SES-RJ em formato inesperado: ${detalhe}`);
}

export async function coletarDaPagina(pagina: Page, ano: number): Promise<RetratoSesRj> {
  try {
    await pagina.goto(URL_PAINEL, { waitUntil: 'load', timeout: ESPERA_CARGA_MS });
  } catch (erro) {
    // Endereço que não abre também é instabilidade: a sessão seguinte costuma passar.
    throw new PainelIncompleto(
      `Painel SES-RJ não abriu em ${ESPERA_CARGA_MS / 1000} s: ${erro instanceof Error ? erro.message : String(erro)}`,
    );
  }
  await esperarPainel(pagina);

  const inicial = leituraOuFalha(await lerPainelDaPagina(pagina));
  if (!inicial.anos.includes(String(ano))) {
    throw new Error(
      `Painel SES-RJ não publica o ano ${ano}; anos disponíveis: ${inicial.anos.join(', ')}.`,
    );
  }
  if (!inicial.selecionado.includes(String(ano))) {
    const trocou = await pagina.evaluate(trocarAno, String(ano));
    if (!trocou) throw new Error('Painel SES-RJ sem o filtro de ano (#selecionaAno).');
    try {
      await pagina.waitForFunction(
        anoAplicado,
        { timeout: ESPERA_ANO_MS },
        String(ano),
        textoDosTotais(inicial.valores),
      );
    } catch {
      throw new Error(
        `Painel SES-RJ não confirmou o recorte de ${ano}: os totais continuaram os do ano que já estava aberto.`,
      );
    }
  }

  // A tabela de orientação sexual é desenhada pelo DataTables alguns segundos
  // depois do resto; é um perfil opcional, então não segura a coleta.
  await pagina.waitForFunction(tabelaPreenchida, { timeout: ESPERA_TABELA_MS }).catch(() => {});

  const leitura = leituraOuFalha(await lerPainelDaPagina(pagina));
  const totais: TotaisSesRj = {
    confirmados: inteiro(leitura.valores.casos_confirmados, 'casos_confirmados'),
    notificacoes: inteiro(leitura.valores.casos_notificados, 'casos_notificados'),
    descartados: inteiro(leitura.valores.casos_descartados, 'casos_descartados'),
    provaveis: inteiro(leitura.valores.casos_provaveis, 'casos_provaveis'),
    investigacao: inteiro(leitura.valores.casos_em_investigacao, 'casos_em_investigacao'),
    obitos: inteiro(leitura.valores.obitos, 'obitos'),
  };

  return {
    ano,
    atualizadoEm: dataDeAtualizacao(leitura.atualizado),
    totais,
    municipios: await municipiosDaPlanilha(pagina, leitura.planilha, totais.confirmados),
    serie: serieDeSemanas(leitura.graficos.gg1, ano),
    indicadores: montarIndicadores(leitura),
  };
}

/**
 * Base64 da planilha municipal, baixada pelo próprio navegador da sessão: o
 * caminho do download só existe dentro dela e expira junto.
 */
export async function planilhaParaMunicipios(base64: string): Promise<MunicipioSesRj[]> {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const planilhas = await readXlsxFile(bytes);
  const linhas = planilhas[0]?.data ?? [];
  const inicio = linhas.findIndex((linha) =>
    linha.some((celula) => normalizarCelula(celula) === 'codigo ibge'),
  );
  if (inicio < 0) throw new Error('Planilha municipal da SES-RJ sem a coluna "Código IBGE".');

  const titulos = linhas[inicio].map(normalizarCelula);
  const coluna = (nome: string) => {
    const indice = titulos.indexOf(nome);
    if (indice < 0) throw new Error(`Planilha municipal da SES-RJ sem a coluna "${nome}".`);
    return indice;
  };
  const codigo = coluna('codigo ibge');
  const casos = coluna('casos confirmados');
  const populacao = coluna('populacao');
  const incidencia = coluna('taxa de incidencia por 100 mil habitantes');

  const municipios: MunicipioSesRj[] = [];
  for (const linha of linhas.slice(inicio + 1)) {
    const bruto = String(linha[codigo] ?? '').trim();
    if (!/^\d{6,7}$/.test(bruto)) continue;
    const municipio = NOME_POR_CODIGO6.get(bruto.slice(0, 6));
    if (!municipio) {
      throw new Error(`Planilha municipal da SES-RJ traz município fora da malha do RJ: ${bruto}.`);
    }
    const confirmados = inteiroDaCelula(linha[casos]);
    const habitantes = inteiroDaCelula(linha[populacao]);
    const taxa = numeroDaCelula(linha[incidencia]);
    if (confirmados === null || habitantes === null || habitantes === 0 || taxa === null) {
      throw new Error(`Planilha municipal da SES-RJ com linha inválida para ${municipio.n}.`);
    }
    municipios.push({
      codigo: municipio.c,
      nome: municipio.n,
      confirmados,
      populacao: habitantes,
      incidencia: taxa,
    });
  }
  return municipios;
}

export async function esperarPainel(
  pagina: Page,
  esperaMs = ESPERA_CARGA_MS,
): Promise<void> {
  const prazo = Date.now() + esperaMs;
  let reanimacoes = 0;
  // Última leitura boa. Sondagem que falha não substitui o que já foi lido nem vira pronto.
  let ultima: EstadoPainelSesRj | null = null;

  for (;;) {
    const sondagem = await sondarPainel(pagina);

    if (sondagem.tipo === 'sem-leitura' && sessaoMorreu(sondagem.erro)) {
      throw new SessaoPerdida(
        `Sessão do navegador caiu antes de desenhar o painel SES-RJ: ${sondagem.erro instanceof Error ? sondagem.erro.message : String(sondagem.erro)}`,
      );
    }

    if (sondagem.tipo === 'lido') {
      const etapa = etapaDoPainel(sondagem.estado);
      if (etapa === 'pronto') return;
      ultima = sondagem.estado;

      if (etapa === 'caido') {
        if (reanimacoes >= REANIMACOES_POR_PAGINA) break;
        const reanimou = await pagina.evaluate(reanimarPainel).catch(() => false);
        if (!reanimou) break;
        reanimacoes += 1;
        console.warn(
          `[ses-rj] a sessão do painel caiu antes de desenhar; reconectada (${reanimacoes}/${REANIMACOES_POR_PAGINA})`,
        );
        continue;
      }
    }

    if (Date.now() >= prazo) break;
    await new Promise((r) => setTimeout(r, INTERVALO_SONDAGEM_MS));
  }

  if (ultima === null) {
    throw new PainelIncompleto(
      `Painel SES-RJ não respondeu à sondagem em ${esperaMs / 1000} s; sem leitura não há como afirmar que os totais desenharam.`,
    );
  }
  // Elemento que não existe é outra coisa: o layout mudou, e repetir só gastaria
  // três minutos de espera para chegar ao mesmo lugar.
  if (ultima.semElemento.length > 0) {
    throw new Error(
      `Layout do painel SES-RJ sem ${ultima.semElemento.join(', ')}; a coleta recusa a leitura em vez de adivinhar o número.`,
    );
  }
  if (ultima.socketCaido) {
    throw new PainelIncompleto(
      `Sessão do painel SES-RJ caiu antes de desenhar e o socket do Shiny não voltou em ${esperaMs / 1000} s.`,
    );
  }
  throw new PainelIncompleto(
    `Painel SES-RJ não desenhou ${ultima.semValor.join(', ') || 'os blocos de total'} em ${esperaMs / 1000} s.`,
  );
}

async function municipiosDaPlanilha(
  pagina: Page,
  url: string | null,
  confirmados: number,
): Promise<MunicipioSesRj[]> {
  if (!url) {
    if (confirmados === 0) return [];
    throw new Error(
      'Painel SES-RJ não liberou a planilha municipal (#baixar_mapa_1) para um ano com casos confirmados.',
    );
  }
  try {
    const base64 = await pagina.evaluate(baixarPlanilha, url);
    return await planilhaParaMunicipios(base64);
  } catch (erro) {
    if (confirmados === 0) return [];
    throw erro;
  }
}

function montarIndicadores(leitura: Leitura): IndicadorSesRj[] {
  const lista: IndicadorSesRj[] = [];

  const idade = faixaEtaria(leitura.graficos.gg3);
  if (idade.length) {
    lista.push({ id: 'faixaEtaria', recorte: 'ano', unidade: 'percentual', linhas: idade });
  }

  const raca = pares(seriesDe(leitura.graficos.gg4)[0]?.data, true).map((p) => ({
    grupo: p.rotulo,
    valor: percentual(p.valor * 100),
  }));
  if (raca.length) lista.push({ id: 'racaCor', recorte: 'ano', unidade: 'percentual', linhas: raca });

  const orientacao = orientacaoSexual(leitura.orientacao);
  if (orientacao.length) {
    lista.push({ id: 'orientacaoSexual', recorte: 'ano', unidade: 'casos', linhas: orientacao });
  }

  const sintomas = pares(seriesDe(leitura.graficos.gg_sint)[0]?.data, false)
    .map((p) => ({ grupo: p.rotulo, valor: percentual(p.valor) }));
  if (sintomas.length) {
    lista.push({ id: 'sintomas', recorte: 'fonte', unidade: 'percentual', linhas: sintomas });
  }

  const clados = cladosIdentificados(leitura.graficos.treemap);
  if (clados.length) lista.push({ id: 'clados', recorte: 'ano', unidade: 'casos', linhas: clados });

  return lista;
}

export function serieDeSemanas(grafico: Grafico | null, ano: number): PontoSesRj[] {
  const confirmados = new Map<number, number>();
  const notificacoes = new Map<number, number>();
  for (const serie of seriesDe(grafico)) {
    const destino = /confirmad/i.test(serie.name)
      ? confirmados
      : /notificad/i.test(serie.name)
        ? notificacoes
        : null;
    if (!destino) continue;
    for (const ponto of pares(serie.data, true)) {
      const partes = /^(\d{4})\/(\d{1,2})$/.exec(ponto.rotulo);
      if (!partes || Number(partes[1]) !== ano) continue;
      const semana = Number(partes[2]);
      // Duas barras para a mesma semana na mesma série é captura malformada: o último
      // valor venceria em silêncio e chegaria à validação como se fosse um só dado.
      if (destino.has(semana)) {
        throw new Error(`Série semanal da SES-RJ repetiu a semana ${semana} em "${serie.name}"`);
      }
      destino.set(semana, Math.round(ponto.valor));
    }
  }

  const pontos: PontoSesRj[] = [];
  for (const [semana, casos] of [...confirmados.entries()].sort((a, b) => a[0] - b[0])) {
    const notificados = notificacoes.get(semana);
    if (notificados === undefined) continue;
    pontos.push({ semana, confirmados: casos, notificacoes: notificados });
  }
  return pontos;
}

/**
 * O painel publica a idade como duas pirâmides: cada série soma 100% dentro do
 * próprio sexo, e a linha do outro sexo vem zerada. Por isso o grupo carrega o
 * sexo e a soma fica dentro de um sexo só — somar as duas séries dobraria tudo.
 */
function faixaEtaria(grafico: Grafico | null): { grupo: string; valor: number }[] {
  const linhas: { grupo: string; valor: number }[] = [];
  for (const serie of seriesDe(grafico)) {
    const sexo = serie.name.trim();
    const porFaixa = new Map<string, number>();
    for (const ponto of pares(serie.data, false)) {
      porFaixa.set(ponto.rotulo, (porFaixa.get(ponto.rotulo) ?? 0) + Math.abs(ponto.valor));
    }
    for (const [faixa, fracao] of porFaixa) {
      linhas.push({ grupo: [faixa, sexo].join(' · '), valor: percentual(fracao * 100) });
    }
  }
  return linhas;
}

function cladosIdentificados(grafico: Grafico | null): { grupo: string; valor: number }[] {
  const dados = seriesDe(grafico)[0]?.data;
  if (!Array.isArray(dados)) return [];
  const linhas: { grupo: string; valor: number }[] = [];
  for (const dado of dados) {
    if (typeof dado !== 'object' || dado === null) continue;
    const item = dado as { name?: unknown; value?: unknown };
    const valor = decimal(item.value);
    const nome = typeof item.name === 'string' ? item.name.trim() : '';
    if (nome && valor !== null) linhas.push({ grupo: nome, valor: Math.round(valor) });
  }
  return linhas;
}

function orientacaoSexual(linhas: string[][]): { grupo: string; valor: number }[] {
  const cabecalho = linhas.findIndex((linha) => linha.some((celula) => /^n/i.test(celula) && /º|°/.test(celula)));
  if (cabecalho < 0) return [];
  const colunas = linhas[cabecalho];
  const colunaCasos = colunas.findIndex((celula) => /^n/i.test(celula) && /º|°/.test(celula));
  const itens: { grupo: string; valor: number }[] = [];
  for (const linha of linhas.slice(cabecalho + 1)) {
    const grupo = (linha[0] ?? '').trim();
    const valor = inteiroDaCelula(linha[colunaCasos]);
    if (grupo && valor !== null) itens.push({ grupo, valor });
  }
  return itens;
}

function seriesDe(grafico: Grafico | null): { name: string; data: unknown }[] {
  const series = grafico?.series;
  return Array.isArray(series) ? series : [];
}

function pares(dados: unknown, rotuloPrimeiro: boolean): { rotulo: string; valor: number }[] {
  if (!Array.isArray(dados)) return [];
  const itens: { rotulo: string; valor: number }[] = [];
  for (const dado of dados) {
    const bruto =
      typeof dado === 'object' && dado !== null && 'value' in dado
        ? (dado as { value: unknown }).value
        : dado;
    const par = Array.isArray(bruto) ? bruto : null;
    const rotulo = par ? String(par[rotuloPrimeiro ? 0 : 1] ?? '').trim() : '';
    const valor = decimal(par ? par[rotuloPrimeiro ? 1 : 0] : bruto);
    if (rotulo && valor !== null) itens.push({ rotulo, valor });
  }
  return itens;
}

function interpretarLeitura(texto: unknown): Leitura {
  if (typeof texto !== 'string') {
    throw new Error(`Leitura do painel SES-RJ não é texto (${typeof texto}).`);
  }
  const bruto: unknown = JSON.parse(texto);
  if (!ehLeitura(bruto)) throw new Error('Leitura do painel SES-RJ em formato inesperado.');
  return bruto;
}

function ehLeitura(valor: unknown): valor is Leitura {
  if (typeof valor !== 'object' || valor === null) return false;
  const leitura = valor as Record<string, unknown>;
  return (
    Array.isArray(leitura.anos) &&
    Array.isArray(leitura.selecionado) &&
    Array.isArray(leitura.orientacao) &&
    typeof leitura.valores === 'object' &&
    leitura.valores !== null &&
    typeof leitura.graficos === 'object' &&
    leitura.graficos !== null
  );
}

function textoDosTotais(valores: Record<string, string | null>): string {
  return IDS_TOTAIS.map((id) => valores[id] ?? '').join('|');
}

function inteiro(texto: string | null | undefined, id: string): number {
  const limpo = (texto ?? '').replace(/[.\s]/g, '');
  if (!/^\d+$/.test(limpo)) {
    throw new Error(`Painel SES-RJ sem total numérico em #${id} (lido: ${JSON.stringify(texto ?? null)}).`);
  }
  return Number(limpo);
}

function inteiroDaCelula(valor: unknown): number | null {
  const numero = numeroDaCelula(valor);
  return numero === null || !Number.isInteger(numero) ? null : numero;
}

function numeroDaCelula(valor: unknown): number | null {
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : null;
  if (typeof valor !== 'string') return null;
  const limpo = valor.trim().replace(/\./g, '').replace(',', '.');
  if (!limpo) return null;
  const numero = Number(limpo);
  return Number.isFinite(numero) ? numero : null;
}

function decimal(valor: unknown): number | null {
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : null;
  if (typeof valor !== 'string') return null;
  const limpo = valor.trim().replace(',', '.');
  if (!limpo) return null;
  const numero = Number(limpo);
  return Number.isFinite(numero) ? numero : null;
}

function percentual(valor: number): number {
  return Math.round(valor * 100) / 100;
}

function normalizarCelula(valor: unknown): string {
  return String(valor ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function dataDeAtualizacao(texto: string | null): string {
  const achado = /(\d{2})\/(\d{2})\/(\d{4})\s*às\s*(\d{2}):(\d{2})/.exec(texto ?? '');
  if (!achado) {
    throw new Error(`Painel SES-RJ sem data de atualização reconhecível (lido: ${JSON.stringify(texto)}).`);
  }
  const [, dia, mes, ano, hora, minuto] = achado;
  const iso = `${ano}-${mes}-${dia}T${hora}:${minuto}:00${FUSO_PAINEL}`;
  if (!Number.isFinite(Date.parse(iso))) {
    throw new Error(`Painel SES-RJ com data de atualização inválida: ${iso}.`);
  }
  return iso;
}

// Funções abaixo rodam no navegador: o Puppeteer as serializa, então não podem
// fechar sobre nada do módulo.

/**
 * Retrato de um instante da página, o que a espera precisa para decidir.
 *
 * Separa o que o tempo esgotado sozinho não distingue: elemento que não existe
 * (layout mudou), elemento que existe sem valor desenhado (o Shiny ainda não
 * terminou) e a sessão que caiu de vez. O overlay `#shiny-disconnected-overlay` é
 * o marcador nativo da queda. Ele só nasce no `onDisconnected` do cliente, depois
 * de um socket ter existido, então não confunde com a página recém-aberta.
 */
function estadoDoPainel(): string {
  const janela = window as unknown as {
    echarts?: { getInstanceByDom: (el: Element | null) => unknown };
    Shiny?: { shinyapp?: { $socket?: unknown } };
  };
  const ids = [
    'casos_confirmados',
    'casos_notificados',
    'casos_descartados',
    'casos_provaveis',
    'casos_em_investigacao',
    'obitos',
  ];
  const semElemento: string[] = [];
  const semValor: string[] = [];
  for (const id of ids) {
    const elemento = document.getElementById(id);
    if (!elemento) semElemento.push('#' + id);
    else if (!/\d/.test(elemento.textContent ?? '')) semValor.push('#' + id);
  }
  // A lista é a mesma que `lerPainel` lê: gráfico que entra no retrato precisa estar
  // desenhado antes da leitura, ou o indicador sai vazio sem que ninguém saiba.
  for (const id of ['gg1', 'gg3', 'gg4', 'gg_sint', 'treemap']) {
    const elemento = document.getElementById(id);
    if (!elemento) semElemento.push('#' + id);
    else if (!janela.echarts?.getInstanceByDom(elemento)) semValor.push('#' + id);
  }
  const app = janela.Shiny?.shinyapp;
  const socketCaido =
    Boolean(app) && !app?.$socket && Boolean(document.querySelector('#shiny-disconnected-overlay'));
  return JSON.stringify({ semElemento, semValor, socketCaido });
}

/**
 * Devolve a página ao estado de espera depois da queda do socket.
 *
 * `reconnect()` cria um socket novo no mesmo documento. A página não reconecta
 * sozinha porque `$allowReconnect` é falso neste painel, então sem esta chamada o
 * socket zerado nunca volta e os totais nunca desenham.
 */
function reanimarPainel(): boolean {
  const janela = window as unknown as {
    Shiny?: { shinyapp?: { $socket?: unknown; reconnect?: () => void } };
  };
  const app = janela.Shiny?.shinyapp;
  if (!app?.reconnect || app.$socket) return false;
  app.reconnect();
  return true;
}

function trocarAno(ano: string): boolean {
  const seletor = document.getElementById('selecionaAno') as
    | (HTMLSelectElement & { selectize?: { setValue: (valor: string[]) => void } })
    | null;
  if (!seletor) return false;
  for (const opcao of seletor.options) opcao.selected = opcao.value === ano;
  if (seletor.selectize) seletor.selectize.setValue([ano]);
  else seletor.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
}

function anoAplicado(ano: string, totaisAnteriores: string): boolean {
  if (document.querySelector('.recalculating')) return false;
  const janela = window as unknown as {
    echarts?: {
      getInstanceByDom: (el: Element | null) => { getOption: () => { xAxis?: { data?: unknown }[] } } | undefined;
    };
  };
  const categorias = janela.echarts?.getInstanceByDom(document.getElementById('gg1'))?.getOption()
    ?.xAxis?.[0]?.data;
  const semanas = Array.isArray(categorias) ? categorias : [];
  if (semanas.length) return String(semanas[0]).startsWith(`${ano}/`);
  const totais = [
    'casos_confirmados',
    'casos_notificados',
    'casos_descartados',
    'casos_provaveis',
    'casos_em_investigacao',
    'obitos',
  ]
    .map((id) => document.getElementById(id)?.textContent?.trim() ?? '')
    .join('|');
  return totais !== totaisAnteriores;
}

function tabelaPreenchida(): boolean {
  return document.querySelectorAll('#tab_1 tbody tr').length > 0;
}

function lerPainel(): string {
  type Opcao = {
    xAxis?: { data?: unknown }[];
    yAxis?: { data?: unknown }[];
    series?: { name?: string; data?: unknown }[];
  };
  const janela = window as unknown as {
    echarts?: { getInstanceByDom: (el: Element | null) => { getOption: () => Opcao } | undefined };
  };
  const texto = (id: string) => document.getElementById(id)?.textContent?.trim() ?? null;
  const grafico = (id: string) => {
    const instancia = janela.echarts?.getInstanceByDom(document.getElementById(id));
    if (!instancia) return null;
    const opcao = instancia.getOption();
    return {
      xAxis: (opcao.xAxis ?? []).map((eixo) => eixo.data ?? null),
      yAxis: (opcao.yAxis ?? []).map((eixo) => eixo.data ?? null),
      series: (opcao.series ?? []).map((serie) => ({ name: serie.name ?? '', data: serie.data ?? [] })),
    };
  };
  const seletor = document.getElementById('selecionaAno') as
    | (HTMLSelectElement & {
        selectize?: { options: Record<string, unknown>; getValue: () => string[] };
      })
    | null;
  // O selectize guarda as opções e deixa no <select> só a escolhida.
  const anos = seletor?.selectize
    ? Object.keys(seletor.selectize.options)
    : seletor
      ? Array.from(seletor.options, (opcao) => opcao.value)
      : [];
  const selecionado = seletor?.selectize
    ? seletor.selectize.getValue()
    : seletor
      ? Array.from(seletor.selectedOptions, (opcao) => opcao.value)
      : [];
  const atualizado =
    Array.from(document.querySelectorAll('body *'))
      .filter(
        (elemento) =>
          elemento.childElementCount === 0 &&
          (elemento.textContent ?? '').trim().startsWith('Atualizado em:'),
      )
      .map((elemento) => (elemento.textContent ?? '').trim())[0] ?? null;
  const href = document.getElementById('baixar_mapa_1')?.getAttribute('href');

  return JSON.stringify({
    anos,
    selecionado,
    valores: Object.fromEntries(
      [
        'casos_confirmados',
        'casos_notificados',
        'casos_descartados',
        'casos_provaveis',
        'casos_em_investigacao',
        'obitos',
      ].map((id) => [id, texto(id)]),
    ),
    atualizado,
    planilha: href ? new URL(href, location.href).href : null,
    graficos: {
      gg1: grafico('gg1'),
      gg3: grafico('gg3'),
      gg4: grafico('gg4'),
      gg_sint: grafico('gg_sint'),
      treemap: grafico('treemap'),
    },
    orientacao: Array.from(
      document.querySelectorAll<HTMLTableRowElement>('#tab_1 table tr'),
      (linha) => Array.from(linha.cells, (celula) => celula.textContent?.trim() ?? ''),
    ),
  });
}

async function baixarPlanilha(url: string): Promise<string> {
  const resposta = await fetch(url, { credentials: 'same-origin' });
  if (!resposta.ok) throw new Error(`Planilha da SES-RJ respondeu HTTP ${resposta.status}.`);
  const bytes = new Uint8Array(await resposta.arrayBuffer());
  let binario = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binario += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binario);
}
