/* Aplicativo da área da GPI: rotas, páginas, perfil e visualizações salvas. Leitura dos cronogramas do ClickUp.
   A estrutura (trilho de ícones, gaveta, busca geral, calendário) fica em estrutura.js. */
import { esc, tip, avatar, br } from "./campos.js";
import { metaDe, renderTrilho, aplicarFixa, atualizarGaveta, marcarGaveta, ligarBusca, ligarCalendario, LOGO, LINKS, CONFIG, feriados } from "./estrutura.js";
import { renderLista, configPadrao } from "./lista.js";
import { abrirDetalhe, fecharDetalhe } from "./detalhe.js";
import { renderGantt, configGantt, rascunhoAtivo, descartarRascunho, nPendentes } from "./cronograma.js";
import { renderQuadro, configQuadro } from "./quadro.js";
import { renderVinculos, configVinculos } from "./vinculos.js";

const $ = s => document.querySelector(s);
export const S = { gEditando: false, eu: null, usuarios: [], est: null, emp: [], lista: null, vis: [], visAtual: "padrao", cfg: null, cfgBase: null, tarefa: null };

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
document.addEventListener("mousedown", () => { tipEl.hidden = true; }, true);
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

/* ---------- endereço ----------
   #/l/<lista>[/v/<visualização>][/t/<tarefa>]   cronograma
   #/inicio · #/registro[/<empresa>/<lista>] · #/docs · #/config[/<seção>] */
const partes = () => location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
function rota() {
  const h = partes(), r = {};
  if (h[0] !== "l") return r;
  for (let i = 0; i < h.length - 1; i += 2) r[{ l: "lista", v: "vis", t: "tarefa" }[h[i]]] = h[i + 1];
  return r;
}
export function secaoAtual() { const p = partes()[0]; return p === "l" || !p ? "cronogramas" : ["inicio", "registro", "docs", "config"].includes(p) ? p : "cronogramas"; }
export const ultimaLista = () => { const u = (() => { try { return localStorage.getItem("app-lista"); } catch { return null; } })(); return listaExiste(u) ? u : S.est ? primeiraLista() : u; };
export function navegar(mud) {
  const r = { ...rota(), ...mud };
  if (mud.lista && mud.lista !== rota().lista) { delete r.vis; delete r.tarefa; }
  location.hash = "#/" + [["l", r.lista], ["v", r.vis], ["t", r.tarefa]].filter(([, v]) => v).map(([k, v]) => k + "/" + v).join("/");
}
addEventListener("hashchange", aplicarRota);

let hashAnterior = location.hash;
async function aplicarRota() {
  const sec = secaoAtual(), r = rota();
  if (sec === "cronogramas" && !r.lista) { location.replace("#/l/" + ultimaLista()); return; }
  const saindo = S.lista && rascunhoAtivo() && (sec !== "cronogramas" || S.lista.lista.id !== r.lista);
  if (saindo) {
    if (!confirm(`Há ${nPendentes()} alteração(ões) pendente(s) no Gantt de ${S.lista.lista.curto}. Sair e descartar?`)) { history.replaceState(null, "", hashAnterior); return; }
    descartarRascunho();
  }
  hashAnterior = location.hash;
  document.documentElement.dataset.sec = sec;
  renderTrilho(); atualizarGaveta();
  if (sec !== "cronogramas") { if (S.tarefa) fecharDetalhe(); renderPagina(sec, partes().slice(1)); marcarGaveta(); return; }
  if (!S.lista || S.lista.lista.id !== r.lista) { descartarRascunho(); await carregarLista(r.lista); }
  if (!S.lista) return;
  const vis = r.vis || "padrao";
  if (vis !== S.visAtual || !S.cfg) escolherVisualizacao(vis);
  renderTopo(); renderVisao();
  if (r.tarefa && r.tarefa !== S.tarefa) abrirDetalhe(r.tarefa);
  if (!r.tarefa && S.tarefa) fecharDetalhe();
  marcarGaveta();
}
const todasListas = () => S.est.empresas.flatMap(e => e.pastas.flatMap(p => p.listas.map(l => ({ ...l, empresa: e.empresa, grupo: e.nome, pasta: p.nome }))));
const listaExiste = id => id && todasListas().some(l => l.id === id);
const primeiraLista = () => todasListas()[0]?.id;

