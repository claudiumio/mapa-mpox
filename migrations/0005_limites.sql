-- Contador de requisições por IP, rota e janela de tempo.
-- Serve para conter scraping e esgotamento de cota: cada /api/painel custa sete
-- consultas e devolve ~120 KB, então rajada de bot dói no plano gratuito.

CREATE TABLE limites (
  chave TEXT PRIMARY KEY,
  contagem INTEGER NOT NULL DEFAULT 0,
  expira_em TEXT NOT NULL
);

CREATE INDEX idx_limites_expira ON limites(expira_em);
