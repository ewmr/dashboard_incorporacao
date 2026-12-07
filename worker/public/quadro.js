/* Quadro (estilo Kanban): Etapas em colunas por status ou por um campo de lista suspensa. Cada cartão mostra datas,
   Δ LB, responsáveis, etiquetas, andamento das subtarefas e desvios registrados. Arrastar um cartão para outra coluna
   muda o status (ou o campo) pela edição geral: grava na hora e confere, só nos cronogramas liberados. */
import { S, menu, fecharMenu, mudouConfig, navegar, toast } from "./aplicativo.js";
import { esc, tip, curto, norm, fechada, avatares, brc, sig, lbDe, hoje } from "./campos.js";
import { passa, nFiltros, menuFiltros } from "./lista.js";
import { editar, podeEditar } from "./edicao.js";
import { desviosDe, registros } from "./detalhe.js";
import { difDias } from "./motor.js";

const $ = s => document.querySelector(s);
const ICO_ETAPA = c => `<svg viewBox="0 0 14 14" class="bars" style="--c:${c}" aria-hidden="true"><rect x="4" y="2" width="9" height="2.5" rx="1.25"/><rect x="1" y="5.75" width="12" height="2.5" rx="1.25"/><rect x="1" y="9.5" width="7.5" height="2.5" rx="1.25"/></svg>`;

export function configQuadro(m) {
  /* colunas de concluídas e canceladas começam recolhidas */
  return { tipo: "quadro", agrupar: "status", filtros: {}, concluidas: true, busca: "", ordenar: "fim",
    recolhidos: m.statuses.filter(s => s.tipo === "done" || s.tipo === "closed").map(s => "s:" + s.nome) };
}
const opcoesAgrupar = m => [["status", "Status"], ...m.campos.filter(c => c.tipo === "drop_down").map(c => ["c:" + c.id, c.nome])];
const ORDENS = [["fim", "Término"], ["ini", "Início"], ["nome", "Nome"], ["dlb", "Δ LB (maior atraso primeiro)"]];

/* colunas na ordem do cronograma, inclusive as vazias (como no ClickUp) */
function colunas(m, cfg, vis) {
  if (cfg.agrupar.startsWith("c:")) {
    const def = m.defs.get(cfg.agrupar.slice(2));
    if (def) {
      const op = t => def.opcoes.find(o => o.id === t.campos[def.id] || String(o.ordem) === String(t.campos[def.id]));
      return [{ k: "c:~", nome: "Sem " + def.nome, cor: "#8E8E93", valor: null, its: vis.filter(t => !op(t)) },
        ...[...def.opcoes].sort((a, b) => a.ordem - b.ordem).map(o => ({ k: "c:" + o.id, nome: o.nome, cor: o.cor || "#8E8E93", valor: o.id, its: vis.filter(t => op(t)?.id === o.id) }))]
        .filter((c, i) => i > 0 || c.its.length);
    }
  }
  return [...m.statuses].sort((a, b) => a.ordem - b.ordem)
    .map(s => ({ k: "s:" + s.nome, nome: s.nome, cor: s.cor || "#8E8E93", valor: s.nome, fechada: s.tipo === "done" || s.tipo === "closed", its: vis.filter(t => t.status.nome === s.nome) }));
}

const DESV = {}; // empresa -> dados do Registro (para contar desvios por Etapa)
const desc = (id, m) => (m.filhos.get(id) || []).flatMap(f => [f, ...desc(f, m)]);

