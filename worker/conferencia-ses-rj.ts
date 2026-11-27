import { consultarOficial } from './sinan';
import { julgarRetratoSesRj, salvarPublicacaoSesRj } from './publicacao-ses-rj';
import { coletarSesRj } from './ses-rj';

/**
 * A conferência da SES-RJ, do primeiro passo ao registro.
 *
 * A rodada roda dentro de `ctx.waitUntil`: quando um passo estourava, a rejeição morria ali
 * e sobrava só o sintoma — o painel parado e a checagem 5 do `pnpm saude` acusando dado
 * velho horas depois, sem dizer o que aconteceu. Agora cada rodada deixa uma linha em
 * `ses_rj_conferencia` com ano, horário, etapa e mensagem, e a falha é engolida depois de
 * registrada: quem decide se vale nova tentativa é o cron de 15 min, com teto por janela.
 */

export interface AmbienteSesRj {
  DB: D1Database;
  SES_BROWSER?: Fetcher;
}

/** Onde a rodada parou. É o que a mensagem do erro, sozinha, não diz. */
export type EtapaSesRj = 'coleta' | 'oficial' | 'julgamento' | 'publicacao';

export interface ConferenciaSesRj {
  status: 'ok' | 'erro';
  etapa: EtapaSesRj | null;
  mensagem: string | null;
  iniciadaEm: string;
  finalizadaEm: string;
  publicado: boolean;
}

interface RegistroDaConferencia {
  ano: number;
  iniciadaEm: string;
  status: 'ok' | 'erro';
  etapa: EtapaSesRj | null;
  mensagem: string | null;
  publicado: boolean;
}

/** A rodada do cron de 3 h e uma nova tentativa: uma instabilidade não merece uma terceira. */
export const TENTATIVAS_POR_JANELA = 2;

/**
 * Espaço mínimo entre a falha e a nova tentativa. O cron de 15 min dá três chances dentro
 * dos 20 min seguintes (aos :00, :15 e :30 da janela), e a espera descarta a primeira —
 * repetir no minuto seguinte repete também a instabilidade que derrubou a rodada.
 */
export const ESPERA_MINIMA_MS = 10 * 60_000;

export async function conferirSesRj(env: AmbienteSesRj, agora: Date): Promise<void> {
  const iniciadaEm = new Date().toISOString();
  const ano = Number(
    new Intl.DateTimeFormat('pt-BR', { year: 'numeric', timeZone: 'America/Sao_Paulo' })
      .format(agora),
  );
  let etapa: EtapaSesRj = 'coleta';
  try {
    if (!env.SES_BROWSER) throw new Error('Binding SES_BROWSER indisponível');
    const retrato = await coletarSesRj(env.SES_BROWSER, ano);
    etapa = 'oficial';
    const { estado } = await consultarOficial(env, ano, null);
    const sinan = estado?.concluidaEm && estado.comLacunas === 0
      ? {
          confirmados: estado.confirmados,
          notificacoes: estado.notificacoes,
          atualizadoEm: estado.concluidaEm,
        }
      : null;
    etapa = 'julgamento';
    const publicacao = julgarRetratoSesRj(retrato, ano, sinan, agora);
    etapa = 'publicacao';
    const publicado = await salvarPublicacaoSesRj(env.DB, publicacao);
    await registrarConferencia(env.DB, {
      ano, iniciadaEm, status: 'ok', etapa: null, mensagem: null, publicado,
    });
    console.info('[ses-rj] conferência concluída', {
      ano, publicado, atualizadoEm: publicacao.atualizadoEm,
      diferencaMunicipios: publicacao.decisao.diferencaMunicipios,
    });
  } catch (erro) {
    const mensagem = erro instanceof Error ? erro.message : String(erro);
    await registrarConferencia(env.DB, {
      ano, iniciadaEm, status: 'erro', etapa, mensagem, publicado: false,
    }).catch((falhaDoRegistro) => {
      // Banco fora é o único caso em que a rodada não deixa rastro: fica no log do Worker.
      console.error('[ses-rj] falha ao registrar a conferência', falhaDoRegistro);
    });
    console.error('[ses-rj] conferência falhou', { ano, etapa, mensagem });
  }
}

