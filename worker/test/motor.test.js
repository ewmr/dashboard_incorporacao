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

test("durações: 15d corridos (padrão), 15du úteis, contando os dois extremos", () => {
  assert.deepEqual(lerDuracao("15d"), { n: 15, unidade: "corridos" });
  assert.deepEqual(lerDuracao(" 15DU "), { n: 15, unidade: "uteis" });
  assert.deepEqual(lerDuracao("e31d"), { n: 31, unidade: "corridos" });
  assert.equal(lerDuracao("15"), null);
  assert.equal(lerDuracao("e15du"), null);
  // exemplo do briefing: 12/11/25 a 12/12/25 = 31 dias corridos
  assert.deepEqual(duracaoEntre("2025-11-12", "2025-12-12", cal), { n: 31, unidade: "corridos" });
  assert.equal(fimPorDuracao("2025-11-12", lerDuracao("31d"), cal), "2025-12-12");
  assert.equal(fimPorDuracao("2025-12-01", lerDuracao("10du"), cal), "2025-12-12");
  assert.equal(fimPorDuracao("2025-12-22", lerDuracao("5du"), calNatal), "2025-12-29");
});

/* ---------- sintaxe do campo ---------- */

test("lê os exemplos do briefing (com 'e' ainda aceito como corridos)", () => {
  assert.deepEqual(lerPredecessoras("17tpepd0b8p").vinculos.map(formataVinculo), ["17tpepd0b8p"]);
  const r = lerPredecessoras("17tpepd0b8p TI e15d; 86b2x91kq TT; 86b3a07mp II e-5d");
  assert.equal(r.erros.length, 0);
  assert.deepEqual(r.vinculos.map(v => [v.id, v.tipo, v.def.n, v.def.unidade]), [
    ["17tpepd0b8p", "TI", 15, "corridos"], ["86b2x91kq", "TT", 0, "corridos"], ["86b3a07mp", "II", -5, "corridos"]]);
  assert.equal(formataPredecessoras(r.vinculos), "17tpepd0b8p TI 15d; 86b2x91kq TT; 86b3a07mp II -5d");
});

test("defasagem: d = corridos (padrão), du = úteis; normaliza espaços, maiúsculas e sinais", () => {
  const r = lerPredecessoras("  17TPEPD0B8P   ti   -1D ;;  86b2x91kq  15DU ; abc it -3d; x1 II +2du");
  assert.equal(r.erros.length, 0);
  assert.deepEqual(r.vinculos.map(v => v.def.unidade), ["corridos", "uteis", "corridos", "uteis"]);
  assert.deepEqual(r.vinculos.map(formataVinculo), ["17tpepd0b8p TI -1d", "86b2x91kq TI 15du", "abc IT -3d", "x1 II 2du"]);
});

test("rejeita sintaxe inválida sem derrubar o resto", () => {
  const r = lerPredecessoras("abc XX; def TI e; ghi TI 3d 4d; jkl +e-2d; mno e5du; ok1 II");
  assert.deepEqual(r.vinculos.map(v => v.id), ["ok1"]);
  assert.equal(r.erros.length, 5);
  assert.match(r.erros[0].erro, /tipo de vínculo inválido/);
  assert.match(r.erros[4].erro, /ambígua/);
});

test("versão legível", () => {
  const vs = lerPredecessoras("a TI 15d; b TT; c II -5du").vinculos;
  const nomes = { a: "Registro de Incorporação", b: "Aprovação do Stand", c: "Projeto Legal" };
  assert.equal(predecessorasLegiveis(vs, id => nomes[id]),
    "Registro de Incorporação (TI +15d); Aprovação do Stand (TT); Projeto Legal (II −5d úteis)");
});

/* ---------- regra TI com dia implícito ---------- */

