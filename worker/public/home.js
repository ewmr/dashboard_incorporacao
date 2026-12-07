/* Página inicial: números gerais, o que precisa de atenção (análises rápidas), desvios das últimas reuniões,
   cronogramas abertos recentemente e links úteis. Os dados vêm da rotina diária (registro/dados-<empresa>.json),
   sem chamadas ao ClickUp. */
import { S, api } from "./aplicativo.js";
import { esc, tip } from "./campos.js";
import { metaDe, LOGO, hojeISO } from "./estrutura.js";
import { numeros, atencao, desvios } from "./painel-home.js";

const $ = s => document.querySelector(s);
const H = { dados: null, links: null, aberto: {} };
const ler = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } };
const grava = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const br = d => (d ? d.slice(8, 10) + "/" + d.slice(5, 7) : "—");
const brl = d => (d ? d.slice(8, 10) + "/" + d.slice(5, 7) + "/" + d.slice(0, 4) : "—");

async function carregar(fresco) {
  if (!H.dados || fresco) {
    const op = fresco ? { cache: "reload" } : {};
    H.dados = (await Promise.all(["makeit", "gadens"].map(co => fetch(`/registro/dados-${co}.json`, op).then(r => (r.ok ? r.json() : null)).catch(() => null)))).filter(Boolean);
  }
  if (!H.links || fresco) H.links = await api("/links").catch(() => []);
}
export const linksUteis = () => H.links;
export async function lerLinks(fresco) { if (!H.links || fresco) H.links = await api("/links").catch(() => H.links || []); return H.links; }

export async function paginaInicio({ fresco = false } = {}) {
  const h = new Date().getHours(), nome = (S.eu.perfil?.nome || "").split(" ")[0], co = ler("app-home-co", "");
  $("#topo").innerHTML = `<div class="tb-2 pg"><h1>${h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite"}${nome ? ", " + esc(nome) : ""}</h1>
    <span class="emp-meta">${esc(new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" }))}</span><span class="sp"></span>
    <nav class="seg-co" aria-label="Empresa">${[["", "Todas"], ["makeit", "Make It"], ["gadens", "Gadens"]].map(([k, n]) => `<button data-co="${k}" aria-pressed="${co === k}">${k ? `<img src="${LOGO[k]}" alt="">` : ""}${n}</button>`).join("")}</nav></div>`;
  $("#topo").querySelectorAll("[data-co]").forEach(b => b.onclick = () => { grava("app-home-co", b.dataset.co); paginaInicio(); });
  const c = $("#conteudo");
  if (!H.dados || fresco) c.innerHTML = `<p class="empty" style="padding:22px">Carregando os números…</p>`;
  await carregar(fresco);
  const dados = H.dados.filter(d => !co || d.co === co);
  if (!dados.length) { c.innerHTML = `<div class="pag"><p class="msg err">Não foi possível ler os dados da rotina diária.</p>${blocoLinks()}</div>`; return; }
  const n = numeros(dados), at = atencao(dados, hojeISO()), dv = desvios(dados, 8);
  const lidoEm = dados.map(d => d.at).filter(Boolean).sort()[0];
  c.innerHTML = `<div class="pag home">
    <section class="kpis">${cartoes(n)}</section>
    <div class="home-g">
      <section class="hcard"><header class="hc-h"><h3>Precisa de atenção</h3><span class="cap">análises rápidas dos cronogramas</span></header>${blocoAtencao(at)}</section>
      <div class="home-d">
        <section class="hcard"><header class="hc-h"><h3>Desvios por reunião</h3><span class="cap">últimas ${dv.reunioes.length} · ${dv.total} registros</span><span class="sp"></span><button class="btn mini" id="hTab" aria-pressed="${!!H.tabela}">${H.tabela ? "Gráfico" : "Tabela"}</button></header>${H.tabela ? tabelaDesvios(dv) : graficoReunioes(dv)}</section>
        <section class="hcard"><header class="hc-h"><h3>Causas</h3><span class="cap">mesmas reuniões · quantidade e dias de atraso</span></header>${barras(dv.causas)}</section>
        <section class="hcard"><header class="hc-h"><h3>Setores</h3></header>${barras(dv.setores)}</section>
      </div>
    </div>
    ${blocoRecentes()}
    ${blocoLinks()}
    <p class="cap home-pe">Dados da rotina diária de ${lidoEm ? new Date(lidoEm).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—"}. Comparações com a semana passada usam o retrato de ${brl(n.snap)}. Nenhum número aqui consulta o ClickUp.</p>
  </div>`;
  c.querySelectorAll("[data-grupo]").forEach(b => b.onclick = () => { H.aberto[b.dataset.grupo] = !H.aberto[b.dataset.grupo]; paginaInicio(); });
  $("#hTab").onclick = () => { H.tabela = !H.tabela; paginaInicio(); };
}

