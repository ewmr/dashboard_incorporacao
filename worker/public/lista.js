/* Visualização em Lista (esboço "Rafe 1"): Etapas e subtarefas em linhas listradas como no Finder, com triângulo de expansão,
   agrupamento (padrão: status, do mais avançado para o menos), colunas configuráveis e filtros. */
import { ic } from "./icones.js";
import { S, menu, fecharMenu, mudouConfig, navegar } from "./aplicativo.js";
import { metaDe } from "./estrutura.js";
import { esc, tip, curto, norm, fechada, celula, chave, colunasDisponiveis, PADRAO_COLUNAS, hoje, avatar, nomeLimpo, siglaDoNome } from "./campos.js";
import { editavel, abrirEditor } from "./edicao.js";
import { editarDatas, podeDatas } from "./cronograma.js";
import { prepararSelecao, caixa, alca, ligarSelecao, ligarArraste, ordemAtual } from "./listaAcoes.js";
addEventListener("gpi-sel", () => { if (S.cfg?.tipo === "lista") renderLista(); });

const $ = s => document.querySelector(s);

export function configPadrao(m) {
  const disp = new Set(colunasDisponiveis(m).map(c => c.id));
  return { tipo: "lista", agrupar: "status", ordenar: { col: "ini", dir: 1 }, colunas: PADRAO_COLUNAS.filter(c => disp.has(c)), filtros: {},
    concluidas: true, subtarefas: "recolhidas", expandidos: [], recolhidos: [], busca: "" };
}

/* ---------- agrupamento ---------- */
export function opcoesAgrupar(m) {
  return [["status", "Status"], ["responsavel", "Responsável"], ["etiqueta", "Departamento"],
    ...m.campos.filter(c => c.tipo === "drop_down").map(c => ["c:" + c.id, c.nome]), ["nenhum", "Sem agrupamento"]];
}
export function grupos(lista, cfg, m) {
  const g = cfg.agrupar, mapa = new Map(), poe = (k, nome, cor, ordem, t) => { if (!mapa.has(k)) mapa.set(k, { k, nome, cor, ordem, its: [] }); mapa.get(k).its.push(t); };
  for (const t of lista) {
    if (g === "status") poe(t.status.nome, t.status.nome, t.status.cor || "#8E8E93", -(m.ordemStatus.get(t.status.nome) ?? -99), t); // mais avançado em cima
    else if (g === "responsavel") { if (!t.responsaveis.length) poe("~", "Sem responsável", "#8E8E93", 1e9, t); else for (const p of t.responsaveis) poe("r" + p.id, p.nome, p.cor || "#8E8E93", 0, t); }
    else if (g === "etiqueta") { if (!t.etiquetas.length) poe("~", "Sem departamento", "#8E8E93", 1e9, t); else for (const e of t.etiquetas) poe("e" + e.nome, e.nome, e.bg || "#8E8E93", 0, t); }
    else if (g.startsWith("c:")) {
      const def = m.defs.get(g.slice(2)), v = t.campos[def?.id], o = def?.opcoes.find(o => o.id === v || String(o.ordem) === String(v));
      o ? poe(o.id, o.nome, o.cor || "#8E8E93", o.ordem, t) : poe("~", "Sem " + (def?.nome || "valor"), "#8E8E93", 1e9, t);
    } else poe("todas", "Todas as Etapas", "var(--accent)", 0, t);
  }
  return [...mapa.values()].sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome, "pt"));
}

/* ---------- filtros ---------- */
export function passa(t, cfg, m, semBusca = false) {
  const f = cfg.filtros || {};
  if (cfg.concluidas === false && fechada(t)) return false;
  if (!semBusca && cfg.busca && !norm(t.nome).includes(norm(cfg.busca))) return false;
  if (f.status?.length && !f.status.includes(t.status.nome)) return false;
  if (f.responsaveis?.length && !t.responsaveis.some(p => f.responsaveis.includes(String(p.id)))) return false;
  if (f.etiquetas?.length && !t.etiquetas.some(e => f.etiquetas.includes(e.nome))) return false;
  if (f.atrasadas && !(t.fim && t.fim < hoje() && !fechada(t))) return false;
  for (const [fid, ops] of Object.entries(f.campos || {})) if (ops?.length && !ops.includes(String(t.campos[fid] ?? ""))) return false;
  return true;
}
export const nFiltros = cfg => { const f = cfg.filtros || {}; return (cfg.concluidas === false ? 1 : 0) + (f.status?.length ? 1 : 0) + (f.responsaveis?.length ? 1 : 0) + (f.etiquetas?.length ? 1 : 0) + (f.atrasadas ? 1 : 0) + Object.values(f.campos || {}).filter(x => x?.length).length; };

