-- Levantamento mensal do Comitê de Gestão de Projetos (antes um HTML solto no ClickUp, com arquivos .json).
-- Um preenchimento por empresa e mês do comitê; o estado inteiro fica em JSON. "versao" evita que um salvamento
-- atrasado apague o de outra aba.
CREATE TABLE IF NOT EXISTS comite (
  empresa TEXT NOT NULL,         -- "makeit" ou "gadens"
  mes TEXT NOT NULL,             -- mês do comitê, AAAA-MM
  dados TEXT NOT NULL,
  versao INTEGER NOT NULL DEFAULT 1,
  atualizado_por TEXT NOT NULL,
  atualizado_em TEXT NOT NULL,
  PRIMARY KEY (empresa, mes)
);
