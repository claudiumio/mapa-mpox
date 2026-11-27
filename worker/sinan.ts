import { MUNICIPIOS } from './municipios';
import { POPULACAO_POR_CODIGO } from './populacao';
import { semanaEpidemiologica } from './semana';

/**
 * Sincronização com a API oficial de dados abertos do Ministério da Saúde:
 * microdados de notificações de mpox do e-SUS Sinan.
 *
 * A API (https://apidadosabertos.saude.gov.br) serve ~75 mil notificações
 * nacionais em ~76 páginas de 1000, não aceita filtros por UF e responde sem
 * agregação. Baixar tudo de uma vez não cabe nos limites do Workers (50
 * subrequests e 10 ms de CPU por invocação), então a varredura é contínua:
 * cada invocação lê uma página, agrega os residentes do RJ em memória e grava
 * o progresso no D1. Uma passada completa conclui, publica os totais e
 * recomeça — os dados de origem são mensais, então algumas varreduras por dia
 * são mais que suficientes.
 */

const API_MPOX = 'https://apidadosabertos.saude.gov.br/vigilancia-e-meio-ambiente/mpox';
const LIMITE_PAGINA = 1000;
const TIMEOUT_MS = 20000;
/** Aproximação só para exibir progresso; o fim real é a página que volta curta. */
export const PAGINAS_APROX = 76;

const CODIGO6_POR_IBGE = new Map(MUNICIPIOS.map((m) => [m.c.slice(0, 6), m]));

interface Registro {
  classi_fin?: string;
  co_uf_res?: string;
  id_mn_resi?: string;
  evolucao?: string;
  hospital?: string;
  uti?: string;
  dt_notific?: string;
  dt_sin_pri?: string;
  dt_conclusao?: string;
  /** Sexo (cs_sexo): 1 masculino, 2 feminino; resto vira 'NI' no perfil. */
  cs_sexo?: string;
  /** Idade em anos (nu_idade_n); inválido vira 'NI' no perfil. */
  nu_idade_n?: string;
}

/**
 * Contagens por município. Os códigos foram conferidos contra a base completa do RJ
 * (7.851 notificações): classi_fin 1 confirmado, 2 descartado, 3 provável, 4/5/6/8 sem
 * classificação final; evolucao 1 óbito pelo agravo, 2 cura, 3 óbito por outra causa.
 * Isso fecha 2.061 confirmados e 5 óbitos, coerente com a letalidade da literatura.
 */
interface Contagem {
  /** confirmados */
  c: number;
  /** prováveis */
  p: number;
  /** descartados */
  d: number;
  /** sem classificação final */
  a: number;
  /** notificações */
  n: number;
  /** óbitos pelo agravo */
  o: number;
  /** hospitalizados */
  h: number;
  /** passaram por UTI */
  u: number;
  /** com data de encerramento */
  enc: number;
  /** encerrados em até 60 dias */
  enc60: number;
  /** sem data de encerramento */
  aber: number;
}

const VAZIO: Contagem = { c: 0, p: 0, d: 0, a: 0, n: 0, o: 0, h: 0, u: 0, enc: 0, enc60: 0, aber: 0 };

// A semana epidemiológica vive em worker/semana.ts, porque a regra brasileira
// (domingo a sábado) difere da ISO e é verificada por scripts/verificar-semana.ts.

/** Dias entre notificação e encerramento; negativo ou absurdo é descartado. */
function diasAteEncerrar(notificacao?: string, conclusao?: string): number | null {
  if (!notificacao || !conclusao) return null;
  const a = new Date(`${notificacao.slice(0, 10)}T00:00:00Z`).getTime();
  const b = new Date(`${conclusao.slice(0, 10)}T00:00:00Z`).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  const dias = (b - a) / 86400000;
  if (dias < 0 || dias > 3650) return null;
  return dias;
}

/** Contagem com o ano epidemiológico a que pertence. */
interface ContagemAno extends Contagem {
  ano: number;
}

/** Soma uma contagem em outra, campo a campo. */
function somarContagem(destino: Contagem, origem: Contagem): void {
  destino.c += origem.c;
  destino.p += origem.p;
  destino.d += origem.d;
  destino.a += origem.a;
  destino.n += origem.n;
  destino.o += origem.o;
  destino.h += origem.h;
  destino.u += origem.u;
  destino.enc += origem.enc;
  destino.enc60 += origem.enc60;
  destino.aber += origem.aber;
}

/**
 * Sexo e faixa etária de um registro, nas convenções do Sinan.
 * Sexo: cs_sexo 1 é masculino, 2 é feminino; qualquer outro valor, incluindo 9
 * (ignorado) e vazio, vira 'NI'. Idade (nu_idade_n) já vem em anos na API.
 */
export type Sexo = 'M' | 'F' | 'NI';
export type FaixaEtaria = '0-17' | '18-29' | '30-39' | '40-49' | '50+' | 'NI';

export function sexoDoRegistro(valor: unknown): Sexo {
  const v = String(valor ?? '').trim();
  if (v === '1') return 'M';
  if (v === '2') return 'F';
  return 'NI';
}

export function faixaDoRegistro(valor: unknown): FaixaEtaria {
  const n = Number(valor);
  if (!Number.isFinite(n) || n < 0 || n > 120) return 'NI';
  if (n <= 17) return '0-17';
  if (n <= 29) return '18-29';
  if (n <= 39) return '30-39';
  if (n <= 49) return '40-49';
  return '50+';
}

interface EstadoSync {
  passagem: string;
  pagina: number;
  acumulado: Record<string, Contagem>;
  /** Chave `${codigo6}|${ano}`. Alimenta o filtro por ano do painel. */
  porAno: Record<string, ContagemAno>;
  /**
   * Chave `${codigo6}|${ano}|${sexo}|${faixa}`, só com casos confirmados. É o que
   * alimenta o bloco de perfil do painel — sempre oficial, nunca de notícia.
   */
  perfil: Record<string, number>;
  notificacoesRj: number;
  registrosLidos: number;
  tentativas: number;
  lacunas: number;
}

export interface ResultadoSync {
  acao: 'processada' | 'finalizada' | 'falha' | 'pulada' | 'travada';
  pagina: number;
  rjNaPagina: number;
  notificacoesRj: number;
  registrosLidos: number;
  lacunas: number;
  erro?: string;
}

/**
 * Normaliza uma contagem vinda do banco. O acumulado é persistido como JSON entre
 * execuções, então ele pode ter sido gravado por uma versão anterior do schema, com
 * menos campos, ou com null onde hoje esperamos número. Sem isso, um campo ausente
 * chega como `undefined` no bind do D1 e a sincronização inteira falha com
 * D1_TYPE_ERROR — foi o que travou a varredura.
 */
