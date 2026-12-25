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
import * as G from "./gestao.js";
import * as Rasc from "./rascunho.js";
import * as Cmt from "./comite.js";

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
    if (env.AMBIENTE === "teste") return; // o ambiente de testes não tem rotinas (e não declara crons)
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
      const painel = await App.empreendimentos(env.PAINEL_URL || PAGES, { fresco }).catch(() => []);
      const est = await App.estrutura(env, { cliente: cu() }).catch(() => null);
      const plana = est ? est.empresas.flatMap(e => e.pastas.flatMap(pa => pa.listas.map(l => ({ id: l.id, curto: l.curto, empresa: e.empresa })))) : [];
      return resp(G.juntarEmpreendimentos(painel, await G.cadastros(env.DB), plana));
    }
    /* levantamento do comitê: GET lista os meses; GET /<mês> traz o preenchimento, o anterior e os dados automáticos */
    const mcom = p.match(/^\/api\/app\/comite\/(makeit|gadens)(?:\/(\d{4}-\d{2}))?$/);
    if (mcom) {
      const [, co, mes] = mcom;
      if (!mes) { if (m === "GET") return resp(await Cmt.listar(env.DB, co)); return erro(405, "método não permitido"); }
      if (!Cmt.RE_MES.test(mes)) return erro(400, "mês inválido");
      if (m === "GET") {
        const fonte = env.PAINEL_URL || PAGES;
        const lerJson = (u, ttl = 300) => fetch(u, { cf: { cacheTtl: ttl } }).then(r => (r.ok ? r.json() : null)).catch(() => null);
        const [salvo, ant, painel, reg, cads] = await Promise.all([Cmt.ler(env.DB, co, mes), Cmt.anterior(env.DB, co, mes),
          lerJson(fonte + "/dados.json"), lerJson(`${fonte}/registro/dados-${co}.json`, 60), G.cadastros(env.DB)]);
        const [y, mm] = mes.split("-").map(Number), mesDados = mm === 1 ? `${y - 1}-12` : `${y}-${String(mm - 1).padStart(2, "0")}`;
        return resp({ mes, salvo, anterior: ant, auto: { lido: painel?.gerado_em || null, emps: Cmt.autoDoPainel(painel, co, cads), desvios: Cmt.desviosDoMes(reg, mesDados) } });
      }
      if (m === "PUT") {
        const b = await request.json().catch(() => null);
        if (!b || typeof b.estado !== "object" || !b.estado) return erro(400, "corpo inválido");
        const r = await Cmt.gravar(env.DB, co, mes, b.estado, Number(b.versao) || 0, email);
        return r.erro ? erro(r.status, r.erro) : resp(r);
      }
      if (m === "DELETE") {
        if (!(await G.ehAdmin(env, email))) return erro(403, "só administradores apagam um levantamento");
        await Cmt.excluir(env.DB, co, mes); return resp({ ok: true });
      }
      return erro(405, "método não permitido");
    }
    if (m === "GET" && p === "/api/app/comite-retrato") {
      const dia = url.searchParams.get("dia") || "";
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) return erro(400, "dia inválido");
      const lista = await G.retratos().catch(() => ({ itens: [] }));
      const d = Cmt.escolherRetrato(lista.itens.filter(i => i.tipo === "marcos").map(i => i.dia), dia);
      if (!d) return resp({ dia: null, marcos: {} });
      const ret = await fetch(`${env.PAINEL_URL || PAGES}/historico/marcos-${d}.json`, { cf: { cacheTtl: 3600 } }).then(r => (r.ok ? r.json() : null)).catch(() => null);
      return resp({ dia: d, marcos: Cmt.marcosDoRetrato(ret) });
    }
    const ml = p.match(/^\/api\/app\/lista\/(\d+)$/);
    if (m === "GET" && ml) {
      const est = await App.estrutura(env, { cliente: cu() });
      const info = App.listaNaEstrutura(est, ml[1]);
      if (!info) return erro(404, "cronograma fora da estrutura do aplicativo");
      if (info.rascunho) return resp({ ...(await Rasc.lista(env, ml[1], { cliente: cu(), fresco })), info: { ...info, gravavel: true } });
      return resp({ ...(await App.lista(env, ml[1], { cliente: cu(), fresco })), info: { ...info, gravavel: listaOk(ml[1]) } });
    }
    /* cronogramas padrão em rascunho: nada vai para o ClickUp */
    const ehRascunho = async id => !!App.listaNaEstrutura(await App.estrutura(env, { cliente: cu() }), id)?.rascunho;
    if (m === "POST" && p === "/api/app/rascunho/tarefa") {
      const v = Rasc.validarCriacao(await request.json().catch(() => null));
      if (v.erro) return erro(400, v.erro);
      if (!(await ehRascunho(v.lista))) return erro(403, "só os cronogramas padrão aceitam tarefas novas pelo aplicativo");
      const { status, ...corpo } = await Rasc.criar(env, v, email, { cliente: cu() });
      return resp(corpo, status);
    }
    const mrasc = p.match(/^\/api\/app\/rascunho\/(\d+)\/(exportar|descartar)$/);
    if (mrasc && m === "GET" && mrasc[2] === "exportar") {
      if (!(await ehRascunho(mrasc[1]))) return erro(404, "cronograma sem rascunho");
      const l = await Rasc.lista(env, mrasc[1], { cliente: cu() });
      return new Response(Rasc.csv(l, env), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="rascunho-${mrasc[1]}.csv"` } });
    }
    if (mrasc && m === "POST" && mrasc[2] === "descartar") {
      if (!(await ehRascunho(mrasc[1]))) return erro(404, "cronograma sem rascunho");
      if (!(await G.ehAdmin(env, email))) return erro(403, "só administradores podem descartar o rascunho inteiro");
      return resp(await Rasc.descartar(env, mrasc[1], email));
    }
    if (m === "GET" && p === "/api/app/perfil") return resp({ email, perfil: await App.perfil(env.DB, email), admin: await G.ehAdmin(env, email), ambiente: env.AMBIENTE || "producao" });
    if (m === "PUT" && p === "/api/app/perfil/tema") {
      const t = App.validarTema(await request.json().catch(() => null));
      return t.erro ? erro(400, t.erro) : resp({ tema: await App.salvarTema(env.DB, email, t) });
    }
    if (m === "PUT" && p === "/api/app/perfil") {
      const v = App.validarPerfil(await request.json().catch(() => null));
      if (v.erro) return erro(400, v.erro);
      return resp({ email, perfil: await App.salvarPerfil(env.DB, email, v) });
    }
    if (m === "GET" && p === "/api/app/usuarios") return resp(G.marcarAdmins(env, await App.usuarios(env.DB)));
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
      const b = await request.json().catch(() => null), rasc = /^\d+$/.test(String(b?.lista || "")) && await ehRascunho(String(b.lista));
      // no rascunho nada vai ao ClickUp: sem o limite de 60 por vez (que existe pela cota da API)
      const v = App.validarAlteracoes(b, rasc ? { max: Rasc.MAX_ALTERACOES } : {});
      if (v.erro) return erro(400, v.erro);
      if (rasc) { const { status, ...corpo } = await Rasc.aplicarAlteracoes(env, v, email, { cliente: cu() }); return resp(corpo, status); }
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
      const b = await request.json().catch(() => null);
      if (b && /^\d+$/.test(String(b.lista || "")) && await ehRascunho(String(b.lista))) {
        const v = Rasc.validarEdicao(b);
        if (v.erro) return erro(400, v.erro);
        const { status, ...corpo } = await Rasc.aplicarEdicao(env, v, email, { cliente: cu() });
        return resp(corpo, status);
      }
      const v = App.validarEdicao(b);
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
    /* Home e Configurações: links, cadastros, administradores, notificações, rotinas */
    const soAdmin = async () => (await G.ehAdmin(env, email)) ? null : erro(403, "só administradores podem alterar esta configuração");
    if (m === "GET" && p === "/api/app/links") return resp(await G.links(env.DB));
    if (m === "POST" && p === "/api/app/links") {
      const neg = await soAdmin(); if (neg) return neg;
      const v = G.validarLink(await request.json().catch(() => null));
      return v.erro ? erro(400, v.erro) : resp(await G.criarLink(env.DB, v, email), 201);
    }
    if (m === "PUT" && p === "/api/app/links/ordem") {
      const neg = await soAdmin(); if (neg) return neg;
      return (await G.ordenarLinks(env.DB, (await request.json().catch(() => null))?.ids, email)) ? resp({ ok: true }) : erro(400, "ordem inválida");
    }
    const mk = p.match(/^\/api\/app\/links\/(\d+)$/);
    if (mk && (m === "PUT" || m === "DELETE")) {
      const neg = await soAdmin(); if (neg) return neg;
      if (m === "DELETE") return (await G.excluirLink(env.DB, +mk[1], email)) ? resp({ ok: true }) : erro(404, "link não encontrado");
      const v = G.validarLink(await request.json().catch(() => null));
      if (v.erro) return erro(400, v.erro);
      const r = await G.alterarLink(env.DB, +mk[1], v, email);
      return r ? resp(r) : erro(404, "link não encontrado");
    }
    const mcad = p.match(/^\/api\/app\/cadastros\/(\d+)$/);
    if (mcad && m === "PUT") {
      const neg = await soAdmin(); if (neg) return neg;
      // vale para cronogramas da estrutura e para empreendimentos do Painel de Controle
      const est = await App.estrutura(env, { cliente: cu() }).catch(() => null), naEstrutura = est && App.listaNaEstrutura(est, mcad[1]);
      if (!naEstrutura && !(await App.empreendimentos(env.PAINEL_URL || PAGES).catch(() => [])).some(e => e.lista === mcad[1])) return erro(404, "empreendimento não encontrado");
      const v = G.validarCadastro(await request.json().catch(() => null));
      return v.erro ? erro(400, v.erro) : resp(await G.salvarCadastro(env.DB, mcad[1], v, email));
    }
    const mad = p.match(/^\/api\/app\/usuarios\/([^/]+)\/admin$/);
    if (mad && m === "PUT") {
      const neg = await soAdmin(); if (neg) return neg;
      const b = await request.json().catch(() => null);
      if (typeof b?.admin !== "boolean") return erro(400, "informe admin: true ou false");
      const { status, ...corpo } = await G.definirAdmin(env, decodeURIComponent(mad[1]).toLowerCase(), b.admin, email);
      return resp(corpo, status);
    }
    if (m === "GET" && p === "/api/app/config/historico") return resp(await G.historicoConfig(env.DB));
    if (m === "GET" && p === "/api/app/notificacoes") {
      return resp(await G.notificacoes(env, email, { fonte: env.PAINEL_URL || PAGES, relatoriosIA: desde => Docs.relatoriosRecentes(env, desde, { cliente: cu() }) }));
    }
    if (m === "POST" && p === "/api/app/notificacoes/vistas") { await G.marcarVistas(env.DB, email); return resp({ ok: true }); }
    if (m === "GET" && p === "/api/app/rotinas") {
      const [execucoes, retratos] = await Promise.all([store.execucoes(30), G.retratos({ fresco }).catch(e => ({ erro: e.message, itens: [] }))]);
      return resp({ execucoes, retratos, listas: Object.entries(listas).map(([id, l]) => ({ id, ...l })) });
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
  if (p.startsWith("/api/feriados") && m !== "GET" && !(await G.ehAdmin(env, email))) return erro(403, "só administradores podem alterar os dias não úteis");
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
