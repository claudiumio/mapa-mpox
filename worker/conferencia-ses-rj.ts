import { consultarOficial } from './sinan';
import { julgarRetratoSesRj, salvarPublicacaoSesRj } from './publicacao-ses-rj';
import { coletarSesRj } from './ses-rj';

/**
 * A conferência da SES-RJ, do primeiro passo ao registro.
 *
 * A rodada roda dentro de `ctx.waitUntil`: quando um passo estourava, a rejeição morria ali
 * e sobrava só o sintoma — o painel parado e a checagem 5 do `pnpm saude` acusando dado
 * velho horas depois, sem dizer o que aconteceu. Agora a rodada abre uma linha em
 * `ses_rj_conferencia` antes de coletar e a fecha no fim, com ano, etapa e mensagem. A linha
 * aberta é o que denuncia a rodada morta pelo runtime, que nunca chega ao fim do `try`.
 *
 * O texto do erro fica no banco, para quem tem D1: o `/api/painel` é público e não leva
 * seletor, URL nem mensagem de D1 — mesma regra que tirou o texto de erro de `execucoes`.
 */

export interface AmbienteSesRj {
  DB: D1Database;
  SES_BROWSER?: Fetcher;
}

/** Onde a rodada parou. É o que a mensagem do erro, sozinha, não diz. */
export type EtapaSesRj = 'coleta' | 'oficial' | 'julgamento' | 'publicacao';

export type SituacaoSesRj = 'em_andamento' | 'ok' | 'erro';

export interface ConferenciaSesRj {
  status: SituacaoSesRj;
  etapa: EtapaSesRj | null;
  mensagem: string | null;
  iniciadaEm: string;
  finalizadaEm: string | null;
  publicado: boolean;
}

/** O que vai no payload público: etapa e resumo fixo, nunca o texto do erro. */
export interface ConferenciaPublicaSesRj {
  status: SituacaoSesRj;
  etapa: EtapaSesRj | null;
  resumo: string | null;
  iniciadaEm: string;
  finalizadaEm: string | null;
  publicado: boolean;
}

interface RegistroDaConferencia {
  status: 'ok' | 'erro';
  etapa: EtapaSesRj | null;
  mensagem: string | null;
  publicado: boolean;
}

/** A rodada do cron de 3 h e uma nova tentativa: uma instabilidade não merece uma terceira. */
export const TENTATIVAS_POR_JANELA = 2;

/**
 * Tempo sem desfecho a partir do qual a rodada anterior é considerada morta. Uma rodada
 * normal leva ~30 s, mas o pior caso do extrator é longo: três tentativas de 60 s de
 * `goto` + 60 s esperando o painel + 30 s de recorte + 20 s de tabela, que somam ~9 min.
 * Vinte minutos deixam folga sobre esse teto — com espera menor, uma rodada viva seria
 * dada como morta e o cron de 15 min abriria uma segunda sessão de Browser Run em paralelo.
 * A mesma espera impede repetir no tick seguinte a instabilidade que acabou de derrubar a
 * rodada.
 */
export const ESPERA_MINIMA_MS = 20 * 60_000;

/** Frase pública por etapa: descreve o que falhou sem nomear seletor, URL ou D1. */
const RESUMO_POR_ETAPA: Record<EtapaSesRj, string> = {
  coleta: 'o painel da SES-RJ não abriu ou não desenhou os totais',
  oficial: 'a consulta oficial do Sinan falhou',
  julgamento: 'o retrato foi recusado na validação',
  publicacao: 'a escrita da publicação falhou',
};