function normalizarContagem(valor: unknown): Contagem {
  const bruto = (valor ?? {}) as Partial<Record<keyof Contagem, unknown>>;
  const numero = (v: unknown) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  };
  return {
    c: numero(bruto.c),
    p: numero(bruto.p),
    d: numero(bruto.d),
    a: numero(bruto.a),
    n: numero(bruto.n),
    o: numero(bruto.o),
    h: numero(bruto.h),
    u: numero(bruto.u),
    enc: numero(bruto.enc),
    enc60: numero(bruto.enc60),
    aber: numero(bruto.aber),
  };
}

async function lerEstado(env: { DB: D1Database }): Promise<EstadoSync> {
  const linha = await env.DB.prepare(`SELECT * FROM sinan_sync WHERE id = 1`).first<{
    passagem: string;
    pagina: number;
    acumulado: string;
    notificacoes_rj: number;
    registros_lidos: number;
    tentativas: number;
    lacunas: number;
    por_ano: string;
    por_perfil: string;
  }>();

  if (!linha) {
    return {
      passagem: crypto.randomUUID(),
      // O offset da API é baseado em zero: a página 0 é a primeira. Começar em 1
      // pulava mil registros por varredura — medido: 74.417 lidos contra 75.417
      // publicados, e 47 notificações do RJ a menos, todas sem classificação final.
      pagina: 0,
      acumulado: {},
      porAno: {},
      perfil: {},
      notificacoesRj: 0,
      registrosLidos: 0,
      tentativas: 0,
      lacunas: 0,
    };
  }

  let acumulado: Record<string, Contagem> = {};
  try {
    const bruto = JSON.parse(linha.acumulado) as Record<string, unknown>;
    for (const [codigo, contagem] of Object.entries(bruto)) {
      acumulado[codigo] = normalizarContagem(contagem);
    }
  } catch {
    acumulado = {};
  }

  let porAno: Record<string, ContagemAno> = {};
  try {
    const bruto = JSON.parse(linha.por_ano ?? '{}') as Record<string, unknown>;
    for (const [chave, contagem] of Object.entries(bruto)) {
      const base = normalizarContagem(contagem);
      const ano = Number((contagem as { ano?: unknown })?.ano);
      if (!Number.isFinite(ano)) continue;
      porAno[chave] = { ...base, ano };
    }
  } catch {
    porAno = {};
  }

  let perfil: Record<string, number> = {};
  try {
    const bruto = JSON.parse(linha.por_perfil ?? '{}') as Record<string, unknown>;
    for (const [chave, valor] of Object.entries(bruto)) {
      const n = Number(valor);
      if (Number.isFinite(n) && n > 0) perfil[chave] = n;
    }
  } catch {
    perfil = {};
  }

  return {
    passagem: linha.passagem,
    pagina: linha.pagina,
    acumulado,
    porAno,
    perfil,
    notificacoesRj: linha.notificacoes_rj,
    registrosLidos: linha.registros_lidos,
    tentativas: linha.tentativas,
    lacunas: linha.lacunas,
  };
}

/**
 * UPSERT do progresso, pronto para entrar em batch com as outras escritas da página.
 *
 * Um comando só, sem caminho alternativo. A versão anterior engolia a falha e gravava
 * o progresso sem `por_ano`/`por_perfil`: quando o deploy ficou à frente das
 * migrações, o acumulado seguiu completo e o recorte por ano congelou nas primeiras
 * páginas — e a publicação seguinte trocou as tabelas por ano por esse retrato
 * parcial. Falhar alto aqui é o comportamento correto: a página não avança e o painel
 * mantém a última publicação íntegra.
 */
function statementEstado(env: { DB: D1Database }, estado: EstadoSync): D1PreparedStatement {
  return env.DB.prepare(
    `INSERT INTO sinan_sync
       (id, passagem, pagina, acumulado, por_ano, por_perfil, notificacoes_rj, registros_lidos, tentativas, lacunas, atualizado_em)
     VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET
       passagem = excluded.passagem,
       pagina = excluded.pagina,
       acumulado = excluded.acumulado,
       por_ano = excluded.por_ano,
       por_perfil = excluded.por_perfil,
       notificacoes_rj = excluded.notificacoes_rj,
       registros_lidos = excluded.registros_lidos,
       tentativas = excluded.tentativas,
       lacunas = excluded.lacunas,
       atualizado_em = excluded.atualizado_em`,
  ).bind(
    estado.passagem,
    estado.pagina,
    JSON.stringify(estado.acumulado),
    JSON.stringify(estado.porAno),
    JSON.stringify(estado.perfil),
    estado.notificacoesRj,
    estado.registrosLidos,
    estado.tentativas,
    estado.lacunas,
    new Date().toISOString(),
  );
}

/** Série da página, agregada por município e semana epidemiológica. */
export interface PontoSerie {
  codigo: string;
  ano: number;
  semana: number;
  confirmados: number;
  notificacoes: number;
}

/**
 * Linhas da série de uma página, prontas para o batch. SOMA no preparo: cada página
 * traz apenas os registros dela; sobrescrever gravava só o que a última página que
 * tocou aquela semana trazia e descartava o resto — a série chegou a somar 869 de
 * 2.061.
 *
 * Devolve instruções em vez de executar porque elas nunca podem ser gravadas
 * separadas do progresso que diz que a página foi lida: sozinhas, uma falha na
 * gravação do progresso repetiria a página e contaria tudo duas vezes.
 */
function insercoesSerie(env: { DB: D1Database }, serie: PontoSerie[]): D1PreparedStatement[] {
  const agora = new Date().toISOString();
  return serie.map((p) =>
    env.DB.prepare(
      `INSERT INTO sinan_serie_nova (municipio_codigo, ano, semana, confirmados, notificacoes, atualizado_em)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (municipio_codigo, ano, semana) DO UPDATE SET
         confirmados = sinan_serie_nova.confirmados + excluded.confirmados,
         notificacoes = sinan_serie_nova.notificacoes + excluded.notificacoes,
         atualizado_em = excluded.atualizado_em`,
    ).bind(p.codigo, p.ano, p.semana, p.confirmados, p.notificacoes, agora),
  );
}

