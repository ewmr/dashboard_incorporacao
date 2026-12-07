/* Worker "gpi": serve a interface da área da GPI (assets estáticos) e a API, e roda a rotina de hora em hora.
   Toda rota /api/* exige o JWT do Cloudflare Access. Fase 1: nenhuma escrita no ClickUp. */

import { validarAccess } from "./access.js";
import { Store } from "./store.js";
import { rodarRotina } from "./rotina.js";
import { listasPermitidas } from "./config.js";
import { buscarFeriados, compararComCadastro } from "./feriadosapi.js";
import { enfileirar, estados, reenviar, processarFila } from "./registros.js";
import * as App from "./app.js";
import * as Docs from "./documentos.js";

const PAGES = "https://ewmr.github.io/dashboard_incorporacao";
import { ehDia, diaDeMs, somaDias, diaDaSemana } from "./motor.js";

const resp = (dados, status = 200) => new Response(JSON.stringify(dados), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" },
});
const erro = (status, msg) => resp({ erro: msg }, status);

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    /* o Registro de Desvios servido aqui lê os dados diários publicados no GitHub Pages */
    if (request.method === "GET" && /^\/(registro|historico)\/[\w.-]+\.json$/.test(url.pathname)) {
      const r = await fetch(PAGES + url.pathname, { cf: { cacheTtl: 60 } });
      return new Response(r.body, { status: r.status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
    }
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    const auth = acessoLocal(url, env) || await validarAccess(request, env);
    if (auth.erro) return erro(401, auth.erro);
    // escritas exigem um cabeçalho próprio: o navegador não o envia em requisições de outros sites (proteção contra CSRF)
    if (request.method !== "GET" && request.headers.get("X-GPI") !== "1") return erro(403, "requisição sem o cabeçalho da área da GPI");
    try {
      return await rotear(request, url, env, ctx, auth.email);
    } catch (e) {
      console.error(e);
      return erro(500, "erro interno");
    }
  },
  async scheduled(evento, env, ctx) {
    // a cada 5 minutos: só a fila de registros de desvio; de hora em hora: a rotina de leitura
    if (evento.cron === "*/5 * * * *") ctx.waitUntil(processarFila(env));
    else ctx.waitUntil(rodarRotina(env, new Store(env.DB), { origem: "cron" }));
  },
};

/* Desenvolvimento local (wrangler dev): DEV_EMAIL em .dev.vars dispensa o Access, mas SÓ em localhost.
   Em produção o endereço é gpi.grupogadens.workers.dev, então isto nunca vale lá. */
export function acessoLocal(url, env) {
  if (!env.DEV_EMAIL) return null;
  return ["localhost", "127.0.0.1"].includes(url.hostname) ? { email: String(env.DEV_EMAIL).toLowerCase() } : null;
}

