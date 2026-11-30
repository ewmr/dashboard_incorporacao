import { test } from "node:test";
import assert from "node:assert/strict";
import {
  Calendario, somaDias, diaDeMs, msDeDia, lerPredecessoras, formataVinculo, formataPredecessoras,
  predecessorasLegiveis, dataExigida, calcular, lerDuracao, fimPorDuracao, duracaoEntre, propostasNativas,
} from "../src/motor.js";

const NATAL = [{ ini: "2025-12-25", nome: "Natal", abrangencia: "ambas" }];
const cal = new Calendario();
const calNatal = new Calendario(NATAL);
const fimSexta = { ini: "2025-12-01", fim: "2025-12-05" }; // sexta-feira 05/12/2025

/* ---------- fuso e conversões ---------- */

test("diaDeMs usa o dia de São Paulo, não o de UTC", () => {
  assert.equal(diaDeMs(Date.UTC(2025, 11, 5, 2, 59)), "2025-12-04"); // 23:59 de 04/12 em SP
  assert.equal(diaDeMs(Date.UTC(2025, 11, 5, 3, 0)), "2025-12-05");  // 00:00 de 05/12 em SP
  assert.equal(diaDeMs(null), null);
  assert.equal(diaDeMs("0"), null);
  assert.equal(diaDeMs(String(Date.UTC(2025, 11, 5, 15))), "2025-12-05");
});

test("msDeDia preserva o horário local original (tarefas sem horário não mudam de dia sozinhas)", () => {
  const orig = Date.UTC(2025, 11, 5, 7, 0); // 04:00 em SP, o horário-base de datas "sem horário"
  const novo = msDeDia("2025-12-21", orig);
  assert.equal(diaDeMs(novo), "2025-12-21");
  assert.equal(novo - orig, 16 * 864e5); // exatamente 16 dias depois, mesmo horário
  const meiaNoite = Date.UTC(2025, 11, 5, 3, 0); // 00:00 em SP
  assert.equal(diaDeMs(msDeDia("2026-01-02", meiaNoite)), "2026-01-02");
  const quaseVirada = Date.UTC(2025, 11, 6, 2, 59); // 23:59 de 05/12 em SP
  assert.equal(diaDeMs(msDeDia("2025-12-10", quaseVirada)), "2025-12-10");
  assert.equal(diaDeMs(msDeDia("2025-12-10")), "2025-12-10"); // sem original: 12:00 local
});

test("ida e volta dia -> ms -> dia em todo o ano", () => {
  const orig = Date.UTC(2025, 0, 1, 3, 0);
  for (let d = "2025-01-01"; d <= "2026-12-31"; d = somaDias(d, 1)) assert.equal(diaDeMs(msDeDia(d, orig)), d);
});

/* ---------- calendário ---------- */

test("calendário: fins de semana e feriados", () => {
  assert.equal(cal.ehUtil("2025-12-06"), false); // sábado
  assert.equal(cal.ehUtil("2025-12-08"), true);
  assert.equal(calNatal.ehUtil("2025-12-25"), false);
  assert.equal(calNatal.motivo("2025-12-25"), "Natal");
  assert.equal(cal.proximoUtil("2025-12-06"), "2025-12-08");
  assert.equal(cal.somaUteis("2025-12-05", 1), "2025-12-08");
  assert.equal(cal.somaUteis("2025-12-08", -1), "2025-12-05");
  assert.equal(cal.contaUteis("2025-12-01", "2025-12-12"), 10);
  assert.equal(cal.distanciaUteis("2025-12-05", "2025-12-08"), 1);
});

test("calendário: abrangência por empresa e intervalos (férias coletivas)", () => {
  const f = [{ ini: "2025-12-22", fim: "2025-12-26", nome: "Férias coletivas", abrangencia: "makeit" }];
  assert.equal(new Calendario(f, "makeit").ehUtil("2025-12-23"), false);
  assert.equal(new Calendario(f, "gadens").ehUtil("2025-12-23"), true);
});

/* ---------- durações ---------- */

