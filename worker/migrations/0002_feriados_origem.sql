-- origem de cada feriado: "manual" (cadastrado na área da GPI) ou "feriadosapi" (importado com confirmação)
ALTER TABLE feriados ADD COLUMN origem TEXT NOT NULL DEFAULT 'manual';
ALTER TABLE feriados ADD COLUMN ref TEXT;