/* tipos de visualização: configuração padrão, desenho, aba fixa e nome sugerido ao salvar */
const VISOES = {
  lista: { padrao: m => configPadrao(m), render: () => renderLista(), aba: "padrao", nome: "Minha lista" },
  gantt: { padrao: m => configGantt(m), render: () => renderGantt(), aba: "gantt", nome: "Meu Gantt" },
  quadro: { padrao: m => configQuadro(m), render: () => renderQuadro(), aba: "quadro", nome: "Meu quadro" },
  vinculos: { padrao: () => configVinculos(), render: () => renderVinculos(), aba: "vinculos", nome: "Meus vínculos" },
};
const tipoDaAba = id => Object.keys(VISOES).find(k => VISOES[k].aba === id);
export function renderVisao() { const t = S.cfg?.tipo; (VISOES[t]?.render || (() => emBreve(t)))(); }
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
  $("#topo").innerHTML = ""; $("#conteudo").innerHTML = `<p class="empty" style="padding:22px">Lendo o cronograma no ClickUp…</p>`;
  try {
    const [d, vis] = await Promise.all([api(`/lista/${id}${fresco ? "?fresco=1" : ""}`), api(`/visualizacoes?lista=${id}`)]);
    S.lista = d; S.lista.m = modelo(d); S.vis = vis; S.visAtual = null; S.cfg = null;
    document.documentElement.dataset.co = d.info.empresa === "gadens" ? "gadens" : "makeit";
    try { localStorage.setItem("app-lista", id); const rec = JSON.parse(localStorage.getItem("app-recentes") || "[]").filter(x => x !== id); localStorage.setItem("app-recentes", JSON.stringify([id, ...rec].slice(0, 8))); } catch {}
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
  if (!v && EM_BREVE[id]) { S.visAtual = id; S.cfg = { tipo: id }; S.cfgBase = JSON.stringify(S.cfg); return; }
  const tipo = v ? (VISOES[v.tipo] ? v.tipo : "lista") : tipoDaAba(id) || "lista";
  S.visAtual = v ? String(v.id) : VISOES[tipo].aba;
  const padrao = VISOES[tipo].padrao(S.lista.m);
  S.cfg = structuredClone(v ? { ...padrao, ...v.config, tipo: padrao.tipo } : padrao);
  S.cfgBase = JSON.stringify(S.cfg);
}
/* busca, Etapas expandidas e a Etapa aberta nos Vínculos mudam a toda hora: não contam como mudança da visualização */
const estavel = c => JSON.stringify({ ...c, busca: "", expandidos: [], ...(c.tipo === "vinculos" ? { escopo: "etapas" } : {}) });
export const modificada = () => S.cfgBase != null && estavel(S.cfg) !== estavel(JSON.parse(S.cfgBase));
export function mudouConfig() { renderTopo(); renderVisao(); }

async function salvarVisualizacao(nova) {
  const atual = S.vis.find(x => String(x.id) === S.visAtual);
  let nome = atual?.nome;
  if (nova || !atual) { nome = prompt("Nome da nova visualização (fica visível para toda a equipe):", atual ? atual.nome + " (cópia)" : VISOES[S.cfg.tipo]?.nome || "Minha visualização"); if (!nome) return; }
  const corpo = JSON.stringify({ nome, lista: S.lista.lista.id, tipo: VISOES[S.cfg.tipo] ? S.cfg.tipo : "lista", config: { ...S.cfg, busca: "" } });
  try {
    const v = nova || !atual ? await api("/visualizacoes", { method: "POST", body: corpo }) : await api("/visualizacoes/" + atual.id, { method: "PUT", body: corpo });
    S.vis = await api(`/visualizacoes?lista=${S.lista.lista.id}`);
    S.cfgBase = JSON.stringify(S.cfg); toast(`Visualização "${v.nome}" salva para todos.`); navegar({ vis: String(v.id) }); renderTopo();
  } catch (e) { toast("Não foi possível salvar: " + e.message); }
}
async function excluirVisualizacao() {
  const v = S.vis.find(x => String(x.id) === S.visAtual); if (!v || !confirm(`Excluir a visualização "${v.nome}" para todos?`)) return;
  try { await api("/visualizacoes/" + v.id, { method: "DELETE" }); S.vis = S.vis.filter(x => x !== v); navegar({ vis: VISOES[v.tipo] && v.tipo !== "lista" ? VISOES[v.tipo].aba : null }); toast("Visualização excluída."); } catch (e) { toast(e.message); }
}

