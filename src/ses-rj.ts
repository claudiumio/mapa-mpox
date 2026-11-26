export const URL_SES_RJ = 'https://cisshiny.saude.rj.gov.br/mpox/';

export interface TotaisSesRj {
  confirmados: number;
  notificacoes: number;
  descartados: number;
  provaveis: number;
  investigacao: number;
  obitos: number;
}

export interface MunicipioSesRj {
  codigo: string;
  nome: string;
  confirmados: number;
  populacao: number;
  incidencia: number;
}

export interface PontoSesRj {
  semana: number;
  confirmados: number;
  notificacoes: number;
}

export interface IndicadorSesRj {
  id: 'faixaEtaria' | 'racaCor' | 'orientacaoSexual' | 'sintomas' | 'clados';
  recorte: 'ano' | 'fonte';
  unidade: 'casos' | 'percentual';
  linhas: { grupo: string; valor: number }[];
}

export interface RetratoSesRj {
  ano: number;
  atualizadoEm: string;
  totais: TotaisSesRj;
  municipios: MunicipioSesRj[];
  serie: PontoSesRj[];
  indicadores: IndicadorSesRj[];
}

export interface PublicacaoSesRj extends RetratoSesRj {
  conferidoEm: string;
  decisao: {
    fonte: 'SES-RJ';
    motivo: string;
    sinan: { confirmados: number; notificacoes: number; atualizadoEm: string } | null;
    diferencaMunicipios: number;
  };
}