test("durações: 15d úteis e e15d corridos, contando os dois extremos", () => {
  assert.deepEqual(lerDuracao("15d"), { n: 15, unidade: "uteis" });
  assert.deepEqual(lerDuracao(" E31D "), { n: 31, unidade: "corridos" });
  assert.equal(lerDuracao("15"), null);
  // exemplo do briefing: 12/11/25 a 12/12/25 = 31d decorridos
  assert.deepEqual(duracaoEntre("2025-11-12", "2025-12-12", cal, "corridos"), { n: 31, unidade: "corridos" });
  assert.equal(fimPorDuracao("2025-11-12", { n: 31, unidade: "corridos" }, cal), "2025-12-12");
  assert.equal(fimPorDuracao("2025-12-01", { n: 10, unidade: "uteis" }, cal), "2025-12-12");
  assert.equal(fimPorDuracao("2025-12-22", { n: 5, unidade: "uteis" }, calNatal), "2025-12-29");
});

/* ---------- sintaxe do campo ---------- */

test("lê os exemplos do briefing", () => {
  assert.deepEqual(lerPredecessoras("17tpepd0b8p").vinculos.map(formataVinculo), ["17tpepd0b8p"]);
  const r = lerPredecessoras("17tpepd0b8p TI e15d; 86b2x91kq TT; 86b3a07mp II e-5d");
  assert.equal(r.erros.length, 0);
  assert.deepEqual(r.vinculos.map(v => [v.id, v.tipo, v.def.n, v.def.unidade]), [
    ["17tpepd0b8p", "TI", 15, "corridos"], ["86b2x91kq", "TT", 0, "uteis"], ["86b3a07mp", "II", -5, "corridos"]]);
  assert.equal(formataPredecessoras(r.vinculos), "17tpepd0b8p TI e15d; 86b2x91kq TT; 86b3a07mp II e-5d");
});

test("normaliza espaços, maiúsculas e sinais", () => {
  const r = lerPredecessoras("  17TPEPD0B8P   ti   -E1D ;;  86b2x91kq  15D ; abc it -3d");
  assert.equal(r.erros.length, 0);
  assert.deepEqual(r.vinculos.map(formataVinculo), ["17tpepd0b8p TI e-1d", "86b2x91kq TI 15d", "abc IT -3d"]);
});

test("rejeita sintaxe inválida sem derrubar o resto", () => {
  const r = lerPredecessoras("abc XX; def TI e; ghi TI 3d 4d; jkl +e-2d; ok1 II");
  assert.deepEqual(r.vinculos.map(v => v.id), ["ok1"]);
  assert.equal(r.erros.length, 4);
  assert.match(r.erros[0].erro, /tipo de vínculo inválido/);
});

test("versão legível", () => {
  const vs = lerPredecessoras("a TI e15d; b TT; c II -5d").vinculos;
  const nomes = { a: "Registro de Incorporação", b: "Aprovação do Stand", c: "Projeto Legal" };
  assert.equal(predecessorasLegiveis(vs, id => nomes[id]),
    "Registro de Incorporação (TI +15d corridos); Aprovação do Stand (TT); Projeto Legal (II −5d)");
});

/* ---------- regra TI com dia implícito ---------- */

test("TI: dia implícito e defasagens (exemplos do briefing, término na sexta 05/12)", () => {
  const v = txt => lerPredecessoras("p " + txt).vinculos[0];
  assert.equal(dataExigida(v(""), fimSexta, cal), "2025-12-08");        // próximo dia útil
  assert.equal(dataExigida(v("TI e15d"), fimSexta, cal), "2025-12-21");  // corridos
  assert.equal(dataExigida(v("TI -e1d"), fimSexta, cal), "2025-12-05");  // mesmo dia do término
  assert.equal(dataExigida(v("TI 15d"), fimSexta, cal), "2025-12-29");   // 15 úteis a partir de 08/12
  assert.equal(dataExigida(v("TI 15d"), fimSexta, calNatal), "2025-12-30"); // pulando o Natal
});

test("II, TT e IT restringem início/término a partir da data da predecessora", () => {
  const v = txt => lerPredecessoras("p " + txt).vinculos[0];
  assert.equal(dataExigida(v("II"), fimSexta, cal), "2025-12-01");
  assert.equal(dataExigida(v("II 2d"), fimSexta, cal), "2025-12-03");
  assert.equal(dataExigida(v("TT"), fimSexta, cal), "2025-12-05");
  assert.equal(dataExigida(v("TT e2d"), fimSexta, cal), "2025-12-07");
  assert.equal(dataExigida(v("IT -1d"), fimSexta, cal), "2025-11-28");
});

/* ---------- cálculo ---------- */