/* ---------- cabeçalho do cronograma: empreendimento + abas de visualização ---------- */
const CLICKUP = id => `https://app.clickup.com/9013344143/v/li/${id}`;
function renderTopo() {
  const d = S.lista; if (!d) return;
  const mod = modificada(), vAtual = S.vis.find(x => String(x.id) === S.visAtual);
  const meta = d.info.grupo === "Testes" ? null : metaDe(d.lista), co = d.info.empresa === "gadens" ? "gadens" : "makeit";
  const local = meta ? [meta.cidade && meta.bairro ? `${meta.cidade} – ${meta.bairro}` : meta.cidade, meta.linha, meta.uh ? meta.uh + " UH" : null].filter(Boolean) : [];
  const aba = (id, nome, ico, extra = "") => `<button class="aba" role="tab" data-v="${id}" aria-selected="${S.visAtual === id}"${extra}>${ico}${nome}${S.visAtual === id && mod ? '<i class="mod"></i>' : ""}</button>`;
  $("#topo").innerHTML = `
    <div class="tb-2">
      <img class="emp-logo" src="${LOGO[co]}" alt="${co === "gadens" ? "Gadens" : "Make It"}">
      <h1>${esc(meta?.nome || d.lista.curto)}</h1>
      ${local.length ? `<span class="emp-meta">${local.map(esc).join('<i>|</i>')}</span>` : d.info.empresa === "teste" || !meta ? `<span class="emp-meta">${esc(d.info.grupo)} · ${esc(d.info.pasta)}</span>` : ""}
      ${meta?.fase ? `<span class="emp-fase" data-tip="Fase no Painel de Controle">${esc(meta.faseNome || meta.fase)}</span>` : ""}
      <span class="sp"></span>
      <a class="btn icon" href="${CLICKUP(esc(d.lista.id))}" target="_blank" rel="noopener" data-tip="Abrir este cronograma no ClickUp" aria-label="Abrir no ClickUp"><svg viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-8.5 8.5M18 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10"/></svg></a>
    </div>
    <nav class="abas" role="tablist">
      ${aba("relatorios", "Relatórios", ICO_V.relatorios)}<span class="aba-sep"></span>
      ${aba("padrao", "Lista", ICO_V.lista)}${aba("gantt", "Gantt", ICO_V.gantt)}${aba("quadro", "Quadro", ICO_V.quadro)}${aba("vinculos", "Vínculos", ICO_V.vinculos)}
      ${S.vis.map(v => aba(String(v.id), esc(v.nome), ICO_V[v.tipo] || ICO_V.lista, ` data-tip="${tip("Criada por " + (nomeDe(v.criado_por)), v.atualizado_por && v.atualizado_em !== v.criado_em ? "Alterada por " + nomeDe(v.atualizado_por) + " em " + br(v.atualizado_em.slice(0, 10)) : "")}"`)).join("")}
      <span class="aba-sep"></span><button class="aba mais" id="novaVis">+ Visualização</button>
      ${mod ? `<span class="aba-acts">${vAtual ? `<button class="btn" id="salvar">Salvar para todos</button>` : ""}<button class="btn primary" id="salvarNova">Salvar como nova visualização</button><button class="btn" id="descartar">Descartar</button></span>`
        : vAtual ? `<span class="aba-acts"><button class="btn icon" id="exclVis" data-tip="Excluir esta visualização">🗑</button></span>` : ""}
    </nav>`;
  $("#topo").querySelectorAll(".aba[data-v]").forEach(b => b.onclick = () => navegar({ vis: b.dataset.v === "padrao" ? null : b.dataset.v }));
  $("#novaVis").onclick = ev => menu(ev.currentTarget, `<h5>Nova visualização</h5>
      <button class="mi" data-t="lista">${ICO_V.lista}Lista</button><button class="mi" data-t="gantt">${ICO_V.gantt}Gantt</button>
      <button class="mi" data-t="quadro">${ICO_V.quadro}Quadro</button><button class="mi" data-t="vinculos">${ICO_V.vinculos}Vínculos</button>
      <hr><p class="cap" style="margin:4px 8px 6px">Começa com a configuração padrão. Ajuste agrupamento, colunas e filtros e salve: fica disponível para toda a equipe.</p>`,
    m => m.querySelectorAll("[data-t]").forEach(b => b.onclick = () => { fecharMenu(); novaVisualizacao(b.dataset.t); }));
  $("#salvar")?.addEventListener("click", () => salvarVisualizacao(false));
  $("#salvarNova")?.addEventListener("click", () => salvarVisualizacao(true));
  $("#descartar")?.addEventListener("click", () => { S.cfg = JSON.parse(S.cfgBase); mudouConfig(); });
  $("#exclVis")?.addEventListener("click", excluirVisualizacao);
  pintarAtualizar();
}
async function novaVisualizacao(tipo) {
  const nome = prompt("Nome da nova visualização (fica visível para toda a equipe):", VISOES[tipo].nome); if (!nome) return;
  S.cfg = VISOES[tipo].padrao(S.lista.m);
  try {
    const v = await api("/visualizacoes", { method: "POST", body: JSON.stringify({ nome, lista: S.lista.lista.id, tipo, config: { ...S.cfg, busca: "" } }) });
    S.vis = await api(`/visualizacoes?lista=${S.lista.lista.id}`); S.visAtual = null;
    toast(`Visualização "${v.nome}" criada. Ajuste e clique em Salvar para todos.`); navegar({ vis: String(v.id) });
  } catch (e) { toast("Não foi possível criar: " + e.message); }
}
/* abas que chegam nos próximos pacotes */
const EM_BREVE = {
  relatorios: ["Relatórios", "Relatório semanal feito pela IA para este empreendimento e anotações da equipe sobre o cronograma.", "pacote de Documentos e Relatórios"],
};
function emBreve(t) {
  const [nome, txt, pac] = EM_BREVE[t] || ["", "", ""];
  $("#conteudo").innerHTML = `<div class="pag"><div class="vazio-card"><span class="vz-i">${ICO_V[t] || ""}</span><h2>${esc(nome)}</h2><p>${esc(txt)}</p><p class="cap">Chega no ${esc(pac)}.</p></div></div>`;
}
const ICO_V = {
  lista: '<svg viewBox="0 0 16 16" class="iv"><path d="M3 4h10M3 8h10M3 12h7"/></svg>',
  gantt: '<svg viewBox="0 0 16 16" class="iv"><path d="M3 4h5M5.5 8h6M8 12h5"/></svg>',
  quadro: '<svg viewBox="0 0 16 16" class="iv"><rect x="2.5" y="3" width="3.2" height="10" rx="1"/><rect x="7.4" y="3" width="3.2" height="7" rx="1"/><rect x="12.3" y="3" width="1.2" height="4" rx=".6"/></svg>',
  vinculos: '<svg viewBox="0 0 16 16" class="iv"><circle cx="4" cy="4" r="1.8"/><circle cx="12" cy="8" r="1.8"/><circle cx="4" cy="12" r="1.8"/><path d="M5.6 4.8 10.3 7.2M5.6 11.2l4.7-2.4"/></svg>',
  relatorios: '<svg viewBox="0 0 16 16" class="iv"><path d="M4 2.5h5.5L12.5 5.5V13a.5.5 0 0 1-.5.5H4a.5.5 0 0 1-.5-.5V3a.5.5 0 0 1 .5-.5z"/><path d="M6 8h4.5M6 10.5h4.5"/></svg>',
};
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