test("TI: dia seguinte implícito, em dias corridos por padrão (término na sexta 05/12)", () => {
  const v = txt => lerPredecessoras("p " + txt).vinculos[0];
  assert.equal(dataExigida(v(""), fimSexta, cal), "2025-12-06");          // sábado: dia corrido seguinte
  assert.equal(dataExigida(v("TI 15d"), fimSexta, cal), "2025-12-21");    // 15 corridos a partir de 06/12
  assert.equal(dataExigida(v("TI -1d"), fimSexta, cal), "2025-12-05");    // mesmo dia do término
  assert.equal(dataExigida(v("TI 0du"), fimSexta, cal), "2025-12-08");    // pedindo dia útil: segunda
  assert.equal(dataExigida(v("TI 15du"), fimSexta, cal), "2025-12-29");   // 15 úteis a partir de 08/12
  assert.equal(dataExigida(v("TI 15du"), fimSexta, calNatal), "2025-12-30"); // pulando o Natal
});

test("II, TT e IT restringem início/término a partir da data da predecessora", () => {
  const v = txt => lerPredecessoras("p " + txt).vinculos[0];
  assert.equal(dataExigida(v("II"), fimSexta, cal), "2025-12-01");
  assert.equal(dataExigida(v("II 2d"), fimSexta, cal), "2025-12-03");
  assert.equal(dataExigida(v("TT"), fimSexta, cal), "2025-12-05");
  assert.equal(dataExigida(v("TT 2d"), fimSexta, cal), "2025-12-07");
  assert.equal(dataExigida(v("TT 2du"), fimSexta, cal), "2025-12-09");
  assert.equal(dataExigida(v("IT -1d"), fimSexta, cal), "2025-11-30");
  assert.equal(dataExigida(v("IT -1du"), fimSexta, cal), "2025-11-28");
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
  // s2 tem uma filha (s3), então também é um bloco: as datas dela vêm de s3
  assert.deepEqual(r.tarefas.get("s2"), { ini: "2025-12-01", fim: "2025-12-05" });
  assert.deepEqual(e.calculada, { ini: "2025-12-01", fim: "2025-12-05" });
  assert.equal(e.donoFim, "s3");
  assert.equal(e.acao, "ajustar_mae");
  assert.deepEqual(r.mudancas.map(m => [m.tarefa, m.campo, m.depois]).sort(),
    [["e1", "fim", "2025-12-05"], ["s2", "fim", "2025-12-05"], ["s2", "ini", "2025-12-01"]]);
});

test("bloco não iniciado move em dias corridos, mantendo afastamentos e durações", () => {
  const r = calcular([
    etapa("a", { ini: "2025-12-01", fim: "2025-12-05" }), sub("a1", "a", "2025-12-01", "2025-12-05"),
    etapa("b", { ini: "2025-12-01", fim: "2025-12-09", predecessoras: "a" }),
    sub("b1", "b", "2025-12-01", "2025-12-02"), sub("b2", "b", "2025-12-04", "2025-12-09"),
  ], { calendario: cal });
  const t = r.tarefas;
  assert.deepEqual(t.get("b1"), { ini: "2025-12-06", fim: "2025-12-07" });
  assert.deepEqual(t.get("b2"), { ini: "2025-12-09", fim: "2025-12-14" });
  assert.deepEqual(t.get("b"), { ini: "2025-12-06", fim: "2025-12-14" });
  const b = r.etapas.find(x => x.id === "b");
  assert.equal(b.acao, "mover"); assert.equal(b.delta, 5); assert.equal(b.manda, "a");
});

test("com vínculo e duração em dias úteis, o bloco pula fins de semana e feriados", () => {
  const r = calcular([
    etapa("a", { ini: "2025-12-15", fim: "2025-12-19" }),
    etapa("b", { ini: "2025-12-01", fim: "2025-12-05", predecessoras: "a TI 0du" }),
    sub("b1", "b", "2025-12-01", "2025-12-05", { duracao: lerDuracao("5du") }),
  ], { calendario: calNatal });
  assert.deepEqual(r.tarefas.get("b1"), { ini: "2025-12-22", fim: "2025-12-29" }); // 22, 23, 24, 26 e 29
});

test("antecipação: bloco não iniciado também volta quando a predecessora adianta", () => {
  const r = calcular([
    etapa("a", { ini: "2025-12-01", fim: "2025-12-05" }),
    etapa("b", { ini: "2025-12-15", fim: "2025-12-16", predecessoras: "a" }), sub("b1", "b", "2025-12-15", "2025-12-16"),
  ], { calendario: cal });
  assert.deepEqual(r.tarefas.get("b1"), { ini: "2025-12-06", fim: "2025-12-07" });
  assert.equal(r.etapas.find(x => x.id === "b").delta, -9);
});

