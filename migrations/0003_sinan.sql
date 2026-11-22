-- Contagem oficial por município, derivada dos microdados do e-SUS Sinan
-- (API de dados abertos do Ministério da Saúde). Código IBGE de 7 dígitos.
CREATE TABLE IF NOT EXISTS sinan_municipios (
  municipio_codigo TEXT PRIMARY KEY,
  municipio_nome TEXT NOT NULL,
  confirmados INTEGER NOT NULL DEFAULT 0,
  provaveis INTEGER NOT NULL DEFAULT 0,
  notificacoes INTEGER NOT NULL DEFAULT 0,
  atualizado_em TEXT NOT NULL
);

-- Totais consolidados do estado do RJ numa varredura completa.
CREATE TABLE IF NOT EXISTS sinan_estado (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  confirmados INTEGER NOT NULL DEFAULT 0,
  provaveis INTEGER NOT NULL DEFAULT 0,
  notificacoes INTEGER NOT NULL DEFAULT 0,
  registros_nacionais INTEGER NOT NULL DEFAULT 0,
  com_lacunas INTEGER NOT NULL DEFAULT 0,
  concluida_em TEXT NOT NULL
);

-- Estado da varredura contínua (uma linha, id = 1). Cada invocação do cron
-- processa uma página da API e grava o progresso; uma varredura completa
-- (~76 páginas) conclui e reinicia sozinha.
CREATE TABLE IF NOT EXISTS sinan_sync (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  passagem TEXT NOT NULL,
  pagina INTEGER NOT NULL DEFAULT 1,
  acumulado TEXT NOT NULL DEFAULT '{}',
  notificacoes_rj INTEGER NOT NULL DEFAULT 0,
  registros_lidos INTEGER NOT NULL DEFAULT 0,
  tentativas INTEGER NOT NULL DEFAULT 0,
  lacunas INTEGER NOT NULL DEFAULT 0,
  atualizado_em TEXT NOT NULL
);