const etapa = (id, extra = {}) => ({ id, nome: id.toUpperCase(), lista: "L", pai: null, etapa: true, statusTipo: "open", ...extra });
const sub = (id, pai, ini, fim, extra = {}) => ({ id, nome: id, lista: "L", pai, etapa: false, statusTipo: "open", ini, fim, ...extra });

test("Etapa deriva as datas das subtarefas e aponta a subtarefa dona do término", () => {
  const r = calcular([
    etapa("e1", { ini: "2025-12-01", fim: "2025-12-03" }),
    sub("s1", "e1", "2025-12-02", "2025-12-04"), sub("s2", "e1", "2025-12-03", "2025-12-10"),
    sub("s3", "s2", "2025-12-01", "2025-12-05"), // segundo nível
  ], { calendario: cal });
  const e = r.etapas[0];
  assert.deepEqual(e.calculada, { ini: "2025-12-01", fim: "2025-12-10" });
  assert.equal(e.donoFim, "s2");
  assert.equal(e.acao, "ajustar_etapa");
  assert.deepEqual(r.mudancas.map(m => [m.tarefa, m.campo, m.depois]), [["e1", "fim", "2025-12-10"]]);
});

test("Etapa não iniciada move como bloco, mantendo afastamentos e durações em dias úteis", () => {
  const r = calcular([
    etapa("a", { ini: "2025-12-01", fim: "2025-12-05" }), sub("a1", "a", "2025-12-01", "2025-12-05"),
    etapa("b", { ini: "2025-12-01", fim: "2025-12-09", predecessoras: "a" }),
    sub("b1", "b", "2025-12-01", "2025-12-02"), sub("b2", "b", "2025-12-04", "2025-12-09"),
  ], { calendario: cal });
  const t = r.tarefas;
  assert.deepEqual(t.get("b1"), { ini: "2025-12-08", fim: "2025-12-09" });
  assert.deepEqual(t.get("b2"), { ini: "2025-12-11", fim: "2025-12-16" }); // 3 úteis depois, 4 úteis de duração
  assert.deepEqual(t.get("b"), { ini: "2025-12-08", fim: "2025-12-16" });
  const b = r.etapas.find(x => x.id === "b");
  assert.equal(b.acao, "mover"); assert.equal(b.delta, 7); assert.equal(b.manda, "a");
});

test("bloco pula feriados ao se deslocar", () => {
  const r = calcular([
    etapa("a", { ini: "2025-12-15", fim: "2025-12-19" }),
    etapa("b", { ini: "2025-12-01", fim: "2025-12-05", predecessoras: "a" }), sub("b1", "b", "2025-12-01", "2025-12-05"),
  ], { calendario: calNatal });
  assert.deepEqual(r.tarefas.get("b1"), { ini: "2025-12-22", fim: "2025-12-29" }); // 5 úteis: 22, 23, 24, 26 e 29 (pula o Natal)
});

test("antecipação: Etapa não iniciada também volta quando a predecessora adianta", () => {
  const r = calcular([
    etapa("a", { ini: "2025-12-01", fim: "2025-12-05" }),
    etapa("b", { ini: "2025-12-15", fim: "2025-12-16", predecessoras: "a" }), sub("b1", "b", "2025-12-15", "2025-12-16"),
  ], { calendario: cal });
  assert.deepEqual(r.tarefas.get("b1"), { ini: "2025-12-08", fim: "2025-12-09" });
  assert.equal(r.etapas.find(x => x.id === "b").delta, -7);
});

test("várias predecessoras: a que exige mais manda; as outras ficam atendidas", () => {
  const r = calcular([
    etapa("a", { ini: "2025-12-01", fim: "2025-12-05" }),
    etapa("c", { ini: "2025-12-01", fim: "2025-12-10" }),
    etapa("b", { ini: "2025-12-01", fim: "2025-12-01", predecessoras: "a; c" }),
  ], { calendario: cal });
  const b = r.etapas.find(x => x.id === "b");
  assert.equal(b.manda, "c");
  assert.deepEqual(r.tarefas.get("b"), { ini: "2025-12-11", fim: "2025-12-11" });
});

test("uma predecessora que atrasa sem passar a mandar não move a sucessora", () => {
  const base = [
    etapa("c", { ini: "2025-12-01", fim: "2025-12-10" }),
    etapa("b", { ini: "2025-12-11", fim: "2025-12-11", predecessoras: "a; c" }),
  ];
  const r = calcular([etapa("a", { ini: "2025-12-01", fim: "2025-12-08" }), ...base], { calendario: cal });
  assert.equal(r.etapas.find(x => x.id === "b").acao, "nenhuma");
});