test("várias predecessoras: a que exige mais manda; as outras ficam atendidas", () => {
  const r = calcular([
    etapa("a", { ini: "2025-12-01", fim: "2025-12-05" }),
    etapa("c", { ini: "2025-12-01", fim: "2025-12-10" }),
    etapa("b", { ini: "2025-12-01", fim: "2025-12-01", predecessoras: "a; c" }),
  ], { calendario: cal });
  assert.equal(r.etapas.find(x => x.id === "b").manda, "c");
  assert.deepEqual(r.tarefas.get("b"), { ini: "2025-12-11", fim: "2025-12-11" });
});

test("uma predecessora que atrasa sem passar a mandar não move a sucessora", () => {
  const r = calcular([
    etapa("a", { ini: "2025-12-01", fim: "2025-12-08" }),
    etapa("c", { ini: "2025-12-01", fim: "2025-12-10" }),
    etapa("b", { ini: "2025-12-11", fim: "2025-12-11", predecessoras: "a; c" }),
  ], { calendario: cal });
  assert.equal(r.etapas.find(x => x.id === "b").acao, "nenhuma");
});

test("TT restringe o término do bloco", () => {
  const r = calcular([
    etapa("a", { ini: "2025-12-01", fim: "2025-12-12" }),
    etapa("b", { ini: "2025-12-01", fim: "2025-12-03", predecessoras: "a TT" }), sub("b1", "b", "2025-12-01", "2025-12-03"),
  ], { calendario: cal });
  assert.deepEqual(r.tarefas.get("b"), { ini: "2025-12-10", fim: "2025-12-12" });
});

test("iniciada não move: vínculo violado vira sinalização", () => {
  const r = calcular([
    etapa("a", { ini: "2025-12-01", fim: "2025-12-12" }),
    etapa("b", { ini: "2025-12-01", fim: "2025-12-05", predecessoras: "a" }),
    sub("b1", "b", "2025-12-01", "2025-12-05", { statusTipo: "custom" }),
  ], { calendario: cal });
  assert.deepEqual(r.tarefas.get("b1"), { ini: "2025-12-01", fim: "2025-12-05" });
  assert.equal(r.etapas.find(x => x.id === "b").acao, "sinalizar");
  assert.equal(r.sinalizacoes.length, 1);
});

test("concluída nunca move", () => {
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
  assert.deepEqual(r.tarefas.get("b"), { ini: "2025-12-06", fim: "2025-12-06" });
  assert.deepEqual(r.tarefas.get("c"), { ini: "2025-12-07", fim: "2025-12-07" });
});

/* ---------- qualquer tarefa com qualquer tarefa ---------- */

test("Etapa depende de subtarefa de outra Etapa", () => {
  const r = calcular([
    etapa("a"), sub("a1", "a", "2025-12-01", "2025-12-03"), sub("a2", "a", "2025-12-01", "2025-12-12"),
    etapa("b", { ini: "2025-12-01", fim: "2025-12-01", predecessoras: "a1" }),
  ], { calendario: cal });
  assert.deepEqual(r.tarefas.get("b"), { ini: "2025-12-04", fim: "2025-12-04" });
});

test("subtarefa depende de outra Etapa: só ela se move e a mãe acompanha", () => {
  const r = calcular([
    etapa("a", { ini: "2025-12-01", fim: "2025-12-10" }),
    etapa("b", { ini: "2025-12-01", fim: "2025-12-05" }),
    sub("b1", "b", "2025-12-01", "2025-12-02"),
    sub("b2", "b", "2025-12-03", "2025-12-05", { predecessoras: "a" }),
  ], { calendario: cal });
  assert.deepEqual(r.tarefas.get("b1"), { ini: "2025-12-01", fim: "2025-12-02" });
  assert.deepEqual(r.tarefas.get("b2"), { ini: "2025-12-11", fim: "2025-12-13" });
  assert.deepEqual(r.tarefas.get("b"), { ini: "2025-12-01", fim: "2025-12-13" });
  const b = r.etapas.find(x => x.id === "b");
  assert.equal(b.acao, "ajustar_mae"); assert.equal(b.donoFim, "b2");
  assert.equal(r.linhas.find(x => x.id === "b2").manda, "a");
});

