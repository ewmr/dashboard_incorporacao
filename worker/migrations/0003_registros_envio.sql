-- fila de registros de desvio enviados ao ClickUp pelo Worker (Registro de Desvios na área da GPI)
CREATE TABLE registros_envio (
  rid           TEXT PRIMARY KEY,       -- identificador do registro gerado no navegador
  co            TEXT NOT NULL,          -- makeit | gadens
  reg           TEXT NOT NULL,          -- lista "Registro de Alteração de Prazos" da empresa
  item          TEXT NOT NULL,          -- JSON do registro (campos, descrição, etapa…)
  status        TEXT NOT NULL,          -- na_fila | enviando | enviado | erro
  task_id       TEXT,
  erro          TEXT,
  tentativas    INTEGER NOT NULL DEFAULT 0,
  quem          TEXT,                   -- e-mail do Access de quem registrou
  criado_em     TEXT NOT NULL,
  atualizado_em TEXT NOT NULL
);
CREATE INDEX registros_envio_status ON registros_envio(status, criado_em);