/* ---------- desenho ---------- */
/* grupo como etiqueta cheia na cor do status, com ícone para concluído e atraso */
export function pilulaGrupo(g) {
  const n = String(g.nome || ""), i = /conclu|fechad|finaliz|entregue/i.test(n) ? ic("concluido") : /fora do prazo|atras|vencid|bloque/i.test(n) ? ic("alerta") : "";
  return `<span class="gpill" style="--c:${esc(g.cor || "#8E8E93")}">${i}${esc(n)}</span>`;
}
/* situação da subtarefa: concluída (check cheio), não iniciada (círculo tracejado) ou em andamento (meio círculo) */
function iconeStatus(t) {
  const c = esc(t.status.cor || "#8E8E93");
  if (fechada(t)) return `<span class="sti" style="color:${c}">${ic("stOk")}</span>`;
  if (t.status.tipo === "open") return `<span class="sti" style="color:var(--label-3)">${ic("stAberto")}</span>`;
  return `<span class="sti" style="color:${c}"><svg class="ic" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><circle cx="6" cy="6" r="5" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M6 2.6a3.4 3.4 0 0 1 0 6.8z" fill="currentColor" stroke="none"/></svg></span>`;
}
const TRI = ic("chevR", "tri-i");
let ultLinhas = { lista: null, ids: null }; // linhas que apareceram agora (ao expandir) entram com animação

