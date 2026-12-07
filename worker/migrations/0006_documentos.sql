-- Documentos do aplicativo: anotações e atas da equipe, em Markdown, com versão para não sobrescrever a edição de outra pessoa.
CREATE TABLE IF NOT EXISTS documentos (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  tipo           TEXT NOT NULL,              -- 'nota' | 'ata'
  titulo         TEXT NOT NULL,
  conteudo       TEXT NOT NULL DEFAULT '',   -- Markdown (títulos, listas, caixas de seleção, links)
  lista          TEXT,                       -- cronograma ligado (ID da lista do ClickUp) ou NULL
  versao         INTEGER NOT NULL DEFAULT 1,
  criado_por     TEXT,
  criado_em      TEXT NOT NULL,
  atualizado_por TEXT,
  atualizado_em  TEXT NOT NULL,
  apagado_por    TEXT,
  apagado_em     TEXT                        -- apagar só esconde (dá para recuperar pelo banco)
);
CREATE INDEX IF NOT EXISTS documentos_lista ON documentos (lista, atualizado_em);
CREATE INDEX IF NOT EXISTS documentos_atualizado ON documentos (atualizado_em);
