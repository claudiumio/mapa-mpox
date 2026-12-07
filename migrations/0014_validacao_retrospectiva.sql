-- Migração puramente aditiva para validação retrospectiva da camada de notícias:
-- guarda fotos diárias dos totais oficiais por município e registra cada sinal
-- precoce detectado pela imprensa auditada para medir precisão (PPV) e lead time
-- (dias de antecedência) contra as atualizações subsequentes de SES-RJ / e-SUS Sinan.

CREATE TABLE IF NOT EXISTS snapshots_oficiais (
  dia TEXT NOT NULL,
  ano INTEGER NOT NULL,
  municipio_codigo TEXT NOT NULL,
  fonte TEXT NOT NULL,
  confirmados INTEGER NOT NULL,
  capturado_em TEXT NOT NULL,
  PRIMARY KEY (dia, ano, municipio_codigo)
);

CREATE INDEX IF NOT EXISTS idx_snapshots_oficiais_ano_mun
  ON snapshots_oficiais (ano, municipio_codigo, dia DESC);

CREATE TABLE IF NOT EXISTS sinais_validacao (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ocorrencia_id TEXT NOT NULL,
  municipio_codigo TEXT NOT NULL,
  municipio_nome TEXT NOT NULL,
  ano INTEGER NOT NULL,
  tipo_sinal TEXT NOT NULL CHECK (tipo_sinal IN ('acumulado', 'incremento')),
  valor_noticiado INTEGER NOT NULL,
  oficial_na_deteccao INTEGER NOT NULL,
  delta_detectado INTEGER NOT NULL,
  confianca REAL NOT NULL,
  fonte TEXT,
  data_noticia TEXT NOT NULL,
  detectado_em TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pendente'
    CHECK (status IN ('pendente', 'confirmado', 'nao_confirmado')),
  oficial_validacao INTEGER,
  validado_em TEXT,
  lead_time_dias REAL,
  UNIQUE (ocorrencia_id, tipo_sinal)
);

CREATE INDEX IF NOT EXISTS idx_sinais_validacao_status
  ON sinais_validacao (status, ano, municipio_codigo);
