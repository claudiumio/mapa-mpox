-- Trava da varredura do Sinan.
--
-- A série por semana epidemiológica é construída somando página por página, e a
-- série anterior só é apagada na primeira página de uma passagem. Se duas
-- execuções rodarem ao mesmo tempo — o cron horário e uma sincronização sob
-- demanda, por exemplo — as duas somam sobre a mesma base e a série dobra.
-- Foi observado: 2.061 confirmados viraram 4.238 durante uma auditoria.
--
-- Uma linha só, com validade. Quem chega primeiro renova; quem chega depois
-- encontra a trava válida e não processa.

CREATE TABLE sinan_trava (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  ate TEXT NOT NULL,
  dono TEXT
);