test("subtarefa depende de subtarefa da mesma Etapa (sequência interna)", () => {
  const r = calcular([
    etapa("e"),
    sub("s1", "e", "2025-12-01", "2025-12-10"),
    sub("s2", "e", "2025-12-05", "2025-12-07", { predecessoras: "s1" }),
    sub("s3", "e", "2025-12-08", "2025-12-08", { predecessoras: "s2" }),
  ], { calendario: cal });
  assert.deepEqual(r.tarefas.get("s2"), { ini: "2025-12-11", fim: "2025-12-13" });
  assert.deepEqual(r.tarefas.get("s3"), { ini: "2025-12-14", fim: "2025-12-14" });
  assert.deepEqual(r.tarefas.get("e"), { ini: "2025-12-01", fim: "2025-12-14" });
});

test("Etapa depende de subtarefa que depende de outra Etapa (cadeia mista)", () => {
  const r = calcular([
    etapa("a", { ini: "2025-12-01", fim: "2025-12-05" }),
    etapa("b"), sub("b1", "b", "2025-12-01", "2025-12-02", { predecessoras: "a" }),
    etapa("c", { ini: "2025-12-01", fim: "2025-12-01", predecessoras: "b1 TI 1d" }),
  ], { calendario: cal });
  assert.deepEqual(r.tarefas.get("b1"), { ini: "2025-12-06", fim: "2025-12-07" });
  assert.deepEqual(r.tarefas.get("c"), { ini: "2025-12-09", fim: "2025-12-09" });
});

test("subtarefa iniciada dentro de Etapa não iniciada: a Etapa passa a ser iniciada e não move", () => {
  const r = calcular([
    etapa("a", { ini: "2025-12-01", fim: "2025-12-10" }),
    etapa("b", { predecessoras: "a" }), sub("b1", "b", "2025-12-01", "2025-12-02", { statusTipo: "custom" }),
  ], { calendario: cal });
  assert.equal(r.etapas.find(x => x.id === "b").acao, "sinalizar");
  assert.deepEqual(r.tarefas.get("b1"), { ini: "2025-12-01", fim: "2025-12-02" });
});

test("erros: inexistente, outra lista, si mesma, mãe, própria subtarefa, ciclo", () => {
  const r = calcular([
    etapa("a", { ini: "2025-12-01", fim: "2025-12-02", predecessoras: "zzz; x1; a; a1" }),
    sub("a1", "a", "2025-12-01", "2025-12-02", { predecessoras: "a" }),
    { ...etapa("x1", { ini: "2025-12-01", fim: "2025-12-01" }), lista: "OUTRA" },
    etapa("p", { ini: "2025-12-01", fim: "2025-12-02", predecessoras: "q" }),
    sub("q", "r", "2025-12-03", "2025-12-04", { predecessoras: "p" }), etapa("r"),
  ], { calendario: cal });
  const msgs = r.erros.map(e => e.erro).join(" | ");
  for (const re of [/não encontrada/, /outra lista/, /si mesma/, /própria tarefa mãe/, /próprias subtarefas/, /ciclo/]) assert.match(msgs, re);
  assert.equal(r.mudancas.filter(m => ["p", "q"].includes(m.tarefa)).length, 0); // vínculos em ciclo não são aplicados
});

test("dependências nativas viram proposta de vínculo TI, sem duplicar", () => {
  const ts = [etapa("a"), etapa("b", { predecessoras: "a" }), etapa("c")];
  const p = propostasNativas(ts, [{ tarefa: "b", dependeDe: "a" }, { tarefa: "c", dependeDe: "a", lagMs: 3 * 864e5 }]);
  assert.deepEqual(p.map(x => [x.sucessora, x.vinculo, x.jaNoCampo]), [["b", "a", true], ["c", "a TI 3d", false]]);
});
