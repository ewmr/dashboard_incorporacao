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

/* ---------- gravação pelo Gantt ---------- */
import { ClickUp } from "../src/clickup.js";
import { CAMPOS } from "../src/config.js";
import { msDeDia, diaDeMs } from "../src/motor.js";

const ALT_OK = { lista: "901321778134", base: { a1: "100" }, alteracoes: [{ id: "a1", ini: "2026-12-10", fim: "2026-12-12" }] };

test("validarAlteracoes aceita datas e predecessoras válidas e recusa o resto", () => {
  assert.deepEqual(App.validarAlteracoes(ALT_OK).alteracoes, [{ id: "a1", motivo: "direta", ini: "2026-12-10", fim: "2026-12-12" }]);
  assert.equal(App.validarAlteracoes({ ...ALT_OK, alteracoes: [{ id: "a1", predecessoras: " b2 TI 3d " }] }).alteracoes[0].predecessoras, "b2 TI 3d");
  const erro = alt => App.validarAlteracoes({ lista: "1", base: { a1: "1", a2: "1" }, alteracoes: alt }).erro;
  assert.ok(erro([]));
  assert.ok(erro([{ id: "A-1", ini: "2026-12-10" }]), "ID inválido");
  assert.ok(erro([{ id: "a1", ini: "10/12/2026" }]), "data fora do formato");
  assert.ok(erro([{ id: "a1", ini: "2026-12-10", fim: "2026-12-01" }]), "término antes do início");
  assert.ok(erro([{ id: "a1" }]), "nada a alterar");
  assert.ok(erro([{ id: "a1", ini: "2026-12-10" }, { id: "a1", fim: "2026-12-11" }]), "repetida");
  assert.ok(erro([{ id: "a1", predecessoras: "a1" }]), "depende de si mesma");
  assert.ok(erro([{ id: "a1", predecessoras: "b2 XX" }]), "tipo inválido");
  assert.ok(erro([{ id: "a3", ini: "2026-12-10" }]), "sem a versão lida");
  assert.ok(App.validarAlteracoes({ ...ALT_OK, lista: "abc" }).erro);
  assert.ok(erro(Array.from({ length: App.MAX_ALTERACOES + 1 }, (_, i) => ({ id: "t" + i, ini: "2026-12-10" }))));
});

/* ClickUp falso em memória: guarda as tarefas, aceita as escritas e conta as chamadas */
function clickupFalso(tarefas, { ignoraEscrita = false } = {}) {
  const store = new Map(tarefas.map(t => [t.id, structuredClone(t)])), escritas = [];
  return {
    escritas, store, chamadas: 0,
    get: async c => (c.endsWith("/field") ? { fields: [] } : { name: "Teste", statuses: [] }),
    tarefasDaLista: async () => [...store.values()].map(t => structuredClone(t)),
    put: async (c, corpo) => { escritas.push({ c, corpo }); if (ignoraEscrita) return; const t = store.get(c.split("/")[2]); Object.assign(t, Object.fromEntries(Object.entries(corpo).map(([k, v]) => [k, String(v)]))); t.date_updated = "999"; },
    campo: async (id, campo, valor) => { escritas.push({ id, campo, valor }); if (ignoraEscrita) return; const t = store.get(id); t.custom_fields = [{ id: campo, value: valor }]; t.date_updated = "999"; },
  };
}
const dbFalso = () => { const gravados = []; return { gravados, prepare: sql => ({ bind: (...a) => ({ sql, a }) }), batch: async xs => { gravados.push(...xs); } }; };
// 9h da manhã em São Paulo: o horário tem de ser mantido ao mudar o dia
const TAR = { id: "a1", name: "Tarefa A", date_updated: "100", start_date: String(msDeDia("2026-12-01", Date.UTC(2026, 10, 1, 12))), due_date: String(msDeDia("2026-12-05", Date.UTC(2026, 10, 1, 12))), custom_fields: [] };