const delta = (v, antes, melhorMenor = true) => {
  if (antes == null) return "";
  const d = v - antes; if (!d) return `<span class="kd">= semana anterior</span>`;
  const bom = melhorMenor ? d < 0 : d > 0;
  return `<span class="kd ${bom ? "bom" : "ruim"}">${d > 0 ? "▲" : "▼"} ${Math.abs(d)} vs. semana anterior</span>`;
};
function cartoes(n) {
  const k = (titulo, v, sub, dica, extra = "") => `<div class="kpi" data-tip="${esc(dica)}"><span class="kt">${titulo}</span><b class="kv">${v}</b>${sub ? `<span class="ks">${sub}</span>` : ""}${extra}</div>`;
  return k("Cronogramas ativos", n.ativos.v, `de ${n.ativos.de} cronogramas`, "Cronogramas com alguma Etapa não concluída.")
    + k("Etapas em andamento", n.andamento.v, "", "Etapas com status de andamento (nem em aberto, nem concluídas).")
    + k("Etapas além da LB", n.alemLB.v, "", "Etapas não concluídas com término depois da LB.", delta(n.alemLB.v, n.alemLB.antes))
    + k("Términos que mudaram", n.mudaram.v, `${n.mudaram.adiadas} adiados · ${n.mudaram.antecipadas} antecipados`, `Etapas não concluídas com término diferente do da semana passada (${brl(n.snap)}).`)
    + k("Desvios na última reunião", n.desvios.v, n.desvios.reuniao ? `reunião de ${brl(n.desvios.reuniao)}` : "", "Registros de desvio feitos na reunião mais recente.", delta(n.desvios.v, n.desvios.antes));
}

function blocoAtencao(grupos) {
  return `<div class="at">${grupos.map(g => {
    const todos = H.aberto[g.k], its = todos ? g.itens : g.itens.slice(0, 4);
    return `<div class="at-g"><div class="at-h" data-tip="${esc(g.dica)}"><b>${esc(g.nome)}</b><span class="n${g.itens.length ? " tem" : ""}">${g.itens.length}</span></div>
      ${its.map(i => `<a class="at-i" href="#/l/${i.lista}/t/${i.tarefa}"><span class="at-n"><img src="${LOGO[i.co]}" alt="">${esc(i.listaNome)} · ${esc(nomeCurto(i.nome))}</span><span class="cap">${esc(i.txt)}</span></a>`).join("")}
      ${g.itens.length > 4 ? `<button class="at-mais" data-grupo="${g.k}">${todos ? "Mostrar menos" : `Ver todos (${g.itens.length})`}</button>` : ""}
      ${!g.itens.length ? `<p class="cap at-v">Nada por aqui.</p>` : ""}</div>`;
  }).join("")}</div>`;
}
const nomeCurto = n => String(n || "").split("|").pop().replace(/^📌\s*/, "").trim();