export function renderLista() {
  const m = S.lista.m, cfg = S.cfg, cols = cfg.colunas, disp = new Map(colunasDisponiveis(m).map(c => [c.id, c]));
  prepararSelecao();
  cfg.expandidos ||= []; cfg.subtarefas ||= "recolhidas"; if (cfg.concluidas === undefined) cfg.concluidas = true;
  const filhos = id => (m.filhos.get(id) || []).map(x => m.porId.get(x)).filter(Boolean);
  const busca = norm(cfg.busca || "");
  const casa = t => !busca || norm(nomeLimpo(t.nome)).includes(busca) || norm(t.nome).includes(busca);
  const casaDesc = t => filhos(t.id).some(f => casa(f) || casaDesc(f));
  const vis = m.etapas.filter(t => passa(t, cfg, m, true) && (casa(t) || casaDesc(t)));
  const ord = cfg.ordenar, manual = ord.col === "manual", posM = new Map((cfg.ordem || []).map((id, i) => [id, i]));
  const cmpM = (a, b) => (posM.get(a.id) ?? 1e9) - (posM.get(b.id) ?? 1e9) || ((a.ini || "9") < (b.ini || "9") ? -1 : (a.ini || "9") > (b.ini || "9") ? 1 : 0) || nomeLimpo(a.nome).localeCompare(nomeLimpo(b.nome), "pt");
  const cmp = manual ? cmpM : (a, b) => { const x = chave(ord.col, a, m), y = chave(ord.col, b, m); return (x < y ? -1 : x > y ? 1 : 0) * ord.dir || nomeLimpo(a.nome).localeCompare(nomeLimpo(b.nome), "pt"); };
  const gs = grupos(vis, cfg, m);
  const sigEmp = metaDe(S.lista.lista)?.sigla || "";
  const todasExp = cfg.subtarefas === "expandidas";
  // cfg.expandidos guarda as exceções ao padrão (abertas quando recolhidas; fechadas quando expandidas)
  const aberta = t => busca ? casaDesc(t) || (todasExp !== cfg.expandidos.includes(t.id)) : todasExp !== cfg.expandidos.includes(t.id);
  const th = (id, nome) => `<th data-col="${id}" class="${id === "nome" ? "nm" : ""}${ord.col === id ? " on" : ""}"><span>${esc(nome)}${ord.col === id ? `<i class="seta${ord.dir < 0 ? " desc" : ""}">${ic("sortUp")}</i>` : ""}</span></th>`;
  let corpo = "", z = 0;
  const antes = ultLinhas.lista === S.lista.lista.id ? ultLinhas.ids : null, agora = new Set();
  const linha = (t, n) => {
    const fs = filhos(t.id).filter(f => (cfg.concluidas !== false || !fechada(f)) && (!busca || casa(f) || casaDesc(f) || casa(t))), ab = fs.length && aberta(t);
    const sig = sigEmp || siglaDoNome(t.nome);
    const disc = fs.length ? `<button class="tri${n ? " sub-x" : ""}" data-x="${t.id}" aria-expanded="${!!ab}" aria-label="${ab ? "Recolher" : "Expandir"} subtarefas">${TRI}</button>` : n ? `<span class="tri sub-s">${ic("subSeta")}</span>` : `<span class="tri"></span>`;
    const icone = n ? iconeStatus(t) : `<span class="eti" style="color:${esc(t.status.cor || "#8E8E93")}">${ic("etapa")}</span>`;
    agora.add(t.id);
    corpo += `<tr class="e${n ? " sb" : ""}${z++ % 2 ? " zb" : ""}${antes && !antes.has(t.id) ? " in" : ""}${S.tarefa === t.id ? " sel" : ""}" data-id="${t.id}">${caixa(t.id)}<td><span class="nmc" style="--n:${n}">${alca(t.id)}${disc}${icone}<span class="t" data-tip="${tip(t.nome)}">${esc(nomeLimpo(t.nome))}</span>${sig ? `<span class="sig">${esc(sig)}</span>` : ""}${fs.length ? `<span class="nsub" data-tip="${fs.length} subtarefa(s)">${ic("subN")}${fs.length}</span>` : ""}</span></td>${cols.map(c => (c === "ini" || c === "fim") && podeDatas(t, m) ? `<td class="ed" data-dt="${c}">${celula(c, t, m)}</td>` : editavel(c, m) ? `<td class="ed" data-ed="${esc(c)}">${celula(c, t, m)}</td>` : `<td>${celula(c, t, m)}</td>`).join("")}<td class="pd"></td></tr>`;
    if (ab) fs.sort(cmpM).forEach(f => linha(f, n + 1));
  };
  for (const g of gs) {
    const rec = cfg.recolhidos.includes(g.k); z = 0;
    corpo += `<tr class="g"><td class="pd sel-c"><label class="ck-l"><input type="checkbox" data-sg='${JSON.stringify(g.its.map(x => x.id))}' aria-label="Selecionar o grupo"></label></td><td colspan="${cols.length + 1}"><div class="gh"><button class="tri" data-g="${esc(g.k)}" aria-expanded="${!rec}" aria-label="${rec ? "Mostrar" : "Esconder"} o grupo">${TRI}</button>${pilulaGrupo(g)}<span class="n">${g.its.length}</span></div></td><td class="pd"></td></tr>`;
    if (!rec) g.its.sort(cmp).forEach(t => linha(t, 0));
  }
  ultLinhas = { lista: S.lista.lista.id, ids: agora };
  const lblAgr = cfg.agrupar === "nenhum" ? "nenhum" : (opcoesAgrupar(m).find(([k]) => k === cfg.agrupar)?.[1] || "Status").toLowerCase();
  const nf = nFiltros(cfg);
  const tb0 = $("#conteudo .tabela"), rol = tb0 && tb0.querySelector("table.fi") ? [tb0.scrollTop, tb0.scrollLeft] : null;
  $("#conteudo").innerHTML = `
    <div class="ctrl">
      <button class="cb lgb${cfg.agrupar !== "nenhum" ? " on" : ""}" id="bAgr" data-tip="Agrupar por">${ic("agrupar")}<span class="cb-t">Agrupar por: ${esc(lblAgr)}</span></button>
      <button class="cb lgb on" id="bCol" data-tip="Colunas visíveis">${ic("colunas")}<span class="cb-t">· ${cols.length}</span></button>
      <button class="cb lgb${todasExp ? " on" : ""}" id="bSub" data-tip="${todasExp ? "Subtarefas expandidas (clique para recolher)" : "Subtarefas recolhidas (clique para expandir)"}" aria-pressed="${todasExp}">${ic("subtarefas")}<span class="cb-t">${todasExp ? "expandidas" : ""}</span></button>
      <button class="cb lgb${nf ? " on" : ""}" id="bFil" data-tip="Filtros">${ic("filtro")}<span class="cb-t">${nf ? "· " + nf : ""}</span></button>
      <span class="sp"></span>
      <label class="busca-l">${ic("buscaP")}<input id="bBusca" placeholder="Pesquisar etapas e tarefas" value="${esc(cfg.busca || "")}" autocomplete="off" aria-label="Pesquisar etapas e tarefas"></label>
    </div>
    <div class="tabela">${vis.length ? `<table class="fl fi"><thead><tr><th class="pd"></th>${th("nome", "Nome")}${cols.map(c => th(c, disp.get(c)?.nome || c)).join("")}<th class="pd"></th></tr></thead><tbody>${corpo}</tbody></table>`
      : `<p class="empty" style="padding:22px">Nenhuma Etapa com estes filtros.</p>`}</div>`;
  const c = $("#conteudo");
  if (rol) { const tb = c.querySelector(".tabela"); tb.scrollTop = rol[0]; tb.scrollLeft = rol[1]; }
  ligarSelecao(c, renderLista); ligarArraste(c, renderLista);
  c.querySelectorAll("tr.e").forEach(tr => tr.onclick = ev => {
    if (ev.target.closest("button.tri")) return;
    const td = ev.target.closest("td.ed");
    if (td && !ev.target.closest("a")) { ev.stopPropagation(); if (td.dataset.dt) editarDatas(tr.dataset.id, td, td.dataset.dt); else abrirEditor(td, tr.dataset.id, td.dataset.ed); return; }
    navegar({ tarefa: tr.dataset.id });
  });
  c.querySelectorAll("button.tri[data-g]").forEach(b => b.onclick = ev => { ev.stopPropagation(); const k = b.dataset.g; cfg.recolhidos = cfg.recolhidos.includes(k) ? cfg.recolhidos.filter(x => x !== k) : [...cfg.recolhidos, k]; mudouConfig(); });
  c.querySelectorAll("button.tri[data-x]").forEach(b => b.onclick = ev => { ev.stopPropagation(); const k = b.dataset.x; cfg.expandidos = cfg.expandidos.includes(k) ? cfg.expandidos.filter(x => x !== k) : [...cfg.expandidos, k]; renderLista(); });
  c.querySelectorAll("th[data-col]").forEach(h => h.onclick = () => { const col = h.dataset.col; cfg.ordenar = { col, dir: cfg.ordenar.col === col ? -cfg.ordenar.dir : 1 }; mudouConfig(); });
  $("#bSub").onclick = () => { cfg.subtarefas = todasExp ? "recolhidas" : "expandidas"; cfg.expandidos = []; mudouConfig(); };
  const bb = $("#bBusca"); bb.oninput = () => { cfg.busca = bb.value; clearTimeout(bb.t); bb.t = setTimeout(() => { mudouConfig(); const b = $("#bBusca"); b.focus(); b.setSelectionRange(b.value.length, b.value.length); }, 250); };
  $("#bAgr").onclick = ev => menu(ev.currentTarget, `<h5>Agrupar por</h5>${opcoesAgrupar(m).map(([k, n]) => `<button class="mi" data-k="${esc(k)}" aria-checked="${cfg.agrupar === k}">${esc(n)}<span class="ck">✓</span></button>`).join("")}`,
    mn => mn.querySelectorAll(".mi").forEach(b => b.onclick = () => { cfg.agrupar = b.dataset.k; cfg.recolhidos = []; fecharMenu(); mudouConfig(); }));
  $("#bCol").onclick = ev => menuColunas(ev.currentTarget, m, disp);
  $("#bFil").onclick = ev => menuFiltros(ev.currentTarget, m);
  requestAnimationFrame(() => { const ct = document.querySelector(".ctrl"); if (ct) document.documentElement.style.setProperty("--ctrl-h", ct.offsetHeight + "px"); });
}