test("aplicarAlteracoes grava, mantém o horário, relê, confere e registra no D1", async () => {
  const cu = clickupFalso([TAR]), db = dbFalso();
  const v = App.validarAlteracoes({ ...ALT_OK, alteracoes: [{ id: "a1", ini: "2026-12-10", fim: "2026-12-12", predecessoras: "b2 TI" }] });
  const r = await App.aplicarAlteracoes({}, v, "eu@x", { cliente: cu, db });
  assert.equal(r.status, 200);
  assert.equal(r.falhas.length, 0);
  assert.equal(r.gravadas, 3);
  const put = cu.escritas.find(e => e.c);
  assert.equal(diaDeMs(put.corpo.start_date), "2026-12-10");
  assert.equal(new Date(put.corpo.start_date).getUTCHours(), new Date(Number(TAR.start_date)).getUTCHours(), "mesmo horário do original");
  assert.deepEqual(cu.escritas.find(e => e.campo), { id: "a1", campo: CAMPOS.predecessoras, valor: "b2 TI" });
  assert.equal(db.gravados.length, 3);
  assert.equal(r.lista.tarefas[0].ini, "2026-12-10");
});

test("aplicarAlteracoes não grava nada se alguém alterou a tarefa depois da leitura", async () => {
  const cu = clickupFalso([{ ...TAR, date_updated: "200" }]), db = dbFalso();
  const r = await App.aplicarAlteracoes({}, App.validarAlteracoes(ALT_OK), "eu@x", { cliente: cu, db });
  assert.equal(r.status, 409);
  assert.deepEqual(r.conflitos, [{ id: "a1", nome: "Tarefa A" }]);
  assert.equal(cu.escritas.length, 0);
  assert.equal(db.gravados.length, 0);
});

test("aplicarAlteracoes recusa tarefa de outro cronograma e avisa quando o ClickUp não confere", async () => {
  const fora = await App.aplicarAlteracoes({}, App.validarAlteracoes({ ...ALT_OK, base: { zz: "1" }, alteracoes: [{ id: "zz", ini: "2026-12-10" }] }), "eu@x", { cliente: clickupFalso([TAR]), db: dbFalso() });
  assert.equal(fora.status, 400);
  const cu = clickupFalso([TAR], { ignoraEscrita: true });
  const r = await App.aplicarAlteracoes({}, App.validarAlteracoes(ALT_OK), "eu@x", { cliente: cu, db: dbFalso() });
  assert.equal(r.status, 200);
  assert.equal(r.gravadas, 0);
  assert.deepEqual(r.falhas.map(f => f.campo).sort(), ["fim", "ini"]);
});

test("aplicarAlteracoes não chama o ClickUp para o que já está igual", async () => {
  const cu = clickupFalso([TAR]);
  const r = await App.aplicarAlteracoes({}, App.validarAlteracoes({ ...ALT_OK, alteracoes: [{ id: "a1", ini: "2026-12-01", fim: "2026-12-05" }] }), "eu@x", { cliente: cu, db: dbFalso() });
  assert.equal(cu.escritas.length, 0);
  assert.equal(r.registros.length, 0);
});

test("cliente do ClickUp: só datas por PUT e só o campo de predecessoras", async () => {
  const chamadas = [];
  const cu = new ClickUp("tk", { fetchFn: async (url, op) => { chamadas.push({ url, op }); return new Response("{}", { status: 200 }); }, dormir: async () => {} });
  await cu.put("/task/abc123", { start_date: 1, due_date: 2 });
  assert.equal(chamadas[0].op.method, "PUT");
  await assert.rejects(cu.put("/task/abc123", { name: "x" }), /não permitida/);
  await assert.rejects(cu.put("/task/abc123", {}), /não permitida/);
  await assert.rejects(cu.put("/list/123", { start_date: 1 }), /não permitida/);
  await cu.campo("abc123", CAMPOS.predecessoras, "x TI");
  assert.match(chamadas[1].url, new RegExp(`/task/abc123/field/${CAMPOS.predecessoras}$`));
  await assert.rejects(cu.campo("abc123", CAMPOS.lbFim, "1"), /não permitido/);
  await assert.rejects(cu.campo("abc123", CAMPOS.codigo, "1"), /não permitido/);
  assert.equal(chamadas.length, 2);
});

