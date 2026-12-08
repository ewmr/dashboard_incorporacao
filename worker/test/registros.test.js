/* Fila de registros de desvio: plano do ClickUp sem cota de tipos de tarefa personalizados (ITEM_246). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { processarFila } from "../src/registros.js";

function bancoFalso(linhas) {
  const upd = [];
  const st = sql => ({ bind: (...a) => ({
    all: async () => ({ results: /^SELECT rid, reg/.test(sql.trim()) ? linhas : [] }),
    run: async () => { upd.push([sql, a]); return { meta: {} }; },
    first: async () => null,
  }) });
  return { prepare: st, upd };
}
test("sem cota de tipos de tarefa, o registro é criado como tarefa comum", async () => {
  const db = bancoFalso([{ rid: "abc123", reg: "901312786569", item: JSON.stringify({ rid: "abc123", nome: "R", campos: {} }), tentativas: 5, quem: "x" }]);
  const corpos = [];
  const cliente = { chamadas: 0,
    get: async () => ({ fields: [] }),
    post: async (c, corpo) => { corpos.push(corpo); if (corpo.custom_item_id === undefined) throw new Error('ClickUp 400 em /list/901312786569/task: {"err":"Max usage for custom task types reached","ECODE":"ITEM_246"}'); return { id: "t1" }; } };
  const r = await processarFila({ DB: db }, { cliente, fetchFn: async () => ({ ok: false }) });
  assert.equal(r.enviados, 1);
  assert.equal(corpos.length, 2);
  assert.equal(corpos[1].custom_item_id, null);
  assert.ok(db.upd.some(([s, a]) => /status = 'enviado'/.test(s) && a[0] === "t1"));
});