export function menuColunas(ancora, m, disp) {
  const cfg = S.cfg;
  const desenha = mn => {
    const vis = cfg.colunas, out = [...disp.values()].filter(c => !vis.includes(c.id));
    mn.innerHTML = `<h5>Colunas visíveis (na ordem)</h5>${vis.map((id, i) => `<div class="mi"><input type="checkbox" checked data-tira="${esc(id)}"><span>${esc(disp.get(id)?.nome || id)}</span><span class="mv"><button data-sobe="${i}" ${i ? "" : "disabled"} aria-label="Subir">↑</button><button data-desce="${i}" ${i < vis.length - 1 ? "" : "disabled"} aria-label="Descer">↓</button></span></div>`).join("")}
      <hr><h5>Outros campos</h5>${out.map(c => `<label class="mi"><input type="checkbox" data-poe="${esc(c.id)}"><span>${esc(c.nome)}</span>${c.campo ? `<span class="cap" style="margin-left:auto">${esc(c.campo.tipo)}</span>` : ""}</label>`).join("") || '<p class="cap" style="padding:4px 8px">Todos os campos já estão visíveis.</p>'}`;
    mn.querySelectorAll("[data-tira]").forEach(x => x.onchange = () => { cfg.colunas = cfg.colunas.filter(c => c !== x.dataset.tira); mudouConfig(); desenha(mn); });
    mn.querySelectorAll("[data-poe]").forEach(x => x.onchange = () => { cfg.colunas = [...cfg.colunas, x.dataset.poe]; mudouConfig(); desenha(mn); });
    const troca = (i, j) => { const a = [...cfg.colunas]; [a[i], a[j]] = [a[j], a[i]]; cfg.colunas = a; mudouConfig(); desenha(mn); };
    mn.querySelectorAll("[data-sobe]").forEach(b => b.onclick = () => troca(+b.dataset.sobe, +b.dataset.sobe - 1));
    mn.querySelectorAll("[data-desce]").forEach(b => b.onclick = () => troca(+b.dataset.desce, +b.dataset.desce + 1));
  };
  menu(ancora, "", desenha);
}

