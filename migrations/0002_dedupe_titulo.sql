-- Deduplicação por título: o agregador entrega a mesma matéria com URLs diferentes.
ALTER TABLE ocorrencias ADD COLUMN titulo_chave TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_ocorrencias_titulo ON ocorrencias (titulo_chave);