/**
 * Nova tentativa dentro da mesma janela, disparada pelo cron de 15 min. Fora de uma falha
 * registrada e recente o cron não faz nada — sem isso, cada janela custaria duas sessões de
 * Browser Run em vez de uma.
 */
export async function retentarSesRj(env: AmbienteSesRj, agora: Date): Promise<void> {
  const janela = janelaDaConferencia(agora);
  const { results } = await env.DB.prepare(
    `SELECT status, iniciada_em AS iniciadaEm FROM ses_rj_conferencia
     WHERE iniciada_em >= ? ORDER BY iniciada_em DESC`,
  ).bind(janela).all<{ status: string; iniciadaEm: string }>();
  const tentativas = results ?? [];
  if (!decisaoDeNovaTentativa(agora, tentativas)) return;
  console.info('[ses-rj] nova tentativa na mesma janela', { janela, tentativas: tentativas.length });
  await conferirSesRj(env, agora);
}

/**
 * Início da janela do cron da SES-RJ — minuto 37 das horas múltiplas de 3 — que abriu por
 * último.
 */
export function janelaDaConferencia(agora: Date): string {
  const inicio = new Date(agora);
  inicio.setUTCHours(inicio.getUTCHours() - (inicio.getUTCHours() % 3), 37, 0, 0);
  if (inicio.getTime() > agora.getTime()) inicio.setUTCHours(inicio.getUTCHours() - 3);
  return inicio.toISOString();
}

/**
 * Vale nova tentativa? Só para a última rodada da janela ter falhado, para ainda haver
 * orçamento de tentativas e para a falha ter passado da espera mínima. Janela sem rodada
 * nenhuma fica de fora: quem abre a janela é o cron de 3 h, não o de 15 min.
 */
export function decisaoDeNovaTentativa(
  agora: Date,
  tentativas: { status: string; iniciadaEm: string }[],
): boolean {
  if (tentativas.length === 0) return false;
  if (tentativas.length >= TENTATIVAS_POR_JANELA) return false;
  if (tentativas[0].status === 'ok') return false;
  const decorrido = agora.getTime() - Date.parse(tentativas[0].iniciadaEm);
  return Number.isFinite(decorrido) && decorrido >= ESPERA_MINIMA_MS;
}

export async function registrarConferencia(
  db: D1Database,
  dados: RegistroDaConferencia,
): Promise<void> {
  await db.prepare(
    `INSERT INTO ses_rj_conferencia (ano, iniciada_em, finalizada_em, status, etapa, mensagem, publicado)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).bind(
    dados.ano,
    dados.iniciadaEm,
    new Date().toISOString(),
    dados.status,
    dados.etapa,
    dados.mensagem,
    dados.publicado ? 1 : 0,
  ).run();
}

export async function lerUltimaConferencia(db: D1Database): Promise<ConferenciaSesRj | null> {
  const linha = await db.prepare(
    `SELECT status, etapa, mensagem, iniciada_em AS iniciadaEm, finalizada_em AS finalizadaEm,
            publicado
     FROM ses_rj_conferencia ORDER BY iniciada_em DESC LIMIT 1`,
  ).first<{
    status: string;
    etapa: EtapaSesRj | null;
    mensagem: string | null;
    iniciadaEm: string;
    finalizadaEm: string;
    publicado: number;
  }>();
  if (!linha) return null;
  return {
    status: linha.status === 'ok' ? 'ok' : 'erro',
    etapa: linha.etapa,
    mensagem: linha.mensagem,
    iniciadaEm: linha.iniciadaEm,
    finalizadaEm: linha.finalizadaEm,
    publicado: linha.publicado === 1,
  };
}
