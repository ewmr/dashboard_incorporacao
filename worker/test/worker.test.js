import { test } from "node:test";
import assert from "node:assert/strict";
import { validarAccess, _limparCache } from "../src/access.js";
import { ClickUp, normalizar, dependenciasNativas } from "../src/clickup.js";
import { previaDaLista, mudancasExternas } from "../src/rotina.js";
import { listasPermitidas, CAMPOS } from "../src/config.js";
import { validarFeriado } from "../src/index.js";
import worker from "../src/index.js";
import { lerDuracao } from "../src/motor.js";

/* ---------- Cloudflare Access ---------- */

const EQUIPE = "https://gadens.cloudflareaccess.com", AUD = "aud-gpi";
const b64u = b => Buffer.from(b).toString("base64url");
async function chaveETokens() {
  const par = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
  const jwk = { ...(await crypto.subtle.exportKey("jwk", par.publicKey)), kid: "k1", alg: "RS256" };
  const assina = async (carga, kid = "k1") => {
    const cab = b64u(JSON.stringify({ alg: "RS256", kid })), corpo = b64u(JSON.stringify(carga));
    const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", par.privateKey, new TextEncoder().encode(cab + "." + corpo));
    return `${cab}.${corpo}.${b64u(new Uint8Array(sig))}`;
  };
  const fetchFn = async url => { assert.equal(url, `${EQUIPE}/cdn-cgi/access/certs`); return new Response(JSON.stringify({ keys: [jwk] })); };
  return { assina, fetchFn };
}
const req = tok => new Request("https://gpi.exemplo.workers.dev/api/eu", { headers: tok ? { "Cf-Access-Jwt-Assertion": tok } : {} });
const env = { ACCESS_TEAM_DOMAIN: EQUIPE, ACCESS_AUD: AUD };
const agora = Date.UTC(2026, 10, 30, 15);
const cargaOk = { aud: [AUD], iss: EQUIPE, email: "Eduardo@Exemplo.com", exp: agora / 1000 + 600, iat: agora / 1000 };

test("Access: sem configuração, nenhuma leitura (401)", async () => {
  assert.match((await validarAccess(req("x"), {})).erro, /não configurado/);
});

test("Access: token válido devolve o e-mail; inválidos são recusados", async () => {
  _limparCache();
  const { assina, fetchFn } = await chaveETokens();
  const op = { fetchFn, agora };
  assert.deepEqual(await validarAccess(req(await assina(cargaOk)), env, op), { email: "eduardo@exemplo.com" });
  assert.match((await validarAccess(req(null), env, op)).erro, /sem credencial/);
  assert.match((await validarAccess(req(await assina({ ...cargaOk, aud: ["outra"] })), env, op)).erro, /outra aplicação/);
  assert.match((await validarAccess(req(await assina({ ...cargaOk, exp: agora / 1000 - 3600 })), env, op)).erro, /expirada/);
  assert.match((await validarAccess(req(await assina({ ...cargaOk, iss: "https://x.cloudflareaccess.com" })), env, op)).erro, /emissor/);
  assert.match((await validarAccess(req(await assina(cargaOk, "k2")), env, op)).erro, /chave desconhecida/);
  const t = await assina(cargaOk), adulterado = t.split(".").map((p, i) => i === 1 ? b64u(JSON.stringify({ ...cargaOk, email: "intruso@x.com" })) : p).join(".");
  assert.match((await validarAccess(req(adulterado), env, op)).erro, /assinatura/);
});

test("Worker: API responde 401 sem Access e serve a interface pelos assets", async () => {
  let assets = 0;
  const envW = { ASSETS: { fetch: () => { assets++; return new Response("ok"); } } };
  const r = await worker.fetch(new Request("https://gpi.x/api/listas"), envW, {});
  assert.equal(r.status, 401);
  await worker.fetch(new Request("https://gpi.x/"), envW, {});
  assert.equal(assets, 1);
});

/* ---------- cliente do ClickUp ---------- */

