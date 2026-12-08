-- Rascunho dos cronogramas padrão: edições feitas no aplicativo que NÃO vão para o ClickUp.
-- Cada linha é a versão do aplicativo de uma tarefa (alterada, criada ou excluída), aplicada por cima da leitura do ClickUp.
CREATE TABLE IF NOT EXISTS rascunho_tarefas (
  lista TEXT NOT NULL,
  id TEXT NOT NULL,              -- ID do ClickUp ou "n..." (tarefa criada no aplicativo)
  dados TEXT NOT NULL,           -- tarefa no formato do aplicativo (JSON)
  nova INTEGER NOT NULL DEFAULT 0,
  apagada INTEGER NOT NULL DEFAULT 0,
  email TEXT NOT NULL,
  em TEXT NOT NULL,
  PRIMARY KEY (lista, id)
);