/** Agrega os residentes do RJ de uma página ao acumulado e à série dela. */
function absorverPagina(registros: Registro[], estado: EstadoSync): { rjNaPagina: number; serie: PontoSerie[] } {
  let rjNaPagina = 0;
  const serie = new Map<string, PontoSerie>();

  for (const r of registros) {
    estado.registrosLidos += 1;
    if (String(r.co_uf_res ?? '') !== '33') continue;
    rjNaPagina += 1;
    estado.notificacoesRj += 1;

    const codigo6 = String(r.id_mn_resi ?? '').trim();
    if (!codigo6 || !CODIGO6_POR_IBGE.has(codigo6)) continue;

    const atual = estado.acumulado[codigo6] ?? { ...VAZIO };
    const confirmado = r.classi_fin === '1';

    // O mesmo registro alimenta o acumulado geral e o acumulado do seu ano. Uma função
    // só, para os dois nunca divergirem na regra.
    const somar = (destino: Contagem) => {
      destino.n += 1;
      if (confirmado) destino.c += 1;
      else if (r.classi_fin === '3') destino.p += 1;
      else if (r.classi_fin === '2') destino.d += 1;
      else destino.a += 1;

      if (r.evolucao === '1') destino.o += 1;
      // Internação e UTI medem gravidade ENTRE confirmados. Contar também descartados
      // inflava a taxa: no RJ são 107 internados entre confirmados (5,2%) contra 394
      // no total, número que já não compara com a literatura.
      if (confirmado && r.hospital === '1') destino.h += 1;
      if (confirmado && r.uti === '1') destino.u += 1;

      const dias = diasAteEncerrar(r.dt_notific, r.dt_conclusao);
      if (dias === null) destino.aber += 1;
      else {
        destino.enc += 1;
        if (dias <= 60) destino.enc60 += 1;
      }
    };

    somar(atual);
    estado.acumulado[codigo6] = atual;

    // Mesmo recorte, por ANO EPIDEMIOLÓGICO — não por ano civil. A diferença não é
    // cosmética: 01 a 03/01/2026 pertencem à SE 53 de 2025, então o ano civil jogaria
    // esses casos em 2026 e o total do ano divergiria da série (115 contra 112).
    const periodoAno = semanaEpidemiologica(r.dt_sin_pri ?? r.dt_notific);
    if (periodoAno) {
      const chaveAno = `${codigo6}|${periodoAno.ano}`;
      const doAno = estado.porAno[chaveAno] ?? { ...VAZIO, ano: periodoAno.ano };
      somar(doAno);
      estado.porAno[chaveAno] = doAno;

      // Perfil do caso confirmado: sexo e faixa etária no ano epidemiológico.
      // Só confirmados, como a OPAS apresenta os perfis de país.
      if (confirmado) {
        const chavePerfil = `${codigo6}|${periodoAno.ano}|${sexoDoRegistro(r.cs_sexo)}|${faixaDoRegistro(r.nu_idade_n)}`;
        estado.perfil[chavePerfil] = (estado.perfil[chavePerfil] ?? 0) + 1;
      }
    }

    const periodo = semanaEpidemiologica(r.dt_sin_pri ?? r.dt_notific);
    if (periodo) {
      const chave = `${codigo6}-${periodo.ano}-${periodo.semana}`;
      const ponto = serie.get(chave) ?? {
        codigo: CODIGO6_POR_IBGE.get(codigo6)!.c,
        ano: periodo.ano,
        semana: periodo.semana,
        confirmados: 0,
        notificacoes: 0,
      };
      ponto.notificacoes += 1;
      if (confirmado) ponto.confirmados += 1;
      serie.set(chave, ponto);
    }
  }

  return { rjNaPagina, serie: [...serie.values()] };
}

/** Fecha a varredura: publica municípios e estado, reinicia o progresso. */
/**
 * Faixa aceita para a publicação: uma varredura só substitui a anterior se as duas
 * contagens que ela publica — registros nacionais lidos e notificações de residentes
 * do RJ — ficarem perto das que estão no ar.
 *
 * O piso nacional sozinho não bastava. Em 27/11/2026 a varredura em curso lia 84.000
 * registros (a fonte inteira tem 75.417) porque o CDN da API serve páginas cheias para
 * offsets além do fim, e ao mesmo tempo acumulava menos notificações do RJ que o
 * publicado: páginas repetidas e páginas faltando na mesma passagem. Pelo critério
 * antigo ela publicaria — 84.000 ≥ 90% de 75.417 — e o painel perderia ~10% dos
 * confirmados sem erro visível.
 *
 * A folga é de 10% para cada lado, e cada lado cede de um jeito, porque os dois erros
 * não custam o mesmo:
 *
 * - Acima do teto, a faixa cede depois de `HORAS_FAIXA_VENCIDA` sem publicação aceita.
 *   O patamar publicado só muda quando uma varredura é aceita, então um lote grande de
 *   notificações atrasadas entrando de uma vez travaria o painel para sempre se o teto
 *   fosse eterno. Crescimento não esconde caso nenhum: publicar um número maior e
 *   verdadeiro é melhor do que ficar dois dias com o antigo.
 * - Abaixo do piso, não cede nunca. Um número menor que o publicado significa casos
 *   desaparecendo do painel, e nenhuma espera transforma isso em verdade. Se a fonte
 *   tiver mesmo encolhido — registros duplicados removidos na origem —, a confirmação é
 *   humana: alguém confere na fonte e ajusta `sinan_estado` à mão. Enquanto isso não
 *   acontece, o painel mantém o último retrato íntegro e o log repete, a cada passagem,
 *   qual contagem ficou abaixo do piso.
 */
const FRACAO_MINIMA_PUBLICACAO = 0.9;
const TETO_PUBLICACAO = 1.1;
const HORAS_FAIXA_VENCIDA = 48;

