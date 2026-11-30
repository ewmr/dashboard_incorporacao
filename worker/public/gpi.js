/* Área da GPI — interface (Pacote 2: leitura e simulação; nada é gravado no ClickUp). */
import * as M from "./motor.js";
import { gantt } from "./gantt.js";
import { rede } from "./rede.js";

const $ = s => document.querySelector(s);
export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const br = d => (d ? d.slice(8, 10) + "/" + d.slice(5, 7) + "/" + d.slice(0, 4) : "—");
export const brc = d => (d ? d.slice(8, 10) + "/" + d.slice(5, 7) + "/" + d.slice(2, 4) : "—");
export const sig = n => (n == null ? "—" : (n > 0 ? "+" : n < 0 ? "−" : "") + Math.abs(n) + " d");
const dlt = (n, mute) => `<span class="dl ${n == null || n === 0 ? "mute" : n > 0 ? (mute ? "mute" : "late") : "ok"}">${sig(n)}</span>`;
export const curto = n => String(n || "").split("|").pop().replace(/^📌\s*/, "").trim();
export const hoje = () => M.diaDeMs(Date.now());
const tip = (...l) => esc(l.filter(Boolean).join("\n"));

export const SIT = {
  nao_iniciada: { t: "Não iniciada", c: "var(--label-3)" },
  iniciada: { t: "Iniciada", c: "#007AFF" },
  concluida: { t: "Concluída", c: "#34C759" },
};
export const ACAO = {
  mover: { t: "Mover", c: "var(--accent)" },
  ajustar_mae: { t: "Ajustar à subtarefas", c: "#5856D6" },
  sinalizar: { t: "Sinalizar", c: "#FF3B30" },
  nenhuma: { t: "—", c: "var(--label-3)" },
};
export const COR_SETOR = { "Incorporação": "#8d64d4", "Engenharia": "#e25b31", "Marketing": "#39b16a", "Jurídico": "#a76060", "Novos Negócios": "#f9d900", "Legalização": "#d265e6", "Crédito Imobiliário": "#ab4aba", "Produto": "#0091ff" };
export function corStatus(t) {
  const s = (t.status || "").toLowerCase();
  if (t.statusTipo === "done" || t.statusTipo === "closed") return /atraso/.test(s) ? "#00C7BE" : "#34C759";
  if (/atraso/.test(s)) return "#FF3B30";
  if (/fora do prazo/.test(s)) return "#FF9500";
  if (t.statusTipo === "open") return "#8E8E93";
  return "#007AFF";
}
const pl = (o, extra = "") => `<span class="pl" style="--c:${o.c}"${extra}>${esc(o.t)}</span>`;

/* ---------- estado ---------- */
export const E = { eu: null, listas: [], lista: null, previa: null, feriados: [], comp: null, sim: null, pagina: "vinculos", ui: {} };
try { E.ui = JSON.parse(localStorage.getItem("gpi-ui") || "{}") || {}; } catch { E.ui = {}; }
export const guardaUi = () => { try { localStorage.setItem("gpi-ui", JSON.stringify(E.ui)); } catch {} };

