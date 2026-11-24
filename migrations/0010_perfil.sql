-- Perfil dos casos confirmados: sexo e faixa etária, por município e ano.
--
-- A OPAS apresenta todo perfil de país com sexo, idade e hospitalização. O painel
-- não tinha nada disso. Os campos existem no microdado (cs_sexo, nu_idade_n), então
-- é agregação, não coleta nova.
--
-- Regra importante: o perfil é SEMPRE oficial. Notícia não traz sexo nem idade, e
-- forçar a camada de notícias nesse recorte criaria divergência numérica. A
-- interface declara isso junto do bloco.
--
-- Sexo: 'M' (cs_sexo 1), 'F' (cs_sexo 2), 'NI' (qualquer outro, incluindo 9).
-- Faixa etária em anos completos: '0-17', '18-29', '30-39', '40-49', '50+', 'NI'.

CREATE TABLE sinan_perfil (
  municipio_codigo TEXT NOT NULL,
  ano INTEGER NOT NULL,
  sexo TEXT NOT NULL,
  faixa TEXT NOT NULL,
  confirmados INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (municipio_codigo, ano, sexo, faixa)
);

CREATE INDEX idx_perfil_ano ON sinan_perfil(ano);

CREATE TABLE sinan_perfil_nova (
  municipio_codigo TEXT NOT NULL,
  ano INTEGER NOT NULL,
  sexo TEXT NOT NULL,
  faixa TEXT NOT NULL,
  confirmados INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (municipio_codigo, ano, sexo, faixa)
);

-- O progresso da varredura guarda o perfil junto com o resto do acumulado.
ALTER TABLE sinan_sync ADD COLUMN por_perfil TEXT NOT NULL DEFAULT '{}';
