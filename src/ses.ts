import type {
  IndicadorSesRj,
  MunicipioSesRj,
  PublicacaoSesRj,
} from './ses-rj';

/** Acima disso, a captura da SES-RJ deixa de ser "de agora" e o painel precisa dizer. */
const LIMITE_DEFASAGEM_MS = 48 * 3_600_000;

export interface SituacaoSesRj {
  publicacao: PublicacaoSesRj;
  horas: number;
  /** Captura velha no ano corrente: continua sendo a última conferida, não some da tela. */
  defasada: boolean;
}

export function situacaoSesRj(
  publicacao: PublicacaoSesRj | null | undefined,
  ano: number | null,
  agora = new Date(),
): SituacaoSesRj | null {
  if (!publicacao) return null;
  const captura = Date.parse(publicacao.atualizadoEm);
  if (!Number.isFinite(captura)) return null;
  const idade = agora.getTime() - captura;
  return {
    publicacao,
    horas: Math.max(0, Math.round(idade / 3_600_000)),
    // Ano fechado não envelhece: só o ano em curso pode estar atrasado na fonte.
    defasada:
      ano === publicacao.ano &&
      ano === agora.getFullYear() &&
      idade > LIMITE_DEFASAGEM_MS,
  };
}

export function idadeLegivel(horas: number): string {
  if (horas < 1) return 'há menos de 1 h';
  if (horas < 48) return `há ${horas} h`;
  const dias = Math.round(horas / 24);
  return `há ${dias} dias`;
}

/** Confirmados no estado que a planilha municipal não atribui a nenhum município. */
export function semMunicipioAtribuivel(
  confirmados: number,
  municipios: MunicipioSesRj[],
): number {
  return Math.max(0, confirmados - municipios.reduce((s, m) => s + m.confirmados, 0));
}

export const TOTAL_MUNICIPIOS_RJ = 92;

export const ROTULO_INDICADOR: Record<IndicadorSesRj['id'], string> = {
  faixaEtaria: 'Faixa etária',
  racaCor: 'Raça/cor',
  orientacaoSexual: 'Orientação sexual',
  sintomas: 'Sintomas',
  clados: 'Clados',
};

/**
 * `ano` é o retrato do próprio ano da publicação; `fonte` é um painel estático do
 * boletim, que a SES-RJ recorta por conta própria e não acompanha o ano escolhido.
 */
export function recorteDoIndicador(indicador: IndicadorSesRj, ano: number): string {
  return indicador.recorte === 'fonte' ? 'recorte da fonte' : String(ano);
}