function cartao(t, m, dados) {
  const lb = lbDe(t), dlb = lb && t.fim ? difDias(lb, t.fim) : null;
  const subs = desc(t.id, m).map(id => m.porId.get(id)), feitas = subs.filter(fechada).length;
  const nDesv = dados ? desviosDe(dados, [t.id, ...subs.map(s => s.id)]).length : 0;
  const venc = t.fim && t.fim < hoje() && !fechada(t);
  return `<article class="qc${fechada(t) ? " fech" : ""}${S.tarefa === t.id ? " sel" : ""}" data-id="${t.id}" ${podeEditar() ? 'draggable="true"' : ""} tabindex="0">
    <div class="qc-t">${ICO_ETAPA(t.status.cor || "#8E8E93")}<span data-tip="${tip(t.nome)}">${esc(curto(t.nome))}</span></div>
    <div class="qc-d"><span class="dt">${brc(t.ini)}</span><span class="seta">→</span><span class="dt${venc ? " venc" : ""}">${brc(t.fim)}</span>
      ${dlb == null ? "" : `<span class="chip ${dlb > 0 ? "late" : dlb < 0 ? "ok" : "mute"}" data-tip="Término em relação à linha de base">${sig(dlb)}</span>`}</div>
    ${t.etiquetas.length ? `<div class="qc-g">${t.etiquetas.map(g => `<span class="tg" style="--c:${esc(g.bg || "#8E8E93")}">${esc(g.nome)}</span>`).join("")}</div>` : ""}
    <div class="qc-r">${t.responsaveis.length ? avatares(t.responsaveis) : '<span class="muted cap">sem responsável</span>'}
      <span class="sp"></span>
      ${nDesv ? `<span class="qc-desv" data-tip="${nDesv} desvio(s) registrado(s) nesta Etapa">⚑ ${nDesv}</span>` : ""}
      ${subs.length ? `<span class="qc-sub" data-tip="${feitas} de ${subs.length} subtarefa(s) concluída(s)"><i style="--p:${Math.round((feitas / subs.length) * 100)}%"></i>${feitas}/${subs.length}</span>` : ""}</div>
  </article>`;
}

export function renderQuadro() {
  const m = S.lista.m, cfg = S.cfg;
  const vis = m.etapas.filter(t => passa(t, { ...cfg, concluidas: true }, m));
  const chave = { fim: t => t.fim || "9999", ini: t => t.ini || "9999", nome: t => norm(curto(t.nome)), dlb: t => { const lb = lbDe(t); return lb && t.fim ? -difDias(lb, t.fim) : 9999; } }[cfg.ordenar] || (t => t.fim || "9999");
  const cols = colunas(m, cfg, vis);
  cols.forEach(c => c.its.sort((a, b) => { const x = chave(a), y = chave(b); return x < y ? -1 : x > y ? 1 : 0; }));
  const co = S.lista.info.empresa === "gadens" ? "gadens" : "makeit";
  const dados = DESV[co];
  if (dados === undefined) { DESV[co] = null; registros(co).then(d => { DESV[co] = d; if (S.cfg?.tipo === "quadro") renderQuadro(); }); }
  const lblAgr = opcoesAgrupar(m).find(([k]) => k === cfg.agrupar)?.[1] || "Status";
  const lblOrd = ORDENS.find(([k]) => k === cfg.ordenar)?.[1] || "Término";
  $("#conteudo").innerHTML = `
    <div class="ctrl">
      <button class="btn" id="bAgr">Colunas: ${esc(lblAgr)}</button>
      <button class="btn" id="bOrd">Ordenar: ${esc(lblOrd)}</button>
      <button class="btn${nFiltros(cfg) ? " on" : ""}" id="bFil">Filtros${nFiltros(cfg) ? " · " + nFiltros(cfg) : ""}</button>
      <span class="sp"></span>
      <label class="busca"><svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="7" cy="7" r="4.5"/><path d="m10.5 10.5 3 3"/></svg><input id="bBusca" placeholder="Buscar Etapa" value="${esc(cfg.busca || "")}" autocomplete="off"></label>
      <span class="lbl">${vis.length} de ${m.etapas.length} Etapas${podeEditar() ? "" : " · só leitura"}</span>
    </div>
    <div class="quadro">${cols.map(c => {
      const rec = cfg.recolhidos.includes(c.k);
      return `<section class="qcol${rec ? " rec" : ""}" data-k="${esc(c.k)}" style="--c:${esc(c.cor)}">
        <header class="qh" data-tip="${rec ? "Mostrar a coluna" : ""}"><span class="qh-n">${esc(c.nome)}</span><span class="n">${c.its.length}</span>
          <button class="qh-r" data-rec="${esc(c.k)}" aria-label="${rec ? "Mostrar" : "Recolher"} a coluna" data-tip="${rec ? "Mostrar" : "Recolher"} a coluna">${rec ? "›" : "‹"}</button></header>
        ${rec ? "" : `<div class="qb">${c.its.map(t => cartao(t, m, dados)).join("") || `<p class="qv">Nenhuma Etapa</p>`}</div>`}</section>`;
    }).join("")}</div>`;

  const c = $("#conteudo");
  c.querySelectorAll(".qc").forEach(el => {
    el.onclick = () => navegar({ tarefa: el.dataset.id });
    el.onkeydown = ev => { if (ev.key === "Enter") navegar({ tarefa: el.dataset.id }); };
  });
  c.querySelectorAll("[data-rec]").forEach(b => b.onclick = ev => { ev.stopPropagation(); const k = b.dataset.rec; cfg.recolhidos = cfg.recolhidos.includes(k) ? cfg.recolhidos.filter(x => x !== k) : [...cfg.recolhidos, k]; mudouConfig(); });
  c.querySelectorAll(".qcol.rec .qh").forEach(h => h.onclick = () => h.querySelector("[data-rec]").click());
  const busca = $("#bBusca"); busca.oninput = () => { cfg.busca = busca.value; clearTimeout(busca.t); busca.t = setTimeout(() => { mudouConfig(); const b = $("#bBusca"); b.focus(); b.setSelectionRange(b.value.length, b.value.length); }, 250); };
  $("#bAgr").onclick = ev => menu(ev.currentTarget, `<h5>Colunas por</h5>${opcoesAgrupar(m).map(([k, n]) => `<button class="mi" data-k="${esc(k)}" aria-checked="${cfg.agrupar === k}">${esc(n)}<span class="ck">✓</span></button>`).join("")}`,
    mn => mn.querySelectorAll(".mi").forEach(b => b.onclick = () => { cfg.agrupar = b.dataset.k; cfg.recolhidos = b.dataset.k === "status" ? configQuadro(m).recolhidos : []; fecharMenu(); mudouConfig(); }));
  $("#bOrd").onclick = ev => menu(ev.currentTarget, `<h5>Ordenar cartões por</h5>${ORDENS.map(([k, n]) => `<button class="mi" data-k="${k}" aria-checked="${cfg.ordenar === k}">${esc(n)}<span class="ck">✓</span></button>`).join("")}`,
    mn => mn.querySelectorAll(".mi").forEach(b => b.onclick = () => { cfg.ordenar = b.dataset.k; fecharMenu(); mudouConfig(); }));
  $("#bFil").onclick = ev => menuFiltros(ev.currentTarget, m);
  ligarArrastar(c, cols, m, cfg);
  requestAnimationFrame(() => { const ct = document.querySelector(".ctrl"); if (ct) document.documentElement.style.setProperty("--ctrl-h", ct.offsetHeight + "px"); });
}

