-- Agregados por ano epidemiológico.
--
-- O painel mostrava o acumulado desde 2022 (2.061 confirmados), mas apresentava o
-- número como se fosse a situação atual — 2026 tem 112, isto é, 5,4% do total. O
-- filtro por ano resolve isso, mas precisa de dados por ano no servidor: usar as 5
-- mortes acumuladas sobre os 112 casos de 2026 daria letalidade falsa.
--
-- O ano é o da data de início dos sintomas, com a data de notificação como reserva,
-- a mesma regra da série por semana.
--
-- As tabelas _nova são o preparo da passagem: a publicação troca tudo de uma vez, no
-- mesmo batch, para o painel nunca mostrar um ano pela metade.

CREATE TABLE sinan_municipios_ano (
  municipio_codigo TEXT NOT NULL,
  ano INTEGER NOT NULL,
  confirmados INTEGER NOT NULL DEFAULT 0,
  provaveis INTEGER NOT NULL DEFAULT 0,
  notificacoes INTEGER NOT NULL DEFAULT 0,
  descartados INTEGER NOT NULL DEFAULT 0,
  sem_classificacao INTEGER NOT NULL DEFAULT 0,
  obitos INTEGER NOT NULL DEFAULT 0,
  hospitalizados INTEGER NOT NULL DEFAULT 0,
  em_uti INTEGER NOT NULL DEFAULT 0,
  encerrados INTEGER NOT NULL DEFAULT 0,
  encerrados_60d INTEGER NOT NULL DEFAULT 0,
  sem_encerramento INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (municipio_codigo, ano)
);

CREATE TABLE sinan_estado_ano (
  ano INTEGER PRIMARY KEY,
  confirmados INTEGER NOT NULL DEFAULT 0,
  provaveis INTEGER NOT NULL DEFAULT 0,
  notificacoes INTEGER NOT NULL DEFAULT 0,
  descartados INTEGER NOT NULL DEFAULT 0,
  sem_classificacao INTEGER NOT NULL DEFAULT 0,
  obitos INTEGER NOT NULL DEFAULT 0,
  hospitalizados INTEGER NOT NULL DEFAULT 0,
  em_uti INTEGER NOT NULL DEFAULT 0,
  encerrados INTEGER NOT NULL DEFAULT 0,
  encerrados_60d INTEGER NOT NULL DEFAULT 0,
  sem_encerramento INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE sinan_municipios_ano_nova (
  municipio_codigo TEXT NOT NULL,
  ano INTEGER NOT NULL,
  confirmados INTEGER NOT NULL DEFAULT 0,
  provaveis INTEGER NOT NULL DEFAULT 0,
  notificacoes INTEGER NOT NULL DEFAULT 0,
  descartados INTEGER NOT NULL DEFAULT 0,
  sem_classificacao INTEGER NOT NULL DEFAULT 0,
  obitos INTEGER NOT NULL DEFAULT 0,
  hospitalizados INTEGER NOT NULL DEFAULT 0,
  em_uti INTEGER NOT NULL DEFAULT 0,
  encerrados INTEGER NOT NULL DEFAULT 0,
  encerrados_60d INTEGER NOT NULL DEFAULT 0,
  sem_encerramento INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (municipio_codigo, ano)
);

CREATE TABLE sinan_estado_ano_nova (
  ano INTEGER PRIMARY KEY,
  confirmados INTEGER NOT NULL DEFAULT 0,
  provaveis INTEGER NOT NULL DEFAULT 0,
  notificacoes INTEGER NOT NULL DEFAULT 0,
  descartados INTEGER NOT NULL DEFAULT 0,
  sem_classificacao INTEGER NOT NULL DEFAULT 0,
  obitos INTEGER NOT NULL DEFAULT 0,
  hospitalizados INTEGER NOT NULL DEFAULT 0,
  em_uti INTEGER NOT NULL DEFAULT 0,
  encerrados INTEGER NOT NULL DEFAULT 0,
  encerrados_60d INTEGER NOT NULL DEFAULT 0,
  sem_encerramento INTEGER NOT NULL DEFAULT 0
);

-- O progresso da varredura guarda o acumulado por ano junto com o acumulado geral.
ALTER TABLE sinan_sync ADD COLUMN por_ano TEXT NOT NULL DEFAULT '{}';