/* ---------- barra inferior ---------- */
function pintarAtualizar() {
  const b = $("#atualizar"), sec = secaoAtual();
  b.dataset.tip = sec === "cronogramas" && S.lista ? `Lido às ${new Date(S.lista.lidoEm).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}. Clique para ler de novo do ClickUp.` : sec === "registro" ? "Recarregar o Registro de Desvios" : "Atualizar esta página";
}
$("#atualizar").onclick = async () => {
  const sec = secaoAtual(), b = $("#atualizar"); b.classList.add("girando");
  try {
    if (sec === "cronogramas") await recarregar();
    else if (sec === "registro") $("#regFrame")?.contentWindow.location.reload();
    else { S.emp = await api("/empreendimentos?fresco=1").catch(() => S.emp); renderPagina(sec, partes().slice(1)); toast("Atualizado."); }
  } finally { setTimeout(() => b.classList.remove("girando"), 500); }
};
$("#tema").onclick = () => { const t = document.documentElement.dataset.theme === "dark" ? "light" : "dark"; document.documentElement.dataset.theme = t; try { localStorage.setItem("dash-tema", t); } catch {} };
$("#fixar").onclick = () => aplicarFixa(!document.documentElement.classList.contains("fixa"));

/* ---------- páginas fora dos cronogramas ---------- */
function cabecalho(titulo, sub = "") { $("#topo").innerHTML = `<div class="tb-2 pg"><h1>${esc(titulo)}</h1>${sub ? `<span class="emp-meta">${esc(sub)}</span>` : ""}</div>`; }
function renderPagina(sec, resto) {
  pintarAtualizar();
  document.documentElement.dataset.co = "makeit";
  if (sec === "registro") return paginaRegistro(resto);
  if (sec === "inicio") return paginaInicio();
  if (sec === "docs") { cabecalho("Documentos"); $("#conteudo").innerHTML = `<div class="pag"><div class="vazio-card"><span class="vz-i">${ICO_V.relatorios}</span><h2>Documentos</h2><p>Anotações e atas da equipe, guardadas no próprio aplicativo, documentos do ClickUp ligados aos cronogramas e os relatórios semanais de IA de cada empreendimento.</p><p class="cap">Chega no pacote de Documentos e Relatórios.</p></div></div>`; return; }
  if (sec === "config") return paginaConfig(resto[0] || "usuarios");
}
function paginaInicio() {
  const h = new Date().getHours(), nome = (S.eu.perfil?.nome || "").split(" ")[0];
  cabecalho(`${h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite"}${nome ? ", " + nome : ""}`, new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" }));
  const todas = S.est.empresas.flatMap(e => e.pastas.flatMap(p => p.listas));
  const rec = (() => { try { return JSON.parse(localStorage.getItem("app-recentes") || "[]"); } catch { return []; } })().map(id => todas.find(l => l.id === id)).filter(Boolean).slice(0, 6);
  $("#conteudo").innerHTML = `<div class="pag">
    ${rec.length ? `<section><h3 class="pg-t">Abertos recentemente</h3><div class="cards">${rec.map(l => { const m = metaDe(l); return `<a class="card-l" href="#/l/${l.id}">${m ? `<img src="${LOGO[m.empresa]}" alt="">` : ""}<span><b>${esc(m?.nome || l.curto)}</b><small>${esc([m?.cidade, m?.linha].filter(Boolean).join(" · ") || "Cronograma")}</small></span></a>`; }).join("")}</div></section>` : ""}
    <section><h3 class="pg-t">Links úteis</h3><div class="cards">${LINKS.map(l => `<a class="card-l" href="${l.url}" target="_blank" rel="noopener"><span class="li${l.co ? " " + l.co : ""}">${l.sig}</span><span><b>${esc(l.nome)}</b><small>${esc(l.d)}</small></span></a>`).join("")}</div></section>
    <div class="vazio-card baixo"><p>Painéis com os números gerais dos cronogramas e do Registro de Desvios, análises rápidas (por exemplo, Etapas com datas fora das subtarefas) e notificações chegam no pacote da página inicial.</p></div>
  </div>`;
}
function paginaRegistro([co, lista, etapa]) {
  $("#topo").innerHTML = "";
  const q = new URLSearchParams(); if (co) q.set("co", co); if (lista) q.set("lista", lista); if (etapa) q.set("etapa", etapa);
  const f = $("#regFrame");
  if (f) { if (co || lista) f.contentWindow.postMessage({ gpi: "registro", co, lista, etapa }, location.origin); return; }
  $("#conteudo").innerHTML = `<iframe id="regFrame" class="reg-frame" title="Registro de Desvios" src="/registro?${q}"></iframe>`;
}
async function paginaConfig(sub) {
  const c = CONFIG.find(x => x.id === sub) || CONFIG[0];
  cabecalho("Configurações", c.nome);
  const el = $("#conteudo"); el.innerHTML = `<div class="pag"><nav class="seg-cfg">${CONFIG.map(x => `<a href="#/config/${x.id}" aria-current="${x.id === c.id}">${esc(x.nome)}</a>`).join("")}</nav><div id="cfgCorpo"></div></div>`;
  const corpo = el.querySelector("#cfgCorpo");
  if (c.id === "usuarios") {
    corpo.innerHTML = `<p class="cap">Pessoas que já entraram no aplicativo pelo Cloudflare Access.</p><div class="tabela-s"><table class="fl"><thead><tr><th>Nome</th><th>Cargo ou área</th><th>E-mail</th><th>Desde</th></tr></thead><tbody>${S.usuarios.map(u => `<tr><td><span style="display:inline-flex;align-items:center;gap:8px">${avatar(u)}${esc(u.nome)}</span></td><td>${esc(u.cargo || "—")}</td><td class="muted">${esc(u.email)}</td><td class="muted">${u.criado_em ? br(u.criado_em.slice(0, 10)) : "—"}</td></tr>`).join("")}</tbody></table></div>`;
  } else if (c.id === "empreendimentos") {
    corpo.innerHTML = `<p class="cap">Dados lidos do Painel de Controle (cidade, linha e unidades da viabilidade vigente; o bairro vem do endereço). A edição aqui chega no pacote de Configurações.</p><div class="tabela-s"><table class="fl"><thead><tr><th>Empreendimento</th><th>Incorporadora</th><th>Fase</th><th>Cidade</th><th>Bairro</th><th>Linha</th><th>UH</th></tr></thead><tbody>${S.emp.slice().sort((a, b) => a.nome.localeCompare(b.nome, "pt")).map(e => `<tr><td><a href="#/l/${e.lista}">${esc(e.nome)}</a></td><td>${e.empresa === "gadens" ? "Gadens" : "Make It"}</td><td>${esc(e.faseNome || "—")}</td><td>${esc(e.cidade || "—")}</td><td>${e.bairro ? esc(e.bairro) : '<span class="muted">—</span>'}</td><td>${esc(e.linha || "—")}</td><td>${e.uh ?? "—"}</td></tr>`).join("")}</tbody></table></div>`;
  } else if (c.id === "dias") {
    const fer = await feriados();
    corpo.innerHTML = `<p class="cap">Feriados e dias não úteis usados pelo motor do cronograma (sábados e domingos já contam). Para incluir ou importar da API de feriados, use por enquanto <a href="/analise.html#calendario">a página de dias não úteis</a>.</p><div class="tabela-s"><table class="fl"><thead><tr><th>Data</th><th>Nome</th><th>Vale para</th><th>Origem</th></tr></thead><tbody>${fer.map(f => `<tr><td>${br(f.ini)}${f.fim && f.fim !== f.ini ? " a " + br(f.fim) : ""}</td><td>${esc(f.nome || "")}</td><td>${({ ambas: "Make It e Gadens", makeit: "Make It", gadens: "Gadens" })[f.abrangencia] || esc(f.abrangencia || "")}</td><td class="muted">${esc(f.origem || "manual")}</td></tr>`).join("") || `<tr><td colspan="4" class="muted">Nenhum dia cadastrado.</td></tr>`}</tbody></table></div>`;
  } else {
    corpo.innerHTML = `<div class="vazio-card"><h2>${esc(c.nome)}</h2><p>${c.id === "rotinas" ? "Como funcionam a rotina diária, os snapshots semanais e a fila do Registro de Desvios, com a lista de snapshots guardados." : "O que mudou em cada versão do aplicativo."}</p><p class="cap">Chega no pacote de Configurações.</p></div>`;
  }
}

/* ---------- início ---------- */
$("#eu").onclick = () => editarPerfil(false);
(async () => {
  try { [S.eu, S.usuarios, S.est] = await Promise.all([api("/perfil"), api("/usuarios"), api("/estrutura")]); }
  catch (e) { $("#conteudo").innerHTML = `<p class="msg err" style="margin:22px">${e.status === 401 ? "Acesso não autorizado: entre pelo Cloudflare Access com um e-mail autorizado." : "Não foi possível abrir o aplicativo: " + esc(e.message)}</p>`; return; }
  S.emp = await api("/empreendimentos").catch(() => []);
  renderEu(); aplicarFixa(); ligarBusca(); ligarCalendario();
  if (!S.eu.perfil) editarPerfil(true);
  aplicarRota();
})();