async function rotear(request, url, env, ctx, email) {
  const store = new Store(env.DB), m = request.method, p = url.pathname;
  const listas = listasPermitidas(env);
  const listaOk = id => Object.prototype.hasOwnProperty.call(listas, id);

  if (m === "GET" && p === "/api/eu") return resp({ email, listas, local: !!acessoLocal(url, env) });

  /* ---------- aplicativo (estilo ClickUp): leitura dos cronogramas, perfis e visualizações ---------- */
  if (p.startsWith("/api/app/")) {
    const local = !!acessoLocal(url, env), fresco = url.searchParams.get("fresco") === "1";
    const cu = () => App.clienteApp(env, local);
    if (m === "GET" && p === "/api/app/estrutura") return resp(await App.estrutura(env, { cliente: cu(), fresco }));
    if (m === "GET" && p === "/api/app/empreendimentos") {
      try { return resp(await App.empreendimentos(env.PAINEL_URL || PAGES, { fresco })); } catch (e) { return resp([]); }
    }
    const ml = p.match(/^\/api\/app\/lista\/(\d+)$/);
    if (m === "GET" && ml) {
      const est = await App.estrutura(env, { cliente: cu() });
      const info = App.listaNaEstrutura(est, ml[1]);
      if (!info) return erro(404, "cronograma fora da estrutura do aplicativo");
      return resp({ ...(await App.lista(env, ml[1], { cliente: cu(), fresco })), info: { ...info, gravavel: listaOk(ml[1]) } });
    }
    if (m === "GET" && p === "/api/app/perfil") return resp({ email, perfil: await App.perfil(env.DB, email) });
    if (m === "PUT" && p === "/api/app/perfil") {
      const v = App.validarPerfil(await request.json().catch(() => null));
      if (v.erro) return erro(400, v.erro);
      return resp({ email, perfil: await App.salvarPerfil(env.DB, email, v) });
    }
    if (m === "GET" && p === "/api/app/usuarios") return resp(await App.usuarios(env.DB));
    if (m === "GET" && p === "/api/app/visualizacoes") {
      const lista = url.searchParams.get("lista") || "*";
      return resp(await App.visualizacoes(env.DB, lista));
    }
    if (m === "POST" && p === "/api/app/visualizacoes") {
      const v = App.validarVisualizacao(await request.json().catch(() => null));
      if (v.erro) return erro(400, v.erro);
      return resp(await App.criarVisualizacao(env.DB, v, email), 201);
    }
    const mv = p.match(/^\/api\/app\/visualizacoes\/(\d+)$/);
    if (mv && m === "PUT") {
      const v = App.validarVisualizacao(await request.json().catch(() => null));
      if (v.erro) return erro(400, v.erro);
      const r = await App.alterarVisualizacao(env.DB, +mv[1], v, email);
      return r ? resp(r) : erro(404, "visualização não encontrada");
    }
    if (mv && m === "DELETE") return (await App.excluirVisualizacao(env.DB, +mv[1])) ? resp({ ok: true }) : erro(404, "visualização não encontrada");
    /* Gantt: gravação de datas e vínculos, só nas listas liberadas (LISTAS_PERMITIDAS) */
    if (m === "POST" && p === "/api/app/alteracoes") {
      const v = App.validarAlteracoes(await request.json().catch(() => null));
      if (v.erro) return erro(400, v.erro);
      if (!listaOk(v.lista)) return erro(403, "este cronograma ainda não está liberado para gravação; use a simulação");
      const r = await App.aplicarAlteracoes(env, v, email, { cliente: cu() });
      const { status, ...corpo } = r;
      return resp(corpo, status);
    }
    /* opções dos seletores (etiquetas do espaço e membros) de um cronograma da estrutura */
    const mo = p.match(/^\/api\/app\/lista\/(\d+)\/opcoes$/);
    if (m === "GET" && mo) {
      if (!App.listaNaEstrutura(await App.estrutura(env, { cliente: cu() }), mo[1])) return erro(404, "cronograma fora da estrutura do aplicativo");
      return resp(await App.opcoesLista(env, mo[1], { cliente: cu(), fresco }));
    }
    /* edição geral (etiquetas, responsáveis, status, campos), só nas listas liberadas */
    if (m === "POST" && p === "/api/app/edicao") {
      const v = App.validarEdicao(await request.json().catch(() => null));
      if (v.erro) return erro(400, v.erro);
      if (!listaOk(v.lista)) return erro(403, "este cronograma ainda não está liberado para gravação");
      const { status, ...corpo } = await App.aplicarEdicao(env, v, email, { cliente: cu() });
      return resp(corpo, status);
    }
    /* comentários: leitura de tarefas dos cronogramas da estrutura; escrita só nas listas liberadas */
    if (m === "GET" && p === "/api/app/comentarios") {
      const tarefa = url.searchParams.get("tarefa") || "";
      if (!/^[a-z0-9]+$/.test(tarefa)) return erro(400, "informe a tarefa");
      const c = cu(), t = await c.get(`/task/${tarefa}`);
      if (!App.listaNaEstrutura(await App.estrutura(env, { cliente: c }), String(t.list?.id || ""))) return erro(404, "tarefa fora dos cronogramas do aplicativo");
      return resp(await App.comentarios(tarefa, { cliente: c }));
    }
    if (m === "POST" && p === "/api/app/comentarios") {
      const v = App.validarComentario(await request.json().catch(() => null));
      if (v.erro) return erro(400, v.erro);
      if (!listaOk(v.lista)) return erro(403, "este cronograma ainda não está liberado para gravação");
      const nome = (await App.perfil(env.DB, email))?.nome;
      const { status, ...corpo } = await App.comentar(env, v, email, nome, { cliente: cu() });
      return resp(corpo, status);
    }
    /* documentos: anotações e atas (D1), Docs do ClickUp e relatórios de IA (só leitura) */
    if (m === "GET" && p === "/api/app/documentos") {
      const lista = url.searchParams.get("lista");
      if (lista && !/^\d+$/.test(lista)) return erro(400, "cronograma inválido");
      return resp(await Docs.documentos(env.DB, { lista }));
    }
    const listaDoDoc = async l => !l || !!App.listaNaEstrutura(await App.estrutura(env, { cliente: cu() }), l);
    if (m === "POST" && p === "/api/app/documentos") {
      const v = Docs.validarDocumento(await request.json().catch(() => null), { novo: true });
      if (v.erro) return erro(400, v.erro);
      if (!(await listaDoDoc(v.lista))) return erro(400, "cronograma fora da estrutura do aplicativo");
      return resp(await Docs.criarDocumento(env.DB, v, email), 201);
    }
    const md = p.match(/^\/api\/app\/documentos\/(\d+)$/);
    if (md && m === "GET") { const d = await Docs.documento(env.DB, +md[1]); return d ? resp(d) : erro(404, "documento não encontrado"); }
    if (md && m === "PUT") {
      const v = Docs.validarDocumento(await request.json().catch(() => null));
      if (v.erro) return erro(400, v.erro);
      if ("lista" in v && !(await listaDoDoc(v.lista))) return erro(400, "cronograma fora da estrutura do aplicativo");
      const { status, ...corpo } = await Docs.salvarDocumento(env.DB, +md[1], v, email);
      return resp(corpo, status);
    }
    if (md && m === "DELETE") return (await Docs.apagarDocumento(env.DB, +md[1], email)) ? resp({ ok: true }) : erro(404, "documento não encontrado");
    if (m === "GET" && p === "/api/app/clickup-docs") return resp(await Docs.docsClickUp(env, { cliente: cu(), fresco }));
    const mcd = p.match(/^\/api\/app\/clickup-docs\/([\w-]+)$/);
    if (m === "GET" && mcd) { const d = await Docs.paginasDoc(env, mcd[1], { cliente: cu(), fresco }); return d ? resp(d) : erro(404, "Doc fora do espaço da GPI"); }
    const mr = p.match(/^\/api\/app\/lista\/(\d+)\/relatorios$/);
    if (m === "GET" && mr) {
      const info = App.listaNaEstrutura(await App.estrutura(env, { cliente: cu() }), mr[1]);
      if (!info) return erro(404, "cronograma fora da estrutura do aplicativo");
      return resp(await Docs.relatorios(env, info, { cliente: cu(), fresco }));
    }
    if (m === "GET" && p === "/api/app/alteracoes") {
      const tarefa = url.searchParams.get("tarefa"), lista = url.searchParams.get("lista");
      if (!tarefa && !lista) return erro(400, "informe a tarefa ou a lista");
      return resp(await App.historicoAlteracoes(env.DB, { tarefa, lista }));
    }
    return erro(404, "rota não encontrada");
  }

  if (m === "GET" && p === "/api/listas") {
    const out = [];
    for (const [id, info] of Object.entries(listas)) {
      const pv = await store.ultimaPrevia(id);
      out.push({ id, ...info, quando: pv?.quando || null, resumo: pv?.resumo || null });
    }
    return resp(out);
  }

  if (m === "GET" && p === "/api/previa") {
    const lista = url.searchParams.get("lista");
    if (!listaOk(lista)) return erro(404, "lista não permitida");
    const [pv, foto] = await Promise.all([store.ultimaPrevia(lista), store.ultimaFoto(lista)]);
    if (!pv) return erro(404, "a rotina ainda não leu esta lista");
    return resp({ ...pv, tarefas: foto?.tarefas || [] });
  }

  if (m === "GET" && p === "/api/comparacao") {
    // Gantt de hoje sobreposto ao da segunda-feira anterior
    const lista = url.searchParams.get("lista");
    if (!listaOk(lista)) return erro(404, "lista não permitida");
    const hoje = diaDeMs(Date.now());
    let seg = somaDias(hoje, -((diaDaSemana(hoje) + 6) % 7));
    if (seg === hoje) seg = somaDias(seg, -7);
    const pedido = url.searchParams.get("dia");
    const dia = ehDia(pedido) ? pedido : seg;
    const ate = new Date(Date.parse(somaDias(dia, 1) + "T03:00:00Z")).toISOString(); // fim do dia em São Paulo
    const [atual, antes] = await Promise.all([store.ultimaFoto(lista), store.ultimaFoto(lista, ate)]);
    return resp({ dia, atual, anterior: antes });
  }

  if (m === "GET" && p === "/api/execucoes") return resp(await store.execucoes());

  /* registros de desvio: fila no D1 e envio ao ClickUp em segundo plano */
  if (m === "POST" && p === "/api/registros") {
    const b = await request.json().catch(() => null), itens = Array.isArray(b?.itens) ? b.itens.slice(0, 100) : null;
    if (!itens) return erro(400, "corpo inválido");
    const r = await enfileirar(env.DB, itens, email);
    ctx.waitUntil(processarFila(env).catch(e => console.error("fila", e)));
    return resp({ estados: r }, 202);
  }
  if (m === "GET" && p === "/api/registros") {
    const rids = (url.searchParams.get("rids") || "").split(",").map(x => x.trim()).filter(Boolean);
    return resp({ estados: await estados(env.DB, rids) });
  }
  if (m === "POST" && p === "/api/registros/reenviar") {
    const b = await request.json().catch(() => null);
    const ok = b?.rid && await reenviar(env.DB, String(b.rid));
    if (ok) ctx.waitUntil(processarFila(env).catch(e => console.error("fila", e)));
    return ok ? resp({ ok: true }) : erro(404, "registro não está com erro");
  }

  if (m === "POST" && p === "/api/rodar") {
    const ult = (await store.execucoes(1))[0];
    if (ult && Date.now() - Date.parse(ult.inicio) < 2 * 60e3) return erro(429, "a rotina rodou há menos de 2 minutos");
    ctx.waitUntil(rodarRotina(env, store, { origem: "manual", quem: email }));
    return resp({ ok: true, mensagem: "rotina iniciada" }, 202);
  }

  if (p === "/api/feriados" && m === "GET") return resp(await store.feriados());
  if (p === "/api/feriados/log" && m === "GET") return resp(await store.logFeriados());
  if (p === "/api/feriados/sugestao" && m === "GET") {
    // prévia da Feriados API para um ano, comparada com o cadastro; nada é gravado aqui
    const ano = +url.searchParams.get("ano");
    if (!(ano >= 2020 && ano <= 2100)) return erro(400, "ano inválido");
    let sug;
    try { sug = await buscarFeriados(ano, env.FERIADOS_API_KEY); } catch (e) { return erro(502, e.message); }
    return resp({ ano, fonte: "feriadosapi.com", itens: compararComCadastro(sug, await store.feriados()) });
  }
  if (p === "/api/feriados/importar" && m === "POST") {
    // grava só os itens confirmados na tela
    const b = await request.json().catch(() => null), itens = Array.isArray(b?.itens) ? b.itens.slice(0, 200) : null;
    if (!itens) return erro(400, "corpo inválido");
    const ok = [], falhas = [];
    for (const it of itens) {
      const f = validarFeriado(it);
      if (f.erro) { falhas.push({ item: it, erro: f.erro }); continue; }
      ok.push(await store.criarFeriado({ ...f, origem: "feriadosapi", ref: typeof it.ref === "string" ? it.ref.slice(0, 80) : null }, email));
    }
    return resp({ gravados: ok.length, falhas }, falhas.length && !ok.length ? 400 : 201);
  }
  if (p === "/api/feriados" && m === "POST") {
    const f = validarFeriado(await request.json().catch(() => null));
    if (f.erro) return erro(400, f.erro);
    return resp(await store.criarFeriado(f, email), 201);
  }
  const mf = p.match(/^\/api\/feriados\/(\d+)$/);
  if (mf && m === "PUT") {
    const f = validarFeriado(await request.json().catch(() => null));
    if (f.erro) return erro(400, f.erro);
    const r = await store.alterarFeriado(+mf[1], f, email);
    return r ? resp(r) : erro(404, "feriado não encontrado");
  }
  if (mf && m === "DELETE") return (await store.excluirFeriado(+mf[1], email)) ? resp({ ok: true }) : erro(404, "feriado não encontrado");

  return erro(404, "rota não encontrada");
}

export function validarFeriado(b) {
  if (!b || typeof b !== "object") return { erro: "corpo inválido" };
  const nome = String(b.nome || "").trim().slice(0, 120);
  if (!ehDia(b.ini)) return { erro: "data inicial inválida (AAAA-MM-DD)" };
  if (b.fim && (!ehDia(b.fim) || b.fim < b.ini)) return { erro: "data final inválida" };
  if (!nome) return { erro: "informe o nome" };
  if (!["makeit", "gadens", "ambas"].includes(b.abrangencia)) return { erro: "abrangência deve ser makeit, gadens ou ambas" };
  return { ini: b.ini, fim: b.fim && b.fim !== b.ini ? b.fim : null, nome, abrangencia: b.abrangencia };
}
