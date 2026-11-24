-- Natureza do número que a matéria afirma.
--
-- Antes, toda notícia entrava no mesmo balde: "88 casos confirmados em Niterói" e
-- "12 casos suspeitos em investigação" valiam o mesmo. Sem separar, um número de
-- caso suspeito inflava o total de confirmados.
--
-- Os valores são decididos por palavras da matéria (worker/coletor.ts,
-- classificarNatureza), não pelo modelo: 'confirmado', 'suspeito' ou 'indefinido'.
-- 'indefinido' é o padrão das matérias já coletadas, e fica visível na auditoria
-- como um caso que pede releitura, em vez de ser chutado para um dos dois lados.

ALTER TABLE ocorrencias ADD COLUMN natureza TEXT NOT NULL DEFAULT 'indefinido';

CREATE INDEX idx_ocorrencias_natureza ON ocorrencias(natureza, municipio_codigo);