export async function conferirSesRj(env: AmbienteSesRj, agora: Date): Promise<void> {
  const iniciadaEm = new Date().toISOString();
  const ano = Number(
    new Intl.DateTimeFormat('pt-BR', { year: 'numeric', timeZone: 'America/Sao_Paulo' })
      .format(agora),
  );
  // A linha nasce antes da coleta: rodada morta pelo runtime nunca chega ao `catch`, e sem
  // esta linha ela não contaria para o teto da janela nem apareceria para quem olha o painel.
  const id = await abrirConferencia(env.DB, { ano, iniciadaEm });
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
    await fecharConferencia(env.DB, id, {
      status: 'ok', etapa: null, mensagem: null, publicado,
    });
    console.info('[ses-rj] conferência concluída', {
      ano, publicado, atualizadoEm: publicacao.atualizadoEm,
      diferencaMunicipios: publicacao.decisao.diferencaMunicipios,
    });
  } catch (erro) {
    const mensagem = erro instanceof Error ? erro.message : String(erro);
    await fecharConferencia(env.DB, id, {
      status: 'erro', etapa, mensagem, publicado: false,
    }).catch((falhaDoRegistro) => {
      // Banco fora é o caso em que resta a linha aberta: ela já conta para o teto da janela.
      console.error('[ses-rj] falha ao registrar a conferência', falhaDoRegistro);
    });
    console.error('[ses-rj] conferência falhou', { ano, etapa, mensagem });
  }
}

/**
 * Nova tentativa dentro da mesma janela, disparada pelo cron de 15 min. Fora de uma rodada
 * falha ou aberta há mais de `ESPERA_MINIMA_MS`, o cron não faz nada — sem isso, cada janela
 * custaria sessões de Browser Run em vez de uma.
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
 * Vale nova tentativa? Só para a última rodada da janela não ter concluído com sucesso, para
 * ainda haver orçamento de tentativas e para a rodada anterior ter passado da espera mínima.
 * Janela sem rodada nenhuma fica de fora: quem abre a janela é o cron de 3 h, não o de 15.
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

async function abrirConferencia(
  db: D1Database,
  dados: { ano: number; iniciadaEm: string },
): Promise<number> {
  const linha = await db.prepare(
    `INSERT INTO ses_rj_conferencia (ano, iniciada_em, status, publicado)
     VALUES (?, ?, 'em_andamento', 0)
     RETURNING id`,
  ).bind(dados.ano, dados.iniciadaEm).first<{ id: number }>();
  if (!linha) throw new Error('Registro da conferência SES-RJ não devolveu id.');
  return linha.id;
}

async function fecharConferencia(
  db: D1Database,
  id: number,
  dados: RegistroDaConferencia,
): Promise<void> {
  await db.prepare(
    `UPDATE ses_rj_conferencia
     SET finalizada_em = ?, status = ?, etapa = ?, mensagem = ?, publicado = ?
     WHERE id = ?`,
  ).bind(
    new Date().toISOString(),
    dados.status,
    dados.etapa,
    dados.mensagem,
    dados.publicado ? 1 : 0,
    id,
  ).run();
}

export async function lerUltimaConferencia(db: D1Database): Promise<ConferenciaSesRj | null> {
  const linha = await db.prepare(
    `SELECT status, etapa, mensagem, iniciada_em AS iniciadaEm, finalizada_em AS finalizadaEm,
            publicado
     FROM ses_rj_conferencia ORDER BY iniciada_em DESC, id DESC LIMIT 1`,
  ).first<{
    status: string;
    etapa: EtapaSesRj | null;
    mensagem: string | null;
    iniciadaEm: string;
    finalizadaEm: string | null;
    publicado: number;
  }>();
  if (!linha) return null;
  return {
    status: situacao(linha.status),
    etapa: linha.etapa,
    mensagem: linha.mensagem,
    iniciadaEm: linha.iniciadaEm,
    finalizadaEm: linha.finalizadaEm,
    publicado: linha.publicado === 1,
  };
}

/** A versão que o `/api/painel` pode publicar: sem o texto do erro. */
export function descreverConferencia(ultima: ConferenciaSesRj | null): ConferenciaPublicaSesRj | null {
  if (!ultima) return null;
  return {
    status: ultima.status,
    etapa: ultima.etapa,
    resumo: resumoPublico(ultima),
    iniciadaEm: ultima.iniciadaEm,
    finalizadaEm: ultima.finalizadaEm,
    publicado: ultima.publicado,
  };
}

function resumoPublico(conferencia: ConferenciaSesRj): string | null {
  if (conferencia.status === 'ok') return null;
  if (conferencia.status === 'em_andamento') return 'a rodada não terminou';
  return conferencia.etapa ? RESUMO_POR_ETAPA[conferencia.etapa] : 'a rodada falhou';
}

function situacao(valor: string): SituacaoSesRj {
  if (valor === 'ok') return 'ok';
  if (valor === 'em_andamento') return 'em_andamento';
  return 'erro';
}
