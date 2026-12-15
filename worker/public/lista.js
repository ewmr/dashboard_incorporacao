/* Visualização em Lista: só Etapas, agrupamento, ordenação, filtros e colunas configuráveis (inclusive campos personalizados). */
import { ic } from "./icones.js";
import { S, menu, fecharMenu, mudouConfig, navegar } from "./aplicativo.js";
import { esc, tip, curto, norm, fechada, celula, chave, colunasDisponiveis, PADRAO_COLUNAS, C, hoje, avatar } from "./campos.js";
import { editavel, abrirEditor } from "./edicao.js";

const $ = s => document.querySelector(s);
const TRI = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M4.3 2.1 8.2 6l-3.9 3.9" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const pasta = c => `<svg viewBox="0 0 20 16" class="pasta" aria-hidden="true"><path d="M1.5 2.9c0-.8.6-1.4 1.4-1.4h4.3c.4 0 .8.2 1.1.5l1 1.1c.3.3.6.4 1 .4h6.8c.8 0 1.4.6 1.4 1.4v8.4c0 .8-.6 1.4-1.4 1.4H2.9c-.8 0-1.4-.6-1.4-1.4z" style="fill:color-mix(in srgb,${c} 78%,#000)"/><path d="M1.5 5.6c0-.8.6-1.4 1.4-1.4h14.2c.8 0 1.4.6 1.4 1.4v7.3c0 .8-.6 1.4-1.4 1.4H2.9c-.8 0-1.4-.6-1.4-1.4z" style="fill:${c}"/></svg>`;
const barras = c => `<svg viewBox="0 0 14 14" class="bars" style="--c:${c}" aria-hidden="true"><rect x="4" y="2" width="9" height="2.5" rx="1.25"/><rect x="1" y="5.75" width="12" height="2.5" rx="1.25"/><rect x="1" y="9.5" width="7.5" height="2.5" rx="1.25"/></svg>`;

export function configPadrao(m) {
  const disp = new Set(colunasDisponiveis(m).map(c => c.id));
  return { tipo: "lista", agrupar: "status", ordenar: { col: "ini", dir: 1 }, colunas: PADRAO_COLUNAS.filter(c => disp.has(c)), filtros: {}, concluidas: false, recolhidos: [], busca: "" };
}

/* ---------- agrupamento ---------- */
export function opcoesAgrupar(m) {
  return [["status", "Status"], ["responsavel", "Responsável"], ["etiqueta", "Etiqueta"],
    ...m.campos.filter(c => c.tipo === "drop_down").map(c => ["c:" + c.id, c.nome]), ["nenhum", "Sem agrupamento"]];
}
export function grupos(lista, cfg, m) {
  const g = cfg.agrupar, mapa = new Map(), poe = (k, nome, cor, ordem, t) => { if (!mapa.has(k)) mapa.set(k, { k, nome, cor, ordem, its: [] }); mapa.get(k).its.push(t); };
  for (const t of lista) {
    if (g === "status") poe(t.status.nome, t.status.nome, t.status.cor || "#8E8E93", m.ordemStatus.get(t.status.nome) ?? 99, t);
    else if (g === "responsavel") { if (!t.responsaveis.length) poe("~", "Sem responsável", "#8E8E93", 1e9, t); else for (const p of t.responsaveis) poe("r" + p.id, p.nome, p.cor || "#8E8E93", 0, t); }
    else if (g === "etiqueta") { if (!t.etiquetas.length) poe("~", "Sem etiqueta", "#8E8E93", 1e9, t); else for (const e of t.etiquetas) poe("e" + e.nome, e.nome, e.bg || "#8E8E93", 0, t); }
    else if (g.startsWith("c:")) {
      const def = m.defs.get(g.slice(2)), v = t.campos[def?.id], o = def?.opcoes.find(o => o.id === v || String(o.ordem) === String(v));
      o ? poe(o.id, o.nome, o.cor || "#8E8E93", o.ordem, t) : poe("~", "Sem " + (def?.nome || "valor"), "#8E8E93", 1e9, t);
    } else poe("todas", "Todas as Etapas", "var(--accent)", 0, t);
  }
  return [...mapa.values()].sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome, "pt"));
}

