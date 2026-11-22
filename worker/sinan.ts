import { MUNICIPIOS } from './municipios';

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
}

/** c = confirmados (classi_fin 1), p = prováveis (3), n = notificações. */
interface Contagem {
  c: number;
  p: number;
  n: number;
}

interface EstadoSync {
  passagem: string;
  pagina: number;
  acumulado: Record<string, Contagem>;
  notificacoesRj: number;
  registrosLidos: number;
  tentativas: number;
  lacunas: number;
}

export interface ResultadoSync {
  acao: 'processada' | 'finalizada' | 'falha' | 'pulada';
  pagina: number;
  rjNaPagina: number;
  notificacoesRj: number;
  registrosLidos: number;
  lacunas: number;
  erro?: string;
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
  }>();

  if (!linha) {
    return {
      passagem: crypto.randomUUID(),
      pagina: 1,
      acumulado: {},
      notificacoesRj: 0,
      registrosLidos: 0,
      tentativas: 0,
      lacunas: 0,
    };
  }

  let acumulado: Record<string, Contagem> = {};
  try {
    acumulado = JSON.parse(linha.acumulado) as Record<string, Contagem>;
  } catch {
    acumulado = {};
  }

  return {
    passagem: linha.passagem,
    pagina: linha.pagina,
    acumulado,
    notificacoesRj: linha.notificacoes_rj,
    registrosLidos: linha.registros_lidos,
    tentativas: linha.tentativas,
    lacunas: linha.lacunas,
  };
}