test("TT restringe o término do bloco", () => {
  const r = calcular([
    etapa("a", { ini: "2025-12-01", fim: "2025-12-12" }),
    etapa("b", { ini: "2025-12-01", fim: "2025-12-03", predecessoras: "a TT" }), sub("b1", "b", "2025-12-01", "2025-12-03"),
  ], { calendario: cal });
  assert.deepEqual(r.tarefas.get("b"), { ini: "2025-12-10", fim: "2025-12-12" });
});

test("Etapa iniciada não move: vínculo violado vira sinalização", () => {
  const r = calcular([
    etapa("a", { ini: "2025-12-01", fim: "2025-12-12" }),
    etapa("b", { ini: "2025-12-01", fim: "2025-12-05", predecessoras: "a" }),
    sub("b1", "b", "2025-12-01", "2025-12-05", { statusTipo: "custom" }),
  ], { calendario: cal });
  assert.deepEqual(r.tarefas.get("b1"), { ini: "2025-12-01", fim: "2025-12-05" });
  assert.equal(r.etapas.find(x => x.id === "b").acao, "sinalizar");
  assert.equal(r.sinalizacoes.length, 1);
});

test("Concluída nunca move", () => {
  const r = calcular([
    etapa("a", { ini: "2025-12-01", fim: "2025-12-12" }),
    etapa("b", { ini: "2025-12-01", fim: "2025-12-05", predecessoras: "a", statusTipo: "done" }),
  ], { calendario: cal });
  assert.deepEqual(r.tarefas.get("b"), { ini: "2025-12-01", fim: "2025-12-05" });
  assert.equal(r.mudancas.length, 0);
});

test("cascata em ordem topológica", () => {
  const r = calcular([
    etapa("c", { ini: "2025-12-01", fim: "2025-12-01", predecessoras: "b" }),
    etapa("b", { ini: "2025-12-01", fim: "2025-12-01", predecessoras: "a" }),
    etapa("a", { ini: "2025-12-01", fim: "2025-12-05" }),
  ], { calendario: cal });
  assert.deepEqual(r.tarefas.get("b"), { ini: "2025-12-08", fim: "2025-12-08" });
  assert.deepEqual(r.tarefas.get("c"), { ini: "2025-12-09", fim: "2025-12-09" });
});

test("predecessora pode ser uma subtarefa de outra Etapa", () => {
  const r = calcular([
    etapa("a"), sub("a1", "a", "2025-12-01", "2025-12-03"), sub("a2", "a", "2025-12-01", "2025-12-12"),
    etapa("b", { ini: "2025-12-01", fim: "2025-12-01", predecessoras: "a1" }),
  ], { calendario: cal });
  assert.deepEqual(r.tarefas.get("b"), { ini: "2025-12-04", fim: "2025-12-04" });
});

test("erros: inexistente, outra lista, autovínculo, fora de Etapa, ciclo", () => {
  const r = calcular([
    etapa("a", { ini: "2025-12-01", fim: "2025-12-02", predecessoras: "zzz; x1; a; b" }),
    etapa("b", { ini: "2025-12-03", fim: "2025-12-04", predecessoras: "a" }),
    sub("a1", "a", "2025-12-01", "2025-12-02", { predecessoras: "b" }),
    { ...etapa("x1", { ini: "2025-12-01", fim: "2025-12-01" }), lista: "OUTRA" },
  ], { calendario: cal });
  const msgs = r.erros.map(e => e.erro).join(" | ");
  assert.match(msgs, /não encontrada/);
  assert.match(msgs, /outra lista/);
  assert.match(msgs, /si mesma/);
  assert.match(msgs, /só valem em Etapas/);
  assert.match(msgs, /ciclo/);
  assert.equal(r.mudancas.filter(m => m.tarefa === "b").length, 0); // vínculo em ciclo não é aplicado
});

test("dependências nativas viram proposta de vínculo TI, sem duplicar", () => {
  const ts = [etapa("a"), etapa("b", { predecessoras: "a" }), etapa("c")];
  const p = propostasNativas(ts, [{ tarefa: "b", dependeDe: "a" }, { tarefa: "c", dependeDe: "a", lagMs: 3 * 864e5 }]);
  assert.deepEqual(p.map(x => [x.sucessora, x.vinculo, x.jaNoCampo]), [["b", "a", true], ["c", "a TI e3d", false]]);
});
