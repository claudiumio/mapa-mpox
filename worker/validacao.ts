import type { LinhaNoticia } from './consolidacao';

/**
 * Validação retrospectiva dos sinais precoces da imprensa contra a base oficial
 * (SES-RJ / e-SUS Sinan).
 *
 * Guarda snapshots diários do oficial e compara sinais pendentes a cada rodada:
 * - Acumulado: confirma quando oficialAtual >= valor_noticiado.
 * - Incremento: confirma quando (oficialAtual - oficial_na_deteccao) >= delta_detectado.
 * - Expira como nao_confirmado após JANELA_VALIDACAO_DIAS (21 dias) sem confirmação oficial.
 */

export const JANELA_VALIDACAO_DIAS = 21;

export interface ResumoPorTipo {
  total: number;
  confirmados: number;
  naoConfirmados: number;
  pendentes: number;
  precisao: number | null;
  leadTimeMedioDias: number | null;
}

export interface SinalValidacaoItem {
  id: number;
  ocorrenciaId: string;
  municipioCodigo: string;
  municipioNome: string;
  ano: number;
  tipoSinal: 'acumulado' | 'incremento';
  valorNoticiado: number;
  oficialNaDeteccao: number;
  deltaDetectado: number;
  confianca: number;
  fonte: string | null;
  dataNoticia: string;
  detectadoEm: string;
  status: 'pendente' | 'confirmado' | 'nao_confirmado';
  oficialValidacao: number | null;
  validadoEm: string | null;
  leadTimeDias: number | null;
}

export interface ResumoValidacao {
  totalSinais: number;
  confirmados: number;
  naoConfirmados: number;
  pendentes: number;
  precisao: number | null;
  leadTimeMedioDias: number | null;
  porTipo: {
    acumulado: ResumoPorTipo;
    incremento: ResumoPorTipo;
  };
  itens: SinalValidacaoItem[];
}

export function diferencaEmDias(dataFimIso: string, dataInicioIso: string): number {
  const fim = Date.parse(dataFimIso.length === 10 ? `${dataFimIso}T00:00:00Z` : dataFimIso);
  const inicio = Date.parse(
    dataInicioIso.length === 10 ? `${dataInicioIso}T00:00:00Z` : dataInicioIso,
  );
  if (Number.isNaN(fim) || Number.isNaN(inicio)) return 0;
  return Math.max(0, Math.round(((fim - inicio) / 86_400_000) * 10) / 10);
}

export async function registrarSnapshotOficial(
  db: D1Database,
  ano: number,
  fonte: 'ses-rj' | 'sinan',
  municipios: { codigo: string; confirmados: number }[],
  agora: Date = new Date(),
): Promise<number> {
  if (municipios.length === 0) return 0;
  const capturadoEm = agora.toISOString();
  const dia = capturadoEm.slice(0, 10);
  const stmt = db.prepare(
    `INSERT OR REPLACE INTO snapshots_oficiais
       (dia, ano, municipio_codigo, fonte, confirmados, capturado_em)
     VALUES (?, ?, ?, ?, ?, ?)`,
  );
  const lote = municipios.map((m) => stmt.bind(dia, ano, m.codigo, fonte, m.confirmados, capturadoEm));
  await db.batch(lote);
  return lote.length;
}

export async function registrarSinaisDetectados(
  db: D1Database,
  ano: number,
  linhas: LinhaNoticia[],
  agora: Date = new Date(),
): Promise<number> {
  const detectadoEm = agora.toISOString();
  const elegiveis = linhas.filter((l) => l.ocorrenciaId && l.diferenca > 0 && l.publicadoEm);
  if (elegiveis.length === 0) return 0;

  const stmt = db.prepare(
    `INSERT OR IGNORE INTO sinais_validacao
       (ocorrencia_id, municipio_codigo, municipio_nome, ano, tipo_sinal,
        valor_noticiado, oficial_na_deteccao, delta_detectado, confianca,
        fonte, data_noticia, detectado_em, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pendente')`,
  );

  const lote = elegiveis.map((l) => {
    const tipoSinal = l.origemSinal === 'incremento' ? 'incremento' : 'acumulado';
    return stmt.bind(
      l.ocorrenciaId!,
      l.codigo,
      l.nome,
      ano,
      tipoSinal,
      l.noticiado,
      l.oficial,
      l.diferenca,
      l.confianca,
      l.fonte,
      l.publicadoEm!,
      detectadoEm,
    );
  });

  await db.batch(lote);
  return lote.length;
}

interface LinhaPendente {
  id: number;
  municipio_codigo: string;
  tipo_sinal: 'acumulado' | 'incremento';
  valor_noticiado: number;
  oficial_na_deteccao: number;
  delta_detectado: number;
  data_noticia: string;
}

