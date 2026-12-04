/* Aplicativo da GPI: normalização dos dados do ClickUp, estrutura de listas e validações de perfil e visualização. */
import { test } from "node:test";
import assert from "node:assert/strict";
import * as App from "../src/app.js";

const TAREFA = {
  id: "abc123", name: "📌 ARE | INC | Registro de Incorporação", parent: null, custom_item_id: 1004,
  status: { status: "em progresso", color: "#4466ff", type: "custom" },
  start_date: "1761620400000", due_date: "1764298800000",
  assignees: [{ id: 7, username: "Lidia Lhose", initials: "LL", color: "#7b68ee", profilePicture: null }],
  tags: [{ name: "inc - legalização", tag_bg: "#7b68ee", tag_fg: "#fff" }],
  custom_fields: [{ id: "a", value: "x" }, { id: "b", value: "" }, { id: "c", value: null }, { id: "d", value: 0 }, { id: "e" }],
  dependencies: [{ task_id: "abc123", depends_on: "zzz" }],
  text_content: "texto", date_created: "1", date_updated: "2", date_closed: null,
};

test("tarefaApp normaliza a tarefa e guarda só campos preenchidos (zero conta)", () => {
  const t = App.tarefaApp(TAREFA);
  assert.equal(t.id, "abc123");
  assert.equal(t.tipo, 1004);
  assert.deepEqual(t.status, { nome: "em progresso", cor: "#4466ff", tipo: "custom" });
  assert.equal(t.ini, "2025-10-28");
  assert.equal(t.fim, "2025-11-28");
  assert.deepEqual(Object.keys(t.campos).sort(), ["a", "d"]);
  assert.deepEqual(t.dependencias, [{ tarefa: "abc123", dependeDe: "zzz" }]);
  assert.equal(t.responsaveis[0].nome, "Lidia Lhose");
  assert.equal(t.etiquetas[0].nome, "inc - legalização");
  assert.equal(t.url, "https://app.clickup.com/t/abc123");
});

test("tarefaApp aceita tarefa sem datas, status ou listas", () => {
  const t = App.tarefaApp({ id: "x", name: "Sem nada" });
  assert.equal(t.ini, null);
  assert.equal(t.fim, null);
  assert.equal(t.status.tipo, "open");
  assert.deepEqual([t.responsaveis, t.etiquetas, t.dependencias], [[], [], []]);
});

test("campoDef lê opções de lista suspensa e de etiquetas", () => {
  const dd = App.campoDef({ id: "f", name: "Dep. p/ Gantt", type: "drop_down", type_config: { options: [{ id: "o1", name: "Engenharia", color: "#e25b31", orderindex: 3 }] } });
  assert.deepEqual(dd.opcoes, [{ id: "o1", nome: "Engenharia", cor: "#e25b31", ordem: 3 }]);
  const lb = App.campoDef({ id: "g", name: "Código", type: "labels", type_config: { options: [{ id: "l1", label: "leg001" }] } });
  assert.deepEqual(lb.opcoes, [{ id: "l1", nome: "leg001", cor: null, ordem: 0 }]);
  assert.deepEqual(App.campoDef({ id: "h", name: "Texto", type: "short_text" }).opcoes, []);
});

test("nomeCurto tira o prefixo do cronograma", () => {
  assert.equal(App.nomeCurto("EP | Arena"), "Arena");
  assert.equal(App.nomeCurto("LIB | Now (Matsu I)"), "Now (Matsu I)");
  assert.equal(App.nomeCurto("Sem prefixo"), "Sem prefixo");
});

test("estrutura lê as pastas, exclui cópias e testes e acrescenta a lista de teste", async () => {
  const pedidos = [];
  const cliente = { get: async caminho => { pedidos.push(caminho); return { lists: [
    { id: "1", name: "EP | Arena", task_count: 40 }, { id: "2", name: "EP | Arena - cópia", task_count: 1 }, { id: "3", name: "Teste Gantt", task_count: 2 }] }; } };
  const est = await App.estrutura({}, { cliente });
  assert.equal(pedidos.length, App.ESTRUTURA.flatMap(e => e.pastas).length);
  const primeira = est.empresas[0].pastas[0].listas;
  assert.deepEqual(primeira.map(l => l.id), ["1"]);
  assert.equal(primeira[0].curto, "Arena");
  const teste = est.empresas.at(-1);
  assert.equal(teste.empresa, "teste");
  assert.equal(teste.pastas[0].listas[0].id, App.LISTA_TESTE.id);
  // a lista de teste conta como Make It (cores e Registro de Desvios)
  assert.equal(App.listaNaEstrutura(est, App.LISTA_TESTE.id).empresa, "makeit");
  assert.equal(App.listaNaEstrutura(est, "1").grupo, est.empresas[0].nome);
  assert.equal(App.listaNaEstrutura(est, "999"), null);
});

test("lista junta status, campos e tarefas", async () => {
  const cliente = {
    chamadas: 3,
    get: async c => (c.endsWith("/field") ? { fields: [{ id: "f", name: "Campo", type: "short_text" }] }
      : { name: "EP | Arena", statuses: [{ status: "em aberto", color: "#87909e", type: "open", orderindex: 0 }] }),
    tarefasDaLista: async () => [TAREFA],
  };
  const d = await App.lista({}, "123", { cliente });
  assert.equal(d.lista.curto, "Arena");
  assert.deepEqual(d.lista.statuses, [{ nome: "em aberto", cor: "#87909e", tipo: "open", ordem: 0 }]);
  assert.equal(d.campos[0].nome, "Campo");
  assert.equal(d.tarefas[0].id, "abc123");
});

test("validarPerfil exige nome e aceita só foto em data URL pequena", () => {
  assert.ok(App.validarPerfil({}).erro);
  assert.ok(App.validarPerfil(null).erro);
  assert.deepEqual(App.validarPerfil({ nome: "  Eduardo  ", cargo: "", cor: "#FF9100" }), { nome: "Eduardo", cargo: null, cor: "#FF9100", foto: null });
  assert.equal(App.validarPerfil({ nome: "E", cor: "red" }).cor, null);
  assert.ok(App.validarPerfil({ nome: "E", foto: "https://exemplo.com/a.png" }).erro);
  assert.ok(App.validarPerfil({ nome: "E", foto: "data:image/svg+xml;base64,AAAA" }).erro);
  assert.ok(App.validarPerfil({ nome: "E", foto: "data:image/jpeg;base64," + "A".repeat(300001) }).erro);
  assert.equal(App.validarPerfil({ nome: "E", foto: "data:image/jpeg;base64,AAAA" }).foto, "data:image/jpeg;base64,AAAA");
});

test("validarVisualizacao confere nome, lista, tipo e tamanho", () => {
  assert.ok(App.validarVisualizacao({ lista: "1" }).erro);
  assert.ok(App.validarVisualizacao({ nome: "X", lista: "abc" }).erro);
  assert.deepEqual(App.validarVisualizacao({ nome: " Por setor ", lista: "901321778134", tipo: "quadro", config: { agrupar: "status" } }),
    { nome: "Por setor", lista: "901321778134", tipo: "lista", config: '{"agrupar":"status"}' });
  assert.equal(App.validarVisualizacao({ nome: "Todas", lista: "*", tipo: "gantt" }).tipo, "gantt");
  assert.ok(App.validarVisualizacao({ nome: "X", lista: "1", config: { a: "x".repeat(20001) } }).erro);
});
