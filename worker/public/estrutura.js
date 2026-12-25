/* Estrutura do aplicativo: trilho de ícones com gaveta (abre ao passar o mouse, fixa com >>),
   busca geral e calendário na barra superior. A navegação em si (rotas e páginas) fica em aplicativo.js. */
import { esc, curto } from "./campos.js";
import { S, navegar, secaoAtual, ultimaLista } from "./aplicativo.js";
import * as M from "./motor.js";
import { docsParaBusca } from "./documentos.js";
import { linksUteis } from "./home.js";
import { ic } from "./icones.js";

const $ = s => document.querySelector(s);
const ler = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } };
const grava = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

/* ---------- seções e ícones ---------- */
const I = { inicio: ic("inicio"), cronogramas: ic("cronograma"), registro: ic("registro"), docs: ic("docs"), comite: ic("comite"), pessoas: ic("pessoas"), config: ic("config") };
export const SECOES = [
  { id: "inicio", nome: "Início", rota: "#/inicio" },
  { id: "cronogramas", nome: "Cronogramas" },
  { id: "registro", nome: "Registro de Desvios", rota: "#/registro" },
  { id: "docs", nome: "Documentos", rota: "#/docs" },
  { id: "comite", nome: "Comitê", rota: "#/comite" },
  { id: "pessoas", nome: "Equipe", rota: "#/config/usuarios", pe: true },
  { id: "config", nome: "Configurações", rota: "#/config", pe: true },
];
export const LOGO = { makeit: "/marcas/logo-makeit.svg", gadens: "/marcas/logo-gadens.svg" };
export const FASE_GRUPO = [["DUE", "Due Diligence"], ["DEV", "Desenvolvimento p/ Lançamento"], ["LIB", "Liberação para Obra"], ["OBR", "Em obra"], ["ENT", "Entrega"]];

export function renderTrilho() {
  const sec = secaoAtual();
  const bt = s => `<a class="tr-i" href="${s.rota || "#/l/" + (ultimaLista() || "")}" data-s="${s.id}" aria-label="${s.nome}" aria-current="${sec === s.id ? "page" : "false"}">${I[s.id]}</a>`;
  $("#trilho").innerHTML = `<i class="tr-ind" aria-hidden="true"></i>` + SECOES.filter(s => !s.pe).map(bt).join("") + `<span class="tr-sp"></span>` + SECOES.filter(s => s.pe).map(bt).join("");
  $("#trilho").querySelectorAll(".tr-i").forEach(a => {
    a.onmouseenter = () => abrirGaveta(a.dataset.s, 140);
    a.onmouseleave = () => fecharGaveta(260);
    a.onfocus = () => abrirGaveta(a.dataset.s, 0);
  });
  if (fixa()) pintarGaveta(gavetaSec || sec);
  moverIndicador(false);
}
/* indicador de vidro do trilho: desliza até a seção atual (estica no caminho, como uma gota) */
let indY = null;
export function moverIndicador(animar = true) {
  const tr = $("#trilho"), ind = tr?.querySelector(".tr-ind"), a = tr?.querySelector('.tr-i[aria-current="page"]');
  if (!ind) return;
  if (!a) { ind.style.opacity = 0; return; }
  const y = a.offsetTop, dy = indY == null ? 0 : y - indY;
  ind.style.opacity = 1;
  if (animar && dy && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    ind.animate([{ transform: `translateY(${indY}px) scale(1,1)` }, { transform: `translateY(${indY + dy * .55}px) scale(.86,${1 + Math.min(Math.abs(dy), 180) / 160})`, offset: .45 },
      { transform: `translateY(${y}px) scale(1.06,.94)`, offset: .8 }, { transform: `translateY(${y}px) scale(1,1)` }], { duration: 520, easing: "cubic-bezier(.3,.7,.2,1)" });
  }
  ind.style.transform = `translateY(${y}px)`; indY = y;
}

