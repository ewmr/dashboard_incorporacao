-- Home e Configurações: administradores, links úteis, cadastro complementar dos empreendimentos, notificações vistas
-- e registro das alterações de configuração.
ALTER TABLE usuarios ADD COLUMN admin INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS links (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  nome           TEXT NOT NULL,
  url            TEXT NOT NULL,
  descricao      TEXT,
  sigla          TEXT,
  empresa        TEXT,               -- 'makeit' | 'gadens' | NULL (cor do ícone)
  ordem          INTEGER NOT NULL DEFAULT 0,
  criado_por     TEXT,
  criado_em      TEXT NOT NULL,
  atualizado_por TEXT,
  atualizado_em  TEXT NOT NULL
);
INSERT INTO links (nome, url, descricao, sigla, empresa, ordem, criado_em, atualizado_em) VALUES
  ('Painel de Controle', 'https://ewmr.github.io/dashboard_incorporacao/', 'Visão gerencial dos empreendimentos', 'PC', NULL, 1, '2026-12-07T00:00:00Z', '2026-12-07T00:00:00Z'),
  ('BI Explorer', 'https://grupogadens.reportload.com', 'grupogadens.reportload.com', 'BI', NULL, 2, '2026-12-07T00:00:00Z', '2026-12-07T00:00:00Z'),
  ('BI Engenharia', 'https://app.powerbi.com/view?r=eyJrIjoiMWNkNWViYWQtMjk3ZS00ZTI0LWE0ZDYtMWIxNTVmNDY5ZWE4IiwidCI6ImUxMWE5NmU1LTZmMWUtNDZkZC1hNzMzLWEyMjlhYjAyMzkwZSJ9', 'Power BI', 'EN', NULL, 3, '2026-12-07T00:00:00Z', '2026-12-07T00:00:00Z'),
  ('Viabil', 'https://viabil.autosky.cloud', 'viabil.autosky.cloud', 'VI', NULL, 4, '2026-12-07T00:00:00Z', '2026-12-07T00:00:00Z'),
  ('CV Make It', 'https://makeitconstrutora.cvcrm.com.br', 'makeitconstrutora.cvcrm.com.br', 'CV', 'makeit', 5, '2026-12-07T00:00:00Z', '2026-12-07T00:00:00Z'),
  ('CV Gadens', 'https://gadens.cvcrm.com.br', 'gadens.cvcrm.com.br', 'CV', 'gadens', 6, '2026-12-07T00:00:00Z', '2026-12-07T00:00:00Z'),
  ('ClickUp', 'https://app.clickup.com/9013344143/home', 'app.clickup.com', 'CU', NULL, 7, '2026-12-07T00:00:00Z', '2026-12-07T00:00:00Z');

-- dados que faltam no Painel de Controle (bairro etc.), por cronograma; valem por cima dos do Painel
CREATE TABLE IF NOT EXISTS cadastros (
  lista          TEXT PRIMARY KEY,
  bairro         TEXT,
  cidade         TEXT,
  linha          TEXT,
  uh             INTEGER,
  atualizado_por TEXT,
  atualizado_em  TEXT NOT NULL
);

-- até quando cada pessoa já viu as notificações
CREATE TABLE IF NOT EXISTS leituras (
  email            TEXT PRIMARY KEY,
  notificacoes_em  TEXT NOT NULL
);

-- quem mudou o quê nas configurações (links, cadastros, administradores)
CREATE TABLE IF NOT EXISTS config_log (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  em     TEXT NOT NULL,
  email  TEXT NOT NULL,
  tipo   TEXT NOT NULL,     -- link | cadastro | admin
  ref    TEXT,
  antes  TEXT,
  depois TEXT
);
CREATE INDEX IF NOT EXISTS config_log_em ON config_log (em);
