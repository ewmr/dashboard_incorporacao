-- Aplicativo da área da GPI: perfis de usuário e visualizações salvas (compartilhadas)

-- perfil de cada pessoa que entra pelo Cloudflare Access (o e-mail vem do Access)
CREATE TABLE usuarios (
  email          TEXT PRIMARY KEY,
  nome           TEXT NOT NULL,
  cargo          TEXT,
  cor            TEXT,                 -- cor do avatar quando não há foto
  foto           TEXT,                 -- data URL (JPEG reduzido no navegador, até ~200 KB)
  criado_em      TEXT NOT NULL,
  atualizado_em  TEXT NOT NULL
);

-- visualizações salvas: valem para todos (compartilhadas), com o nome de quem criou e de quem alterou por último
CREATE TABLE visualizacoes (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  lista           TEXT NOT NULL,        -- ID da lista do ClickUp, ou '*' para valer em todos os cronogramas
  nome            TEXT NOT NULL,
  tipo            TEXT NOT NULL DEFAULT 'lista',   -- 'lista' | 'gantt'
  config          TEXT NOT NULL,        -- JSON: agrupamento, ordenação, colunas, filtros
  ordem           INTEGER NOT NULL DEFAULT 0,
  criado_por      TEXT,
  criado_em       TEXT NOT NULL,
  atualizado_por  TEXT,
  atualizado_em   TEXT NOT NULL
);
CREATE INDEX visualizacoes_lista ON visualizacoes(lista, ordem);
