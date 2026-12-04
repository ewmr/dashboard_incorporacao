/* Aplicativo da área da GPI: estrutura, navegação, perfil, visualizações salvas. Leitura dos cronogramas do ClickUp. */
import { esc, tip, avatar, br } from "./campos.js";
import { renderLista, configPadrao } from "./lista.js";
import { abrirDetalhe, fecharDetalhe } from "./detalhe.js";
import { renderGantt, configGantt, rascunhoAtivo, descartarRascunho, R } from "./cronograma.js";

const $ = s => document.querySelector(s);
export const S = { gEditando: false, eu: null, usuarios: [], est: null, lista: null, vis: [], visAtual: "padrao", cfg: null, cfgBase: null, tarefa: null };

/* ---------- utilidades ---------- */
export async function api(caminho, op = {}) {
  const r = await fetch("/api/app" + caminho, { ...op, headers: { ...(op.body ? { "content-type": "application/json" } : {}), ...(op.method && op.method !== "GET" ? { "X-GPI": "1" } : {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.erro || "HTTP " + r.status); e.status = r.status; e.dados = j; throw e; }
  return j;
}
export function toast(t) { const el = $("#toast"); el.textContent = t; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (el.hidden = true), 2800); }
const tipEl = $("#tip");
document.addEventListener("mouseover", ev => { const el = ev.target.closest?.("[data-tip]"); if (!el || !el.dataset.tip) { tipEl.hidden = true; return; } tipEl.textContent = el.dataset.tip; tipEl.hidden = false; });
document.addEventListener("mousemove", ev => { if (tipEl.hidden) return; const w = tipEl.offsetWidth, h = tipEl.offsetHeight; tipEl.style.left = Math.min(ev.clientX + 14, innerWidth - w - 8) + "px"; tipEl.style.top = (ev.clientY + 18 + h > innerHeight ? ev.clientY - h - 12 : ev.clientY + 18) + "px"; });

/* menu suspenso ancorado num botão; fecha ao clicar fora ou com Esc */
export function menu(ancora, html, ligar) {
  fecharMenu();
  const m = document.createElement("div"); m.className = "menu"; m.id = "menu"; m.innerHTML = html; document.body.append(m);
  const r = ancora.getBoundingClientRect();
  m.style.top = Math.min(r.bottom + 6, innerHeight - m.offsetHeight - 12) + "px";
  m.style.left = Math.max(8, Math.min(r.left, innerWidth - m.offsetWidth - 8)) + "px";
  ligar?.(m);
  setTimeout(() => document.addEventListener("mousedown", fora), 0);
  return m;
}
function fora(ev) { const m = $("#menu"); if (m && !m.contains(ev.target)) fecharMenu(); }
export function fecharMenu() { $("#menu")?.remove(); document.removeEventListener("mousedown", fora); }
addEventListener("keydown", ev => { if (ev.key !== "Escape") return; if ($("#menu")) fecharMenu(); else if ($("#folha")) fecharFolha(); else if (S.tarefa) navegar({ tarefa: null }); });
export function folha(html, ligar) {
  fecharFolha();
  const d = document.createElement("div"); d.id = "folha";
  d.innerHTML = `<div class="scrim" style="z-index:50"></div><section class="folha" role="dialog" aria-modal="true">${html}</section>`;
  document.body.append(d); d.querySelector(".scrim").onclick = fecharFolha; ligar?.(d.querySelector(".folha"));
}
export function fecharFolha() { $("#folha")?.remove(); }

/* ---------- endereço: #/l/<lista>[/v/<visualização>][/t/<tarefa>] ---------- */
function rota() {
  const h = location.hash.replace(/^#\/?/, "").split("/"), r = {};
  for (let i = 0; i < h.length - 1; i += 2) r[{ l: "lista", v: "vis", t: "tarefa" }[h[i]]] = h[i + 1];
  return r;
}
export function navegar(mud) {
  const r = { ...rota(), ...mud };
  if (mud.lista && mud.lista !== rota().lista) { delete r.vis; delete r.tarefa; }
  location.hash = "#/" + [["l", r.lista], ["v", r.vis], ["t", r.tarefa]].filter(([, v]) => v).map(([k, v]) => k + "/" + v).join("/");
}
addEventListener("hashchange", aplicarRota);

async function aplicarRota() {
  const r = rota();
  if (!r.lista) { const ult = (() => { try { return localStorage.getItem("app-lista"); } catch { return null; } })(); const prim = primeiraLista(); navegar({ lista: listaExiste(ult) ? ult : prim }); return; }
  if (S.lista && S.lista.lista.id !== r.lista && rascunhoAtivo()) {
    if (!confirm(`Há ${R.datas.size + R.pred.size} alteração(ões) pendente(s) no Gantt de ${S.lista.lista.curto}. Sair e descartar?`)) { history.back(); return; }
  }
  if (!S.lista || S.lista.lista.id !== r.lista) { descartarRascunho(); await carregarLista(r.lista); }
  if (!S.lista) return;
  const vis = r.vis || "padrao";
  if (vis !== S.visAtual || !S.cfg) escolherVisualizacao(vis);
  renderTopo(); renderVisao();
  if (r.tarefa && r.tarefa !== S.tarefa) abrirDetalhe(r.tarefa);
  if (!r.tarefa && S.tarefa) fecharDetalhe();
  marcarLateral();
}
const todasListas = () => S.est.empresas.flatMap(e => e.pastas.flatMap(p => p.listas.map(l => ({ ...l, empresa: e.empresa, grupo: e.nome, pasta: p.nome }))));
const listaExiste = id => id && todasListas().some(l => l.id === id);
const primeiraLista = () => todasListas()[0]?.id;

export function renderVisao() { (S.cfg?.tipo === "gantt" ? renderGantt : renderLista)(); }
/* depois de gravar: a lista relida do ClickUp vira a lista da tela */
export function aplicarListaNova(d) { const info = S.lista.info; S.lista = { ...d, info }; S.lista.m = modelo(d); renderTopo(); renderVisao(); if (S.tarefa) abrirDetalhe(S.tarefa, true); }
addEventListener("beforeunload", ev => { if (rascunhoAtivo()) { ev.preventDefault(); ev.returnValue = ""; } });

/* ---------- dados ---------- */
export function modelo(d) {
  const porId = new Map(d.tarefas.map(t => [t.id, t])), filhos = new Map();
  for (const t of d.tarefas) if (t.pai && porId.has(t.pai)) { if (!filhos.has(t.pai)) filhos.set(t.pai, []); filhos.get(t.pai).push(t.id); }
  return {
    porId, filhos,
    etapas: d.tarefas.filter(t => !t.pai || !porId.has(t.pai)),
    defs: new Map(d.campos.map(c => [c.id, c])),
    campos: d.campos,
    statuses: d.lista.statuses,
    ordemStatus: new Map(d.lista.statuses.map(s => [s.nome, s.ordem])),
  };
}
async function carregarLista(id, fresco = false) {
  $("#conteudo").innerHTML = `<p class="empty" style="padding:22px">Lendo o cronograma no ClickUp…</p>`;
  try {
    const [d, vis] = await Promise.all([api(`/lista/${id}${fresco ? "?fresco=1" : ""}`), api(`/visualizacoes?lista=${id}`)]);
    S.lista = d; S.lista.m = modelo(d); S.vis = vis; S.visAtual = null; S.cfg = null;
    document.documentElement.dataset.co = d.info.empresa === "gadens" ? "gadens" : "makeit";
    try { localStorage.setItem("app-lista", id); } catch {}
  } catch (e) {
    S.lista = null;
    $("#conteudo").innerHTML = `<p class="msg err" style="margin:22px">Não foi possível ler este cronograma: ${esc(e.message)}</p>`;
  }
}
export async function recarregar() { const id = S.lista?.lista.id; if (!id) return;
  if (rascunhoAtivo()) { if (!confirm("Ler de novo descarta as alterações pendentes do Gantt. Continuar?")) return; descartarRascunho(); } const vis = S.visAtual; await carregarLista(id, true); escolherVisualizacao(vis); renderTopo(); renderVisao(); if (S.tarefa) abrirDetalhe(S.tarefa, true); toast("Dados lidos agora do ClickUp."); }

/* ---------- visualizações (salvas e compartilhadas) ---------- */
export function escolherVisualizacao(id) {
  const v = S.vis.find(x => String(x.id) === String(id));
  S.visAtual = v ? String(v.id) : id === "gantt" ? "gantt" : "padrao";
  const gantt = v ? v.tipo === "gantt" : id === "gantt";
  const padrao = gantt ? configGantt(S.lista.m) : configPadrao(S.lista.m);
  S.cfg = structuredClone(v ? { ...padrao, ...v.config, tipo: padrao.tipo } : padrao);
  S.cfgBase = JSON.stringify(S.cfg);
}
/* busca e Etapas expandidas mudam a toda hora: não contam como mudança da visualização */
const estavel = c => JSON.stringify({ ...c, busca: "", expandidos: [] });
export const modificada = () => S.cfgBase != null && estavel(S.cfg) !== estavel(JSON.parse(S.cfgBase));
export function mudouConfig() { renderTopo(); renderVisao(); }

async function salvarVisualizacao(nova) {
  const atual = S.vis.find(x => String(x.id) === S.visAtual);
  let nome = atual?.nome;
  if (nova || !atual) { nome = prompt("Nome da nova visualização (fica visível para toda a equipe):", atual ? atual.nome + " (cópia)" : S.cfg.tipo === "gantt" ? "Meu Gantt" : "Minha lista"); if (!nome) return; }
  const corpo = JSON.stringify({ nome, lista: S.lista.lista.id, tipo: S.cfg.tipo === "gantt" ? "gantt" : "lista", config: { ...S.cfg, busca: "" } });
  try {
    const v = nova || !atual ? await api("/visualizacoes", { method: "POST", body: corpo }) : await api("/visualizacoes/" + atual.id, { method: "PUT", body: corpo });
    S.vis = await api(`/visualizacoes?lista=${S.lista.lista.id}`);
    S.cfgBase = JSON.stringify(S.cfg); toast(`Visualização "${v.nome}" salva para todos.`); navegar({ vis: String(v.id) }); renderTopo();
  } catch (e) { toast("Não foi possível salvar: " + e.message); }
}
async function excluirVisualizacao() {
  const v = S.vis.find(x => String(x.id) === S.visAtual); if (!v || !confirm(`Excluir a visualização "${v.nome}" para todos?`)) return;
  try { await api("/visualizacoes/" + v.id, { method: "DELETE" }); S.vis = S.vis.filter(x => x !== v); navegar({ vis: v.tipo === "gantt" ? "gantt" : null }); toast("Visualização excluída."); } catch (e) { toast(e.message); }
}

/* ---------- barra lateral ---------- */
const DGP = '<svg class="dgp" viewBox="-14 -14 516 481" aria-hidden="true"><path fill="currentColor" d="M256.6 202.6h-68.1c0-36.6 30.5-66.3 68.1-66.3h115.1l-36.6 35.7 42.6 41.5L487 106.8 377.6.2 335 41.7l36.9 35.9H256.6c-70.8 0-128.3 56.1-128.3 125h0C57.6 202.6 0 258.7 0 327.6v125.1h60.2V327.6c0-36.6 30.5-66.3 68.1-66.3h128.3c37.5 0 68.1 29.8 68.1 66.3s-30.5 66.3-68.1 66.3c-37.5 0-68.1-29.8-68.1-66.3v-40.6h-60.2v40.6c0 68.9 57.6 125 128.3 125s128.3-56.1 128.3-125-57.5-125-128.3-125"/></svg>';
const TRI = '<svg viewBox="0 0 12 12"><path d="M4.3 2.1 8.2 6l-3.9 3.9"/></svg>';
const LISTA_ICO = '<svg viewBox="0 0 16 16"><path d="M3 4h10M3 8h10M3 12h6"/></svg>';
function renderLateral() {
  const abertos = (() => { try { return JSON.parse(localStorage.getItem("app-pastas") || "{}"); } catch { return {}; } })();
  const COR = { makeit: "#FF9100", gadens: "#0060AF", teste: "#8E8E93" };
  let h = `<div class="lat-h">${DGP}<b>Área da GPI</b></div>
    <label class="lat-busca"><svg viewBox="0 0 16 16"><circle cx="7" cy="7" r="4.5"/><path d="m10.5 10.5 3 3"/></svg><input id="latBusca" placeholder="Buscar cronograma" autocomplete="off"></label>`;
  for (const e of S.est.empresas) {
    h += `<div class="lat-sec"><span class="co" style="--c:${COR[e.empresa]}"></span>${esc(e.nome)}</div>`;
    for (const p of e.pastas) {
      const k = e.empresa + ":" + p.id, ab = abertos[k] !== false;
      h += `<button class="lat-it pasta" data-p="${k}" aria-expanded="${ab}">${TRI}${esc(p.nome)}<span class="n">${p.listas.length}</span></button>`;
      if (ab) for (const l of p.listas) h += `<a class="lat-it l" href="#/l/${l.id}" data-l="${l.id}" data-nm="${esc(l.curto.toLowerCase())}"><span class="ico">${LISTA_ICO}</span>${esc(l.curto)}${l.tarefas != null ? `<span class="n">${l.tarefas}</span>` : ""}</a>`;
    }
  }
  h += `<div class="lat-pe">
    <a class="lat-it" href="/registro"><span class="ico">${LISTA_ICO}</span>Registro de Desvios</a>
    <a class="lat-it" href="/analise.html#calendario"><span class="ico">${LISTA_ICO}</span>Dias não úteis</a>
    <a class="lat-it" href="/analise.html#vinculos"><span class="ico">${LISTA_ICO}</span>Vínculos e simulação</a></div>`;
  $("#lat").innerHTML = h;
  $("#lat").querySelectorAll(".pasta").forEach(b => b.onclick = () => { abertos[b.dataset.p] = b.getAttribute("aria-expanded") !== "true"; try { localStorage.setItem("app-pastas", JSON.stringify(abertos)); } catch {} renderLateral(); marcarLateral(); });
  $("#latBusca").oninput = ev => { const q = ev.target.value.trim().toLowerCase(); $("#lat").querySelectorAll(".lat-it.l").forEach(a => a.hidden = q && !a.dataset.nm.includes(q)); };
}
function marcarLateral() { document.querySelectorAll(".lat-it.l").forEach(a => a.classList.toggle("on", a.dataset.l === S.lista?.lista.id)); }

/* ---------- barra superior: migalha, título, abas de visualização ---------- */
function renderTopo() {
  const d = S.lista; if (!d) return;
  const at = new Date(d.lidoEm), mod = modificada(), vAtual = S.vis.find(x => String(x.id) === S.visAtual);
  $("#topo").innerHTML = `
    <div class="tb-1"><span class="migalha">${esc(d.info.grupo)} › ${esc(d.info.pasta)}</span>
      <button class="tb-dados" id="ler" data-tip="Ler de novo agora do ClickUp">Lido às ${at.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })} <svg viewBox="0 0 24 24"><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4.5v4h-4"/></svg></button></div>
    <div class="tb-2"><h1>${esc(d.lista.curto)}<a class="btn icon" href="https://app.clickup.com/9013344143/v/li/${esc(d.lista.id)}" target="_blank" rel="noopener" data-tip="Abrir no ClickUp" style="text-decoration:none">↗</a></h1></div>
    <nav class="abas" role="tablist">
      <button class="aba" role="tab" data-v="padrao" aria-selected="${S.visAtual === "padrao"}">${ICO_V.lista}Lista${S.visAtual === "padrao" && mod ? '<i class="mod"></i>' : ""}</button>
      <button class="aba" role="tab" data-v="gantt" aria-selected="${S.visAtual === "gantt"}">${ICO_V.gantt}Gantt${S.visAtual === "gantt" && mod ? '<i class="mod"></i>' : ""}</button>
      ${S.vis.map(v => `<button class="aba" role="tab" data-v="${v.id}" aria-selected="${String(v.id) === S.visAtual}" data-tip="${tip("Criada por " + (nomeDe(v.criado_por)), v.atualizado_por && v.atualizado_em !== v.criado_em ? "Alterada por " + nomeDe(v.atualizado_por) + " em " + br(v.atualizado_em.slice(0, 10)) : "")}">${ICO_V[v.tipo] || ICO_V.lista}${esc(v.nome)}${String(v.id) === S.visAtual && mod ? '<i class="mod"></i>' : ""}</button>`).join("")}
      ${mod ? `<span style="margin-left:auto;display:flex;gap:6px;padding-bottom:5px">${vAtual ? `<button class="btn" id="salvar">Salvar para todos</button>` : ""}<button class="btn primary" id="salvarNova">Salvar como nova visualização</button><button class="btn" id="descartar">Descartar</button></span>`
        : vAtual ? `<span style="margin-left:auto;padding-bottom:5px"><button class="btn icon" id="exclVis" data-tip="Excluir esta visualização">🗑</button></span>` : ""}
    </nav>`;
  $("#ler").onclick = recarregar;
  $("#topo").querySelectorAll(".aba[data-v]").forEach(b => b.onclick = () => navegar({ vis: b.dataset.v === "padrao" ? null : b.dataset.v }));
  $("#salvar")?.addEventListener("click", () => salvarVisualizacao(false));
  $("#salvarNova")?.addEventListener("click", () => salvarVisualizacao(true));
  $("#descartar")?.addEventListener("click", () => { S.cfg = JSON.parse(S.cfgBase); mudouConfig(); });
  $("#exclVis")?.addEventListener("click", excluirVisualizacao);
  requestAnimationFrame(medir);
}
const ICO_V = {
  lista: '<svg viewBox="0 0 16 16" class="iv"><path d="M3 4h10M3 8h10M3 12h7"/></svg>',
  gantt: '<svg viewBox="0 0 16 16" class="iv"><path d="M3 4h5M5.5 8h6M8 12h5"/></svg>',
};
function medir() { const t = $("#topo"), c = document.querySelector(".ctrl"); if (t) document.documentElement.style.setProperty("--tb-h", t.offsetHeight + "px"); if (c) document.documentElement.style.setProperty("--ctrl-h", c.offsetHeight + "px"); }
addEventListener("resize", medir);
export const nomeDe = email => S.usuarios.find(u => u.email === email)?.nome || (email || "").split("@")[0] || "—";

/* ---------- perfil (conta sobre o Cloudflare Access) ---------- */
const CORES = ["#FF9100", "#0060AF", "#AF52DE", "#34C759", "#FF3B30", "#5856D6", "#00C7BE", "#8E8E93"];
function eu() { const p = S.eu.perfil; return { nome: p?.nome || S.eu.email.split("@")[0], foto: p?.foto, cor: p?.cor || "#8E8E93" }; }
function renderEu() { $("#eu").innerHTML = `${avatar(eu())}<b>${esc(eu().nome)}</b>`; }
export function editarPerfil(primeira) {
  const p = S.eu.perfil || {}; let foto = p.foto || null, cor = p.cor || CORES[0];
  const sugestao = S.eu.email.split("@")[0].split(/[._-]/).filter(Boolean).map(x => x[0].toUpperCase() + x.slice(1)).join(" ");
  folha(`<h2>${primeira ? "Bem-vindo à área da GPI" : "Minha conta"}</h2>
    ${primeira ? `<p class="muted" style="margin:0">Crie seu perfil. Ele aparece para a equipe nas visualizações que você salvar e nos registros que fizer.</p>` : ""}
    <div class="foto"><span id="pfAv"></span><div style="display:flex;flex-direction:column;gap:6px"><label class="btn" style="cursor:pointer">Escolher foto<input type="file" id="pfFoto" accept="image/*" hidden></label><button class="btn" id="pfTira" type="button">Remover foto</button></div></div>
    <label>Nome<input type="text" id="pfNome" maxlength="80" value="${esc(p.nome || sugestao)}"></label>
    <label>Cargo ou área<input type="text" id="pfCargo" maxlength="80" value="${esc(p.cargo || "")}" placeholder="Ex.: Gestão de Projetos de Incorporação"></label>
    <label>Cor (sem foto)<span class="cores">${CORES.map(c => `<button type="button" style="--c:${c}" data-c="${c}" aria-pressed="${c === cor}"></button>`).join("")}</span></label>
    <p class="cap" style="margin:0">Entrando como ${esc(S.eu.email)} · <a href="/cdn-cgi/access/logout">Sair</a></p>
    <div class="acts">${primeira ? "" : `<button class="btn" id="pfCancela">Cancelar</button>`}<button class="btn primary" id="pfOk">Salvar</button></div>`, f => {
    const pinta = () => f.querySelector("#pfAv").innerHTML = avatar({ nome: f.querySelector("#pfNome").value, foto, cor }, "xg");
    pinta(); f.querySelector("#pfNome").oninput = pinta;
    f.querySelectorAll(".cores button").forEach(b => b.onclick = () => { cor = b.dataset.c; f.querySelectorAll(".cores button").forEach(x => x.setAttribute("aria-pressed", x === b)); pinta(); });
    f.querySelector("#pfTira").onclick = () => { foto = null; pinta(); };
    f.querySelector("#pfFoto").onchange = async ev => { const arq = ev.target.files[0]; if (!arq) return; foto = await reduzir(arq, 256); pinta(); };
    f.querySelector("#pfCancela")?.addEventListener("click", fecharFolha);
    f.querySelector("#pfOk").onclick = async () => {
      try { const r = await api("/perfil", { method: "PUT", body: JSON.stringify({ nome: f.querySelector("#pfNome").value, cargo: f.querySelector("#pfCargo").value, cor, foto }) });
        S.eu.perfil = r.perfil; S.usuarios = await api("/usuarios"); renderEu(); fecharFolha(); toast("Perfil salvo."); } catch (e) { toast(e.message); }
    };
  });
}
/* reduz a foto no navegador para um quadrado JPEG (cabe folgado no D1) */
function reduzir(arq, lado) {
  return new Promise((ok, falha) => {
    const img = new Image(); img.onload = () => {
      const c = document.createElement("canvas"); c.width = c.height = lado; const x = c.getContext("2d");
      const s = Math.min(img.width, img.height); x.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, lado, lado);
      ok(c.toDataURL("image/jpeg", .85)); URL.revokeObjectURL(img.src);
    }; img.onerror = falha; img.src = URL.createObjectURL(arq);
  });
}

/* ---------- início ---------- */
$("#tema").onclick = () => { const t = document.documentElement.dataset.theme === "dark" ? "light" : "dark"; document.documentElement.dataset.theme = t; try { localStorage.setItem("dash-tema", t); } catch {} };
$("#eu").onclick = () => editarPerfil(false);
(async () => {
  try { [S.eu, S.usuarios, S.est] = await Promise.all([api("/perfil"), api("/usuarios"), api("/estrutura")]); }
  catch (e) { $("#conteudo").innerHTML = `<p class="msg err" style="margin:22px">${e.status === 401 ? "Acesso não autorizado: entre pelo Cloudflare Access com um e-mail autorizado." : "Não foi possível abrir o aplicativo: " + esc(e.message)}</p>`; return; }
  renderEu(); renderLateral();
  if (!S.eu.perfil) editarPerfil(true);
  aplicarRota();
})();