export async function avaliarSinaisPendentes(
  db: D1Database,
  ano: number,
  oficialPorMunicipio: Map<string, number>,
  agora: Date = new Date(),
): Promise<{ confirmados: number; naoConfirmados: number }> {
  const { results } = await db
    .prepare(
      `SELECT id, ano, municipio_codigo, tipo_sinal, valor_noticiado,
              oficial_na_deteccao, delta_detectado, data_noticia
       FROM sinais_validacao
       WHERE status = 'pendente' AND ano <= ?`,
    )
    .bind(ano)
    .all<LinhaPendente & { ano: number }>();

  const pendentes = results ?? [];
  if (pendentes.length === 0) return { confirmados: 0, naoConfirmados: 0 };

  const validadoEm = agora.toISOString();
  const atualizacoes: D1PreparedStatement[] = [];
  let confirmados = 0;
  let naoConfirmados = 0;

  const stmtConfirmar = db.prepare(
    `UPDATE sinais_validacao
     SET status = 'confirmado', oficial_validacao = ?, validado_em = ?, lead_time_dias = ?
     WHERE id = ?`,
  );
  const stmtExpirar = db.prepare(
    `UPDATE sinais_validacao
     SET status = 'nao_confirmado', oficial_validacao = ?, validado_em = ?
     WHERE id = ?`,
  );

  for (const s of pendentes) {
    const oficialAtual = s.ano === ano ? oficialPorMunicipio.get(s.municipio_codigo) : undefined;

    if (oficialAtual !== undefined) {
      const atingiu =
        s.tipo_sinal === 'acumulado'
          ? oficialAtual >= s.valor_noticiado
          : oficialAtual - s.oficial_na_deteccao >= s.delta_detectado;

      if (atingiu) {
        const leadTime = diferencaEmDias(validadoEm, s.data_noticia);
        atualizacoes.push(stmtConfirmar.bind(oficialAtual, validadoEm, leadTime, s.id));
        confirmados++;
        continue;
      }
    }

    const idadeDias = diferencaEmDias(validadoEm, s.data_noticia);
    if (idadeDias > JANELA_VALIDACAO_DIAS) {
      atualizacoes.push(stmtExpirar.bind(oficialAtual ?? null, validadoEm, s.id));
      naoConfirmados++;
    }
  }

  if (atualizacoes.length > 0) {
    await db.batch(atualizacoes);
  }
  return { confirmados, naoConfirmados };
}

function montarResumoTipo(linhas: {
  status: string;
  lead_time_dias: number | null;
}[]): ResumoPorTipo {
  const total = linhas.length;
  const confirmados = linhas.filter((l) => l.status === 'confirmado').length;
  const naoConfirmados = linhas.filter((l) => l.status === 'nao_confirmado').length;
  const pendentes = linhas.filter((l) => l.status === 'pendente').length;
  const resolvidos = confirmados + naoConfirmados;
  const precisao = resolvidos > 0 ? Math.round((confirmados / resolvidos) * 1000) / 1000 : null;
  const leads = linhas
    .filter((l) => l.status === 'confirmado' && typeof l.lead_time_dias === 'number')
    .map((l) => l.lead_time_dias as number);
  const leadTimeMedioDias =
    leads.length > 0
      ? Math.round((leads.reduce((s, v) => s + v, 0) / leads.length) * 10) / 10
      : null;

  return { total, confirmados, naoConfirmados, pendentes, precisao, leadTimeMedioDias };
}

export async function lerResumoValidacao(
  db: D1Database,
  limite: number = 30,
): Promise<ResumoValidacao> {
  const teto = Math.min(Math.max(limite, 1), 100);
  const [todos, recentes] = await Promise.all([
    db
      .prepare(`SELECT tipo_sinal, status, lead_time_dias FROM sinais_validacao`)
      .all<{ tipo_sinal: 'acumulado' | 'incremento'; status: string; lead_time_dias: number | null }>(),
    db
      .prepare(
        `SELECT id, ocorrencia_id AS ocorrenciaId, municipio_codigo AS municipioCodigo,
                municipio_nome AS municipioNome, ano, tipo_sinal AS tipoSinal,
                valor_noticiado AS valorNoticiado, oficial_na_deteccao AS oficialNaDeteccao,
                delta_detectado AS deltaDetectado, confianca, fonte,
                data_noticia AS dataNoticia, detectado_em AS detectadoEm,
                status, oficial_validacao AS oficialValidacao,
                validado_em AS validadoEm, lead_time_dias AS leadTimeDias
         FROM sinais_validacao
         ORDER BY detectado_em DESC, id DESC
         LIMIT ?`,
      )
      .bind(teto)
      .all<SinalValidacaoItem>(),
  ]);

  const lista = todos.results ?? [];
  const geral = montarResumoTipo(lista);
  const acumulado = montarResumoTipo(lista.filter((l) => l.tipo_sinal === 'acumulado'));
  const incremento = montarResumoTipo(lista.filter((l) => l.tipo_sinal === 'incremento'));

  return {
    totalSinais: geral.total,
    confirmados: geral.confirmados,
    naoConfirmados: geral.naoConfirmados,
    pendentes: geral.pendentes,
    precisao: geral.precisao,
    leadTimeMedioDias: geral.leadTimeMedioDias,
    porTipo: { acumulado, incremento },
    itens: recentes.results ?? [],
  };
}
