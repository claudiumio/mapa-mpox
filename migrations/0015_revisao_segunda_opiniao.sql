-- Segunda opinião: uma linha de revisão por decisão revisada, no máximo.
-- Dois Workers rodam o mesmo cron contra este banco; o índice torna a idempotência
-- do segundo revisor uma garantia do banco, não só da consulta que o precede.
CREATE UNIQUE INDEX IF NOT EXISTS idx_decisoes_revisao_origem
  ON decisoes(referencia)
  WHERE escopo = 'revisao';
