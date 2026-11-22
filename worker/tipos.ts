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