test("ClickUp: pagina a lista, respeita o ritmo e repete após HTTP 429", async () => {
  const urls = [], dormidas = [];
  let t = 0, falhou = false;
  const fetchFn = async url => {
    urls.push(url);
    if (!falhou && url.includes("page=1")) { falhou = true; return new Response("limite", { status: 429, headers: { "X-RateLimit-Reset": String(Math.floor((t + 5000) / 1000)) } }); }
    const page = +new URL(url).searchParams.get("page");
    return new Response(JSON.stringify({ tasks: [{ id: "t" + page }], last_page: page === 2 }));
  };
  const cu = new ClickUp("pk_teste", { fetchFn, porMinuto: 2, agora: () => t, dormir: async ms => { dormidas.push(ms); t += ms; } });
  const ts = await cu.tarefasDaLista("901321778134");
  assert.deepEqual(ts.map(x => x.id), ["t0", "t1", "t2"]);
  assert.equal(cu.chamadas, 4);
  assert.ok(urls.every(u => u.includes("subtasks=true") && u.includes("include_closed=true")));
  assert.ok(dormidas.length >= 2); // esperou pelo 429 e pelo limite de 2 por minuto
});

test("ClickUp: erro não recuperável vira exceção com a rota", async () => {
  const cu = new ClickUp("pk", { fetchFn: async () => new Response("nope", { status: 401 }), dormir: async () => {} });
  await assert.rejects(cu.get("/list/1/task"), /ClickUp 401 em \/list\/1\/task/);
});

/* ---------- normalização e rotina ---------- */

const SP = (dia, h = 0) => String(Date.parse(dia + "T00:00:00Z") + (h + 3) * 3600e3); // h horas em São Paulo
const crua = (id, extra = {}) => ({
  id, name: id.toUpperCase(), list: { id: "901321778134" }, parent: null, custom_item_id: 0,
  status: { status: "em aberto", type: "open" }, start_date: null, due_date: null, custom_fields: [], dependencies: [], ...extra,
});

test("normalização: Etapa pelo tipo 1004, datas no dia de São Paulo, campos do briefing", () => {
  const [e, s] = normalizar([
    crua("e1", { custom_item_id: 1004, start_date: SP("2025-12-01"), due_date: SP("2025-12-05", 23.9),
      custom_fields: [{ id: CAMPOS.predecessoras, value: " abc TI 3d " }, { id: CAMPOS.lbFim, value: SP("2025-12-04") }, { id: "dur", value: "5du" }] }),
    crua("s1", { parent: "e1", status: { status: "em progresso", type: "custom" } }),
  ], { lerDuracao, campoDuracao: "dur" });
  assert.equal(e.etapa, true); assert.equal(s.etapa, false);
  assert.equal(e.ini, "2025-12-01"); assert.equal(e.fim, "2025-12-05");
  assert.equal(e.predecessoras, "abc TI 3d");
  assert.equal(e.lbFim, "2025-12-04");
  assert.deepEqual(e.duracao, { n: 5, unidade: "uteis" });
  assert.equal(s.pai, "e1"); assert.equal(s.statusTipo, "custom");
});

test("dependências nativas: lidas sem repetir", () => {
  const d = { task_id: "b", depends_on: "a", type: 1 };
  assert.deepEqual(dependenciasNativas([crua("a", { dependencies: [d] }), crua("b", { dependencies: [d] })]), [{ tarefa: "b", dependeDe: "a", lagMs: 0 }]);
});

test("mudanças externas: datas alteradas, tarefas novas e removidas desde a última fotografia", () => {
  const ant = [{ id: "a", nome: "A", ini: "2025-12-01", fim: "2025-12-05" }, { id: "x", nome: "X" }];
  const at = [{ id: "a", nome: "A", ini: "2025-12-01", fim: "2025-12-08" }, { id: "n", nome: "N" }];
  assert.deepEqual(mudancasExternas(ant, at).map(m => [m.tarefa, m.tipo, m.campo || ""]), [["a", "data", "fim"], ["n", "nova", ""], ["x", "removida", ""]]);
  assert.deepEqual(mudancasExternas(null, at), []);
});