export async function podePublicar(
  env: { DB: D1Database },
  varredura: { registrosLidos: number; notificacoesRj: number },
): Promise<boolean> {
  const anterior = await env.DB.prepare(
    `SELECT registros_nacionais AS lidos, notificacoes AS rj, concluida_em AS concluidaEm
     FROM sinan_estado WHERE id = 1`,
  ).first<{ lidos: number; rj: number; concluidaEm: string }>();
  if (!anterior || !anterior.lidos) return true;

  const minimoLidos = anterior.lidos * FRACAO_MINIMA_PUBLICACAO;
  const maximoLidos = anterior.lidos * TETO_PUBLICACAO;
  const minimoRj = (anterior.rj ?? 0) * FRACAO_MINIMA_PUBLICACAO;
  const maximoRj = (anterior.rj ?? 0) * TETO_PUBLICACAO;

  const perdas = [
    varredura.registrosLidos < minimoLidos
      ? `${varredura.registrosLidos} registros abaixo do piso ${Math.ceil(minimoLidos)}`
      : null,
    varredura.notificacoesRj < minimoRj
      ? `${varredura.notificacoesRj} notificações do RJ abaixo do piso ${Math.ceil(minimoRj)}`
      : null,
  ].filter((perda) => perda !== null);
  if (perdas.length > 0) {
    console.error(
      `[publicacao] varredura descartada: ${perdas.join('; ')}; mantida a publicação ` +
        `anterior (um número menor que o publicado precisa de conferência na fonte)`,
    );
    return false;
  }

  const excessos = [
    varredura.registrosLidos > maximoLidos
      ? `${varredura.registrosLidos} registros acima do teto ${Math.floor(maximoLidos)}`
      : null,
    varredura.notificacoesRj > maximoRj
      ? `${varredura.notificacoesRj} notificações do RJ acima do teto ${Math.floor(maximoRj)}`
      : null,
  ].filter((excesso) => excesso !== null);
  if (excessos.length === 0) return true;

  const desdeUltima = Date.now() - Date.parse(anterior.concluidaEm ?? '');
  const horas = desdeUltima / 3600000;
  if (!(Number.isFinite(desdeUltima) && desdeUltima >= HORAS_FAIXA_VENCIDA * 3600000)) {
    console.error(
      `[publicacao] varredura descartada: ${excessos.join('; ')}; mantida a publicação anterior`,
    );
    return false;
  }
  console.error(
    `[publicacao] teto suspenso após ${Math.floor(horas)}h sem publicação aceita: ` +
      `${excessos.join('; ')} entram como novo patamar`,
  );
  return true;
}

/**
 * Fração mínima do acumulado que o recorte por ano precisa cobrir para substituir a
 * publicação anterior.
 *
 * O recorte anual não vive numa tabela como a série: ele é carregado do JSON de
 * progresso (`sinan_sync.por_ano`) e consolidado no fim da varredura. Quando esse
 * JSON fica para trás em relação ao acumulado, a publicação trocaria as tabelas por
 * ano por um retrato parcial. Foi o que aconteceu em 26/11/2026 02:05 UTC: o deploy
 * já escrevia `por_perfil`, a migração 0010 só foi aplicada às 01:28, o UPSERT
 * principal falhava e caía no caminho antigo — o acumulado terminou completo (2.061
 * confirmados, 75.417 registros lidos) e o por ano parou nas primeiras páginas (58
 * notificações, só 2022-2024). A troca publicou esse retrato e 2025/2026
 * desapareceram do painel.
 *
 * Como em `podePublicar`, 90% é frouxo de propósito: cobre o crescimento normal da
 * fonte e barra recorte que nasceu incompleto. Quando a guarda recusa, o painel
 * continua com o último retrato anual íntegro e o problema aparece no log.
 */
const FRACAO_MINIMA_ANUAL = 0.9;

export interface LinhaMunicipioAno {
  codigo: string;
  ano: number;
  contagem: Contagem;
}

export interface PlanoAnual {
  anos: number[];
  estado: { ano: number; contagem: Contagem }[];
  municipios: LinhaMunicipioAno[];
}

/**
 * Consolida o recorte por ano em linhas prontas para o preparo da publicação.
 *
 * Cada ano recebe os 92 municípios, inclusive quem não teve caso, para o filtro por
 * ano não esconder município nem deixar incidência sem denominador. Devolve null
 * quando o recorte não pode substituir o que está no ar — sem ano nenhum ou cobrindo
 * menos de `FRACAO_MINIMA_ANUAL` das notificações acumuladas.
 */
export function planejarAnual(
  porAno: Record<string, ContagemAno>,
  total: Contagem,
): PlanoAnual | null {
  const anos = [...new Set(Object.values(porAno).map((c) => c.ano))].sort((a, b) => a - b);
  if (anos.length === 0) return null;

  const estado: PlanoAnual['estado'] = [];
  const municipios: LinhaMunicipioAno[] = [];
  const coberto: Contagem = { ...VAZIO };

  for (const ano of anos) {
    const doAno: Contagem = { ...VAZIO };
    for (const { c } of MUNICIPIOS) {
      const municipio = CODIGO6_POR_IBGE.get(c.slice(0, 6));
      if (!municipio || municipio.c !== c) continue;
      const contagem = porAno[`${c.slice(0, 6)}|${ano}`] ?? VAZIO;
      somarContagem(doAno, contagem);
      municipios.push({ codigo: c, ano, contagem });
    }
    somarContagem(coberto, doAno);
    estado.push({ ano, contagem: doAno });
  }

  if (coberto.n < total.n * FRACAO_MINIMA_ANUAL) return null;
  return { anos, estado, municipios };
}

/**
 * Fecha a varredura. Devolve false quando a publicação foi recusada pela guarda de
 * integridade — nesse caso nada é gravado e o ciclo anterior continua no ar.
 */
