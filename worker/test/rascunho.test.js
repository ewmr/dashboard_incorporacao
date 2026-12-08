/* Rascunho dos cronogramas padrão: mescla com a leitura do ClickUp e exportação. */
import { test } from "node:test";
import assert from "node:assert/strict";
import * as R from "../src/rascunho.js";
import { CAMPOS } from "../src/config.js";

const t = (id, pai = null, extra = {}) => ({ id, nome: "T " + id, pai, status: { nome: "em aberto" }, ini: "2026-12-01", fim: "2026-12-05", etiquetas: [], responsaveis: [], campos: {}, ...extra });
const base = { lista: { id: "1", statuses: [] }, campos: [], tarefas: [t("a"), t("a1", "a"), t("b")] };
const row = (id, dados, x = {}) => ({ id, dados: JSON.stringify(dados), nova: 0, apagada: 0, email: "x@y", em: "2026-12-08T10:00:00Z", ...x });

test("mesclar aplica alteradas, novas e excluídas (com as subtarefas)", () => {
  const m = R.mesclar(base, [
    row("b", t("b", null, { nome: "B renomeada" })),
    row("n1", t("n1", "b"), { nova: 1 }),
    row("a", t("a"), { apagada: 1 }),
  ]);
  assert.deepEqual(m.tarefas.map(x => x.id), ["b", "n1"]);
  assert.equal(m.tarefas[0].nome, "B renomeada");
  assert.ok(m.tarefas[0].alterada);
  assert.ok(m.tarefas[1].nova);
  assert.deepEqual({ ...m.rascunho, ultima: undefined }, { novas: 1, alteradas: 1, apagadas: 1, ultima: undefined });
});

test("mesclar sem rascunho devolve a lista do ClickUp", () => {
  const m = R.mesclar(base, []);
  assert.equal(m.tarefas.length, 3);
  assert.equal(m.rascunho.ultima, null);
});

test("novoId serve como ID nas predecessoras", () => {
  const id = R.novoId();
  assert.match(id, /^n[a-z0-9]{10}$/);
});

test("validarCriacao confere nome, datas, duração e vínculo", () => {
  assert.ok(R.validarCriacao({ lista: "1", nome: "" }).erro);
  assert.ok(R.validarCriacao({ lista: "1", nome: "X", ini: "2026-12-10", fim: "2026-12-01" }).erro);
  assert.ok(R.validarCriacao({ lista: "1", nome: "X", duracao: "abc" }).erro);
  const v = R.validarCriacao({ lista: "1", nome: " X ", predecessoras: "abc123 II +5du", etiquetas: ["inc - produto"] });
  assert.equal(v.nome, "X");
  assert.equal(v.predecessoras, "abc123 II +5du");
});

test("csv exporta na ordem Etapa > subtarefas, com predecessoras legíveis", () => {
  const l = { tarefas: [t("a"), t("a1", "a", { campos: { [CAMPOS.predecessoras]: "a TT +2d" }, nova: true })] };
  const linhas = R.csv(l).split("\r\n");
  assert.equal(linhas.length, 3);
  assert.match(linhas[2], /"nova";"subtarefa";"T a1";"T a"/);
  assert.match(linhas[2], /T a TT 2d/);
});