async function gravarEstado(env: { DB: D1Database }, estado: EstadoSync): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO sinan_sync (id, passagem, pagina, acumulado, notificacoes_rj, registros_lidos, tentativas, lacunas, atualizado_em)
     VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET
       passagem = excluded.passagem,
       pagina = excluded.pagina,
       acumulado = excluded.acumulado,
       notificacoes_rj = excluded.notificacoes_rj,
       registros_lidos = excluded.registros_lidos,
       tentativas = excluded.tentativas,
       lacunas = excluded.lacunas,
       atualizado_em = excluded.atualizado_em`,
  )
    .bind(
      estado.passagem,
      estado.pagina,
      JSON.stringify(estado.acumulado),
      estado.notificacoesRj,
      estado.registrosLidos,
      estado.tentativas,
      estado.lacunas,
      new Date().toISOString(),
    )
    .run();
}

/** Agrega os residentes do RJ de uma página ao acumulado da varredura. */
function absorverPagina(registros: Registro[], estado: EstadoSync): number {
  let rjNaPagina = 0;
  for (const r of registros) {
    estado.registrosLidos += 1;
    if (String(r.co_uf_res ?? '') !== '33') continue;
    rjNaPagina += 1;
    estado.notificacoesRj += 1;

    const codigo6 = String(r.id_mn_resi ?? '').trim();
    if (!codigo6 || !CODIGO6_POR_IBGE.has(codigo6)) continue;

    const atual = estado.acumulado[codigo6] ?? { c: 0, p: 0, n: 0 };
    atual.n += 1;
    if (r.classi_fin === '1') atual.c += 1;
    else if (r.classi_fin === '3') atual.p += 1;
    estado.acumulado[codigo6] = atual;
  }
  return rjNaPagina;
}

/** Fecha a varredura: publica municípios e estado, reinicia o progresso. */
async function finalizar(env: { DB: D1Database }, estado: EstadoSync): Promise<void> {
  const agora = new Date().toISOString();
  let confirmados = 0;
  let provaveis = 0;

  const insercoes: D1PreparedStatement[] = [];
  for (const [codigo6, contagem] of Object.entries(estado.acumulado)) {
    const municipio = CODIGO6_POR_IBGE.get(codigo6);
    if (!municipio) continue;
    confirmados += contagem.c;
    provaveis += contagem.p;
    insercoes.push(
      env.DB.prepare(
        `INSERT INTO sinan_municipios (municipio_codigo, municipio_nome, confirmados, provaveis, notificacoes, atualizado_em)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (municipio_codigo) DO UPDATE SET
           municipio_nome = excluded.municipio_nome,
           confirmados = excluded.confirmados,
           provaveis = excluded.provaveis,
           notificacoes = excluded.notificacoes,
           atualizado_em = excluded.atualizado_em`,
      ).bind(municipio.c, municipio.n, contagem.c, contagem.p, contagem.n, agora),
    );
  }

  insercoes.push(
    env.DB.prepare(
      `INSERT INTO sinan_estado (id, confirmados, provaveis, notificacoes, registros_nacionais, com_lacunas, concluida_em)
       VALUES (1, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET
         confirmados = excluded.confirmados,
         provaveis = excluded.provaveis,
         notificacoes = excluded.notificacoes,
         registros_nacionais = excluded.registros_nacionais,
         com_lacunas = excluded.com_lacunas,
         concluida_em = excluded.concluida_em`,
    ).bind(confirmados, provaveis, estado.notificacoesRj, estado.registrosLidos, estado.lacunas, agora),
  );

  await env.DB.batch(insercoes);

  // Zera o progresso para começar a próxima varredura do zero.
  await env.DB.prepare(`DELETE FROM sinan_sync WHERE id = 1`).run();
}

/** Processa várias páginas em sequência, parando ao completar a varredura. */
export async function sincronizarVarias(env: { DB: D1Database }, paginas: number): Promise<ResultadoSync[]> {
  const resultados: ResultadoSync[] = [];
  for (let i = 0; i < paginas; i++) {
    const resultado = await sincronizarPagina(env);
    resultados.push(resultado);
    if (resultado.acao === 'finalizada') break;
  }
  return resultados;
}

/** Processa uma página da API. Idempotente: cair no meio só refaz a página atual. */
export async function sincronizarPagina(env: { DB: D1Database }): Promise<ResultadoSync> {
  const estado = await lerEstado(env);

  let registros: Registro[] | null = null;
  let erro: string | undefined;

  try {
    const resposta = await fetch(`${API_MPOX}?limit=${LIMITE_PAGINA}&offset=${estado.pagina}`, {
      headers: { Accept: 'application/json' },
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
    estado.tentativas += 1;
    if (estado.tentativas >= 3) {
      // Página que falha repetidamente é pulada; a varredura é marcada com lacuna.
      estado.lacunas += 1;
      estado.pagina += 1;
      estado.tentativas = 0;
      await gravarEstado(env, estado);
      return {
        acao: 'pulada',
        pagina: estado.pagina - 1,
        rjNaPagina: 0,
        notificacoesRj: estado.notificacoesRj,
        registrosLidos: estado.registrosLidos,
        lacunas: estado.lacunas,
        erro,
      };
    }
    await gravarEstado(env, estado);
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

  const rjNaPagina = absorverPagina(registros, estado);

  const fimDaVarredura = registros.length < LIMITE_PAGINA;
  if (fimDaVarredura) {
    await finalizar(env, estado);
    return {
      acao: 'finalizada',
      pagina: estado.pagina,
      rjNaPagina,
      notificacoesRj: estado.notificacoesRj,
      registrosLidos: estado.registrosLidos,
      lacunas: estado.lacunas,
    };
  }

  estado.pagina += 1;
  estado.tentativas = 0;
  await gravarEstado(env, estado);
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
  atualizadoEm: string;
}

export interface ConsultaOficial {
  porMunicipio: OficialMunicipio[];
  estado: {
    confirmados: number;
    provaveis: number;
    notificacoes: number;
    registrosNacionais: number;
    comLacunas: number;
    concluidaEm: string;
  } | null;
  progresso: {
    pagina: number;
    paginasAprox: number;
    atualizadoEm: string;
  } | null;
}

export async function consultarOficial(env: { DB: D1Database }): Promise<ConsultaOficial> {
  const [municipios, estado, sync] = await Promise.all([
    env.DB.prepare(
      `SELECT municipio_codigo AS codigo, municipio_nome AS nome, confirmados, provaveis,
              notificacoes, atualizado_em AS atualizadoEm
       FROM sinan_municipios
       ORDER BY confirmados DESC, notificacoes DESC`,
    ).all<OficialMunicipio>(),
    env.DB.prepare(
      `SELECT confirmados, provaveis, notificacoes, registros_nacionais AS registrosNacionais,
              com_lacunas AS comLacunas, concluida_em AS concluidaEm
       FROM sinan_estado WHERE id = 1`,
    ).first<ConsultaOficial['estado']>(),
    env.DB.prepare(
      `SELECT pagina, atualizado_em AS atualizadoEm FROM sinan_sync WHERE id = 1`,
    ).first<{ pagina: number; atualizadoEm: string }>(),
  ]);

  return {
    porMunicipio: municipios.results ?? [],
    estado,
    progresso: sync ? { pagina: sync.pagina, paginasAprox: PAGINAS_APROX, atualizadoEm: sync.atualizadoEm } : null,
  };
}
