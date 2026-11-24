-- Publicação atômica da série por semana epidemiológica.
--
-- A série era apagada na primeira página de cada passagem e reconstruída página por
-- página. Como a varredura leva ~19 horas (4 páginas por hora), o gráfico ficava
-- zerado durante toda a passagem — foi observado em produção: 36 pontos, todos com
-- zero, e o maior valor do ano em SE 8.
--
-- Agora a passagem escreve em uma tabela de preparo e, ao terminar, substitui a
-- série publicada de uma vez. O gráfico mostra a última passagem completa até a
-- próxima terminar, nunca um meio de caminho.

CREATE TABLE sinan_serie_nova (
  municipio_codigo TEXT NOT NULL,
  ano INTEGER NOT NULL,
  semana INTEGER NOT NULL,
  confirmados INTEGER NOT NULL DEFAULT 0,
  notificacoes INTEGER NOT NULL DEFAULT 0,
  atualizado_em TEXT NOT NULL,
  PRIMARY KEY (municipio_codigo, ano, semana)
);