/* desvios por reunião: colunas empilhadas por origem (Interna, Externa, sem classificação) */
const COR_ORIGEM = { Interna: "var(--s1)", Externa: "var(--s2)", "Sem classificação": "var(--s0)" };
function graficoReunioes(dv) {
  if (!dv.porReuniao.length) return `<p class="cap">Sem registros no período.</p>`;
  const max = Math.max(...dv.porReuniao.map(r => r.total), 1);
  return `<div class="viz"><div class="leg">${dv.origens.map(o => `<span><i style="background:${COR_ORIGEM[o]}"></i>${o}</span>`).join("")}</div>
    <div class="cols">${dv.porReuniao.map(r => `<div class="col" data-tip="${tip(`Reunião de ${brl(r.reuniao)}: ${r.total} desvio(s), ${r.dias} dias de atraso somados`, ...r.partes.filter(p => p.n).map(p => `${p.origem}: ${p.n}`))}">
        <span class="col-v">${r.total}</span>
        <div class="col-b" style="height:${(r.total / max) * 100}%">${r.partes.filter(p => p.n).map(p => `<i style="flex:${p.n};background:${COR_ORIGEM[p.origem]}"></i>`).join("")}</div>
        <span class="col-x">${br(r.reuniao)}</span></div>`).join("")}</div></div>`;
}
function tabelaDesvios(dv) {
  return `<div class="tabela-s"><table class="fl"><thead><tr><th>Reunião</th>${dv.origens.map(o => `<th class="num">${o}</th>`).join("")}<th class="num">Total</th><th class="num">Dias</th></tr></thead><tbody>
    ${dv.porReuniao.map(r => `<tr><td>${brl(r.reuniao)}</td>${r.partes.map(p => `<td class="num">${p.n}</td>`).join("")}<td class="num"><b>${r.total}</b></td><td class="num">${r.dias}</td></tr>`).join("")}</tbody></table></div>`;
}
function barras(lista) {
  if (!lista.length) return `<p class="cap">Sem registros no período.</p>`;
  const max = Math.max(...lista.map(x => x.n), 1);
  return `<div class="hbars">${lista.map(x => `<div class="hb${x.outras ? " outras" : ""}" data-tip="${tip(x.nome, `${x.n} desvio(s) · ${x.dias} dias de atraso somados`)}"><span class="hb-n">${esc(x.nome)}</span><span class="hb-t"><i style="width:${(x.n / max) * 100}%"></i></span><span class="hb-v">${x.n}<small> · ${x.dias} d</small></span></div>`).join("")}</div>`;
}

function blocoRecentes() {
  const todas = S.est.empresas.flatMap(e => e.pastas.flatMap(p => p.listas));
  const rec = ler("app-recentes", []).map(id => todas.find(l => l.id === id)).filter(Boolean).slice(0, 6);
  if (!rec.length) return "";
  return `<section><h3 class="pg-t">Abertos recentemente</h3><div class="cards">${rec.map(l => { const m = metaDe(l); return `<a class="card-l" href="#/l/${l.id}">${m ? `<img src="${LOGO[m.empresa]}" alt="">` : ""}<span><b>${esc(m?.nome || l.curto)}</b><small>${esc([m?.cidade, m?.linha].filter(Boolean).join(" · ") || "Cronograma")}</small></span></a>`; }).join("")}</div></section>`;
}
function blocoLinks() {
  const ls = H.links || [];
  return `<section><h3 class="pg-t">Links úteis${S.eu.admin ? ` <a class="pg-ed" href="#/config/links">Editar</a>` : ""}</h3><div class="cards">${ls.map(l => `<a class="card-l" href="${esc(l.url)}" target="_blank" rel="noopener"><span class="li${l.empresa ? " " + l.empresa : ""}">${esc(l.sigla || "")}</span><span><b>${esc(l.nome)}</b><small>${esc(l.descricao || "")}</small></span></a>`).join("") || `<p class="cap">Nenhum link cadastrado.</p>`}</div></section>`;
}
