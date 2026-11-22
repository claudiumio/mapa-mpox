-- Ocorrências de mpox extraídas automaticamente de notícias e boletins.
CREATE TABLE IF NOT EXISTS ocorrencias (
  id TEXT PRIMARY KEY,
  municipio_codigo TEXT,
  municipio_nome TEXT,
  escopo TEXT NOT NULL DEFAULT 'municipal',
  tipo TEXT NOT NULL,
  casos INTEGER NOT NULL DEFAULT 0,
  titulo TEXT NOT NULL,
  fonte TEXT NOT NULL,
  url TEXT NOT NULL,
  trecho TEXT,
  publicado_em TEXT,
  coletado_em TEXT NOT NULL,
  metodo TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_ocorrencias_url ON ocorrencias (url);
CREATE INDEX IF NOT EXISTS idx_ocorrencias_municipio ON ocorrencias (municipio_codigo);
CREATE INDEX IF NOT EXISTS idx_ocorrencias_publicado ON ocorrencias (publicado_em);

-- Cada rodada do coletor automático.
CREATE TABLE IF NOT EXISTS execucoes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  iniciada_em TEXT NOT NULL,
  finalizada_em TEXT,
  status TEXT NOT NULL,
  fontes_ok INTEGER NOT NULL DEFAULT 0,
  fontes_erro INTEGER NOT NULL DEFAULT 0,
  itens_lidos INTEGER NOT NULL DEFAULT 0,
  itens_relevantes INTEGER NOT NULL DEFAULT 0,
  itens_novos INTEGER NOT NULL DEFAULT 0,
  erro TEXT
);

CREATE INDEX IF NOT EXISTS idx_execucoes_iniciada ON execucoes (iniciada_em DESC);