test("prévia da lista: Etapa diferente das subtarefas, deslocamento por vínculo e nativa a converter", () => {
  const cruas = [
    crua("a", { custom_item_id: 1004, start_date: SP("2025-12-01"), due_date: SP("2025-12-03") }),
    crua("a1", { parent: "a", start_date: SP("2025-12-01"), due_date: SP("2025-12-05") }),
    crua("b", { custom_item_id: 1004, start_date: SP("2025-12-01"), due_date: SP("2025-12-02"),
      custom_fields: [{ id: CAMPOS.predecessoras, value: "a" }], dependencies: [{ task_id: "b", depends_on: "a" }] }),
  ];
  const p = previaDaLista({ cruas, feriados: [], empresa: "makeit", anteriores: null });
  assert.equal(p.resumo.etapasDiferentesDasSubtarefas, 1);
  assert.equal(p.resumo.deslocamentos, 1);
  assert.equal(p.resumo.nativasAConverter, 1);
  assert.deepEqual(p.resultado.calculadas.b, { ini: "2025-12-06", fim: "2025-12-07" });
});

test("listas permitidas: só a lista de teste por padrão", () => {
  assert.deepEqual(Object.keys(listasPermitidas({})), ["901321778134"]);
  assert.deepEqual(listasPermitidas({ LISTAS_PERMITIDAS: "1:gadens, x:makeit" }), { 1: { nome: "1", empresa: "gadens" } });
});

test("feriados: validação do cadastro", () => {
  assert.deepEqual(validarFeriado({ ini: "2026-12-25", nome: " Natal ", abrangencia: "ambas" }), { ini: "2026-12-25", fim: null, nome: "Natal", abrangencia: "ambas" });
  assert.match(validarFeriado({ ini: "25/12/2026", nome: "Natal", abrangencia: "ambas" }).erro, /data inicial/);
  assert.match(validarFeriado({ ini: "2026-12-25", fim: "2026-12-20", nome: "x", abrangencia: "ambas" }).erro, /data final/);
  assert.match(validarFeriado({ ini: "2026-12-25", nome: "x", abrangencia: "todas" }).erro, /abrangência/);
});

/* ---------- Feriados API ---------- */
import { buscarFeriados, compararComCadastro, paraDia } from "../src/feriadosapi.js";

test("Feriados API: lê o formato documentado, marca facultativos e compara com o cadastro", async () => {
  let pedido;
  const fetchFn = async (url, op) => {
    pedido = { url, auth: op.headers.Authorization };
    return new Response(JSON.stringify({ ano: "2027", feriados: [
      { id: "1", data: "01/01/2027", nome: "Confraternização Universal", tipo: "NACIONAL" },
      { id: "2", data: "08/09/2027", nome: "Nossa Senhora da Luz dos Pinhais", tipo: "MUNICIPAL" },
      { id: "3", data: "08/02/2027", nome: "Carnaval", tipo: "FACULTATIVO" },
      { id: "4", data: "19/12/2027", nome: "Emancipação Política do Paraná", tipo: "ESTADUAL" },
    ], meta: { total: 4 } }));
  };
  const sug = await buscarFeriados(2027, "chave-teste", { fetchFn });
  assert.match(pedido.url, /ano=2027&ibge=4106902&facultativos=true/);
  assert.equal(pedido.auth, "Bearer chave-teste");
  const cmp = compararComCadastro(sug, [{ id: 9, ini: "2027-01-01", fim: null, nome: "Confraternização Universal" }, { id: 8, ini: "2027-12-19", nome: "Emancipação do PR" }]);
  assert.deepEqual(cmp.map(c => [c.ini, c.situacao, c.marcado]), [
    ["2027-01-01", "cadastrado", false], ["2027-09-08", "novo", true], ["2027-02-08", "novo", false], ["2027-12-19", "cadastrado com outro nome", false]]);
  await assert.rejects(buscarFeriados(2027, ""), /FERIADOS_API_KEY/);
  assert.equal(paraDia("2027-05-27"), "2027-05-27");
});

