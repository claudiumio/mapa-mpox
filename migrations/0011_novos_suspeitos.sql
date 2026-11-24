-- Números complementares da camada de notícias.
--
-- Três casos reais mostraram que um único campo `casos` perde informação:
-- "Rio das Ostras confirma dois novos casos" chegava com casos=0 porque não há
-- total acumulado na matéria; "RJ registra 211 casos e investiga outros 119
-- suspeitos" guardava só o 211 e o 119 sumia.
--
-- casos_novos: casos novos anunciados, inclusive por extenso ("dois").
-- casos_suspeitos: total de suspeitos citado na matéria.
-- A consolidação decide o que entra em cada cartão; a matéria guarda tudo.

ALTER TABLE ocorrencias ADD COLUMN casos_novos INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ocorrencias ADD COLUMN casos_suspeitos INTEGER NOT NULL DEFAULT 0;