/* ---------- filtros ---------- */
export function passa(t, cfg, m) {
  const f = cfg.filtros || {};
  if (!cfg.concluidas && fechada(t)) return false;
  if (cfg.busca && !norm(t.nome).includes(norm(cfg.busca))) return false;
  if (f.status?.length && !f.status.includes(t.status.nome)) return false;
  if (f.responsaveis?.length && !t.responsaveis.some(p => f.responsaveis.includes(String(p.id)))) return false;
  if (f.etiquetas?.length && !t.etiquetas.some(e => f.etiquetas.includes(e.nome))) return false;
  if (f.atrasadas && !(t.fim && t.fim < hoje() && !fechada(t))) return false;
  for (const [fid, ops] of Object.entries(f.campos || {})) if (ops?.length && !ops.includes(String(t.campos[fid] ?? ""))) return false;
  return true;
}
export const nFiltros = cfg => { const f = cfg.filtros || {}; return (f.status?.length ? 1 : 0) + (f.responsaveis?.length ? 1 : 0) + (f.etiquetas?.length ? 1 : 0) + (f.atrasadas ? 1 : 0) + Object.values(f.campos || {}).filter(x => x?.length).length; };

/* ---------- desenho ---------- */
/* grupo como pílula cheia na cor do status (texto claro ou escuro conforme a cor), com ícone para concluído e atraso */
export function pilulaGrupo(g) {
  const n = String(g.nome || ""), i = /conclu|fechad|finaliz|entregue/i.test(n) ? ic("concluido") : /fora do prazo|atras|vencid|bloque/i.test(n) ? ic("alerta") : "";
  return `<span class="gpill" style="--c:${esc(g.cor || "#8E8E93")}">${i}${esc(n)}</span>`;
}
export function renderLista() {
  const m = S.lista.m, cfg = S.cfg, cols = cfg.colunas, disp = new Map(colunasDisponiveis(m).map(c => [c.id, c]));
  const vis = m.etapas.filter(t => passa(t, cfg, m));
  const ord = cfg.ordenar, cmp = (a, b) => { const x = chave(ord.col, a, m), y = chave(ord.col, b, m); return (x < y ? -1 : x > y ? 1 : 0) * ord.dir || curto(a.nome).localeCompare(curto(b.nome), "pt"); };
  const gs = grupos(vis, cfg, m);
  const ocultas = m.etapas.filter(fechada).length;
  const lblAgr = opcoesAgrupar(m).find(([k]) => k === cfg.agrupar)?.[1] || "Status";
  const th = (id, nome) => `<th data-col="${id}" class="${id === "nome" ? "nm" : ""}">${esc(nome)}${ord.col === id ? `<span class="seta">${ord.dir > 0 ? "▲" : "▼"}</span>` : ""}</th>`;
  let corpo = "";
  for (const g of gs) {
    const rec = cfg.recolhidos.includes(g.k);
    corpo += `<tr class="g"><td colspan="${cols.length + 1}"><div class="gh"><button class="tri" data-g="${esc(g.k)}" aria-expanded="${!rec}">${TRI}</button>${pilulaGrupo(g)}<span class="n">${g.its.length}</span></div></td></tr>`;
    if (rec) continue;
    for (const t of g.its.sort(cmp)) {
      const nSub = (m.filhos.get(t.id) || []).length;
      corpo += `<tr class="e${S.tarefa === t.id ? " sel" : ""}" data-id="${t.id}"><td><span class="nmc">${barras(t.status.cor || "#8E8E93")}<span class="t" data-tip="${tip(t.nome)}">${esc(curto(t.nome))}</span>${nSub ? `<span class="sub" data-tip="${nSub} subtarefa(s)">↳ ${nSub}</span>` : ""}</span></td>${cols.map(c => editavel(c, m) ? `<td class="ed" data-ed="${esc(c)}">${celula(c, t, m)}</td>` : `<td>${celula(c, t, m)}</td>`).join("")}</tr>`;
    }
  }
  $("#conteudo").innerHTML = `
    <div class="ctrl">
      <button class="btn chip-f" id="bAgr">${ic("agrupar")}Agrupar por: <b>${esc(lblAgr)}</b></button>
      <button class="btn chip-f" id="bCol">${ic("colunas")}Colunas · ${cols.length}</button>
      <button class="btn chip-f${nFiltros(cfg) ? " on" : ""}" id="bFil">${ic("filtro")}Filtros${nFiltros(cfg) ? " · " + nFiltros(cfg) : ""}</button>
      <button class="btn chip-f${cfg.concluidas ? " on" : ""}" id="bConc" data-tip="${ocultas} Etapa(s) concluída(s) ou cancelada(s)">${cfg.concluidas ? "Ocultar" : "Mostrar"} concluídas</button>
      <span class="sp"></span>
      <label class="busca">${ic("busca")}<input id="bBusca" placeholder="Pesquisar Etapas" value="${esc(cfg.busca || "")}" autocomplete="off"></label>
      <span class="lbl">${vis.length} de ${m.etapas.length} Etapas</span>
    </div>
    <div class="tabela">${vis.length ? `<table class="fl"><thead><tr>${th("nome", "Etapa")}${cols.map(c => th(c, disp.get(c)?.nome || c)).join("")}</tr></thead><tbody>${corpo}</tbody></table>`
      : `<p class="empty" style="padding:22px">Nenhuma Etapa com estes filtros.</p>`}</div>`;
  const c = $("#conteudo");
  c.querySelectorAll("tr.e").forEach(tr => tr.onclick = ev => {
    const td = ev.target.closest("td.ed");
    if (td && !ev.target.closest("a")) { ev.stopPropagation(); abrirEditor(td, tr.dataset.id, td.dataset.ed); return; }
    navegar({ tarefa: tr.dataset.id });
  });
  c.querySelectorAll("button.tri").forEach(b => b.onclick = ev => { ev.stopPropagation(); const k = b.dataset.g; cfg.recolhidos = cfg.recolhidos.includes(k) ? cfg.recolhidos.filter(x => x !== k) : [...cfg.recolhidos, k]; mudouConfig(); });
  c.querySelectorAll("th[data-col]").forEach(h => h.onclick = () => { const col = h.dataset.col; cfg.ordenar = { col, dir: cfg.ordenar.col === col ? -cfg.ordenar.dir : 1 }; mudouConfig(); });
  $("#bConc").onclick = () => { cfg.concluidas = !cfg.concluidas; mudouConfig(); };
  const busca = $("#bBusca"); busca.oninput = () => { cfg.busca = busca.value; clearTimeout(busca.t); busca.t = setTimeout(() => { mudouConfig(); const b = $("#bBusca"); b.focus(); b.setSelectionRange(b.value.length, b.value.length); }, 250); };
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
  menu(ancora, `<label class="mi"><input type="checkbox" id="fAtr" ${f.atrasadas ? "checked" : ""}><span>Só com término vencido</span></label><hr>
    <h5>Status</h5>${m.statuses.map(s => ck("status", s.nome, s.nome, `<span class="dot" style="--c:${esc(s.cor)}"></span>`)).join("")}
    <hr><h5>Responsável</h5>${[...pessoas.values()].sort((a, b) => a.nome.localeCompare(b.nome)).map(p => ck("responsaveis", String(p.id), p.nome, avatar(p))).join("") || '<p class="cap" style="padding:4px 8px">Nenhum.</p>'}
    <hr><h5>Etiqueta</h5>${etiquetas.map(e => ck("etiquetas", e, e)).join("") || '<p class="cap" style="padding:4px 8px">Nenhuma.</p>'}
    ${dds.map(d => `<hr><h5>${esc(d.nome)}</h5>${d.opcoes.map(o => ck("c:" + d.id, o.id, o.nome, `<span class="dot" style="--c:${esc(o.cor || "#8E8E93")}"></span>`)).join("")}`).join("")}
    <hr><button class="mi" id="fLimpa">Limpar filtros</button>`, mn => {
    mn.querySelector("#fAtr").onchange = ev => { f.atrasadas = ev.target.checked; mudouConfig(); };
    mn.querySelectorAll("input[data-g]").forEach(x => x.onchange = () => {
      const g = x.dataset.g;
      if (g.startsWith("c:")) { f.campos = f.campos || {}; const a = new Set(f.campos[g.slice(2)] || []); x.checked ? a.add(x.value) : a.delete(x.value); f.campos[g.slice(2)] = [...a]; }
      else { const a = new Set(f[g] || []); x.checked ? a.add(x.value) : a.delete(x.value); f[g] = [...a]; }
      mudouConfig();
    });
    mn.querySelector("#fLimpa").onclick = () => { cfg.filtros = {}; fecharMenu(); mudouConfig(); };
  });
}