async function finalizar(
  env: { DB: D1Database },
  estado: EstadoSync,
  serie: PontoSerie[],
): Promise<boolean> {
  if (!(await podePublicar(env, estado))) {
    // Descarta o progresso: a próxima execução recomeça do zero em vez de continuar
    // sobre um acumulado que já nasceu incompleto.
    await env.DB.prepare(`DELETE FROM sinan_sync WHERE id = 1`).run();
    return false;
  }

  const agora = new Date().toISOString();
  const total: Contagem = { ...VAZIO };

  const insercoes: D1PreparedStatement[] = [];
  // A última página entra no mesmo batch da publicação: se algo falhar, nem a
  // contagem dela na série nem a troca das tabelas acontecem, e a página é refeita
  // na próxima invocação em vez de somar duas vezes.
  if (estado.pagina === 0) {
    insercoes.push(env.DB.prepare(`DELETE FROM sinan_serie_nova`));
    insercoes.push(env.DB.prepare(`DELETE FROM sinan_perfil_nova`));
  }
  insercoes.push(...insercoesSerie(env, serie));
  // Percorre os 92 municípios, não só os que apareceram na varredura. Município sem
  // registro precisa existir com zero: sem a linha, ele desaparecia do seletor (a
  // lista chegava a 77) e ficava sem denominador populacional, então incidência e
  // mortalidade dele nunca poderiam ser calculadas.
  for (const { c } of MUNICIPIOS) {
    const municipio = CODIGO6_POR_IBGE.get(c.slice(0, 6));
    if (!municipio || municipio.c !== c) continue;
    const contagem = estado.acumulado[c.slice(0, 6)] ?? VAZIO;
    somarContagem(total, contagem);

    const populacao = POPULACAO_POR_CODIGO.get(c)?.pop ?? 0;
    insercoes.push(
      env.DB.prepare(
        `INSERT INTO sinan_municipios (municipio_codigo, municipio_nome, confirmados, provaveis, notificacoes,
           descartados, sem_classificacao, obitos, hospitalizados, em_uti, encerrados, encerrados_60d,
           sem_encerramento, populacao, atualizado_em)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (municipio_codigo) DO UPDATE SET
           municipio_nome = excluded.municipio_nome,
           confirmados = excluded.confirmados,
           provaveis = excluded.provaveis,
           notificacoes = excluded.notificacoes,
           descartados = excluded.descartados,
           sem_classificacao = excluded.sem_classificacao,
           obitos = excluded.obitos,
           hospitalizados = excluded.hospitalizados,
           em_uti = excluded.em_uti,
           encerrados = excluded.encerrados,
           encerrados_60d = excluded.encerrados_60d,
           sem_encerramento = excluded.sem_encerramento,
           populacao = excluded.populacao,
           atualizado_em = excluded.atualizado_em`,
      ).bind(
        municipio.c,
        municipio.n,
        contagem.c,
        contagem.p,
        contagem.n,
        contagem.d,
        contagem.a,
        contagem.o,
        contagem.h,
        contagem.u,
        contagem.enc,
        contagem.enc60,
        contagem.aber,
        populacao,
        agora,
      ),
    );
  }

  insercoes.push(
    env.DB.prepare(
      `INSERT INTO sinan_estado (id, confirmados, provaveis, notificacoes, registros_nacionais, com_lacunas, concluida_em,
         descartados, sem_classificacao, obitos, hospitalizados, em_uti, encerrados, encerrados_60d, sem_encerramento)
       VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET
         confirmados = excluded.confirmados,
         provaveis = excluded.provaveis,
         notificacoes = excluded.notificacoes,
         registros_nacionais = excluded.registros_nacionais,
         com_lacunas = excluded.com_lacunas,
         concluida_em = excluded.concluida_em,
         descartados = excluded.descartados,
         sem_classificacao = excluded.sem_classificacao,
         obitos = excluded.obitos,
         hospitalizados = excluded.hospitalizados,
         em_uti = excluded.em_uti,
         encerrados = excluded.encerrados,
         encerrados_60d = excluded.encerrados_60d,
         sem_encerramento = excluded.sem_encerramento`,
    ).bind(
      total.c,
      total.p,
      estado.notificacoesRj,
      estado.registrosLidos,
      estado.lacunas,
      agora,
      total.d,
      total.a,
      total.o,
      total.h,
      total.u,
      total.enc,
      total.enc60,
      total.aber,
    ),
  );

  // Agregados por ano. A consolidação e a guarda vivem em `planejarAnual`: quando ela
  // recusa o recorte, as tabelas por ano continuam como estão e só o acumulado é
  // publicado — o painel perde a atualidade do ano, nunca o retrato íntegro.
  const plano = planejarAnual(estado.porAno, total);
  // Sem a tabela de perfil, a migração ainda não foi aplicada: publica o resto e
  // deixa o perfil para a próxima passagem completa. Verificação direta no catálogo,
  // porque um batch que referencia tabela inexistente falharia inteiro.
  const temPerfil = await env.DB.prepare(
    `SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'sinan_perfil'`,
  ).first<{ name: string }>();

  if (plano) {
    for (const { codigo, ano, contagem } of plano.municipios) {
      insercoes.push(
        env.DB.prepare(
          `INSERT INTO sinan_municipios_ano_nova (
             municipio_codigo, ano, confirmados, provaveis, notificacoes, descartados,
             sem_classificacao, obitos, hospitalizados, em_uti, encerrados, encerrados_60d,
             sem_encerramento)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (municipio_codigo, ano) DO UPDATE SET
             confirmados = excluded.confirmados, provaveis = excluded.provaveis,
             notificacoes = excluded.notificacoes, descartados = excluded.descartados,
             sem_classificacao = excluded.sem_classificacao, obitos = excluded.obitos,
             hospitalizados = excluded.hospitalizados, em_uti = excluded.em_uti,
             encerrados = excluded.encerrados, encerrados_60d = excluded.encerrados_60d,
             sem_encerramento = excluded.sem_encerramento`,
        ).bind(
          codigo,
          ano,
          contagem.c,
          contagem.p,
          contagem.n,
          contagem.d,
          contagem.a,
          contagem.o,
          contagem.h,
          contagem.u,
          contagem.enc,
          contagem.enc60,
          contagem.aber,
        ),
      );
    }

    for (const { ano, contagem } of plano.estado) {
      insercoes.push(
        env.DB.prepare(
          `INSERT INTO sinan_estado_ano_nova (
             ano, confirmados, provaveis, notificacoes, descartados, sem_classificacao,
             obitos, hospitalizados, em_uti, encerrados, encerrados_60d, sem_encerramento)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (ano) DO UPDATE SET
             confirmados = excluded.confirmados, provaveis = excluded.provaveis,
             notificacoes = excluded.notificacoes, descartados = excluded.descartados,
             sem_classificacao = excluded.sem_classificacao, obitos = excluded.obitos,
             hospitalizados = excluded.hospitalizados, em_uti = excluded.em_uti,
             encerrados = excluded.encerrados, encerrados_60d = excluded.encerrados_60d,
             sem_encerramento = excluded.sem_encerramento`,
        ).bind(
          ano,
          contagem.c,
          contagem.p,
          contagem.n,
          contagem.d,
          contagem.a,
          contagem.o,
          contagem.h,
          contagem.u,
          contagem.enc,
          contagem.enc60,
          contagem.aber,
        ),
      );
    }

    // Perfil: cada combinação município|ano|sexo|faixa vira uma linha no preparo. Como
    // as chaves já carregam tudo, é inserção direta, sem precisar percorrer os 92.
    for (const [chave, confirmados] of Object.entries(estado.perfil)) {
      const [codigo6, anoTexto, sexo, faixa] = chave.split('|');
      const municipio = CODIGO6_POR_IBGE.get(codigo6);
      if (!municipio) continue;
      insercoes.push(
        env.DB.prepare(
          `INSERT INTO sinan_perfil_nova (municipio_codigo, ano, sexo, faixa, confirmados)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT (municipio_codigo, ano, sexo, faixa) DO UPDATE SET
             confirmados = excluded.confirmados`,
        ).bind(municipio.c, Number(anoTexto), sexo, faixa, confirmados),
      );
    }

    // Troca as publicações por ano de uma vez, dentro do mesmo batch.
    insercoes.push(env.DB.prepare(`DELETE FROM sinan_municipios_ano`));
    insercoes.push(
      env.DB.prepare(`INSERT INTO sinan_municipios_ano SELECT * FROM sinan_municipios_ano_nova`),
    );
    insercoes.push(env.DB.prepare(`DELETE FROM sinan_municipios_ano_nova`));
    insercoes.push(env.DB.prepare(`DELETE FROM sinan_estado_ano`));
    insercoes.push(
      env.DB.prepare(`INSERT INTO sinan_estado_ano SELECT * FROM sinan_estado_ano_nova`),
    );
    insercoes.push(env.DB.prepare(`DELETE FROM sinan_estado_ano_nova`));
    if (temPerfil) {
      insercoes.push(env.DB.prepare(`DELETE FROM sinan_perfil`));
      insercoes.push(
        env.DB.prepare(`INSERT INTO sinan_perfil SELECT * FROM sinan_perfil_nova`),
      );
      insercoes.push(env.DB.prepare(`DELETE FROM sinan_perfil_nova`));
    }
  } else {
    const notificacoesAno = Object.values(estado.porAno).reduce((soma, c) => soma + c.n, 0);
    console.error(
      `[publicacao] recorte por ano descartado: ${notificacoesAno} notificações contra ` +
        `${total.n} acumuladas, ${Object.keys(estado.porAno).length} chaves; mantida a publicação anterior`,
    );
    // O preparo é descartado para a próxima publicação não herdar um retrato que não
    // passou na guarda.
    insercoes.push(env.DB.prepare(`DELETE FROM sinan_municipios_ano_nova`));
    insercoes.push(env.DB.prepare(`DELETE FROM sinan_estado_ano_nova`));
    if (temPerfil) insercoes.push(env.DB.prepare(`DELETE FROM sinan_perfil_nova`));
  }

  // Publica a série de uma vez, dentro do mesmo batch: troca o que está no ar pelo
  // que a passagem construiu no preparo. É o que impede o gráfico de mostrar uma
  // passagem pela metade.
  insercoes.push(env.DB.prepare(`DELETE FROM sinan_serie`));
  insercoes.push(
    env.DB.prepare(
      `INSERT INTO sinan_serie (municipio_codigo, ano, semana, confirmados, notificacoes, atualizado_em)
       SELECT municipio_codigo, ano, semana, confirmados, notificacoes, atualizado_em
       FROM sinan_serie_nova`,
    ),
  );
  insercoes.push(env.DB.prepare(`DELETE FROM sinan_serie_nova`));

  await env.DB.batch(insercoes);

  // Zera o progresso para começar a próxima varredura do zero.
  await env.DB.prepare(`DELETE FROM sinan_sync WHERE id = 1`).run();

  await conferirIntegridade(env);
  return true;
}