export function menuFiltros(ancora, m) {
  const cfg = S.cfg, f = cfg.filtros = cfg.filtros || {};
  const pessoas = new Map(); m.etapas.forEach(t => t.responsaveis.forEach(p => pessoas.set(String(p.id), p)));
  const etiquetas = [...new Set(m.etapas.flatMap(t => t.etiquetas.map(e => e.nome)))].sort();
  const dds = m.campos.filter(c => c.tipo === "drop_down");
  const ck = (grupo, val, rot, extra = "") => `<label class="mi"><input type="checkbox" data-g="${grupo}" value="${esc(val)}" ${(grupo.startsWith("c:") ? (f.campos?.[grupo.slice(2)] || []) : (f[grupo] || [])).includes(String(val)) ? "checked" : ""}>${extra}<span>${esc(rot)}</span></label>`;
  menu(ancora, `<label class="mi"><input type="checkbox" id="fConc" ${cfg.concluidas !== false ? "checked" : ""}><span>Mostrar concluídas e canceladas</span></label>
    <label class="mi"><input type="checkbox" id="fAtr" ${f.atrasadas ? "checked" : ""}><span>Só com término vencido</span></label><hr>
    <h5>Status</h5>${m.statuses.map(s => ck("status", s.nome, s.nome, `<span class="dot" style="--c:${esc(s.cor)}"></span>`)).join("")}
    <hr><h5>Responsável</h5>${[...pessoas.values()].sort((a, b) => a.nome.localeCompare(b.nome)).map(p => ck("responsaveis", String(p.id), p.nome, avatar(p))).join("") || '<p class="cap" style="padding:4px 8px">Nenhum.</p>'}
    <hr><h5>Departamento</h5>${etiquetas.map(e => ck("etiquetas", e, e)).join("") || '<p class="cap" style="padding:4px 8px">Nenhuma.</p>'}
    ${dds.map(d => `<hr><h5>${esc(d.nome)}</h5>${d.opcoes.map(o => ck("c:" + d.id, o.id, o.nome, `<span class="dot" style="--c:${esc(o.cor || "#8E8E93")}"></span>`)).join("")}`).join("")}
    <hr><button class="mi" id="fLimpa">Limpar filtros</button>`, mn => {
    mn.querySelector("#fAtr").onchange = ev => { f.atrasadas = ev.target.checked; mudouConfig(); };
    mn.querySelector("#fConc").onchange = ev => { cfg.concluidas = ev.target.checked; mudouConfig(); };
    mn.querySelectorAll("input[data-g]").forEach(x => x.onchange = () => {
      const g = x.dataset.g;
      if (g.startsWith("c:")) { f.campos = f.campos || {}; const a = new Set(f.campos[g.slice(2)] || []); x.checked ? a.add(x.value) : a.delete(x.value); f.campos[g.slice(2)] = [...a]; }
      else { const a = new Set(f[g] || []); x.checked ? a.add(x.value) : a.delete(x.value); f[g] = [...a]; }
      mudouConfig();
    });
    mn.querySelector("#fLimpa").onclick = () => { cfg.filtros = {}; cfg.concluidas = true; fecharMenu(); mudouConfig(); };
  });
}
