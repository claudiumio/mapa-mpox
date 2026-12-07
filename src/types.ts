import type { PublicacaoSesRj } from './ses-rj';

export interface Ocorrencia {
  id: string;
  municipio_codigo: string | null;
  municipio_nome: string | null;
  escopo: 'municipal' | 'estadual';
  tipo: 'noticia' | 'boletim';
  casos: number;
  titulo: string;
  fonte: string;
  url: string;
  trecho: string | null;
  publicado_em: string | null;
  coletado_em: string;
  metodo: 'heuristica' | 'ia';
  natureza?: 'confirmado' | 'suspeito' | 'indefinido';
  /** Quando o painel verificou esta matéria (veredito do juiz). Nulo = ainda sem veredito. */
  verificado_em?: string | null;
}

export interface AgregadoMunicipio {
  codigo: string;
  nome: string;
  casos: number;
  registros: number;
  ultima: string;
}

export interface PontoDia {
  dia: string;
  casos: number;
}

export interface Execucao {
  id: number;
  iniciada_em: string;
  finalizada_em: string | null;
  status: 'em_andamento' | 'concluida' | 'erro';
  fontes_ok: number;
  fontes_erro: number;
  itens_lidos: number;
  itens_relevantes: number;
  itens_novos: number;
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

export interface OficialEstado {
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
}

/** Casos confirmados e notificações por semana epidemiológica. */
export interface PontoSerie {
  ano: number;
  semana: number;
  confirmados: number;
  notificacoes: number;
  /** Primeiro dia da semana (domingo), em aaaa-mm-dd. */
  inicio?: string;
  /** Último dia da semana (sábado), em aaaa-mm-dd. */
  fim?: string;
}

export interface SinanProgresso {
  pagina: number;
  paginasAprox: number;
  atualizadoEm: string;
}

export interface PerfilLinha {
  grupo: string;
  casos: number;
}

export interface ConsultaOficial {
  porMunicipio: OficialMunicipio[];
  estado: OficialEstado | null;
  progresso: SinanProgresso | null;
  /** Perfil dos confirmados no recorte: sexo e faixa etária, sempre oficial. */
  perfil: { porSexo: PerfilLinha[]; porFaixa: PerfilLinha[] };
}

export interface FonteInfo {
  id: string;
  nome: string;
  tipo: string;
}

export interface MunicipioLista {
  codigo: string;
  nome: string;
  confirmados: number;
  populacao: number;
}

export type OrigemSinal = 'acumulado' | 'incremento' | 'ambos';
export type PoliticaIncrementos = 'somar_na_janela' | 'apenas_alerta';

export interface LinhaNoticia {
  codigo: string;
  nome: string;
  oficial: number;
  noticiado: number;
  diferenca: number;
  fonte: string | null;
  publicadoEm: string | null;
  origemSinal?: OrigemSinal;
  novosNaJanela?: number;
  confianca?: number;
  ocorrenciaId?: string | null;
}

export interface BlocoNoticias {
  total: number;
  municipiosComDado: number;
  atualizadoEm: string | null;
  politica?: PoliticaIncrementos;
  dataCorteOficial?: string | null;
  municipios: LinhaNoticia[];
}

export interface ResumoValidacaoTipo {
  total: number;
  confirmados: number;
  naoConfirmados: number;
  pendentes: number;
  precisao: number | null;
  leadTimeMedioDias: number | null;
}

export interface ResumoValidacao {
  totalSinais: number;
  confirmados: number;
  naoConfirmados: number;
  pendentes: number;
  precisao: number | null;
  leadTimeMedioDias: number | null;
  porTipo: {
    acumulado: ResumoValidacaoTipo;
    incremento: ResumoValidacaoTipo;
  };
}

export interface Painel {
  geradoEm: string;
  sesRj?: PublicacaoSesRj | null;
  /** Ano epidemiológico do recorte; null = acumulado desde 2022. */
  ano: number | null;
  /** Anos com agregado publicado, do mais recente para o mais antigo. */
  anos: number[];
  /** Código do município quando o painel está filtrado por drill-down. */
  municipioFoco: string | null;
  /** Lista completa dos 92 municípios, sempre sem filtro, para o seletor do topo. */
  listaMunicipios: MunicipioLista[];
  serie: PontoSerie[];
  /**
   * Última semana epidemiológica com registro na base oficial, com as datas do
   * período. Serve para o painel dizer até quando o dado chega, em vez de deixar
   * o leitor supor que o gráfico está incompleto.
   */
  /** Linha estadual noticiada: total sem município atribuível (ex.: "estado soma 418").
   * Nunca somado aos municípios; exibido à parte com fonte. */
  estadualNoticiado: {
    total: number;
    fonte: string | null;
    publicadoEm: string | null;
  } | null;
  estadualSuspeitoNoticiado: {
    total: number;
    fonte: string | null;
    publicadoEm: string | null;
  } | null;
  /**
   * Camada de notícias, consolidada por município (maior valor, nunca soma).
   * confirmados = o que a matéria chama de confirmado e a base oficial ainda não tem.
   * suspeitos = o que a matéria chama de suspeito. São conjuntos distintos.
   */
  noticias: {
    confirmados: BlocoNoticias;
    suspeitos: BlocoNoticias;
  };
  serieUltima: {
    ano: number;
    semana: number;
    inicio: string;
    fim: string;
    confirmados: number;
    notificacoes: number;
  } | null;
  totalCasos: number;
  /**
   * Complemento manual temporário em vigor (nulo quando não há). Traz quando foi
   * gerado, até quando vale e o motivo — a interface exibe como aviso, nunca como
   * número silencioso.
   */
  manual: { em: string; ate: string; motivo: string } | null;
  registros: number;
  municipiosAfetados: number;
  estaduais: number;
  ultimaPublicacao: string | null;
  ocorrencias: Ocorrencia[];
  porMunicipio: AgregadoMunicipio[];
  porDia: PontoDia[];
  porTipo: { tipo: string; total: number }[];
  ultimaExecucao: Execucao | null;
  oficial: ConsultaOficial;
  fontes: FonteInfo[];
}

export interface Municipio {
  c: string;
  n: string;
}

export interface ColecaoGeo {
  type: 'FeatureCollection';
  features: {
    type: 'Feature';
    properties: { id: string; name: string };
    geometry: unknown;
  }[];
}