/**
 * Confere, depois de publicar, que a série e o estado contam a mesma coisa. Uma
 * divergência aqui significa que alguém escreveu em uma tabela sem escrever na
 * outra — foi exatamente o sintoma do UPSERT que sobrescrevia. Não corrige nada:
 * registra, para o erro aparecer no log em vez de virar número silencioso.
 */
async function conferirIntegridade(env: { DB: D1Database }): Promise<void> {
  const linha = await env.DB.prepare(
    `SELECT (SELECT COALESCE(SUM(confirmados),0) FROM sinan_serie) AS serie_c,
            (SELECT COALESCE(SUM(confirmados),0) FROM sinan_municipios) AS mun_c,
            (SELECT confirmados FROM sinan_estado WHERE id = 1) AS estado_c`,
  ).first<{ serie_c: number; mun_c: number; estado_c: number }>();
  if (!linha) return;
  if (linha.serie_c !== linha.estado_c || linha.mun_c !== linha.estado_c) {
    console.error(
      `[integridade] série=${linha.serie_c} municípios=${linha.mun_c} estado=${linha.estado_c}`,
    );
  }
}

/** Processa várias páginas em sequência, parando ao completar a varredura. */
/**
 * Trava de execução. A série é construída somando página a página, e só é apagada
 * na primeira página da passagem; duas execuções concorrentes somam sobre a mesma
 * base e a série dobra. Foi observado: 2.061 confirmados viraram 4.238.
 *
 * O UPDATE condicional é a parte importante: ele só vale se a trava anterior já
 * tiver vencido, e o número de linhas alteradas diz se este processo a obteve. Ela
 * cobre a invocação inteira, publicação inclusive: `finalizar` roda dentro do mesmo
 * `sincronizarVarias` que tomou a trava.
 */
const TRAVA_SEGUNDOS = 240;

/**
 * A trava carrega o identificador de quem a obteve. Sem ele, uma execução que
 * perdeu a validade durante uma invocação lenta liberava a trava da execução
 * seguinte com o `UPDATE ... WHERE id = 1` incondicional que existia antes, e as
 * duas passavam a escrever as mesmas tabelas.
 */
async function pegarTrava(env: { DB: D1Database }, dono: string): Promise<boolean> {
  const agora = new Date();
  const ate = new Date(agora.getTime() + TRAVA_SEGUNDOS * 1000).toISOString();
  const resultado = await env.DB.prepare(
    `INSERT INTO sinan_trava (id, ate, dono) VALUES (1, ?, ?)
     ON CONFLICT(id) DO UPDATE SET ate = excluded.ate, dono = excluded.dono
     WHERE sinan_trava.ate < ?`,
  )
    .bind(ate, dono, agora.toISOString())
    .run();
  return (resultado.meta.changes ?? 0) > 0;
}

/** Estende a própria trava; devolve false quando ela já passou para outra execução. */
async function renovarTrava(env: { DB: D1Database }, dono: string): Promise<boolean> {
  const ate = new Date(Date.now() + TRAVA_SEGUNDOS * 1000).toISOString();
  const resultado = await env.DB.prepare(
    `UPDATE sinan_trava SET ate = ? WHERE id = 1 AND dono = ?`,
  )
    .bind(ate, dono)
    .run();
  return (resultado.meta.changes ?? 0) > 0;
}

async function soltarTrava(env: { DB: D1Database }, dono: string): Promise<void> {
  await env.DB.prepare(
    `UPDATE sinan_trava SET ate = ?, dono = NULL WHERE id = 1 AND dono = ?`,
  )
    .bind(new Date(0).toISOString(), dono)
    .run();
}

