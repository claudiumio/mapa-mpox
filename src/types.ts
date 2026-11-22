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
  erro: string | null;
}

export interface OficialMunicipio {
  codigo: string;
  nome: string;
  confirmados: number;
  provaveis: number;
  notificacoes: number;
  atualizadoEm: string;
}

export interface OficialEstado {
  confirmados: number;
  provaveis: number;
  notificacoes: number;
  registrosNacionais: number;
  comLacunas: number;
  concluidaEm: string;
}

export interface SinanProgresso {
  pagina: number;
  paginasAprox: number;
  atualizadoEm: string;
}

export interface ConsultaOficial {
  porMunicipio: OficialMunicipio[];
  estado: OficialEstado | null;
  progresso: SinanProgresso | null;
}

export interface FonteInfo {
  id: string;
  nome: string;
  tipo: string;
}

export interface Painel {
  geradoEm: string;
  totalCasos: number;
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