test("empreendimentos: bairro do endereço, UH da viabilidade vigente e fase", async () => {
  const { bairroDoEndereco, empreendimentosDoPainel } = await import("../src/app.js");
  assert.equal(bairroDoEndereco("Rua Antônio Barbosa Ferraz Júnior, 362, Portão, Curitiba - PR, 81320", "Curitiba"), "Portão");
  assert.equal(bairroDoEndereco("Rua X, 10, Curitiba - PR", "Curitiba"), null);
  assert.equal(bairroDoEndereco("", "Curitiba"), null);
  const r = empreendimentosDoPainel({ empreendimentos: [
    { nome: "Arena", lista_id: "901327999906", incorporadora: "Make It", cidade: "Curitiba", endereco: "Rua A, 1, Portão, Curitiba - PR", linha: "Make It Plus", fase: "EP",
      viabilidades: [{ situacao: "Substituída", unidades: 162 }, { situacao: "Vigente", unidades: 178 }] },
    { nome: "Lens", lista_id: null, incorporadora: "Gadens" },
    { nome: "CORE Evo", lista_id: 901328360960, incorporadora: "Gadens", cidade: "Curitiba", bairro: "Batel", fase: "OBR" },
  ] });
  assert.equal(r.length, 2);
  assert.deepEqual(r[0], { lista: "901327999906", nome: "Arena", sigla: null, empresa: "makeit", cidade: "Curitiba", bairro: "Portão", linha: "Make It Plus", uh: 178, fase: "EP", faseNome: "Estudo Preliminar", grupo: "DEV" });
  assert.equal(r[1].empresa, "gadens"); assert.equal(r[1].bairro, "Batel"); assert.equal(r[1].grupo, "OBR"); assert.equal(r[1].lista, "901328360960");
});

test("status e duração: grava o nome do status como no cronograma e o campo de duração, e confere", async () => {
  const cu = clickupFalso([{ ...TAR, status: { status: "em aberto", type: "open" } }]);
  cu.get = async () => ({ name: "Teste", statuses: [{ status: "em aberto", type: "open" }, { status: "em progresso", type: "custom" }] });
  const put0 = cu.put; cu.put = async (c, corpo) => { await put0(c, corpo); if (corpo.status) cu.store.get("a1").status = { status: corpo.status, type: "custom" }; };
  const v = App.validarAlteracoes({ ...ALT_OK, alteracoes: [{ id: "a1", status: "Em Progresso", duracao: "3du" }] });
  const r = await App.aplicarAlteracoes({ CAMPO_DURACAO: "dur1" }, v, "eu@x", { cliente: cu, db: dbFalso() });
  assert.equal(r.status, 200);
  assert.deepEqual(r.falhas, []);
  assert.equal(r.gravadas, 2);
  assert.deepEqual(cu.escritas.find(e => e.c).corpo, { status: "em progresso" });
  assert.deepEqual(cu.escritas.find(e => e.campo), { id: "a1", campo: "dur1", valor: "3du" });
});

test("status que não existe no cronograma e duração sem campo configurado são recusados sem gravar", async () => {
  const cu = clickupFalso([TAR]);
  cu.get = async () => ({ statuses: [{ status: "em aberto" }] });
  const r1 = await App.aplicarAlteracoes({ CAMPO_DURACAO: "dur1" }, App.validarAlteracoes({ ...ALT_OK, alteracoes: [{ id: "a1", status: "inventado" }] }), "eu@x", { cliente: cu, db: dbFalso() });
  assert.equal(r1.status, 400);
  const r2 = await App.aplicarAlteracoes({}, App.validarAlteracoes({ ...ALT_OK, alteracoes: [{ id: "a1", duracao: "3d" }] }), "eu@x", { cliente: cu, db: dbFalso() });
  assert.equal(r2.status, 400);
  assert.equal(cu.escritas.length, 0);
  const erro = alt => App.validarAlteracoes({ lista: "1", base: { a1: "1" }, alteracoes: alt }).erro;
  assert.ok(erro([{ id: "a1", duracao: "3x" }]));
  assert.ok(erro([{ id: "a1", status: "  " }]));
  assert.equal(erro([{ id: "a1", duracao: "" }]), undefined, "duração vazia limpa o campo");
});

test("cliente do ClickUp: status por PUT e campo de duração só quando liberado", async () => {
  const chamadas = [];
  const fetchFn = async (url, op) => { chamadas.push({ url, op }); return new Response("{}", { status: 200 }); };
  const cu = new ClickUp("tk", { fetchFn, dormir: async () => {}, camposGravaveis: ["dur1"] });
  await cu.put("/task/abc123", { status: "em progresso" });
  await assert.rejects(cu.put("/task/abc123", { status: "" }), /status inválido/);
  await cu.campo("abc123", "dur1", "3du");
  assert.equal(chamadas.length, 2);
  const sem = new ClickUp("tk", { fetchFn, dormir: async () => {} });
  await assert.rejects(sem.campo("abc123", "dur1", "3du"), /não permitido/);
  await assert.rejects(cu.campo("abc123", CAMPOS.lbFim, "1"), /não permitido/);
});
