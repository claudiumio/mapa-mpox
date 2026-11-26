import type { PublicacaoSesRj, RetratoSesRj } from '../src/ses-rj';
import { MUNICIPIOS } from './municipios';

const codigos = new Set(MUNICIPIOS.map((m) => m.c));

export function julgarRetratoSesRj(
  retrato: RetratoSesRj,
  ano: number,
  sinan: PublicacaoSesRj['decisao']['sinan'],
  agora = new Date(),
): PublicacaoSesRj {
  const data = Date.parse(retrato.atualizadoEm);
  if (retrato.ano !== ano || !Number.isFinite(data) || data > agora.getTime() + 5 * 60_000) {
    throw new Error('Recorte ou data de atualização incompatível com a coleta da SES-RJ');
  }

  const natural = (n: number) => Number.isSafeInteger(n) && n >= 0;
  const { confirmados, notificacoes, descartados, provaveis, investigacao, obitos } = retrato.totais;
  if (
    ![confirmados, notificacoes, descartados, provaveis, investigacao, obitos].every(natural) ||
    confirmados + descartados + provaveis + investigacao !== notificacoes ||
    obitos > confirmados
  ) {
    throw new Error('Totais estaduais da SES-RJ não fecham com as classificações publicadas');
  }

  const municipios = new Set<string>();
  let totalMunicipal = 0;
  for (const m of retrato.municipios) {
    if (
      !codigos.has(m.codigo) || municipios.has(m.codigo) || !m.nome.trim() ||
      !natural(m.confirmados) || !natural(m.populacao) || m.populacao === 0 ||
      !Number.isFinite(m.incidencia) || m.incidencia < 0 ||
      Math.abs(m.incidencia - (m.confirmados / m.populacao) * 100_000) > 0.011
    ) {
      throw new Error('Planilha municipal da SES-RJ contém município duplicado ou indicador inválido');
    }
    municipios.add(m.codigo);
    totalMunicipal += m.confirmados;
  }
  if ((confirmados > 0 && !municipios.size) || totalMunicipal > confirmados) {
    throw new Error('Subtotal dos municípios incompatível com o total estadual da SES-RJ');
  }

  const semanas = new Set<number>();
  for (const p of retrato.serie) {
    if (
      !natural(p.semana) || p.semana < 1 || p.semana > 53 || semanas.has(p.semana) ||
      !natural(p.confirmados) || !natural(p.notificacoes) ||
      p.confirmados > p.notificacoes || p.confirmados > confirmados || p.notificacoes > notificacoes
    ) {
      throw new Error('Série epidemiológica da SES-RJ contém semana duplicada ou contagem inválida');
    }
    semanas.add(p.semana);
  }
  if (notificacoes > 0 && !semanas.size) throw new Error('Série da SES-RJ ausente');

  const indicadores = new Set<string>();
  for (const i of retrato.indicadores) {
    if (
      indicadores.has(i.id) ||
      i.linhas.some((l) =>
        !l.grupo.trim() || (i.unidade === 'casos'
          ? !natural(l.valor)
          : !Number.isFinite(l.valor) || l.valor < 0 || l.valor > 100),
      )
    ) {
      throw new Error('Indicador agregado da SES-RJ inválido');
    }
    indicadores.add(i.id);
  }

  const concorda = sinan?.confirmados === confirmados && sinan.notificacoes === notificacoes;
  return {
    ...retrato,
    atualizadoEm: new Date(data).toISOString(),
    conferidoEm: agora.toISOString(),
    decisao: {
      fonte: 'SES-RJ',
      motivo: !sinan
        ? 'Publicação estadual validada; não há retrato Sinan completo para conferir neste ano.'
        : concorda
          ? 'Publicação estadual validada; totais de confirmados e notificações coincidem com o Sinan público.'
          : 'Publicação estadual validada e priorizada para o RJ; a API pública do Sinan tem totais diferentes. Os valores não foram somados.',
      sinan,
      diferencaMunicipios: confirmados - totalMunicipal,
    },
  };
}

export async function salvarPublicacaoSesRj(db: D1Database, publicacao: PublicacaoSesRj): Promise<boolean> {
  const { meta } = await db.prepare(
    `INSERT INTO ses_rj_publicacao (ano, atualizado_em, conferido_em, retrato)
     VALUES (?, ?, ?, ?)
     ON CONFLICT (ano) DO UPDATE SET
       atualizado_em = excluded.atualizado_em,
       conferido_em = excluded.conferido_em,
       retrato = excluded.retrato
     WHERE (excluded.atualizado_em, excluded.conferido_em) >
           (ses_rj_publicacao.atualizado_em, ses_rj_publicacao.conferido_em)`,
  ).bind(
    publicacao.ano, publicacao.atualizadoEm, publicacao.conferidoEm, JSON.stringify(publicacao),
  ).run();
  return meta.changes > 0;
}

export async function lerPublicacaoSesRj(db: D1Database, ano: number | null): Promise<PublicacaoSesRj | null> {
  if (ano === null) return null;
  const linha = await db.prepare('SELECT retrato FROM ses_rj_publicacao WHERE ano = ?')
    .bind(ano).first<{ retrato: string }>();
  return linha ? JSON.parse(linha.retrato) : null;
}
