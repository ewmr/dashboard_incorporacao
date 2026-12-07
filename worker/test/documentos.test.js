/* Documentos: validação das anotações e atas, leitura dos Docs do ClickUp (só o espaço da GPI) e relatórios de IA. */
import { test } from "node:test";
import assert from "node:assert/strict";
import * as Docs from "../src/documentos.js";

test("validarDocumento: criação exige tipo; título vazio vira 'Sem título'; cronograma só com dígitos", () => {
  assert.ok(Docs.validarDocumento({ titulo: "x" }, { novo: true }).erro);
  const v = Docs.validarDocumento({ tipo: "ata", titulo: "  Comitê \n 17/11 ", conteudo: "a\r\nb" }, { novo: true });
  assert.deepEqual(v, { tipo: "ata", titulo: "Comitê 17/11", conteudo: "a\nb", lista: null });
  assert.equal(Docs.validarDocumento({ tipo: "nota", titulo: "" }, { novo: true }).titulo, "Sem título");
  assert.ok(Docs.validarDocumento({ tipo: "nota", lista: "abc" }, { novo: true }).erro);
  assert.ok(Docs.validarDocumento({ tipo: "nota", conteudo: "x".repeat(200001) }, { novo: true }).erro);
});

test("validarDocumento: gravação exige a versão editada e só leva os campos enviados", () => {
  assert.ok(Docs.validarDocumento({ conteudo: "x" }).erro);
  assert.ok(Docs.validarDocumento({ versao: 2 }).erro);
  assert.deepEqual(Docs.validarDocumento({ versao: 3, conteudo: "novo" }), { conteudo: "novo", versao: 3 });
  assert.deepEqual(Docs.validarDocumento({ versao: 1, lista: null }), { lista: null, versao: 1 });
});

test("dataDaSemana lê dd/mm/aaaa do nome da página", () => {
  assert.equal(Docs.dataDaSemana("07/12/2026"), "2026-12-07");
  assert.equal(Docs.dataDaSemana("Semana de 1/2/2027"), "2027-02-01");
  assert.equal(Docs.dataDaSemana("Resumo"), null);
});

test("paginaDoEmpreendimento acha pelo link do cronograma e, na falta, pelo nome", () => {
  const ps = [{ nome: "Arena", conteudo: "" }, { nome: "Outro nome", conteudo: "Cronograma: https://app.clickup.com/9013344143/v/li/123456789" }];
  assert.equal(Docs.paginaDoEmpreendimento(ps, { id: "123456789", nome: "EP | X", curto: "X" }).nome, "Outro nome");
  assert.equal(Docs.paginaDoEmpreendimento(ps, { id: "999999", nome: "EP | Arena", curto: "Arena" }).nome, "Arena");
  assert.equal(Docs.paginaDoEmpreendimento(ps, { id: "12345678", nome: "Y", curto: "Y" }), null);
});

/* cliente falso: pastas do espaço (v2) e Docs/páginas (v3) */
function cliente() {
  const docs = [
    { id: "ia", name: "Relatórios semanais da GPI (IA)", parent: { id: "f1", type: 5 }, date_created: 1, date_updated: 50 },
    { id: "d1", name: "Atas", parent: { id: Docs.ESPACO_DOCS, type: 4 }, date_created: 1, date_updated: 90 },
    { id: "fora", name: "Wiki", parent: { id: "outra", type: 5 }, date_created: 1, date_updated: 99 },
    { id: "lix", name: "Apagado", parent: { id: "f1", type: 5 }, deleted: true },
  ];
  const paginas = { ia: [{ id: "p", name: "Arena", content: "", pages: [
    { id: "s1", name: "23/11/2026", content: "velho" }, { id: "s2", name: "07/12/2026", content: "novo" }, { id: "s3", name: "30/11/2026", content: "meio", deleted: true }] }] };
  return {
    get: async c => (c === `/space/${Docs.ESPACO_DOCS}/folder` ? { folders: [{ id: "f1", name: "Documentos" }] } : assert.fail(c)),
    get3: async c => { const m = c.match(/docs\/([\w-]+)\/pages$/); return m ? paginas[m[1]] : { docs, next_cursor: null }; },
  };
}

test("docsClickUp mostra só os Docs do espaço da GPI, sem apagados, do mais recente ao mais antigo", async () => {
  const { docs } = await Docs.docsClickUp({}, { cliente: cliente() });
  assert.deepEqual(docs.map(d => d.id), ["d1", "ia"]);
  assert.equal(docs.find(d => d.id === "ia").ia, true);
  assert.equal(docs.find(d => d.id === "ia").pasta, "Documentos");
  assert.equal(await Docs.paginasDoc({}, "fora", { cliente: cliente() }), null);
});

test("relatorios devolve as semanas do empreendimento, da mais recente para a mais antiga", async () => {
  const r = await Docs.relatorios({}, { id: "1", nome: "EP | Arena", curto: "Arena" }, { cliente: cliente() });
  assert.deepEqual(r.semanas.map(s => s.data), ["2026-12-07", "2026-11-23"]);
  assert.match(r.semanas[0].url, /\/v\/dc\/ia\/s2$/);
  const sem = await Docs.relatorios({}, { id: "2", nome: "EP | Outro", curto: "Outro" }, { cliente: cliente() });
  assert.equal(sem.pagina, null);
});
