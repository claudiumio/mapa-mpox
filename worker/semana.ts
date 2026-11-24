/**
 * Semana epidemiológica, na convenção que o Ministério da Saúde usa no Sinan:
 * período de sete dias consecutivos, de domingo a sábado, e a primeira semana do
 * ano é a que contém o maior número de dias de janeiro. Na prática é a semana que
 * contém 4 de janeiro.
 *
 * Isso NÃO é a semana ISO 8601, que começa na segunda-feira. A diferença não é
 * cosmética: para 2026, a SE 1 vai de 04/01 a 10/01, enquanto a semana ISO 1 vai
 * de 29/12/2025 a 04/01/2026. Uma implementação ISO desloca a numeração e corta o
 * domingo na semana errada.
 *
 * Referência: calendário de notificação do Sinan, em
 * portalsinan.saude.gov.br/calendario-epidemiologico — "por convenção
 * internacional as semanas epidemiológicas são contadas de domingo a sábado".
 *
 * Verificação: scripts/verificar-semana.ts confere a função contra as datas
 * publicadas para 2025 (53 semanas) e 2026 (52 semanas).
 */

export interface SemanaEpidemiologica {
  ano: number;
  semana: number;
}

const DIA = 86_400_000;

function domingoDaSemana(data: Date): Date {
  const domingo = new Date(
    Date.UTC(data.getUTCFullYear(), data.getUTCMonth(), data.getUTCDate()),
  );
  domingo.setUTCDate(domingo.getUTCDate() - domingo.getUTCDay());
  return domingo;
}

/** Domingo em que começa a SE 1 do ano epidemiológico informado. */
export function inicioDaPrimeiraSemana(ano: number): Date {
  const quatroDeJaneiro = new Date(Date.UTC(ano, 0, 4));
  return domingoDaSemana(quatroDeJaneiro);
}

/**
 * Semana epidemiológica de uma data ISO (aaaa-mm-dd). Devolve null quando a data
 * é inválida, para o chamador decidir o que fazer em vez de gravar lixo.
 */
export function semanaEpidemiologica(iso: string | undefined): SemanaEpidemiologica | null {
  if (!iso) return null;
  const data = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(data.getTime())) return null;

  const domingo = domingoDaSemana(data);

  // O ano epidemiológico é o da quarta-feira da semana: uma semana pertence ao ano
  // que contém pelo menos quatro dos seus dias, e a quarta é o divisor.
  const quarta = new Date(domingo);
  quarta.setUTCDate(quarta.getUTCDate() + 3);
  const ano = quarta.getUTCFullYear();

  const semana = Math.round((domingo.getTime() - inicioDaPrimeiraSemana(ano).getTime()) / (7 * DIA)) + 1;
  return { ano, semana };
}

/** Primeiro e último dia (inclusive) de uma semana epidemiológica. */
export function intervaloDaSemana(ano: number, semana: number): { inicio: string; fim: string } {
  const inicio = new Date(inicioDaPrimeiraSemana(ano));
  inicio.setUTCDate(inicio.getUTCDate() + (semana - 1) * 7);
  const fim = new Date(inicio);
  fim.setUTCDate(fim.getUTCDate() + 6);
  return { inicio: inicio.toISOString().slice(0, 10), fim: fim.toISOString().slice(0, 10) };
}