test("acesso local: só em localhost e só com DEV_EMAIL; nunca no endereço publicado", async () => {
  const { acessoLocal } = await import("../src/index.js");
  assert.deepEqual(acessoLocal(new URL("http://localhost:8787/api/eu"), { DEV_EMAIL: "Dev@X.com" }), { email: "dev@x.com" });
  assert.equal(acessoLocal(new URL("https://gpi.grupogadens.workers.dev/api/eu"), { DEV_EMAIL: "dev@x.com" }), null);
  assert.equal(acessoLocal(new URL("http://localhost:8787/api/eu"), {}), null);
  const r = await worker.fetch(new Request("https://gpi.grupogadens.workers.dev/api/listas"), { DEV_EMAIL: "dev@x.com" }, {});
  assert.equal(r.status, 401);
});

test("tipo de Etapa configurável; subtarefa nunca é Etapa", async () => {
  const { tiposEtapa } = await import("../src/config.js");
  const cr = [crua("p", { custom_item_id: 1002 }), crua("f", { custom_item_id: 1002, parent: "p" })];
  assert.deepEqual(normalizar(cr).map(t => t.etapa), [false, false]);
  assert.deepEqual(normalizar(cr, { tiposEtapa: tiposEtapa({ ETAPA_TIPOS: "1004,1002" }) }).map(t => t.etapa), [true, false]);
});

/* ---------- registros de desvio ---------- */
import { validarItem, converte, corpoTarefa } from "../src/registros.js";

test("registros: validação, conversão igual ao envia_registros.py e escrita só nas listas de registro", async () => {
  assert.match(validarItem({ rid: "r1abcdef", reg: "999", campos: {} }).erro, /lista de registro/);
  assert.equal(validarItem({ rid: "r1abcdef", reg: "901312786569", campos: { a: 1 } }).co, "makeit");
  assert.deepEqual(converte("date", "2026-12-01"), { value: Date.parse("2026-12-01T15:00:00Z"), value_options: { time: false } });
  assert.deepEqual(converte("tasks", "86a"), { value: { add: ["86a"] } });
  assert.deepEqual(converte("checkbox", "false"), { value: false });
  assert.deepEqual(converte("number", "3"), { value: 3 });
  assert.equal(converte("short_text", ""), null);
  const c = corpoTarefa({ rid: "rx", nome: "Projeto Legal", descricao: "texto\n\n[rd:rx]", tags: ["al nasser 2"], campos: { f1: "2026-12-01", f2: "x", fora: "y" } }, { f1: "date", f2: "short_text" });
  assert.equal(c.name, "Projeto Legal"); assert.equal(c.custom_fields.length, 2); assert.match(c.markdown_description, /\[rd:rx\]/);
  const cu = new ClickUp("pk", { fetchFn: async () => new Response("{}"), dormir: async () => {} });
  await assert.rejects(cu.post("/list/901321778134/task", {}), /escrita não permitida/);
  await assert.rejects(cu.post("/task/abc", {}), /escrita não permitida/);
});

test("ClickUp: fetch é chamado sem 'this' (no runtime da Cloudflare isso dá Illegal invocation)", async () => {
  function fetchEstrito(url) {
    if (this !== undefined && this !== globalThis) throw new TypeError("Illegal invocation: function called with incorrect `this` reference");
    return Promise.resolve(new Response(JSON.stringify({ fields: [] })));
  }
  const cu = new ClickUp("pk", { fetchFn: fetchEstrito, dormir: async () => {} });
  assert.deepEqual(await cu.get("/list/901312786569/field"), { fields: [] });
  assert.ok(await cu.post("/list/901312786569/task", { name: "x" }));
});