/* ---------- gaveta ---------- */
let gavetaSec = null, tAbre = 0, tFecha = 0;
const fixa = () => document.documentElement.classList.contains("fixa");
export function aplicarFixa(v = ler("app-fixa", false)) {
  document.documentElement.classList.toggle("fixa", !!v); grava("app-fixa", !!v);
  $("#fixar").dataset.tip = v ? "Recolher a barra lateral" : "Fixar a barra lateral aberta";
  $("#fixar").setAttribute("aria-pressed", !!v);
  if (v) { gavetaSec = secaoAtual(); pintarGaveta(gavetaSec); $("#gaveta").hidden = false; } else $("#gaveta").hidden = true;
}
function abrirGaveta(sec, atraso) {
  clearTimeout(tFecha); clearTimeout(tAbre);
  tAbre = setTimeout(() => { if (gavetaSec !== sec || $("#gaveta").hidden) pintarGaveta(sec); $("#gaveta").hidden = false; }, atraso);
}
function fecharGaveta(atraso) {
  clearTimeout(tAbre); clearTimeout(tFecha);
  tFecha = setTimeout(() => { if (fixa()) { if (gavetaSec !== secaoAtual()) pintarGaveta(secaoAtual()); return; } $("#gaveta").hidden = true; }, atraso);
}
export function atualizarGaveta() { if (!$("#gaveta").hidden) pintarGaveta(fixa() ? secaoAtual() : gavetaSec); }
const gav = document.getElementById("gaveta");
gav.addEventListener("mouseenter", () => { clearTimeout(tFecha); });
gav.addEventListener("mouseleave", () => fecharGaveta(260));
/* clicar num item fecha a gaveta flutuante */
gav.addEventListener("click", ev => { if (ev.target.closest("a[href]") && !fixa()) setTimeout(() => ($("#gaveta").hidden = true), 60); });