async function api(caminho, op = {}) {
  const r = await fetch("/api" + caminho, { ...op, headers: { ...(op.body ? { "content-type": "application/json" } : {}), ...(op.method && op.method !== "GET" ? { "X-GPI": "1" } : {}), ...(op.headers || {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.erro || "HTTP " + r.status); e.status = r.status; throw e; }
  return j;
}
export function toast(t) { const el = $("#toast"); el.textContent = t; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (el.hidden = true), 2800); }
function aviso(t, k) { const el = $("#aviso"); el.hidden = !t; el.className = "gpi-aviso" + (k ? " " + k : ""); el.textContent = t || ""; }

/* modelo da lista: tarefas por id, filhas, linhas do motor */
export function modelo() {
  const p = E.previa; if (!p) return null;
  const tarefas = p.tarefas || [];
  const porId = new Map(tarefas.map(t => [t.id, t]));
  const filhos = new Map();
  for (const t of tarefas) if (t.pai && porId.has(t.pai)) { if (!filhos.has(t.pai)) filhos.set(t.pai, []); filhos.get(t.pai).push(t.id); }
  const raizes = tarefas.filter(t => !t.pai || !porId.has(t.pai));
  const linhas = new Map((p.resultado?.linhas || []).map(l => [l.id, l]));
  const nome = id => curto(porId.get(id)?.nome) || id;
  const nivel = id => { let n = 0, t = porId.get(id); while (t?.pai && porId.has(t.pai)) { n++; t = porId.get(t.pai); } return n; };
  /* troca IDs de tarefa por nomes nos textos do motor ("o vínculo 86acvkm87 TI 2d pede…") */
  const legivel = txt => String(txt || "").replace(/\b[a-z0-9]{7,}\b/g, x => (porId.has(x) ? "«" + nome(x) + "»" : x));
  return { tarefas, porId, filhos, raizes, linhas, nome, nivel, legivel, calculadas: p.resultado?.calculadas || {} };
}
export const calendario = () => new M.Calendario(E.feriados, E.previa?.empresa || "makeit");

/* ---------- dica (hover) ---------- */
const tipEl = $("#tip");
document.addEventListener("mouseover", ev => {
  const el = ev.target.closest?.("[data-tip]"); if (!el) { tipEl.hidden = true; return; }
  tipEl.innerHTML = esc(el.getAttribute("data-tip")).replace(/\n/g, "<br>"); tipEl.hidden = false;
});
document.addEventListener("mousemove", ev => {
  if (tipEl.hidden) return;
  const w = tipEl.offsetWidth, h = tipEl.offsetHeight;
  tipEl.style.left = Math.min(ev.clientX + 14, innerWidth - w - 8) + "px";
  tipEl.style.top = (ev.clientY + 18 + h > innerHeight ? ev.clientY - h - 12 : ev.clientY + 18) + "px";
});

/* ---------- folha (detalhe) ---------- */
export function folha(titulo, corpo) {
  fechaFolha();
  const s = document.createElement("div");
  s.innerHTML = `<div class="scrim" id="scrim"></div><section class="glass sheet wide" role="dialog" aria-modal="true" aria-label="${esc(titulo)}">
    <div class="sh-h"><h2>${titulo}</h2><button class="ib" id="fechaFolha" aria-label="Fechar"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>
    <div class="sh-b">${corpo}</div></section>`;
  s.id = "folha"; document.body.append(s);
  $("#scrim").onclick = fechaFolha; $("#fechaFolha").onclick = fechaFolha; $("#fechaFolha").focus();
  return s;
}
export function fechaFolha() { $("#folha")?.remove(); }
addEventListener("keydown", ev => { if (ev.key === "Escape") fechaFolha(); });

export function detalheTarefa(id) {
  const m = modelo(), t = m.porId.get(id); if (!t) return;
  const l = m.linhas.get(id), erros = (E.previa.resultado?.erros || []).filter(e => e.tarefa === id);
  const vs = M.lerPredecessoras(t.predecessoras).vinculos;
  const restr = l?.restricoes || [];
  const suc = m.tarefas.filter(x => M.lerPredecessoras(x.predecessoras).vinculos.some(v => v.id === id));
  const linhaR = r => `<div class="vk-r${r.manda ? " manda" : ""}"><div><b>${esc(m.nome(r.pred))}</b> <span class="mono">${esc(M.formataVinculo(r.vinculo))}</span></div>
      <div>${r.alvo === "ini" ? "início" : "término"} exigido <b>${br(r.exigida)}</b></div><div>${r.manda ? pl({ t: "manda", c: "var(--accent)" }) : `<span class="cap">atendido</span>`}</div>
      <div class="s">${M.predecessorasLegiveis([r.vinculo], m.nome)} · atual: ${br(r.atual)}${r.manda ? " · é a restrição que define a data" : ""}</div></div>`;
  folha(esc(curto(t.nome)), `<div class="vk">
    <div class="sec-h"><div class="cap">${t.etapa ? "Etapa" : t.pai ? "Subtarefa de " + esc(m.nome(t.pai)) : "Tarefa"} · ${pl(SIT[l?.situacao || "nao_iniciada"])} · ${esc(t.status || "")}</div>
      <a class="pillbtn" href="${esc(t.url)}" target="_blank" rel="noopener">Abrir no ClickUp ↗</a></div>
    <div class="grid gpi-2">
      <div class="box"><h4>Datas</h4>
        <div class="row"><span>Atual</span><span class="v">${br(t.ini)} → ${br(t.fim)}</span></div>
        <div class="row"><span>Calculada</span><span class="v">${br(m.calculadas[id]?.ini)} → ${br(m.calculadas[id]?.fim)}</span></div>
        <div class="row"><span>LB (término)</span><span class="v">${br(t.lbFim)}</span></div>
        ${l?.donoFim ? `<div class="row"><span>Subtarefa dona do término</span><span class="v">${esc(m.nome(l.donoFim))}</span></div>` : ""}
        ${t.duracao ? `<div class="row"><span>Duração (GPI)</span><span class="v">${M.formataDuracao(t.duracao)}</span></div>` : ""}
      </div>
      <div class="box"><h4>🔗 Predecessoras</h4>
        <div class="vk-campo mono">${esc(t.predecessoras) || '<span class="muted">campo vazio</span>'}</div>
        <p class="cap" style="margin-top:6px">${vs.length ? esc(M.predecessorasLegiveis(vs, m.nome)) : "Sem vínculos."}</p>
        ${suc.length ? `<p class="cap">Sucessoras: ${suc.map(x => esc(m.nome(x.id))).join("; ")}</p>` : ""}
      </div></div>
    ${restr.length ? `<div class="box"><h4>Interpretação dos vínculos</h4>${restr.map(linhaR).join("")}</div>` : ""}
    ${l && l.motivo.length ? `<div class="box"><h4>Resultado do motor · ${pl(ACAO[l.acao])}</h4><ul>${l.motivo.map(x => `<li>${esc(m.legivel(x))}</li>`).join("")}</ul></div>` : ""}
    ${erros.length ? `<div class="box"><h4>Vínculos com erro</h4><ul>${erros.map(e => `<li><span class="mono">${esc(e.texto)}</span> — ${esc(e.erro)}</li>`).join("")}</ul></div>` : ""}
  </div>`);
}

/* ---------- páginas ---------- */
const PAG = {};

PAG.vinculos = () => {
  const p = E.previa, m = modelo(), r = p.resumo || {};
  const k = (rot, v, c, alvo, ins) => `<article class="card kpi lk" data-alvo="${alvo}" style="--c:${c}"><span class="k"><i></i>${rot}</span><b>${v ?? 0}</b><span class="ins">${ins}</span></article>`;
  const ln = [...m.linhas.values()].filter(l => l.acao !== "nenhuma");
  const ordemAc = { sinalizar: 0, mover: 1, ajustar_mae: 2 };
  ln.sort((a, b) => (ordemAc[a.acao] - ordemAc[b.acao]) || (a.calculada.ini || "").localeCompare(b.calculada.ini || ""));
  const comVinc = m.tarefas.filter(t => t.predecessoras);
  const erros = p.resultado?.erros || [], nat = p.nativas || [], ext = (p.externas || []).filter(x => x.tipo === "data");
  $("#pagina").innerHTML = `
    <div class="grid gpi-kpis">
      ${k("Correções propostas", r.alteracoesPropostas, "var(--accent)", "sec-prev", "datas que o motor mudaria")}
      ${k("Deslocamentos por vínculo", r.deslocamentos, "#FF9500", "sec-prev", "blocos não iniciados a mover")}
      ${k("Etapas ≠ subtarefas", r.etapasDiferentesDasSubtarefas, "#5856D6", "sec-prev", "datas da mãe fora das filhas")}
      ${k("Sinalizações", r.sinalizacoes, "#FF3B30", "sec-prev", "iniciadas com vínculo violado")}
      ${k("Vínculos com erro", r.vinculosComErro, "#FF3B30", "sec-err", "não aplicados")}
      ${k("Dependências nativas", r.nativasAConverter, "#8E8E93", "sec-nat", "a converter para o campo")}
      ${k("Datas mudadas por fora", r.mudancasExternas, "#007AFF", "sec-ext", "desde a leitura anterior")}
      ${k("Tarefas lidas", r.tarefas, "var(--label-3)", "sec-vinc", `${r.etapas || 0} Etapas`)}
    </div>
    <article class="card" id="sec-prev"><div class="ch"><div><h3>Prévia de correções</h3><p class="cap">o que o motor faria hoje · Fase 1: nada é gravado no ClickUp</p></div></div>
      ${ln.length ? `<div class="tbl"><table class="t"><thead><tr><th>Tarefa</th><th>Situação</th><th>Datas atuais</th><th>Calculadas</th><th class="n">Δ</th><th>Motivo</th><th>Ação</th></tr></thead><tbody>
      ${ln.map(l => `<tr class="lk" data-id="${l.id}"><td>${esc(m.nome(l.id))}${l.pai ? `<div class="cap">${esc(m.nome(l.pai))}</div>` : ""}</td><td>${pl(SIT[l.situacao])}</td>
        <td>${brc(l.atual.ini)} → ${brc(l.atual.fim)}</td><td>${brc(l.calculada.ini)} → ${brc(l.calculada.fim)}</td><td class="n">${dlt(M.difDias(l.atual.fim || l.atual.ini, l.calculada.fim || l.calculada.ini))}</td>
        <td class="w">${esc(m.legivel(l.motivo.join(" · ")))}</td><td>${pl(ACAO[l.acao])}</td></tr>`).join("")}</tbody></table></div>` : `<p class="vazio">Nenhuma correção: as datas estão coerentes com as subtarefas e os vínculos.</p>`}
    </article>
    <article class="card" id="sec-vinc"><div class="ch"><div><h3>Vínculos por tarefa</h3><p class="cap">texto do campo 🔗 Predecessoras e a interpretação do motor · clique para o detalhe</p></div></div>
      ${comVinc.length ? `<div class="tbl"><table class="t"><thead><tr><th>Tarefa</th><th>Campo</th><th>Interpretação</th><th>Manda</th></tr></thead><tbody>
      ${comVinc.map(t => { const l = m.linhas.get(t.id), vs = M.lerPredecessoras(t.predecessoras).vinculos;
        return `<tr class="lk" data-id="${t.id}"><td>${esc(m.nome(t.id))}</td><td class="mono">${esc(t.predecessoras)}</td><td class="w">${esc(M.predecessorasLegiveis(vs, m.nome))}</td><td>${l?.manda ? esc(m.nome(l.manda)) : "—"}</td></tr>`; }).join("")}
      </tbody></table></div>` : `<p class="vazio">Nenhuma tarefa com o campo 🔗 Predecessoras preenchido.</p>`}
    </article>
    <div class="grid gpi-2">
      <article class="card" id="sec-err"><div class="ch"><div><h3>Vínculos com erro</h3><p class="cap">nunca são aplicados</p></div></div>
        ${erros.length ? `<div class="tbl"><table class="t" style="min-width:0"><thead><tr><th>Tarefa</th><th>Trecho</th><th>Erro</th></tr></thead><tbody>
        ${erros.map(e => `<tr class="lk" data-id="${e.tarefa}"><td>${esc(m.nome(e.tarefa))}</td><td class="mono">${esc(e.texto)}</td><td class="w">${esc(e.erro)}</td></tr>`).join("")}</tbody></table></div>` : `<p class="vazio">Nenhum vínculo com erro.</p>`}
      </article>
      <article class="card" id="sec-ext"><div class="ch"><div><h3>Datas mudadas por fora</h3><p class="cap">desde a leitura anterior${p.fotoAnterior ? " (" + new Date(p.fotoAnterior).toLocaleString("pt-BR") + ")" : ""}, sem escrita da rotina</p></div></div>
        ${ext.length ? `<div class="tbl"><table class="t" style="min-width:0"><thead><tr><th>Tarefa</th><th>Campo</th><th>Antes</th><th>Depois</th><th class="n">Δ</th></tr></thead><tbody>
        ${ext.map(x => `<tr class="lk" data-id="${x.tarefa}"><td>${esc(m.nome(x.tarefa))}</td><td>${x.campo === "ini" ? "início" : "término"}</td><td>${brc(x.antes)}</td><td>${brc(x.depois)}</td><td class="n">${dlt(M.difDias(x.antes, x.depois))}</td></tr>`).join("")}</tbody></table></div>` : `<p class="vazio">Nenhuma data mudou desde a leitura anterior.</p>`}
      </article>
    </div>
    <article class="card" id="sec-nat"><div class="ch"><div><h3>Dependências nativas a converter</h3><p class="cap">"aguardando" do ClickUp → vínculo TI no campo · Fase 1: só relatório; a conversão e a remoção entram no Pacote 5</p></div></div>
      ${nat.length ? `<div class="tbl"><table class="t"><thead><tr><th>Sucessora</th><th>Predecessora</th><th>Vínculo proposto</th><th>Ação</th></tr></thead><tbody>
      ${nat.map(x => `<tr class="lk" data-id="${x.sucessora}"><td>${esc(m.nome(x.sucessora))}</td><td>${esc(m.nome(x.predecessora))}</td><td class="mono">${esc(x.vinculo)}</td><td>${x.jaNoCampo ? pl({ t: "já no campo: remover nativa", c: "#8E8E93" }) : pl({ t: "acrescentar ao campo", c: "var(--accent)" })}</td></tr>`).join("")}</tbody></table></div>` : `<p class="vazio">Nenhuma dependência nativa.</p>`}
    </article>`;
  $("#pagina").querySelectorAll(".kpi[data-alvo]").forEach(c => c.onclick = () => document.getElementById(c.dataset.alvo)?.scrollIntoView({ behavior: "smooth", block: "start" }));
  $("#pagina").querySelectorAll("tr.lk").forEach(tr => tr.onclick = () => detalheTarefa(tr.dataset.id));
};

/* ícones no estilo do Finder (os mesmos do Registro de Desvios) */
const TRI = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M4.3 2.1 8.2 6l-3.9 3.9" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
export function pasta(c) { return `<svg viewBox="0 0 20 16" class="gi" aria-hidden="true"><path d="M1.5 2.9c0-.8.6-1.4 1.4-1.4h4.3c.4 0 .8.2 1.1.5l1 1.1c.3.3.6.4 1 .4h6.8c.8 0 1.4.6 1.4 1.4v8.4c0 .8-.6 1.4-1.4 1.4H2.9c-.8 0-1.4-.6-1.4-1.4z" style="fill:color-mix(in srgb,${c} 78%,#000)"/><path d="M1.5 5.6c0-.8.6-1.4 1.4-1.4h14.2c.8 0 1.4.6 1.4 1.4v7.3c0 .8-.6 1.4-1.4 1.4H2.9c-.8 0-1.4-.6-1.4-1.4z" style="fill:${c}"/></svg>`; }
const barras = c => `<svg viewBox="0 0 14 14" class="bars" style="--c:${c}" aria-hidden="true"><rect x="4" y="2" width="9" height="2.5" rx="1.25"/><rect x="1" y="5.75" width="12" height="2.5" rx="1.25"/><rect x="1" y="9.5" width="7.5" height="2.5" rx="1.25"/></svg>`;

PAG.etapas = () => {
  const m = modelo(), agr = E.ui.agrupar || "situacao";
  const abertos = E.ui.abertos || (E.ui.abertos = {});
  const sitDe = t => m.linhas.get(t.id)?.situacao || (t.statusTipo === "done" || t.statusTipo === "closed" ? "concluida" : t.statusTipo === "open" ? "nao_iniciada" : "iniciada");
  const grupos = agr === "setor"
    ? [...new Set(m.raizes.map(t => t.setor || "Sem setor"))].sort().map(s => ({ k: s, t: s, c: COR_SETOR[s] || "#8E8E93", its: m.raizes.filter(t => (t.setor || "Sem setor") === s) }))
    : [["iniciada", "Em andamento", "#007AFF"], ["nao_iniciada", "Não iniciadas", "#8E8E93"], ["concluida", "Concluídas", "#34C759"]].map(([k, t, c]) => ({ k, t, c, its: m.raizes.filter(x => sitDe(x) === k) }));
  const lin = (t, cls) => {
    const c = m.calculadas[t.id] || {}, dLb = t.lbFim && t.fim ? M.difDias(t.lbFim, t.fim) : null, l = m.linhas.get(t.id);
    const muda = c.ini !== t.ini || c.fim !== t.fim;
    const vs = M.lerPredecessoras(t.predecessoras).vinculos;
    return `<tr class="${cls}" data-id="${t.id}"><td><span class="nm">${cls.startsWith("e") && m.filhos.get(t.id) ? `<button class="tri" data-t="${t.id}" aria-expanded="${!!abertos[t.id]}" aria-label="Subtarefas">${TRI}</button>` : ""}${barras(corStatus(t))}<span data-tip="${tip(t.nome)}">${esc(curto(t.nome))}</span></span></td>
      <td><span class="pl" style="--c:${corStatus(t)}">${esc(t.status || "")}</span></td><td>${brc(t.ini)}</td><td>${brc(t.fim)}</td>
      <td>${muda ? `<span class="dl late" data-tip="${tip("Calculada pelo motor", br(c.ini) + " → " + br(c.fim))}">${brc(c.fim)}</span>` : '<span class="muted">—</span>'}</td>
      <td>${brc(t.lbFim)}</td><td class="n">${dlt(dLb)}</td>
      <td class="w" style="min-width:160px">${vs.length ? esc(M.predecessorasLegiveis(vs, m.nome)) : '<span class="muted">—</span>'}${l?.manda ? `<div class="cap">manda: ${esc(m.nome(l.manda))}</div>` : ""}</td>
      <td>${esc((t.responsaveis || []).join(", ")) || '<span class="muted">—</span>'}</td><td>${t.setor ? `<span class="tagc" style="--c:${COR_SETOR[t.setor] || "#8E8E93"}">${esc(t.setor)}</span>` : "—"}</td></tr>`;
  };
  const subs = (id, n) => (m.filhos.get(id) || []).map(x => m.porId.get(x)).sort((a, b) => (a.ini || "9").localeCompare(b.ini || "9"))
    .flatMap(s => [lin(s, "s" + (n > 1 ? " n2" : "")), ...(n < 2 ? subs(s.id, n + 1) : [])]);
  let corpo = "";
  for (const g of grupos) {
    const ab = abertos["g:" + g.k] !== false;
    corpo += `<tr class="g"><td colspan="10"><button class="tri" data-t="g:${g.k}" aria-expanded="${ab}" ${g.its.length ? "" : "disabled"}>${TRI}</button>${pasta(g.c)}${esc(g.t)}<span class="gc">${g.its.length}</span></td></tr>`;
    if (!ab) continue;
    for (const t of g.its.sort((a, b) => (a.fim || "9").localeCompare(b.fim || "9"))) { corpo += lin(t, "e"); if (abertos[t.id]) corpo += subs(t.id, 1).join(""); }
  }
  $("#pagina").innerHTML = `<article class="card"><div class="ch"><div><h3>Etapas</h3><p class="cap">clique numa linha para ver os vínculos · "Calculada" aparece quando o motor mudaria o término</p></div>
      <div class="seg" role="radiogroup" aria-label="Agrupar por"><button role="radio" data-g="situacao" aria-checked="${agr === "situacao"}">Por situação</button><button role="radio" data-g="setor" aria-checked="${agr === "setor"}">Por setor</button></div></div>
    <div class="tbl"><table class="fl"><thead><tr><th>Etapa</th><th>Status</th><th>Início</th><th>Término</th><th>Calculada</th><th>LB</th><th class="n">Δ LB</th><th>Predecessoras</th><th>Responsável</th><th>Setor</th></tr></thead><tbody>${corpo}</tbody></table></div></article>`;
  $("#pagina").querySelectorAll(".seg button").forEach(b => b.onclick = () => { E.ui.agrupar = b.dataset.g; guardaUi(); PAG.etapas(); });
  $("#pagina").querySelectorAll("button.tri").forEach(b => b.onclick = ev => { ev.stopPropagation(); const k = b.dataset.t; abertos[k] = k.startsWith("g:") ? abertos[k] === false : !abertos[k]; guardaUi(); PAG.etapas(); });
  $("#pagina").querySelectorAll("tr.e,tr.s").forEach(tr => tr.onclick = () => detalheTarefa(tr.dataset.id));
};

PAG.gantt = () => {
  $("#pagina").innerHTML = `<article class="card" id="ganttCard"></article>`;
  gantt($("#ganttCard"), { modo: "normal" });
};
PAG.comparacao = async () => {
  $("#pagina").innerHTML = `<article class="card" id="ganttCard"><p class="vazio">Carregando a fotografia da segunda-feira anterior…</p></article>`;
  try { E.comp = await api("/comparacao?lista=" + E.lista); } catch (e) { $("#ganttCard").innerHTML = `<p class="vazio">${esc(e.message)}</p>`; return; }
  gantt($("#ganttCard"), { modo: "comparacao", anterior: E.comp.anterior, dia: E.comp.dia });
};
PAG.rede = () => {
  $("#pagina").innerHTML = `<article class="card" id="redeCard"></article>`;
  rede($("#redeCard"));
};

PAG.agenda = () => {
  const m = modelo(), por = E.ui.agPor || "semana", h = hoje();
  const ini = por === "semana" ? M.somaDias(h, -((M.diaDaSemana(h) + 6) % 7)) : h.slice(0, 8) + "01";
  const per = [];
  for (let i = 0; i < (por === "semana" ? 8 : 6); i++) {
    const a = por === "semana" ? M.somaDias(ini, 7 * i) : new Date(Date.UTC(+ini.slice(0, 4), +ini.slice(5, 7) - 1 + i, 1)).toISOString().slice(0, 10);
    const b = por === "semana" ? M.somaDias(a, 6) : M.somaDias(new Date(Date.UTC(+a.slice(0, 4), +a.slice(5, 7), 1)).toISOString().slice(0, 10), -1);
    per.push({ a, b });
  }
  const aberto = t => !(t.statusTipo === "done" || t.statusTipo === "closed");
  const venc = m.tarefas.filter(t => aberto(t) && t.fim && t.fim < ini);
  const MES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  const item = (t, tipo, d) => `<div class="ag-i ${tipo}" data-id="${t.id}" style="--c:${corStatus(t)}"><i></i><span class="nm" data-tip="${tip(t.nome, (tipo === "fim" ? "Vence " : "Inicia ") + br(d))}">${esc(curto(t.nome))}</span><span class="d">${brc(d).slice(0, 5)}</span></div>`;
  $("#pagina").innerHTML = `<article class="card"><div class="ch"><div><h3>Agenda</h3><p class="cap">■ inícios · ● vencimentos · tarefas em aberto</p></div>
    <div class="seg" role="radiogroup"><button role="radio" data-p="semana" aria-checked="${por === "semana"}">Por semana</button><button role="radio" data-p="mes" aria-checked="${por === "mes"}">Por mês</button></div></div>
    ${venc.length ? `<div class="gpi-aviso err" style="margin-top:10px">${venc.length} tarefa(s) vencida(s) e não concluída(s): ${venc.slice(0, 6).map(t => esc(curto(t.nome))).join("; ")}${venc.length > 6 ? "…" : ""}</div>` : ""}
    <div class="ag">${per.map(p => {
      const is = m.tarefas.filter(t => aberto(t) && t.ini >= p.a && t.ini <= p.b), fs = m.tarefas.filter(t => aberto(t) && t.fim >= p.a && t.fim <= p.b);
      const tit = por === "semana" ? `${brc(p.a).slice(0, 5)} a ${brc(p.b).slice(0, 5)}` : `${MES[+p.a.slice(5, 7) - 1]}/${p.a.slice(2, 4)}`;
      return `<div class="ag-c${h >= p.a && h <= p.b ? " hoje" : ""}"><h4>${tit}<span>${is.length} início(s) · ${fs.length} vencimento(s)</span></h4>
        ${[...is.map(t => item(t, "ini", t.ini)), ...fs.map(t => item(t, "fim", t.fim))].join("") || '<span class="cap">Nada previsto.</span>'}</div>`;
    }).join("")}</div></article>`;
  $("#pagina").querySelectorAll(".seg button").forEach(b => b.onclick = () => { E.ui.agPor = b.dataset.p; guardaUi(); PAG.agenda(); });
  $("#pagina").querySelectorAll(".ag-i").forEach(el => el.onclick = () => detalheTarefa(el.dataset.id));
};

PAG.calendario = async () => {
  const anoAt = +hoje().slice(0, 4);
  const ABR = { ambas: "Make It e Gadens", makeit: "Make It", gadens: "Gadens" };
  const desenha = () => {
    const fs = E.feriados;
    $("#pagina").innerHTML = `
    <article class="card"><div class="ch"><div><h3>Dias não úteis</h3><p class="cap">sábados e domingos já são não úteis · os dias abaixo valem para defasagens e durações em dias úteis ("du")</p></div>
      <div class="cal-anos"><span class="cap">Buscar na Feriados API:</span>${[anoAt, anoAt + 1, anoAt + 2].map(a => `<button class="pillbtn" data-ano="${a}">${a}</button>`).join("")}</div></div>
      <form class="cal-f" id="calForm" style="margin-top:12px">
        <label>Data inicial<input class="gpi-in" type="date" name="ini" required></label>
        <label>Data final (opcional)<input class="gpi-in" type="date" name="fim"></label>
        <label>Nome<input class="gpi-in" name="nome" required maxlength="120" placeholder="Ex.: Férias coletivas"></label>
        <label>Abrangência<select class="gpi-in" name="abrangencia"><option value="ambas">Make It e Gadens</option><option value="makeit">Make It</option><option value="gadens">Gadens</option></select></label>
        <button class="pillbtn pri" type="submit">Cadastrar</button></form>
      ${fs.length ? `<div class="tbl"><table class="t"><thead><tr><th>Data</th><th>Nome</th><th>Abrangência</th><th>Origem</th><th>Cadastrado por</th><th></th></tr></thead><tbody>
      ${fs.map(f => `<tr><td>${br(f.ini)}${f.fim ? " a " + br(f.fim) : ""}</td><td>${esc(f.nome)}</td><td>${ABR[f.abrangencia]}</td><td>${f.origem === "feriadosapi" ? "Feriados API" : "manual"}</td><td>${esc(f.criado_por || "")}</td>
        <td class="n"><button class="ib" data-del="${f.id}" aria-label="Excluir ${esc(f.nome)}" data-tip="Excluir"><svg viewBox="0 0 24 24"><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12"/></svg></button></td></tr>`).join("")}</tbody></table></div>`
      : `<p class="vazio">Nenhum dia não útil cadastrado ainda. Use a busca na Feriados API ou cadastre acima.</p>`}
    </article>`;
    $("#calForm").onsubmit = async ev => {
      ev.preventDefault(); const f = Object.fromEntries(new FormData(ev.target));
      try { await api("/feriados", { method: "POST", body: JSON.stringify(f) }); toast("Cadastrado."); await recarregaFeriados(); desenha(); } catch (e) { toast(e.message); }
    };
    $("#pagina").querySelectorAll("[data-del]").forEach(b => b.onclick = async () => {
      const f = E.feriados.find(x => x.id === +b.dataset.del); if (!f || !confirm(`Excluir "${f.nome}" (${br(f.ini)})? Fica registrado no log.`)) return;
      try { await api("/feriados/" + f.id, { method: "DELETE" }); toast("Excluído."); await recarregaFeriados(); desenha(); } catch (e) { toast(e.message); }
    });
    $("#pagina").querySelectorAll("[data-ano]").forEach(b => b.onclick = () => importa(+b.dataset.ano));
  };
  const importa = async ano => {
    let s;
    try { s = await api("/feriados/sugestao?ano=" + ano); } catch (e) { toast(e.message); return; }
    const SITC = { novo: "var(--accent)", cadastrado: "#34C759", "cadastrado com outro nome": "#FF9500" };
    const f = folha(`Feriados de ${ano} · Curitiba`, `<p class="cap">Fonte: ${esc(s.fonte)}. Marque o que deve virar dia não útil. Pontos facultativos vêm desmarcados. Nada é gravado até você confirmar.</p>
      <div class="tbl"><table class="t"><thead><tr><th></th><th>Data</th><th>Nome</th><th>Tipo</th><th>Situação</th></tr></thead><tbody>
      ${s.itens.map((x, i) => `<tr><td><input type="checkbox" data-i="${i}" ${x.marcado ? "checked" : ""} ${x.situacao === "cadastrado" ? "disabled" : ""} aria-label="Importar ${esc(x.nome)}"></td><td>${br(x.ini)}</td><td>${esc(x.nome)}</td><td>${esc(x.facultativo ? "Ponto facultativo" : x.tipo.toLowerCase())}</td><td>${pl({ t: x.situacao, c: SITC[x.situacao] })}</td></tr>`).join("")}</tbody></table></div>
      <div class="sec-h"><span class="cap" id="impN"></span><div class="acts"><button class="pillbtn" id="impCancela">Cancelar</button><button class="pillbtn pri" id="impOk">Gravar selecionados</button></div></div>`);
    const conta = () => { f.querySelector("#impN").textContent = f.querySelectorAll("input[data-i]:checked").length + " selecionado(s)"; };
    f.querySelectorAll("input[data-i]").forEach(c => c.onchange = conta); conta();
    f.querySelector("#impCancela").onclick = fechaFolha;
    f.querySelector("#impOk").onclick = async () => {
      const itens = [...f.querySelectorAll("input[data-i]:checked")].map(c => s.itens[+c.dataset.i]).map(x => ({ ini: x.ini, nome: x.nome, abrangencia: x.abrangencia, ref: x.ref }));
      if (!itens.length) { toast("Nada selecionado."); return; }
      try { const r = await api("/feriados/importar", { method: "POST", body: JSON.stringify({ itens }) }); toast(r.gravados + " gravado(s)."); fechaFolha(); await recarregaFeriados(); desenha(); } catch (e) { toast(e.message); }
    };
  };
  await recarregaFeriados(); desenha();
};
async function recarregaFeriados() { try { E.feriados = await api("/feriados"); } catch { E.feriados = E.feriados || []; } }

/* ---------- carregamento e navegação ---------- */
async function carregaLista() {
  E.sim = null;
  try { E.previa = await api("/previa?lista=" + E.lista); }
  catch (e) { E.previa = null; aviso(e.status === 404 ? "A rotina ainda não leu este cronograma. Use o botão de atualizar para ler agora." : "Não foi possível carregar: " + e.message, "err"); return; }
  aviso(null);
  const p = E.previa, at = new Date(p.quando);
  document.documentElement.dataset.inc = p.empresa === "gadens" ? "Gadens" : "Make It";
  $("#cabInfo").innerHTML = `${esc(p.nome)} · lido do ClickUp em ${at.toLocaleDateString("pt-BR")} às ${at.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })} · <a href="https://app.clickup.com/v/li/${esc(E.lista)}" target="_blank" rel="noopener">abrir a lista ↗</a>`;
}
function mostra() {
  const pg = (location.hash.slice(1) || "vinculos").split("?")[0];
  E.pagina = PAG[pg] ? pg : "vinculos";
  document.querySelectorAll("#nav .ni").forEach(a => a.classList.toggle("on", a.dataset.p === E.pagina));
  if (!E.previa && E.pagina !== "calendario") { $("#pagina").innerHTML = ""; return; }
  PAG[E.pagina]();
}
addEventListener("hashchange", mostra);

$("#temaBtn").onclick = () => { const t = document.documentElement.dataset.theme === "dark" ? "light" : "dark"; document.documentElement.dataset.theme = t; try { localStorage.setItem("dash-tema", t); } catch {} if (["gantt", "comparacao", "rede"].includes(E.pagina)) mostra(); };
$("#rodarBtn").onclick = async () => {
  const b = $("#rodarBtn"); if (b.classList.contains("girando")) return;
  try { await api("/rodar", { method: "POST" }); } catch (e) { toast(e.message); return; }
  b.classList.add("girando"); toast("Lendo o ClickUp…");
  const antes = E.previa?.quando;
  for (let i = 0; i < 40; i++) {
    await new Promise(r => setTimeout(r, 4000));
    const ex = (await api("/execucoes").catch(() => []))[0];
    if (ex && ex.status !== "rodando") {
      b.classList.remove("girando");
      if (ex.status === "erro") { toast("A leitura falhou: " + (ex.erro || "")); return; }
      await carregaLista(); if (E.previa?.quando !== antes) toast("Dados atualizados."); mostra(); return;
    }
  }
  b.classList.remove("girando"); toast("A leitura está demorando; confira depois.");
};
$("#listaSel").onchange = async () => { E.lista = $("#listaSel").value; E.ui.lista = E.lista; guardaUi(); await carregaLista(); mostra(); };

(async () => {
  try { E.eu = await api("/eu"); }
  catch (e) { $("#cabInfo").textContent = ""; aviso(e.status === 401 ? "Acesso não autorizado: entre pelo Cloudflare Access com um e-mail autorizado." : "Erro: " + e.message, "err"); return; }
  $("#quem").innerHTML = `<b>${esc(E.eu.email)}</b>${E.eu.local ? " · desenvolvimento local" : ""}`;
  E.listas = Object.entries(E.eu.listas).map(([id, x]) => ({ id, ...x }));
  E.lista = E.listas.some(l => l.id === E.ui.lista) ? E.ui.lista : E.listas[0]?.id;
  $("#listaSel").innerHTML = E.listas.map(l => `<option value="${l.id}" ${l.id === E.lista ? "selected" : ""}>${esc(l.nome)}</option>`).join("");
  await Promise.all([carregaLista(), recarregaFeriados()]);
  mostra();
})();