/* arrastar e soltar: muda o status (ou a opção do campo) da Etapa */
function ligarArrastar(c, cols, m, cfg) {
  if (!podeEditar()) return;
  const campo = cfg.agrupar.startsWith("c:") ? m.defs.get(cfg.agrupar.slice(2)) : null;
  if (campo && !campo.editavel) return;
  let arrastando = null;
  c.querySelectorAll(".qc").forEach(el => {
    el.ondragstart = ev => { arrastando = el.dataset.id; el.classList.add("arr"); ev.dataTransfer.effectAllowed = "move"; ev.dataTransfer.setData("text/plain", el.dataset.id); };
    el.ondragend = () => { el.classList.remove("arr"); c.querySelectorAll(".qcol.alvo").forEach(x => x.classList.remove("alvo")); };
  });
  c.querySelectorAll(".qcol").forEach(col => {
    const dest = cols.find(x => x.k === col.dataset.k);
    col.ondragover = ev => { if (!arrastando) return; ev.preventDefault(); col.classList.add("alvo"); };
    col.ondragleave = ev => { if (!col.contains(ev.relatedTarget)) col.classList.remove("alvo"); };
    col.ondrop = async ev => {
      ev.preventDefault(); col.classList.remove("alvo");
      const t = m.porId.get(arrastando); arrastando = null;
      if (!t || !dest || dest.its.includes(t)) return;
      const op = campo ? { tipo: "campo", campo: campo.id, valor: dest.valor } : { tipo: "status", nome: dest.valor };
      c.querySelector(`.qc[data-id="${t.id}"]`)?.classList.add("gravando");
      if (await editar(t, op)) toast(`${curto(t.nome)} → ${dest.nome}.`);
    };
  });
}
