import { test } from "node:test";
import assert from "node:assert/strict";
import { autoDoPainel, desviosDoMes, marcosDoRetrato, escolherRetrato, gravar, MARCOS_COD } from "../src/comite.js";

const painel = { empreendimentos: [
  { nome: "Essence", sigla: "ESS", lista_id: "901305651702", incorporadora: "Make It", ex_nome: "Faculdade", cidade: "Curitiba", fase: "OBR", legado: false,
    endereco: "R. Affife Mansur, 688 - Novo Mundo, Curitiba - PR, 81050-180",
    marcos: { eng001: { data: "2026-01-16", ok: 1 }, eng002: { data: "2028-03-16", ok: 0 }, inc002: { data: "2025-10-08", ok: 1 }, orcV4: { data: "2025-01-01", ok: 1 } },
    viabilidades: [
      { versao: "V0", situacao: "Substituída", mes: "2024-07", unidades: 216, custo_m2: 2000, preco_medio: 340366, margem: 0.1994, vgv_bruto: 73760000 },
      { versao: "V4", situacao: "Vigente", mes: "2026-06", unidades: 256, custo_m2: 2274, preco_medio: 390641, margem: 0.2466, vgv_bruto: 100004017 },
      { versao: "V2", situacao: "Simulação", mes: "2026-08", unidades: 300, margem: 0.3 }] },
  { nome: "Guadalupe", sigla: "GUA", lista_id: "1400450000008729", incorporadora: "Gadens", fase: "EP", marcos: {} },
  { nome: "Sem lista", sigla: "XXX", incorporadora: "Make It" },
] };

test("autoDoPainel: ficha, 13 marcos, obra e viabilidades a partir do Painel", () => {
  const [e, semLista, ...resto] = autoDoPainel(painel, "makeit");
  assert.equal(resto.length, 0, "só a empresa pedida");
  assert.equal(semLista.lista, "", "empreendimento sem cronograma entra pela sigla");
  assert.equal(e.sigla, "ESS"); assert.equal(e.codinome, "Faculdade"); assert.equal(e.bairro, "Novo Mundo");
  assert.equal(e.situacao, "Em obra"); assert.equal(e.uh, 256); assert.equal(e.vgv, 100);
  assert.deepEqual(e.marcos.OBR, { data: "2026-01-16", real: true });
  assert.deepEqual(e.marcos.TER, { data: "2028-03-16", real: false });
  assert.equal(e.marcos.ARR, undefined, "marco sem tarefa no cronograma fica de fora");
  assert.deepEqual(e.obra, { inicio: "2026-01", termino: "2028-03-16" });
  assert.deepEqual(e.viabs.map(v => v.fase), ["V0", "V4"], "simulações ficam de fora; ordem V0→V4");
  assert.equal(e.viabs[1].margem, 24.66); assert.equal(e.viabs[1].vigente, true);
  assert.equal(autoDoPainel(painel, "gadens")[0].situacao, "Desenvolvimento (pré-lançamento)");
});

test("autoDoPainel: cadastro do aplicativo vale por cima do Painel", () => {
  const [e] = autoDoPainel(painel, "makeit", [{ lista: "901305651702", bairro: "Pinheirinho", uh: 250 }]);
  assert.equal(e.bairro, "Pinheirinho"); assert.equal(e.uh, 250);
});

test("os 13 marcos do comitê têm código de tarefa", () => assert.equal(Object.keys(MARCOS_COD).length, 13));

test("desviosDoMes filtra pelo mês da reunião e calcula os dias", () => {
  const reg = { registros: [{ semana: "2026-11-24", pre: "2027-01-08", pos: "2027-01-22", causa: "Órgão público", setor: "Externo", emp: "Horizon" }, { semana: "2026-12-01", pre: "2027-01-01", pos: "2027-01-02" }] };
  const d = desviosDoMes(reg, "2026-11");
  assert.equal(d.length, 1); assert.equal(d[0].dias, 14); assert.equal(d[0].emp, "Horizon");
});

test("retrato diário: escolhe o mais recente até a data e converte para os 13 marcos", () => {
  assert.equal(escolherRetrato(["2026-11-12", "2026-11-10", "2026-11-20"], "2026-11-15"), "2026-11-12");
  assert.equal(escolherRetrato(["2026-11-12"], "2026-10-01"), "2026-11-12");
  assert.equal(escolherRetrato([], "2026-10-01"), null);
  const m = marcosDoRetrato({ M: { leg009: { ESS: ["2025-06-16", 1] }, inc002: { ESS: ["2025-10-08", 1], AN1: ["2027-09-01", 0] }, arq003: { ESS: ["2024-01-01", 1] } } });
  assert.deepEqual(m, { ESS: { ALV: "2025-06-16", LAN: "2025-10-08" }, AN1: { LAN: "2027-09-01" } });
});

/* D1 falso: só o necessário para gravar() */
function dbFalso() {
  const linhas = new Map();
  return {
    linhas,
    prepare(sql) {
      return { bind(...a) { return { async run() {
        if (sql.startsWith("INSERT")) { const k = a[0] + "|" + a[1]; if (linhas.has(k)) return { meta: { changes: 0 } }; linhas.set(k, { dados: a[2], versao: 1, por: a[3] }); return { meta: { changes: 1 } }; }
        if (sql.startsWith("UPDATE")) { const [dados, por, , emp, mes, v] = a; const l = linhas.get(emp + "|" + mes); if (!l || l.versao !== v) return { meta: { changes: 0 } }; Object.assign(l, { dados, por, versao: v + 1 }); return { meta: { changes: 1 } }; }
        return { meta: {} };
      }, async first() { const l = linhas.get(a[0] + "|" + a[1]); return l ? { atualizado_por: l.por, atualizado_em: "x" } : null; } }; } };
    },
  };
}
test("gravar: cria, atualiza com a versão lida e recusa versão velha", async () => {
  const db = dbFalso();
  assert.equal((await gravar(db, "makeit", "2026-12", { a: 1 }, 0, "isa@x")).versao, 1);
  assert.equal((await gravar(db, "makeit", "2026-12", { a: 1 }, 0, "edu@x")).status, 409, "duas pessoas começando o mesmo mês");
  assert.equal((await gravar(db, "makeit", "2026-12", { a: 2 }, 1, "isa@x")).versao, 2);
  const velho = await gravar(db, "makeit", "2026-12", { a: 3 }, 1, "edu@x");
  assert.equal(velho.status, 409); assert.match(velho.erro, /isa@x/);
  assert.equal(JSON.parse(db.linhas.get("makeit|2026-12").dados).a, 2);
  assert.equal((await gravar(db, "makeit", "2026-12", { s: "x".repeat(1_000_000) }, 2, "isa@x")).status, 413);
});