function pintarGaveta(sec) {
  gavetaSec = sec;
  const s = SECOES.find(x => x.id === sec); if (!s) return;
  const corpo = { inicio: gInicio, cronogramas: gCronogramas, registro: gRegistro, docs: gDocs, comite: gComite, pessoas: gPessoas, config: gConfig }[sec]();
  gav.innerHTML = `<div class="gv-h"><b>${s.nome}</b></div><div class="gv-b">${corpo}</div>`;
  marcarGaveta();
  gav.querySelector(".gv-busca input")?.addEventListener("input", ev => {
    const q = norm(ev.target.value);
    gav.querySelectorAll("[data-nm]").forEach(a => (a.hidden = q && !a.dataset.nm.includes(q)));
    gav.querySelectorAll(".gv-fase").forEach(f => (f.hidden = q && ![...f.querySelectorAll("[data-nm]")].some(a => !a.hidden)));
  });
  gav.querySelectorAll(".gv-co[data-k]").forEach(b => b.onclick = () => { const ab = ler("app-gav-co", {}); ab[b.dataset.k] = b.getAttribute("aria-expanded") !== "true"; grava("app-gav-co", ab); pintarGaveta(sec); });
}
export function marcarGaveta() {
  const h = location.hash;
  gav.querySelectorAll("a[href]").forEach(a => {
    const hr = a.getAttribute("href"), on = h === hr || (a.dataset.l && h.startsWith(hr + "/"));
    a.classList.toggle("on", !!on);
  });
}
/* dados do Painel de Controle de um cronograma: pelo ID da lista ou, na falta, pelo nome ("Now (Matsu I)" = "Now") */
export function metaDe(l) {
  if (!l) return null;
  const id = l.id || l, por = (S.emp || []).find(e => e.lista === id); if (por) return por;
  const n = norm(String(l.curto || "").replace(/\(.*?\)/g, "")).trim();
  return n ? (S.emp || []).find(e => norm(e.nome) === n) || null : null;
}
export const norm = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/* cronogramas da estrutura, agrupados por incorporadora e fase (fase do Painel de Controle) */
export function cronogramasAgrupados() {
  const out = [];
  for (const e of S.est.empresas) {
    const semMeta = e.empresa === "teste" || e.empresa === "padrao";
    const listas = e.pastas.flatMap(p => p.listas.map(l => ({ ...l, pasta: p.nome, meta: semMeta ? null : metaDe(l) })));
    const grupos = new Map();
    for (const l of listas) {
      const g = e.empresa === "teste" ? "TESTE" : e.empresa === "padrao" ? "P:" + l.pasta : l.meta?.grupo || (/due/i.test(l.pasta) ? "DUE" : "OUT");
      if (!grupos.has(g)) grupos.set(g, []); grupos.get(g).push(l);
    }
    const ordem = [...FASE_GRUPO.map(([k]) => k), "OUT", "TESTE", "P:Make It", "P:Gadens"];
    out.push({ empresa: e.empresa, nome: e.nome, grupos: [...grupos].sort((a, b) => ordem.indexOf(a[0]) - ordem.indexOf(b[0])).map(([k, ls]) => ({
      k, nome: Object.fromEntries(FASE_GRUPO)[k] || (k === "TESTE" ? "Lista de teste" : k.startsWith("P:") ? k.slice(2) : "Outros"), listas: ls.sort((a, b) => a.curto.localeCompare(b.curto, "pt")),
    })) });
  }
  return out;
}
const marca = co => LOGO[co] ? `<img class="mc" src="${LOGO[co]}" alt="">` : `<span class="mc tst">${co === "padrao" ? "P" : "T"}</span>`;
function gCronogramas() { return listaEmpresas(l => `#/l/${l.id}`, true); }
function gRegistro() {
  return `<p class="gv-nota">Pauta das reuniões de terça. Escolha o empreendimento para registrar desvios.</p>` +
    listaEmpresas(l => `#/registro/${S.est.empresas.find(e => e.pastas.some(p => p.listas.includes(l)))?.empresa === "gadens" ? "gadens" : "makeit"}/${l.id}`, false, true);
}
function listaEmpresas(href, comTeste, soReais) {
  const ab = ler("app-gav-co", {});
  let h = `<label class="gv-busca"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/></svg><input placeholder="Filtrar" autocomplete="off"></label>`;
  for (const e of cronogramasAgrupados()) {
    if ((e.empresa === "teste" || e.empresa === "padrao") && (!comTeste || soReais)) continue;
    const k = e.empresa, aberto = ab[k] !== false;
    h += `<button class="gv-co" data-k="${k}" aria-expanded="${aberto}">${marca(e.empresa)}<b>${esc(e.nome)}</b><svg class="cv" viewBox="0 0 12 12"><path d="M4.3 2.1 8.2 6l-3.9 3.9"/></svg></button>`;
    if (!aberto) continue;
    for (const g of e.grupos) {
      h += `<div class="gv-fase"><div class="gv-fn">${esc(g.nome)}</div>`;
      for (const l of g.listas) {
        const orig = S.est.empresas.flatMap(x => x.pastas.flatMap(p => p.listas)).find(x => x.id === l.id);
        h += `<a class="gv-it" href="${href(orig || l)}" data-l="${l.id}" data-nm="${esc(norm(l.curto + " " + (l.meta?.cidade || "") + " " + (l.meta?.bairro || "")))}"><span class="gv-ic co-${k}">${ic("cronogramaEmp")}</span>${esc(l.curto)}${l.meta?.fase ? `<span class="fs" data-tip="${esc(l.meta.faseNome || "")}">${esc(l.meta.fase)}</span>` : ""}</a>`;
      }
      h += `</div>`;
    }
  }
  return h;
}
function gInicio() {
  const rec = ler("app-recentes", []).map(id => S.est.empresas.flatMap(e => e.pastas.flatMap(p => p.listas)).find(l => l.id === id)).filter(Boolean).slice(0, 6);
  return `<a class="gv-it" href="#/inicio">Visão geral</a>
    ${rec.length ? `<div class="gv-fn">Abertos recentemente</div>${rec.map(l => `<a class="gv-it" href="#/l/${l.id}" data-l="${l.id}">${esc(l.curto)}</a>`).join("")}` : ""}
    <div class="gv-fn">Links úteis</div>${(linksUteis() || []).map(l => `<a class="gv-it" href="${l.url}" target="_blank" rel="noopener">${esc(l.nome)}<span class="fs">↗</span></a>`).join("")}`;
}
function gDocs() {
  const rec = ler("app-docs-recentes", []);
  return `<a class="gv-it" href="#/docs">Todos os documentos</a><a class="gv-it" href="#/docs/f/nota">Anotações</a><a class="gv-it" href="#/docs/f/ata">Atas</a>
    <a class="gv-it" href="#/docs/f/ia">Relatórios de IA</a><a class="gv-it" href="#/docs/f/clickup">Docs do ClickUp</a>
    ${rec.length ? `<div class="gv-fn">Abertos recentemente</div>${rec.map(r => `<a class="gv-it" href="${esc(r.h)}">${esc(r.nome)}</a>`).join("")}` : ""}`;
}
function gComite() {
  const mes = co => ler("cmt-mes-" + co, null) || (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; })();
  return `<div class="gv-fn">Levantamento mensal</div><a class="gv-it" href="#/comite/makeit/${mes("makeit")}" data-l="1">Make It</a><a class="gv-it" href="#/comite/gadens/${mes("gadens")}" data-l="1">Gadens</a>`;
}
function gPessoas() {
  return `<p class="gv-nota">Pessoas com acesso ao aplicativo.</p>` + (S.usuarios || []).map(u => `<a class="gv-it gv-p" href="#/config/usuarios">${u.foto ? `<img class="av" src="${esc(u.foto)}" alt="">` : `<span class="av" style="--c:${esc(u.cor || "#8E8E93")}">${esc((u.nome || u.email).split(/\s+/).map(x => x[0]).slice(0, 2).join("").toUpperCase())}</span>`}${esc(u.nome || u.email.split("@")[0])}${u.cargo ? `<span class="fs">${esc(u.cargo)}</span>` : ""}</a>`).join("");
}
function gConfig() { return CONFIG.map(c => `<a class="gv-it" href="#/config/${c.id}">${esc(c.nome)}</a>`).join(""); }

export const CONFIG = [
  { id: "usuarios", nome: "Usuários" },
  { id: "empreendimentos", nome: "Empreendimentos" },
  { id: "dias", nome: "Dias não úteis" },
  { id: "links", nome: "Links úteis" },
  { id: "rotinas", nome: "Rotinas e snapshots" },
  { id: "versoes", nome: "Histórico de versões" },
  { id: "historico", nome: "Registro de alterações" },
];

/* ---------- busca geral ---------- */
const PAGINAS = [
  { nome: "Início", href: "#/inicio" }, { nome: "Registro de Desvios", href: "#/registro" }, { nome: "Documentos", href: "#/docs" }, { nome: "Levantamento do comitê", href: "#/comite" },
  ...CONFIG.map(c => ({ nome: c.nome, href: "#/config/" + c.id, sub: "Configurações" })),
];
let selBusca = 0;
function resultados(q) {
  const n = norm(q).trim(); if (!n) return [];
  const tem = s => norm(s).includes(n);
  const out = [];
  for (const e of S.est.empresas) for (const p of e.pastas) for (const l of p.listas) {
    const m = e.empresa === "teste" || e.empresa === "padrao" ? null : metaDe(l);
    if (tem(l.curto) || tem(l.nome) || (m && (tem(m.cidade) || tem(m.bairro) || tem(m.linha))))
      out.push({ g: "Cronogramas", nome: l.curto, sub: [m?.cidade, m?.bairro, m?.linha].filter(Boolean).join(" · ") || p.nome, href: `#/l/${l.id}`, co: e.empresa });
  }
  if (S.lista) {
    for (const t of S.lista.tarefas) if (tem(t.nome)) {
      const pai = t.pai && S.lista.m.porId.get(t.pai);
      out.push({ g: "Etapas e tarefas · " + S.lista.lista.curto, nome: curto(t.nome), sub: pai ? "em " + curto(pai.nome) : "Etapa", href: `#/l/${S.lista.lista.id}${S.visAtual && S.visAtual !== "padrao" ? "/v/" + S.visAtual : ""}/t/${t.id}`, st: t.status?.cor });
    }
  }
  for (const d of docsParaBusca()) if (tem(d.texto)) out.push({ g: "Documentos", nome: d.nome, sub: d.sub, href: d.href, doc: true });
  for (const pg of PAGINAS) if (tem(pg.nome)) out.push({ g: "Páginas", nome: pg.nome, sub: pg.sub || "", href: pg.href });
  for (const l of linksUteis() || []) if (tem(l.nome) || tem(l.descricao || "")) out.push({ g: "Links úteis", nome: l.nome, sub: l.descricao || "", href: l.url });
  return out.slice(0, 40);
}
function pintarBusca() {
  const q = $("#buscaGi").value, rs = resultados(q);
  let pop = $("#buscaPop");
  if (!q.trim()) { pop?.remove(); return; }
  if (!pop) { pop = document.createElement("div"); pop.id = "buscaPop"; pop.className = "busca-pop"; $("#buscaG").append(pop); }
  selBusca = Math.min(selBusca, Math.max(0, rs.length - 1));
  let g = null, h = "";
  rs.forEach((r, i) => {
    if (r.g !== g) { g = r.g; h += `<div class="bp-g">${esc(g)}</div>`; }
    h += `<a class="bp-i${i === selBusca ? " sel" : ""}" href="${esc(r.href)}" data-i="${i}">${r.co ? marca(r.co) : r.st ? `<i class="bp-st" style="--c:${r.st}"></i>` : `<i class="bp-pg"></i>`}<span><b>${esc(r.nome)}</b>${r.sub ? `<small>${esc(r.sub)}</small>` : ""}</span></a>`;
  });
  pop.innerHTML = h || `<p class="bp-v">Nada encontrado para “${esc(q)}”.${S.lista ? "" : " Abra um cronograma para buscar também nas tarefas dele."}</p>`;
  pop.querySelectorAll(".bp-i").forEach(a => a.onmousedown = ev => { ev.preventDefault(); irBusca(a.getAttribute("href")); });
}
function irBusca(href) { if (/^https?:/.test(href)) { open(href, "_blank", "noopener"); $("#buscaGi").value = ""; $("#buscaPop")?.remove(); return; } $("#buscaGi").value = ""; $("#buscaPop")?.remove(); $("#buscaGi").blur(); location.hash = href; }
export function ligarBusca() {
  const i = $("#buscaGi");
  i.oninput = () => { selBusca = 0; pintarBusca(); };
  i.onfocus = pintarBusca;
  i.onblur = () => setTimeout(() => $("#buscaPop")?.remove(), 120);
  i.onkeydown = ev => {
    const its = [...document.querySelectorAll("#buscaPop .bp-i")];
    if (ev.key === "ArrowDown" || ev.key === "ArrowUp") { ev.preventDefault(); selBusca = (selBusca + (ev.key === "ArrowDown" ? 1 : -1) + its.length) % Math.max(1, its.length); pintarBusca(); document.querySelector("#buscaPop .sel")?.scrollIntoView({ block: "nearest" }); }
    else if (ev.key === "Enter" && its[selBusca]) { ev.preventDefault(); irBusca(its[selBusca].getAttribute("href")); }
    else if (ev.key === "Escape") { i.value = ""; $("#buscaPop")?.remove(); i.blur(); ev.stopPropagation(); }
  };
  addEventListener("keydown", ev => { if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === "k") { ev.preventDefault(); i.focus(); i.select(); } });
}