export async function sincronizarVarias(env: { DB: D1Database }, paginas: number): Promise<ResultadoSync[]> {
  const dono = crypto.randomUUID();
  if (!(await pegarTrava(env, dono))) {
    return [
      {
        acao: 'travada',
        pagina: 0,
        rjNaPagina: 0,
        notificacoesRj: 0,
        registrosLidos: 0,
        lacunas: 0,
        erro: 'outra sincronização em andamento',
      },
    ];
  }

  const resultados: ResultadoSync[] = [];
  try {
    for (let i = 0; i < paginas; i++) {
      // Renova antes de cada página: uma invocação que demora mais que a validade
      // da trava não pode continuar escrevendo ao lado de quem a tomou depois.
      if (!(await renovarTrava(env, dono))) {
        resultados.push({
          acao: 'travada',
          pagina: 0,
          rjNaPagina: 0,
          notificacoesRj: 0,
          registrosLidos: 0,
          lacunas: 0,
          erro: 'trava perdida para outra sincronização',
        });
        break;
      }
      const resultado = await sincronizarPagina(env);
      resultados.push(resultado);
      if (resultado.acao === 'finalizada') break;
    }
  } finally {
    await soltarTrava(env, dono);
  }
  return resultados;
}

/**
 * Processa uma página da API. Idempotente: a contagem da página e o avanço do
 * progresso só são gravados juntos, no mesmo batch, então cair no meio refaz a página
 * sem contar nada duas vezes.
 */
