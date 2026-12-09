/**
 * Seleção da trilha do card de Confiança.
 *
 * A rota devolve as decisões recentes e, junto delas, as decisões antigas que seguem
 * em revisão porque têm segunda opinião. Como as antigas vêm depois por id, cortar as
 * seis primeiras escondia exatamente a segunda opinião que o card precisa mostrar.
 *
 * O critério: as recentes continuam na mesma ordem e no mesmo corte; depois delas
 * entram todas as que têm segunda opinião anexada, na ordem da resposta, sem teto
 * próprio. A fila de revisão é o que o card existe para mostrar: cortar de novo aqui
 * esconderia justamente a decisão que precisa de olho humano. O único limite é o da
 * API, que devolve no máximo 40 decisões vigentes em `revisar`.
 */

/** O que a seleção precisa saber de cada item da resposta. */
export interface ItemTrilha {
  escopo: string;
  dados: Record<string, unknown> | null;
  revisao?: unknown;
}

/** Quantas decisões recentes o card mostra. */
export const JANELA_TRILHA = 6;

export function selecionarTrilha<T extends ItemTrilha>(
  itens: T[],
  municipioFoco: string | null,
  janela = JANELA_TRILHA,
): T[] {
  const ocorrencias = itens
    .filter((d) => d.escopo === 'ocorrencia')
    .filter((d) => (municipioFoco ? d.dados?.municipioCodigo === municipioFoco : true));

  return [...ocorrencias.slice(0, janela), ...ocorrencias.slice(janela).filter((d) => Boolean(d.revisao))];
}
