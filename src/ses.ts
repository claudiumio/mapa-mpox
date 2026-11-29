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

export function idadeLegivel(horas: number, idioma: import('./idioma').Idioma = 'pt-BR'): string {
  if (idioma === 'en') {
    if (horas < 1) return 'less than 1 hour ago';
    if (horas < 48) return `${horas} ${horas === 1 ? 'hour' : 'hours'} ago`;
    return `${Math.round(horas / 24)} days ago`;
  }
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
 * O que os números de cada grupo são, dito no cabeçalho do bloco. Sem isso os cinco
 * grupos parecem medir a mesma coisa, e não medem: dois são contagem, e a faixa
 * etária é percentual dentro de cada sexo, não do total.
 */
export function unidadeDoIndicador(indicador: IndicadorSesRj): string {
  if (indicador.unidade === 'casos') return 'casos';
  return indicador.id === 'faixaEtaria' ? '% dentro do sexo' : '% dos casos';
}

/**
 * `ano` é o retrato do próprio ano da publicação; `fonte` é um painel estático do
 * boletim, que a SES-RJ recorta por conta própria e não acompanha o ano escolhido.
 */
export function recorteDoIndicador(indicador: IndicadorSesRj, ano: number): string {
  return indicador.recorte === 'fonte' ? 'recorte da fonte' : String(ano);
}

export interface Piramide {
  series: [string, string];
  faixas: { rotulo: string; valores: [number | null, number | null] }[];
}

/**
 * Separa as linhas de um indicador em duas séries quando o rótulo vem no formato
 * `"<faixa> · <série>"` — é assim que a SES-RJ publica faixa etária por sexo. Devolve
 * `null` quando o indicador não tem essa estrutura, e aí ele segue na lista simples.
 *
 * A pirâmide existe porque a lista achatada repetia o sexo em 24 rótulos e empurrava o
 * resto do painel para baixo; com as duas séries lado a lado são 12 linhas e o rótulo
 * aparece uma vez. As duas séries são percentuais dentro do próprio sexo, então a mesma
 * escala serve para os dois lados — juntar os valores num número só, não.
 */
export function piramideDasLinhas(linhas: { grupo: string; valor: number }[]): Piramide | null {
  const partes = linhas.map((linha) => {
    const corte = linha.grupo.lastIndexOf(' · ');
    if (corte <= 0) return null;
    return {
      faixa: linha.grupo.slice(0, corte),
      serie: linha.grupo.slice(corte + 3),
      valor: linha.valor,
    };
  });
  if (partes.some((p) => p === null)) return null;

  const series = [...new Set(partes.map((p) => p!.serie))];
  if (series.length !== 2) return null;

  const faixas: Piramide['faixas'] = [];
  const indices = new Map<string, number>();
  for (const parte of partes as NonNullable<(typeof partes)[number]>[]) {
    let indice = indices.get(parte.faixa);
    if (indice === undefined) {
      indice = faixas.length;
      indices.set(parte.faixa, indice);
      faixas.push({ rotulo: parte.faixa, valores: [null, null] });
    }
    const lado = series.indexOf(parte.serie) as 0 | 1;
    // Faixa repetida dentro da mesma série: a estrutura não é par ordenado.
    if (faixas[indice].valores[lado] !== null) return null;
    faixas[indice].valores[lado] = parte.valor;
  }

  return { series: [series[0], series[1]], faixas };
}

/**
 * Estado do bloco de indicadores. O bloco não pode sumir quando falta o retrato
 * oficial do estado: o gestor perde incidência, letalidade e oportunidade de
 * encerramento e a página não avisa. Ele aparece sempre, e diz por que está vazio.
 */
export type EstadoBlocoIndicadores =
  | { tipo: 'dados' }
  | { tipo: 'varredura'; pagina: number; paginas: number }
  | { tipo: 'sem-publicacao' };

export const PAGINAS_DA_VARREDURA = 76;

export function estadoBlocoIndicadores(
  estado: import('./types').OficialEstado | null | undefined,
  progresso: import('./types').SinanProgresso | null | undefined,
  temMunicipioEmFoco: boolean,
): EstadoBlocoIndicadores {
  // Com município em foco há número municipal para mostrar, mesmo sem retrato do estado.
  if (estado || temMunicipioEmFoco) return { tipo: 'dados' };
  if (!progresso) return { tipo: 'sem-publicacao' };
  // A varredura conta páginas de zero; `paginasAprox` pode ficar abaixo do que já foi
  // lido, e o contador nunca deve passar do total que ele mesmo anuncia.
  const paginas = progresso.paginasAprox || PAGINAS_DA_VARREDURA;
  return { tipo: 'varredura', pagina: Math.min(progresso.pagina + 1, paginas), paginas };
}