export async function sincronizarPagina(env: { DB: D1Database }): Promise<ResultadoSync> {
  const estado = await lerEstado(env);

  let registros: Registro[] | null = null;
  let erro: string | undefined;

  try {
    // A API responde por CDN e, sem instrução contrária, pode devolver uma página
    // cacheada de outro offset: numa auditoria, duas páginas consecutivas vieram
    // com 890 de 1.000 registros em comum, e a varredura perdeu 46 registros do RJ.
    // O no-cache custa uma ida à origem a mais por página, uma vez por hora.
    const resposta = await fetch(`${API_MPOX}?limit=${LIMITE_PAGINA}&offset=${estado.pagina}`, {
      headers: { Accept: 'application/json', 'Cache-Control': 'no-cache', Pragma: 'no-cache' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!resposta.ok) {
      erro = `HTTP ${resposta.status}`;
    } else {
      const corpo = (await resposta.json()) as { mpox?: Registro[] };
      registros = Array.isArray(corpo.mpox) ? corpo.mpox : null;
      if (!registros) erro = 'resposta sem a lista "mpox"';
    }
  } catch (e) {
    erro = e instanceof Error ? e.message : 'falha desconhecida';
  }

  if (!registros) {
    // Não pula a página. Pular publica uma varredura incompleta, e o painel passa a
    // mostrar menos casos do que existem — foi observado: 2 páginas puladas, 2.000
    // registros nacionais e 188 notificações do RJ a menos, com o total anterior
    // sobrescrito. Manter a página preserva a última publicação completa e deixa a
    // varredura mais lenta, nunca menor.
    estado.tentativas += 1;
    await statementEstado(env, estado).run();
    return {
      acao: 'falha',
      pagina: estado.pagina,
      rjNaPagina: 0,
      notificacoesRj: estado.notificacoesRj,
      registrosLidos: estado.registrosLidos,
      lacunas: estado.lacunas,
      erro,
    };
  }

  const { rjNaPagina, serie } = absorverPagina(registros, estado);
  const fimDaVarredura = registros.length < LIMITE_PAGINA;

  if (fimDaVarredura) {
    const publicado = await finalizar(env, estado, serie);
    return {
      // Quando a guarda recusa a publicação, a varredura é descartada e o painel
      // continua com o último dado íntegro. Reportar 'finalizada' aqui esconderia
      // um ciclo que não publicou nada.
      acao: publicado ? 'finalizada' : 'falha',
      pagina: estado.pagina,
      rjNaPagina,
      notificacoesRj: estado.notificacoesRj,
      registrosLidos: estado.registrosLidos,
      lacunas: estado.lacunas,
      erro: publicado
        ? undefined
        : `varredura descartada (${estado.registrosLidos} registros lidos, ` +
          `${estado.notificacoesRj} notificações do RJ); mantido o último dado publicado`,
    };
  }

  // A contagem da página na série e o progresso entram no MESMO batch. Separados,
  // uma falha na gravação do progresso deixava a página somada no preparo sem
  // avançar `pagina`, e a invocação seguinte lia o mesmo offset e somava de novo —
  // a série ficava maior que o acumulado, sem erro nenhum.
  const escritas: D1PreparedStatement[] = [];
  // Primeira página de uma passagem: limpa o preparo, nunca a série publicada. A
  // publicação acontece só em finalizar(), quando a passagem termina. Antes, apagar
  // aqui deixava o gráfico zerado durante as ~19 horas da varredura — foi o que
  // apareceu em produção: 36 pontos, todos com zero.
  if (estado.pagina === 0) {
    escritas.push(env.DB.prepare(`DELETE FROM sinan_serie_nova`));
    escritas.push(env.DB.prepare(`DELETE FROM sinan_perfil_nova`));
  }
  escritas.push(...insercoesSerie(env, serie));

  estado.pagina += 1;
  estado.tentativas = 0;
  escritas.push(statementEstado(env, estado));
  await env.DB.batch(escritas);

  return {
    acao: 'processada',
    pagina: estado.pagina - 1,
    rjNaPagina,
    notificacoesRj: estado.notificacoesRj,
    registrosLidos: estado.registrosLidos,
    lacunas: estado.lacunas,
  };
}

export interface OficialMunicipio {
  codigo: string;
  nome: string;
  confirmados: number;
  provaveis: number;
  notificacoes: number;
  descartados?: number;
  semClassificacao?: number;
  obitos?: number;
  hospitalizados?: number;
  emUti?: number;
  encerrados?: number;
  encerrados60d?: number;
  semEncerramento?: number;
  populacao?: number;
  atualizadoEm: string;
}

export interface PerfilLinha {
  grupo: string;
  casos: number;
}

export interface ConsultaOficial {
  porMunicipio: OficialMunicipio[];
  /**
   * Perfil dos casos confirmados no recorte (ano e município): sexo e faixa etária.
   * Sempre oficial — notícia não traz esses campos, então não entra aqui.
   */
  perfil: { porSexo: PerfilLinha[]; porFaixa: PerfilLinha[] };
  estado: {
    confirmados: number;
    provaveis: number;
    notificacoes: number;
    registrosNacionais: number;
    comLacunas: number;
    concluidaEm: string;
    descartados: number;
    semClassificacao: number;
    obitos: number;
    hospitalizados: number;
    emUti: number;
    encerrados: number;
    encerrados60d: number;
    semEncerramento: number;
  } | null;
  progresso: {
    pagina: number;
    paginasAprox: number;
    atualizadoEm: string;
  } | null;
}

/**
 * Números publicados. Com `ano`, devolve o recorte daquele ano epidemiológico;
 * sem, devolve o acumulado desde 2022.
 *
 * O recorte anual vem de tabelas próprias porque nem tudo é soma: óbito, internação
 * e classificação final são contados por registro, no ano de início dos sintomas.
 * Usar o acumulado e dividir pelo ano daria letalidade falsa.
 */
export async function consultarOficial(
  env: { DB: D1Database },
  ano: number | null = null,
  municipioCodigo: string | null = null,
): Promise<ConsultaOficial> {
  if (ano !== null) return consultarOficialDoAno(env, ano, municipioCodigo);

  const [municipios, estado, sync, perfil] = await Promise.all([
    env.DB.prepare(
      `SELECT municipio_codigo AS codigo, municipio_nome AS nome, confirmados, provaveis,
              notificacoes, descartados, sem_classificacao AS semClassificacao, obitos,
              hospitalizados, em_uti AS emUti, encerrados, encerrados_60d AS encerrados60d,
              sem_encerramento AS semEncerramento, populacao, atualizado_em AS atualizadoEm
       FROM sinan_municipios
       ORDER BY confirmados DESC, notificacoes DESC`,
    ).all<OficialMunicipio>(),
    env.DB.prepare(
      `SELECT confirmados, provaveis, notificacoes, registros_nacionais AS registrosNacionais,
              com_lacunas AS comLacunas, concluida_em AS concluidaEm, descartados,
              sem_classificacao AS semClassificacao, obitos, hospitalizados, em_uti AS emUti,
              encerrados, encerrados_60d AS encerrados60d, sem_encerramento AS semEncerramento
       FROM sinan_estado WHERE id = 1`,
    ).first<ConsultaOficial['estado']>(),
    env.DB.prepare(
      `SELECT pagina, atualizado_em AS atualizadoEm FROM sinan_sync WHERE id = 1`,
    ).first<{ pagina: number; atualizadoEm: string }>(),
    consultarPerfil(env, null, municipioCodigo),
  ]);

  return {
    porMunicipio: municipios.results ?? [],
    perfil,
    estado,
    progresso: sync ? { pagina: sync.pagina, paginasAprox: PAGINAS_APROX, atualizadoEm: sync.atualizadoEm } : null,
  };
}

interface EstadoAno {
  confirmados: number;
  provaveis: number;
  notificacoes: number;
  descartados: number;
  semClassificacao: number;
  obitos: number;
  hospitalizados: number;
  emUti: number;
  encerrados: number;
  encerrados60d: number;
  semEncerramento: number;
}

async function consultarPerfil(
  env: { DB: D1Database },
  ano: number | null,
  municipioCodigo: string | null,
): Promise<{ porSexo: PerfilLinha[]; porFaixa: PerfilLinha[] }> {
  const vazio = { porSexo: [], porFaixa: [] };
  // Tabela ainda não migrada: perfil vazio em vez de painel quebrado.
  let porSexo;
  try {
    porSexo = await env.DB.prepare(
      `SELECT sexo AS grupo, SUM(confirmados) AS casos FROM sinan_perfil
       WHERE (? IS NULL OR ano = ?) AND (? IS NULL OR municipio_codigo = ?)
       GROUP BY sexo ORDER BY casos DESC`,
    )
      .bind(ano, ano, municipioCodigo, municipioCodigo)
      .all<PerfilLinha>();
  } catch {
    return vazio;
  }
  let porFaixa;
  try {
    porFaixa = await env.DB.prepare(
      `SELECT faixa AS grupo, SUM(confirmados) AS casos FROM sinan_perfil
       WHERE (? IS NULL OR ano = ?) AND (? IS NULL OR municipio_codigo = ?)
       GROUP BY faixa`,
    )
      .bind(ano, ano, municipioCodigo, municipioCodigo)
      .all<PerfilLinha>();
  } catch {
    return vazio;
  }
  // Ordem de leitura das faixas: 0-17, 18-29, 30-39, 40-49, 50+, NI por último.
  const ordem = ['0-17', '18-29', '30-39', '40-49', '50+', 'NI'];
  const faixas = (porFaixa.results ?? []).sort(
    (a, b) => ordem.indexOf(a.grupo) - ordem.indexOf(b.grupo),
  );
  return { porSexo: porSexo.results ?? [], porFaixa: faixas };
}

async function consultarOficialDoAno(
  env: { DB: D1Database },
  ano: number,
  municipioCodigo: string | null = null,
): Promise<ConsultaOficial> {
  const [municipios, estadoAno, global, sync, perfil] = await Promise.all([
    env.DB.prepare(
      `SELECT m.municipio_codigo AS codigo, m.municipio_nome AS nome,
              a.confirmados, a.provaveis, a.notificacoes, a.descartados,
              a.sem_classificacao AS semClassificacao, a.obitos, a.hospitalizados,
              a.em_uti AS emUti, a.encerrados, a.encerrados_60d AS encerrados60d,
              a.sem_encerramento AS semEncerramento, m.populacao, m.atualizado_em AS atualizadoEm
       FROM sinan_municipios_ano a
       JOIN sinan_municipios m ON m.municipio_codigo = a.municipio_codigo
       WHERE a.ano = ?
       ORDER BY a.confirmados DESC, a.notificacoes DESC`,
    )
      .bind(ano)
      .all<OficialMunicipio>(),
    env.DB.prepare(
      `SELECT confirmados, provaveis, notificacoes, descartados,
              sem_classificacao AS semClassificacao, obitos, hospitalizados, em_uti AS emUti,
              encerrados, encerrados_60d AS encerrados60d, sem_encerramento AS semEncerramento
       FROM sinan_estado_ano WHERE ano = ?`,
    )
      .bind(ano)
      .first<EstadoAno>(),
    // A varredura é uma só para todos os anos: procedência e lacunas vêm do global.
    env.DB.prepare(
      `SELECT registros_nacionais AS registrosNacionais, com_lacunas AS comLacunas,
              concluida_em AS concluidaEm
       FROM sinan_estado WHERE id = 1`,
    ).first<{ registrosNacionais: number; comLacunas: number; concluidaEm: string }>(),
    env.DB.prepare(
      `SELECT pagina, atualizado_em AS atualizadoEm FROM sinan_sync WHERE id = 1`,
    ).first<{ pagina: number; atualizadoEm: string }>(),
    consultarPerfil(env, ano, municipioCodigo),
  ]);

  return {
    porMunicipio: municipios.results ?? [],
    perfil,
    estado: estadoAno
      ? {
          ...estadoAno,
          registrosNacionais: global?.registrosNacionais ?? 0,
          comLacunas: global?.comLacunas ?? 0,
          concluidaEm: global?.concluidaEm ?? '',
        }
      : null,
    progresso: sync ? { pagina: sync.pagina, paginasAprox: PAGINAS_APROX, atualizadoEm: sync.atualizadoEm } : null,
  };
}
