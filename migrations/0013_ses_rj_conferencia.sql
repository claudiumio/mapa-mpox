CREATE TABLE ses_rj_conferencia (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ano INTEGER NOT NULL,
  iniciada_em TEXT NOT NULL,
  finalizada_em TEXT NOT NULL,
  status TEXT NOT NULL,
  etapa TEXT,
  mensagem TEXT,
  publicado INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX ses_rj_conferencia_iniciada ON ses_rj_conferencia (iniciada_em);
