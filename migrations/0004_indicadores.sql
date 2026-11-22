-- Indicadores de vigilância por município (Ferraz et al., Cien Saude Colet 2024;29:e04142024)
-- Separar desfecho, classificação e oportunidade permite incidência, letalidade e
-- mortalidade comparáveis entre municípios, em vez de só contagem absoluta.

ALTER TABLE sinan_municipios ADD COLUMN descartados INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sinan_municipios ADD COLUMN sem_classificacao INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sinan_municipios ADD COLUMN obitos INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sinan_municipios ADD COLUMN hospitalizados INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sinan_municipios ADD COLUMN em_uti INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sinan_municipios ADD COLUMN encerrados INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sinan_municipios ADD COLUMN encerrados_60d INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sinan_municipios ADD COLUMN sem_encerramento INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sinan_municipios ADD COLUMN populacao INTEGER NOT NULL DEFAULT 0;

ALTER TABLE sinan_estado ADD COLUMN descartados INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sinan_estado ADD COLUMN sem_classificacao INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sinan_estado ADD COLUMN obitos INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sinan_estado ADD COLUMN hospitalizados INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sinan_estado ADD COLUMN em_uti INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sinan_estado ADD COLUMN encerrados INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sinan_estado ADD COLUMN encerrados_60d INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sinan_estado ADD COLUMN sem_encerramento INTEGER NOT NULL DEFAULT 0;

-- Série por semana epidemiológica, a base do diagrama de controle.
CREATE TABLE sinan_serie (
  municipio_codigo TEXT NOT NULL,
  ano INTEGER NOT NULL,
  semana INTEGER NOT NULL,
  confirmados INTEGER NOT NULL DEFAULT 0,
  notificacoes INTEGER NOT NULL DEFAULT 0,
  atualizado_em TEXT NOT NULL,
  PRIMARY KEY (municipio_codigo, ano, semana)
);

CREATE INDEX idx_serie_periodo ON sinan_serie(ano, semana);

-- Trilha de auditoria: cada número que entra no painel recebe um veredito
-- com confiança e motivo, para o gestor saber em que dado pode confiar.
CREATE TABLE decisoes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  escopo TEXT NOT NULL,
  referencia TEXT,
  veredito TEXT NOT NULL,
  confianca REAL NOT NULL,
  motivo TEXT NOT NULL,
  modelo TEXT NOT NULL,
  dados TEXT,
  criada_em TEXT NOT NULL
);

CREATE INDEX idx_decisoes_criada ON decisoes(criada_em DESC);
CREATE INDEX idx_decisoes_escopo ON decisoes(escopo, criada_em DESC);
