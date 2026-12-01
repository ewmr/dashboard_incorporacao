/* Integração com um D1 local (miniflare, via wrangler). Antes: npm run db:local
   Roda a rotina inteira com o ClickUp simulado e confere o que fica guardado. */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { getPlatformProxy } from "wrangler";
import { Store } from "../src/store.js";
import { rodarRotina } from "../src/rotina.js";
import { CAMPOS } from "../src/config.js";

const proxy = await getPlatformProxy({ persist: { path: ".wrangler/state/v3" } });
after(() => proxy.dispose());
const store = new Store(proxy.env.DB);
for (const t of ["auditoria", "feriados_log", "feriados", "previas", "fotos", "execucoes"]) await proxy.env.DB.prepare(`DELETE FROM ${t}`).run();

const SP = dia => String(Date.parse(dia + "T03:00:00Z"));
let datas = { a1: "2025-12-05" };
const cliente = {
  chamadas: 0,
  async tarefasDaLista() {
    this.chamadas++;
    return [
      { id: "a", name: "A", list: { id: "901321778134" }, custom_item_id: 1004, status: { type: "open" }, start_date: SP("2025-12-01"), due_date: SP("2025-12-05"), custom_fields: [] },
      { id: "a1", name: "A1", list: { id: "901321778134" }, parent: "a", status: { type: "open" }, start_date: SP("2025-12-01"), due_date: SP(datas.a1), custom_fields: [] },
      { id: "b", name: "B", list: { id: "901321778134" }, custom_item_id: 1004, status: { type: "open" }, start_date: SP("2025-12-01"), due_date: SP("2025-12-01"),
        custom_fields: [{ id: CAMPOS.predecessoras, value: "a" }] },
    ];
  },
};

test("rotina grava execução, fotografia e prévia; a segunda execução detecta mudança externa", async () => {
  const r1 = await rodarRotina({}, store, { origem: "manual", quem: "eduardo@exemplo.com", cliente });
  assert.equal(r1.status, "ok");
  const pv1 = await store.ultimaPrevia("901321778134");
  assert.equal(pv1.resumo.deslocamentos, 1);
  assert.deepEqual(pv1.resultado.calculadas.b, { ini: "2025-12-06", fim: "2025-12-06" });

  datas.a1 = "2025-12-09"; // alguém mudou a data no ClickUp
  const r2 = await rodarRotina({}, store, { cliente });
  assert.equal(r2.status, "ok");
  const pv2 = await store.ultimaPrevia("901321778134");
  assert.equal(pv2.resumo.mudancasExternas, 1);
  assert.deepEqual(pv2.externas[0], { tarefa: "a1", nome: "A1", tipo: "data", campo: "fim", antes: "2025-12-05", depois: "2025-12-09" });
  assert.equal((await store.execucoes()).length, 2);
});

test("feriados com log", async () => {
  const f = await store.criarFeriado({ ini: "2026-12-25", nome: "Natal", abrangencia: "ambas" }, "eduardo@exemplo.com");
  await store.alterarFeriado(f.id, { ini: "2026-12-25", nome: "Natal (nacional)", abrangencia: "ambas" }, "eduardo@exemplo.com");
  assert.equal((await store.feriados())[0].nome, "Natal (nacional)");
  assert.equal(await store.excluirFeriado(f.id, "eduardo@exemplo.com"), true);
  assert.deepEqual((await store.logFeriados()).map(l => l.acao), ["excluir", "alterar", "criar"]);
});

import { enfileirar, processarFila, estados, reenviar } from "../src/registros.js";
test("fila de registros: envia uma vez, respeita o log do GitHub, erro e reenvio", async () => {
  await proxy.env.DB.prepare("DELETE FROM registros_envio").run();
  const it = (rid, extra = {}) => ({ v: 1, rid, co: "makeit", reg: "901312786569", nome: "Projeto Legal", descricao: `x\n\n[rd:${rid}]`, campos: { f1: "2026-12-01" }, ...extra });
  const r = await enfileirar(proxy.env.DB, [it("rnovo001"), it("rgit0001"), it("rfalha01"), { rid: "rruim001", reg: "1" }], "eduardo@x.com");
  assert.deepEqual(r.map(x => x.status), ["na_fila", "na_fila", "na_fila", "recusado"]);
  await enfileirar(proxy.env.DB, [it("rnovo001")], "eduardo@x.com"); // repetido: ignorado
  const criados = [];
  const cliente = { chamadas: 0,
    async get() { return { fields: [{ id: "f1", type: "date" }] }; },
    async post(caminho, corpo) { if (corpo.markdown_description.includes("rfalha01")) throw new Error("ClickUp 500"); criados.push(corpo.name); return { id: "t" + criados.length }; } };
  const fetchFn = async () => new Response(JSON.stringify({ rgit0001: "tGIT" }));
  const res = await processarFila({ DB: proxy.env.DB }, { cliente, fetchFn });
  assert.deepEqual(res, { enviados: 2, erros: 1, chamadas: 0 });
  assert.deepEqual(criados, ["Projeto Legal"]); // o que já foi pelo GitHub não é criado de novo
  const es = Object.fromEntries((await estados(proxy.env.DB, ["rnovo001", "rgit0001", "rfalha01"])).map(e => [e.rid, e]));
  assert.equal(es.rnovo001.status, "enviado"); assert.equal(es.rgit0001.task_id, "tGIT"); assert.equal(es.rfalha01.status, "erro");
  assert.equal((await processarFila({ DB: proxy.env.DB }, { cliente, fetchFn })).enviados, 0); // nada duplicado
  assert.equal(await reenviar(proxy.env.DB, "rfalha01"), true);
  assert.equal((await estados(proxy.env.DB, ["rfalha01"]))[0].status, "na_fila");
});

test("fila de registros: sem token vira erro (não trava em 'enviando'); envio interrompido é retomado", async () => {
  await proxy.env.DB.prepare("DELETE FROM registros_envio").run();
  await enfileirar(proxy.env.DB, [{ rid: "rsemtok1", co: "makeit", reg: "901312786569", campos: { a: 1 } }], "x");
  const r = await processarFila({ DB: proxy.env.DB });
  assert.equal(r.erros, 1);
  assert.match((await estados(proxy.env.DB, ["rsemtok1"]))[0].erro, /CLICKUP_TOKEN/);
  await proxy.env.DB.prepare("UPDATE registros_envio SET status = 'enviando', atualizado_em = '2020-01-01T00:00:00Z' WHERE rid = 'rsemtok1'").run();
  const cliente = { chamadas: 0, async get() { return { fields: [] }; }, async post() { return { id: "tok" }; } };
  assert.equal((await processarFila({ DB: proxy.env.DB }, { cliente, fetchFn: async () => new Response("{}") })).enviados, 1);
});
