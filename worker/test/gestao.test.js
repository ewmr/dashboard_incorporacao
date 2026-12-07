/* Home e Configurações: validações, junção do cadastro com o Painel e mudanças de término entre retratos. */
import { test } from "node:test";
import assert from "node:assert/strict";
import * as G from "../src/gestao.js";

test("validarLink: só https, nome obrigatório, sigla automática", () => {
  assert.ok(G.validarLink({ nome: "X", url: "http://a.com" }).erro);
  assert.ok(G.validarLink({ nome: "X", url: "javascript:alert(1)" }).erro);
  assert.ok(G.validarLink({ url: "https://a.com" }).erro);
  assert.deepEqual(G.validarLink({ nome: " Power  BI ", url: "https://a.com/x", empresa: "outra" }), { nome: "Power BI", url: "https://a.com/x", descricao: null, sigla: "PB", empresa: null });
  assert.equal(G.validarLink({ nome: "CV", url: "https://a.com", sigla: "cvxx", empresa: "gadens" }).sigla, "CVX");
});

test("validarCadastro: UH inteiro positivo; vazios viram null", () => {
  assert.ok(G.validarCadastro({ uh: "12,5" }).erro);
  assert.deepEqual(G.validarCadastro({ bairro: " Portão ", uh: "120" }), { bairro: "Portão", cidade: null, linha: null, uh: 120 });
});

test("juntarEmpreendimentos: cadastro vale por cima do Painel e cronogramas fora do Painel entram", () => {
  const painel = [{ lista: "1", nome: "Arena", empresa: "makeit", cidade: "Curitiba", bairro: null, linha: "Smart", uh: 100 }];
  const cads = [{ lista: "1", bairro: "Portão", cidade: null, linha: null, uh: 120, atualizado_por: "a@b", atualizado_em: "x" }, { lista: "9", bairro: "Centro" }];
  const r = G.juntarEmpreendimentos(painel, cads, [{ id: "2", curto: "Container", empresa: "makeit" }, { id: "3", curto: "Teste", empresa: "teste" }]);
  const a = r.find(e => e.lista === "1");
  assert.equal(a.bairro, "Portão"); assert.equal(a.uh, 120); assert.equal(a.cidade, "Curitiba");
  assert.deepEqual(a.cadastro.campos, ["bairro", "uh"]); assert.deepEqual(a.cadastro.painel, { bairro: null, uh: 100 });
  assert.equal(r.find(e => e.lista === "2").origem, "estrutura");
  assert.equal(r.some(e => e.lista === "3" || e.lista === "9"), false);
});

test("mudancasDeTermino agrupa por cronograma e dia, só Etapas conhecidas", () => {
  const etapas = new Map([["e1", { nome: "Registro", lista: "L1", listaNome: "Arena", co: "makeit" }], ["e2", { nome: "Projeto", lista: "L1", listaNome: "Arena", co: "makeit" }]]);
  const retratos = [["2026-12-05", { e1: "2026-12-10", e2: "2026-12-20", s9: "2026-12-01" }], ["2026-12-06", { e1: "2026-12-12", e2: "2026-12-20", s9: "2026-12-09" }], ["2026-12-07", { e1: "2026-12-12", e2: "2026-12-18" }]];
  const r = G.mudancasDeTermino(retratos, etapas);
  assert.equal(r.length, 2);
  assert.deepEqual(r[0].itens, [{ tarefa: "e1", nome: "Registro", antes: "2026-12-10", depois: "2026-12-12" }]);
  assert.equal(r[0].em.slice(0, 10), "2026-12-06"); assert.equal(r[0].desde, "2026-12-05");
  assert.equal(r[1].itens[0].tarefa, "e2");
});

test("marcarAdmins: fixos pelo segredo e pelo DEV_EMAIL; admin do app continua editável", () => {
  const us = [{ email: "a@x", admin: 0 }, { email: "b@x", admin: 1 }, { email: "c@x", admin: 0 }, { email: "dev@localhost", admin: 0 }];
  const r = G.marcarAdmins({ ADMINS: "A@x, z@x", DEV_EMAIL: "dev@localhost" }, us);
  assert.deepEqual(r.map(u => [u.email, u.admin, u.fixo]), [["a@x", true, true], ["b@x", true, false], ["c@x", false, false], ["dev@localhost", true, true]]);
});