/* ---------- data de hoje e calendário ---------- */
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const SEM = ["D", "S", "T", "Q", "Q", "S", "S"];
export const hojeISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
let FER = null;
export async function recarregarFeriados() { FER = null; return feriados(); }
export async function feriados() { if (FER) return FER; try { const r = await fetch("/api/feriados", { cache: "no-store" }); FER = r.ok ? await r.json() : []; } catch { FER = []; } return FER; }
export function pintarHoje() {
  const d = new Date();
  const dia = d.toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "");
  $("#hojeBtn").innerHTML = `${dia[0].toUpperCase() + dia.slice(1)}. ${d.toLocaleDateString("pt-BR")}${ic("chevUp", "cv-up")}`;
}
export function ligarCalendario() {
  pintarHoje(); setInterval(pintarHoje, 60000);
  $("#hojeBtn").onclick = async ev => {
    if ($("#calPop")) { $("#calPop").remove(); return; }
    ev.stopPropagation();
    const pop = document.createElement("div"); pop.id = "calPop"; pop.className = "cal-pop"; pop.setAttribute("role", "dialog"); pop.setAttribute("aria-label", "Calendário");
    document.body.append(pop);
    const h = hojeISO(); let ano = +h.slice(0, 4), mes = +h.slice(5, 7) - 1;
    const fer = await feriados();
    const pinta = () => {
      const cal = new M.Calendario(fer, S.lista?.info?.empresa === "gadens" ? "gadens" : null);
      const ini = new Date(ano, mes, 1), dias = new Date(ano, mes + 1, 0).getDate(), pre = ini.getDay();
      let g = SEM.map(s => `<span class="cw">${s}</span>`).join("");
      for (let i = 0; i < pre; i++) g += `<span></span>`;
      const doMes = [];
      for (let d = 1; d <= dias; d++) {
        const iso = `${ano}-${String(mes + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`, mot = cal.motivo(iso), fer = mot && mot !== "sábado" && mot !== "domingo";
        if (fer) doMes.push([d, mot]);
        g += `<span class="cd${iso === h ? " hj" : ""}${mot ? " nu" : ""}${fer ? " fe" : ""}"${fer ? ` data-tip="${esc(mot)}"` : ""}>${d}</span>`;
      }
      pop.innerHTML = `<div class="cal-h"><button class="btn icon" data-m="-1" aria-label="Mês anterior">‹</button><b>${MESES[mes]} ${ano}</b><button class="btn icon" data-m="1" aria-label="Próximo mês">›</button></div>
        <div class="cal-g">${g}</div>
        ${doMes.length ? `<div class="cal-f">${doMes.map(([d, n]) => `<div><b>${d}</b> ${esc(n)}</div>`).join("")}</div>` : ""}
        <div class="cal-p"><span class="cap">Hachurado: dia não útil${S.lista ? " para " + (S.lista.info.empresa === "gadens" ? "a Gadens" : "a Make It") : ""}</span><button class="btn" data-hoje>Hoje</button></div>`;
      pop.querySelectorAll("[data-m]").forEach(b => b.onclick = () => { mes += +b.dataset.m; if (mes < 0) { mes = 11; ano--; } if (mes > 11) { mes = 0; ano++; } pinta(); });
      pop.querySelector("[data-hoje]").onclick = () => { ano = +h.slice(0, 4); mes = +h.slice(5, 7) - 1; pinta(); };
    };
    pinta();
    const r = $("#hojeBtn").getBoundingClientRect();
    if (r.top > innerHeight / 2) pop.style.bottom = innerHeight - r.top + 8 + "px"; else pop.style.top = r.bottom + 8 + "px";
    pop.style.right = Math.max(8, innerWidth - r.right) + "px";
    const fora = e => { if (!pop.contains(e.target) && e.target !== $("#hojeBtn")) { pop.remove(); document.removeEventListener("mousedown", fora); } };
    setTimeout(() => document.addEventListener("mousedown", fora), 0);
  };
}
