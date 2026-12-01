-- Área da GPI: dados da rotina e da área, guardados no D1 (nunca no repositório, que é público).

-- cada execução da rotina (Cron Trigger de hora em hora ou botão "rodar agora")
CREATE TABLE execucoes (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  inicio    TEXT NOT NULL,
  fim       TEXT,
  origem    TEXT NOT NULL,          -- "cron" | "manual"
  quem      TEXT,                   -- e-mail do Access, quando manual
  status    TEXT NOT NULL,          -- "rodando" | "ok" | "erro"
  chamadas  INTEGER DEFAULT 0,      -- chamadas feitas à API do ClickUp
  erro      TEXT,
  resumo    TEXT                    -- JSON
);

-- fotografia das datas de cada lista a cada execução
CREATE TABLE fotos (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  execucao  INTEGER NOT NULL REFERENCES execucoes(id),
  lista     TEXT NOT NULL,
  quando    TEXT NOT NULL,
  dia       TEXT NOT NULL,          -- AAAA-MM-DD em São Paulo
  tarefas   TEXT NOT NULL           -- JSON: tarefas normalizadas
);
CREATE INDEX fotos_lista_quando ON fotos(lista, quando);

-- prévia de correções calculada pelo motor (Fase 1: nada é escrito no ClickUp)
CREATE TABLE previas (
  execucao  INTEGER NOT NULL REFERENCES execucoes(id),
  lista     TEXT NOT NULL,
  quando    TEXT NOT NULL,
  previa    TEXT NOT NULL,          -- JSON
  PRIMARY KEY (execucao, lista)
);
CREATE INDEX previas_lista_quando ON previas(lista, quando);

-- calendário de dias não úteis cadastrado na área da GPI
CREATE TABLE feriados (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  ini          TEXT NOT NULL,
  fim          TEXT,
  nome         TEXT NOT NULL,
  abrangencia  TEXT NOT NULL CHECK (abrangencia IN ('makeit','gadens','ambas')),
  criado_por   TEXT,
  criado_em    TEXT NOT NULL
);
CREATE TABLE feriados_log (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  quando  TEXT NOT NULL,
  quem    TEXT,
  acao    TEXT NOT NULL,            -- "criar" | "alterar" | "excluir"
  antes   TEXT,                     -- JSON
  depois  TEXT                      -- JSON
);

-- log de auditoria de toda escrita no ClickUp feita pelo Worker (usado a partir do Pacote 3)
CREATE TABLE auditoria (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  quando   TEXT NOT NULL,
  quem     TEXT,                    -- e-mail do Access ou "rotina"
  tarefa   TEXT NOT NULL,
  campo    TEXT NOT NULL,
  antes    TEXT,
  depois   TEXT,
  origem   TEXT NOT NULL            -- "rotina" | "edicao_manual" | "simulacao_aplicada"
);
CREATE INDEX auditoria_tarefa ON auditoria(tarefa, quando);
