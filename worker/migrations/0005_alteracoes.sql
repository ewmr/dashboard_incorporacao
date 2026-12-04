-- Alterações de datas e vínculos feitas pelo aplicativo da GPI (Gantt), com a conferência relida do ClickUp.
CREATE TABLE IF NOT EXISTS alteracoes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lote TEXT NOT NULL,           -- uma aplicação = um lote
  em TEXT NOT NULL,
  email TEXT NOT NULL,
  lista TEXT NOT NULL,
  tarefa TEXT NOT NULL,
  nome TEXT,
  campo TEXT NOT NULL,          -- ini | fim | predecessoras
  antes TEXT,
  depois TEXT,
  motivo TEXT,                  -- direta | vínculo | bloco
  ok INTEGER NOT NULL DEFAULT 0, -- 1 = relido do ClickUp e confere
  erro TEXT
);
CREATE INDEX IF NOT EXISTS alteracoes_tarefa ON alteracoes (tarefa, em);
CREATE INDEX IF NOT EXISTS alteracoes_lista ON alteracoes (lista, em);
