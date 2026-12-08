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

test("vínculos nativos viram TI com a defasagem que reproduz as datas", () => {
  const ts = [
    t("p", null, { ini: "2026-12-01", fim: "2026-12-05" }),
    t("s", null, { ini: "2026-12-09", fim: "2026-12-12", dependencias: [{ tarefa: "s", dependeDe: "p" }, { tarefa: "x", dependeDe: "s" }] }),
    t("j", null, { ini: "2026-12-05", fim: "2026-12-06", dependencias: [{ tarefa: "j", dependeDe: "p" }, { tarefa: "j", dependeDe: "fora" }] }),
    t("m", null, { dependencias: [{ tarefa: "m", dependeDe: "m1" }] }), t("m1", "m", {}),
    t("k", null, { campos: { [CAMPOS.predecessoras]: "p II" }, dependencias: [{ tarefa: "k", dependeDe: "s" }] }),
  ];
  const r = new Map(R.converterNativos(ts).map(x => [x.id, x.campos[CAMPOS.predecessoras] || ""]));
  assert.equal(r.get("s"), "p TI 3d");   // termina 05, começa 09: 05 + 1 + 3
  assert.equal(r.get("j"), "p TI -1d");  // começa no mesmo dia do término; "fora" (outra lista) é ignorada
  assert.equal(r.get("m"), "");          // mãe não depende da própria subtarefa
  assert.equal(r.get("k"), "p II");      // quem já tem o campo preenchido fica como está
  assert.equal(r.get("p"), "");
});

test("rascunho aceita muito mais de 60 tarefas por vez (nada vai ao ClickUp)", async () => {
  const { validarAlteracoes } = await import("../src/app.js");
  const b = { lista: "1", base: {}, alteracoes: Array.from({ length: 400 }, (_, i) => ({ id: "t" + i, fim: "2027-01-10" })) };
  b.alteracoes.forEach(a => (b.base[a.id] = "1"));
  assert.match(validarAlteracoes(b).erro, /60/);
  assert.equal(validarAlteracoes(b, { max: R.MAX_ALTERACOES }).alteracoes.length, 400);
});
