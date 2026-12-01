/* Gantt sob medida (SVG): Etapas com subtarefas recolhíveis, LB como barra fantasma, setas com tipo e defasagem,
   marcos em losango, linha do hoje, zoom, cor por setor ou status, caminho crítico, comparação com a semana
   passada e modo simulação (arrastar recalcula a cascata no navegador com o mesmo motor; nada é gravado). */
import * as M from "./motor.js";
import { E, modelo, calendario, esc, br, brc, sig, curto, hoje, corStatus, COR_SETOR, guardaUi, detalheTarefa, toast } from "./gpi.js";

const ZOOM = { semana: 26, mes: 6.5, trimestre: 2.3 };
const LINHA = 30, CAB = 44;
const TRI = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M4.3 2.1 8.2 6l-3.9 3.9" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const MES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const fechada = t => t.statusTipo === "done" || t.statusTipo === "closed";
const tip = (...l) => esc(l.filter(Boolean).join("\n"));

/* datas exibidas: as da simulação, se houver; senão as atuais */
function datas(m, sim) {
  const out = new Map();
  for (const t of m.tarefas) out.set(t.id, sim?.tarefas.get(t.id) || { ini: t.ini, fim: t.fim });
  return out;
}

/* caminho crítico: a partir do maior término, segue a restrição que "manda" ou a subtarefa dona do término */
function critico(m, dt, linhas) {
  const ids = new Set();
  let fim = null, cur = null;
  for (const t of m.raizes) { const d = dt.get(t.id); if (d?.fim && (!fim || d.fim > fim)) { fim = d.fim; cur = t.id; } }
  for (let g = 0; cur && g < 200 && !ids.has(cur); g++) {
    ids.add(cur);
    const l = linhas.get(cur), r = l?.restricoes?.find(x => x.manda);
    if (r && r.exigida && r.exigida === (r.alvo === "ini" ? dt.get(cur)?.ini : dt.get(cur)?.fim)) { cur = r.pred; continue; }
    const fs = (m.filhos.get(cur) || []);
    if (fs.length) { const df = dt.get(cur)?.fim; cur = fs.find(x => dt.get(x)?.fim === df) || null; continue; }
    // subindo: se a tarefa não tem quem a defina, a mãe pode ter
    cur = null;
  }
  return ids;
}

export function gantt(card, { modo = "normal", anterior = null, dia = null } = {}) {
  const m = modelo(), cal = calendario();
  const sim = modo === "comparacao" ? null : E.sim; // a comparação mostra o ClickUp de hoje, sem simulação
  const ui = E.ui, zoom = ui.gZoom || "mes", cor = ui.gCor || "setor", ver = ui.gCritico || false;
  const abertos = ui.gAbertos || (ui.gAbertos = {});
  const dt = datas(m, sim), linhas = sim ? sim.linhas : m.linhas;
  const ant = anterior ? new Map((anterior.tarefas || []).map(t => [t.id, t])) : null;
  const crit = ver ? critico(m, dt, linhas) : new Set();

  /* linhas visíveis */
  const vis = [];
  const ordena = ids => ids.map(id => m.porId.get(id)).sort((a, b) => (dt.get(a.id)?.ini || "9").localeCompare(dt.get(b.id)?.ini || "9"));
  const poe = (t, n) => { vis.push({ t, n }); if (abertos[t.id] && n < 2) ordena(m.filhos.get(t.id) || []).forEach(f => poe(f, n + 1)); };
  ordena(m.raizes.map(t => t.id)).forEach(t => poe(t, 0));
  const linhaDe = new Map(vis.map((v, i) => [v.t.id, i]));
  const visivel = id => { let t = m.porId.get(id); while (t && !linhaDe.has(t.id)) t = m.porId.get(t.pai); return t ? t.id : null; };

  /* escala */
  const todas = [...dt.values()].flatMap(d => [d.ini, d.fim]).concat(m.tarefas.map(t => t.lbFim), ant ? [...ant.values()].flatMap(t => [t.ini, t.fim]) : [], [hoje()]).filter(Boolean).sort();
  const d0 = M.somaDias(todas[0] || hoje(), -10), d1 = M.somaDias(todas[todas.length - 1] || hoje(), 20);
  const px = ZOOM[zoom], W = Math.max(M.difDias(d0, d1) * px, 600), H = CAB + vis.length * LINHA + 8;
  const X = d => M.difDias(d0, d) * px, Y = i => CAB + i * LINHA + LINHA / 2;

  let s = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Gantt">`;
  /* grade: meses e semanas (ou dias no zoom semanal) */
  for (let d = d0; d <= d1; d = M.somaDias(d, 1)) {
    const x = X(d), dia1 = d.endsWith("-01"), seg = M.diaDaSemana(d) === 1;
    if (zoom === "semana" && !cal.ehUtil(d)) s += `<rect x="${x}" y="${CAB}" width="${px}" height="${H - CAB}" fill="var(--fill)" opacity=".55"><title>${esc(cal.motivo(d) || "")}</title></rect>`;
    if (dia1) s += `<line x1="${x}" x2="${x}" y1="0" y2="${H}" stroke="var(--sep)"/><text class="mes" x="${x + 4}" y="15">${MES[+d.slice(5, 7) - 1]}/${d.slice(2, 4)}</text>`;
    if (zoom !== "trimestre" && seg) s += `<line x1="${x}" x2="${x}" y1="${CAB - 12}" y2="${H}" stroke="var(--grid)" stroke-dasharray="2 3"/><text x="${x + 3}" y="${CAB - 6}">${d.slice(8, 10)}</text>`;
    if (zoom === "semana" && !seg) s += `<text x="${x + 3}" y="${CAB - 6}" opacity=".6">${d.slice(8, 10)}</text>`;
  }
  s += `<line x1="0" x2="${W}" y1="${CAB}" y2="${CAB}" stroke="var(--sep)"/>`;
  vis.forEach((v, i) => { if (i % 2) s += `<rect x="0" y="${CAB + i * LINHA}" width="${W}" height="${LINHA}" fill="var(--fill)" opacity=".35"/>`; });

  /* setas de dependência (por baixo das barras) */
  let setas = "";
  for (const v of vis) {
    const t = v.t, vs = M.lerPredecessoras(t.predecessoras).vinculos; if (!vs.length) continue;
    const l = linhas.get(t.id), mandaId = l?.manda;
    for (const vk of vs) {
      const pid = visivel(vk.id); if (!pid || pid === t.id) continue;
      const pd = dt.get(vk.id) || dt.get(pid), sd = dt.get(t.id); if (!pd || !sd) continue;
      const deFim = vk.tipo === "TI" || vk.tipo === "TT", paraIni = vk.tipo === "TI" || vk.tipo === "II";
      const x1 = deFim ? X(pd.fim || pd.ini) + px : X(pd.ini || pd.fim), y1 = Y(linhaDe.get(pid));
      const x2 = paraIni ? X(sd.ini || sd.fim) : X(sd.fim || sd.ini) + px, y2 = Y(linhaDe.get(t.id));
      const manda = mandaId === vk.id, cr = crit.has(t.id) && crit.has(vk.id);
      const c = cr ? "#FF3B30" : manda ? "var(--accent)" : "var(--label-3)";
      const xm = Math.max(x1 + 8, Math.min(x2 - 8, x1 + 14));
      const path = `M${x1},${y1} H${xm} V${y2} H${x2 + (paraIni ? -3 : 3)}`;
      const def = vk.def.n ? ` ${vk.def.n > 0 ? "+" : "−"}${Math.abs(vk.def.n)}${vk.def.unidade === "uteis" ? "du" : "d"}` : "";
      setas += `<path d="${path}" fill="none" stroke="${c}" stroke-width="${cr ? 2.2 : manda ? 1.8 : 1.2}" marker-end="url(#ponta${cr ? "C" : manda ? "M" : ""})"><title>${esc(m.nome(vk.id))} → ${esc(m.nome(t.id))} (${vk.tipo}${def})${manda ? " · manda" : ""}</title></path>`;
      if (zoom !== "trimestre") setas += `<text x="${xm + 3}" y="${(y1 < y2 ? y2 - 5 : y2 + 12)}" font-size="9" fill="${c}">${vk.tipo}${def}</text>`;
    }
  }
  s += `<defs>${[["", "var(--label-3)"], ["M", "var(--accent)"], ["C", "#FF3B30"]].map(([k, c]) => `<marker id="ponta${k}" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L8,4 L0,8 z" fill="${c}"/></marker>`).join("")}</defs>` + setas;

  /* barras */
  vis.forEach((v, i) => {
    const t = v.t, d = dt.get(t.id), y = Y(i), e = v.n === 0;
    const h = e ? 16 : 11, c = cor === "status" ? corStatus(t) : (COR_SETOR[t.setor] || "#8E8E93");
    if (t.lbFim && (d?.ini || t.ini)) {
      const a = d?.ini || t.ini, x = X(a), w = Math.max(X(t.lbFim) + px - x, 3);
      s += `<rect x="${x}" y="${y - h / 2 - 3}" width="${w}" height="${h + 6}" rx="${(h + 6) / 2}" fill="none" stroke="var(--label-3)" stroke-dasharray="3 3"><title>LB: término em ${br(t.lbFim)}</title></rect>`;
    }
    if (ant) {
      const a = ant.get(t.id);
      if (a?.ini || a?.fim) { const x = X(a.ini || a.fim), w = Math.max(X(a.fim || a.ini) + px - x, 3); s += `<rect x="${x}" y="${y + h / 2 + 1}" width="${w}" height="4" rx="2" fill="var(--label-2)" opacity=".45"><title>Segunda-feira anterior: ${br(a.ini)} → ${br(a.fim)}</title></rect>`; }
    }
    if (sim) {
      const o = m.porId.get(t.id);
      if ((o.ini !== d?.ini || o.fim !== d?.fim) && (o.ini || o.fim)) { const x = X(o.ini || o.fim), w = Math.max(X(o.fim || o.ini) + px - x, 3); s += `<rect x="${x}" y="${y - h / 2}" width="${w}" height="${h}" rx="${h / 2}" fill="none" stroke="var(--label-2)" stroke-dasharray="2 2" opacity=".7"><title>Antes da simulação: ${br(o.ini)} → ${br(o.fim)}</title></rect>`; }
    }
    if (!d?.ini && !d?.fim) return;
    const a = d.ini || d.fim, b = d.fim || d.ini, x = X(a), w = Math.max(X(b) + px - x, 4);
    const mudou = sim && (m.porId.get(t.id).ini !== d.ini || m.porId.get(t.id).fim !== d.fim);
    const fx = fechada(t) || modo === "comparacao";
    const titulo = tip(curto(t.nome), `${br(d.ini)} → ${br(d.fim)}`, t.status, t.lbFim ? "LB: " + br(t.lbFim) : "", fx ? "" : "Arraste para simular");
    if (t.marco && a === b) {
      const cx = x + px / 2, r = 7;
      s += `<path class="bar${fx ? " fixa" : ""}" data-id="${t.id}" d="M${cx},${y - r} L${cx + r},${y} L${cx},${y + r} L${cx - r},${y} Z" fill="${c}" stroke="${crit.has(t.id) ? "#FF3B30" : "var(--card-solid)"}" stroke-width="${crit.has(t.id) ? 2.2 : 1.5}"><title>${titulo}</title></path>`;
    } else {
      s += `<rect class="bar${fx ? " fixa" : ""}" data-id="${t.id}" x="${x}" y="${y - h / 2}" width="${w}" height="${h}" rx="${h / 2}" fill="${c}" opacity="${fechada(t) ? .45 : e ? 1 : .85}" stroke="${crit.has(t.id) ? "#FF3B30" : mudou ? "var(--accent)" : "none"}" stroke-width="${crit.has(t.id) || mudou ? 2.2 : 0}"><title>${titulo}</title></rect>`;
      if (t.marco) { const cx = X(b) + px / 2; s += `<path d="M${cx},${y - 6} L${cx + 6},${y} L${cx},${y + 6} L${cx - 6},${y} Z" fill="var(--label)" pointer-events="none"/>`; }
    }
    if (ant && ant.get(t.id)?.fim && d.fim) {
      const df = M.difDias(ant.get(t.id).fim, d.fim);
      if (df) s += `<text x="${X(b) + px + 6}" y="${y + 4}" font-weight="600" fill="${df > 0 ? "var(--red-ink)" : "var(--green-ink)"}">${sig(df)}</text>`;
    }
  });
  const hj = X(hoje());
  s += `<line x1="${hj}" x2="${hj}" y1="${CAB - 14}" y2="${H}" stroke="var(--accent)" stroke-width="1.5"/><text x="${hj + 4}" y="${CAB - 18}" fill="var(--accent)" font-weight="600">hoje</text></svg>`;

  /* coluna de nomes */
  const nomes = vis.map((v, i) => {
    const t = v.t, temF = (m.filhos.get(t.id) || []).length && v.n < 2;
    return `<div class="g-row ${v.n ? "s" + (v.n > 1 ? " n2" : "") : "e"}" data-i="${i}" data-id="${t.id}">${temF ? `<button class="tri" data-t="${t.id}" aria-expanded="${!!abertos[t.id]}" aria-label="Subtarefas de ${esc(curto(t.nome))}">${TRI}</button>` : v.n ? "" : '<span style="width:18px;flex:none"></span>'}<span class="nmx" data-tip="${tip(t.nome)}">${esc(curto(t.nome))}</span></div>`;
  }).join("");

  const seg = (nome, val, ops) => `<div class="seg" role="radiogroup" data-k="${nome}">${ops.map(([k, t]) => `<button role="radio" data-v="${k}" aria-checked="${val === k}">${t}</button>`).join("")}</div>`;
  const nSim = sim ? sim.mudancas.length : 0;
  card.innerHTML = `<div class="ch"><div><h3>${modo === "comparacao" ? "Comparação com a semana passada" : "Gantt"}</h3>
      <p class="cap">${modo === "comparacao" ? (anterior ? `barra fina cinza = fotografia de ${new Date(anterior.quando).toLocaleDateString("pt-BR")} (segunda-feira ${br(dia)}) · Δ = variação do término` : "Ainda não há fotografia da segunda-feira anterior.") : "tracejado = LB · ◆ marco · arraste uma barra para simular (nada é gravado)"}</p></div>
      <div class="gt-bar">${seg("gZoom", zoom, [["semana", "Semana"], ["mes", "Mês"], ["trimestre", "Trimestre"]])}${seg("gCor", cor, [["setor", "Setor"], ["status", "Status"]])}
      <span class="sw-l"><button class="sw" id="gCrit" role="switch" aria-checked="${ver}" aria-label="Destacar o caminho crítico"></button>Caminho crítico</span>
      <button class="pillbtn" id="gTudo">${vis.length > m.raizes.length ? "Recolher tudo" : "Expandir tudo"}</button></div></div>
    ${sim ? `<div class="g-sim" style="margin-top:10px"><b>Simulação</b><span>${nSim} alteração(ões) em relação ao ClickUp · nada foi gravado</span>
      <div class="acts"><button class="pillbtn" id="gSimVer">Ver alterações</button><button class="pillbtn pri" id="gSimDesfaz">Desfazer simulação</button></div></div>` : ""}
    <div class="gantt"><div class="g-nomes"><div class="hd">Etapa / subtarefa</div>${nomes}</div><div class="g-tl" id="gTl"><div class="hd" style="display:none"></div>${s}</div></div>
    <div class="leg">${cor === "setor" ? Object.entries(COR_SETOR).map(([k, c]) => `<span><i style="background:${c}"></i>${k}</span>`).join("") : [["#8E8E93", "Em aberto"], ["#007AFF", "Em progresso"], ["#FF9500", "Fora do prazo"], ["#FF3B30", "Em atraso"], ["#34C759", "Concluído"]].map(([c, k]) => `<span><i style="background:${c}"></i>${k}</span>`).join("")}
      <span><i style="background:none;border:1px dashed var(--label-3)"></i>LB</span><span><i style="background:var(--accent);height:2px"></i>vínculo que manda</span>${ver ? '<span><i style="background:#FF3B30;height:2px"></i>caminho crítico</span>' : ""}</div>`;

  const tl = card.querySelector("#gTl");
  const chaveRol = "gRol:" + modo + zoom;
  const datasT = [...dt.values()].flatMap(d => [d.ini, d.fim]).filter(Boolean).sort();
  const foco = datasT.length && (hoje() < datasT[0] || hoje() > datasT[datasT.length - 1]) ? X(datasT[0]) : hj;
  tl.scrollLeft = E.ui[chaveRol] ?? Math.max(foco - 160, 0);
  tl.onscroll = () => { E.ui[chaveRol] = tl.scrollLeft; };
  const refaz = () => gantt(card, { modo, anterior, dia });
  card.querySelectorAll(".seg").forEach(g => g.querySelectorAll("button").forEach(b => b.onclick = () => { E.ui[g.dataset.k] = b.dataset.v; guardaUi(); refaz(); }));
  card.querySelector("#gCrit").onclick = () => { E.ui.gCritico = !ver; guardaUi(); refaz(); };
  card.querySelector("#gTudo").onclick = () => { const abrir = !(vis.length > m.raizes.length); m.tarefas.forEach(t => { if ((m.filhos.get(t.id) || []).length) abertos[t.id] = abrir; }); guardaUi(); refaz(); };
  card.querySelectorAll(".g-row .tri").forEach(b => b.onclick = ev => { ev.stopPropagation(); abertos[b.dataset.t] = !abertos[b.dataset.t]; guardaUi(); refaz(); });
  card.querySelectorAll(".g-row").forEach(r => { r.onclick = () => detalheTarefa(r.dataset.id); });
  card.querySelector("#gSimDesfaz")?.addEventListener("click", () => { E.sim = null; toast("Simulação desfeita."); refaz(); });
  card.querySelector("#gSimVer")?.addEventListener("click", () => verAlteracoes(m));

  /* arrastar = simular */
  if (modo === "comparacao") return;
  card.querySelectorAll(".bar:not(.fixa)").forEach(el => {
    el.addEventListener("pointerdown", ev => {
      ev.preventDefault(); el.setPointerCapture(ev.pointerId); el.classList.add("arr");
      const x0 = ev.clientX; let dias = 0;
      const move = e2 => { dias = Math.round((e2.clientX - x0) / px); el.setAttribute("transform", `translate(${dias * px},0)`); };
      const solta = () => {
        el.removeEventListener("pointermove", move); el.classList.remove("arr");
        if (!dias) { el.removeAttribute("transform"); detalheTarefa(el.dataset.id); return; }
        simula(m, cal, el.dataset.id, dias); refaz();
      };
      el.addEventListener("pointermove", move);
      el.addEventListener("pointerup", solta, { once: true });
    });
  });
}

/* desloca a tarefa (e as descendentes, se for mãe) e recalcula a cascata com o motor */
function simula(m, cal, id, dias) {
  const base = m.tarefas.map(t => ({ ...t, ...(E.sim?.tarefas.get(t.id) || {}) }));
  const porId = new Map(base.map(t => [t.id, t]));
  const alvo = [id]; for (let i = 0; i < alvo.length; i++) for (const f of m.filhos.get(alvo[i]) || []) alvo.push(f);
  for (const x of alvo) { const t = porId.get(x); if (t.ini) t.ini = M.somaDias(t.ini, dias); if (t.fim) t.fim = M.somaDias(t.fim, dias); }
  const desejado = porId.get(id).ini || porId.get(id).fim;
  const r = M.calcular(base, { calendario: cal });
  const mudancas = [];
  for (const t of m.tarefas) { const d = r.tarefas.get(t.id); for (const c of ["ini", "fim"]) if (d[c] !== t[c]) mudancas.push({ tarefa: t.id, campo: c, antes: t[c], depois: d[c] }); }
  E.sim = { tarefas: r.tarefas, linhas: new Map(r.linhas.map(l => [l.id, l])), mudancas, sinalizacoes: r.sinalizacoes };
  const fim = r.tarefas.get(id), real = fim.ini || fim.fim;
  if (real !== desejado) { const l = r.linhas.find(x => x.id === id); toast(`${curto(m.porId.get(id).nome)} ficou em ${brc(real)}: ${l?.manda ? "o vínculo com " + curto(m.nome(l.manda)) + " define a data" : "ajustada pelo motor"}.`); }
  else toast(`${curto(m.porId.get(id).nome)}: ${sig(dias)} · ${mudancas.length} alteração(ões) na cascata.`);
}

function verAlteracoes(m) {
  import("./gpi.js").then(({ folha }) => {
    const ls = E.sim.mudancas;
    folha("Alterações da simulação", `<p class="cap">O que mudaria no ClickUp se esta simulação fosse aplicada. No Pacote 3, o botão Aplicar grava esta lista exata, com confirmação.</p>
      <div class="tbl"><table class="t"><thead><tr><th>Tarefa</th><th>Campo</th><th>Antes</th><th>Depois</th><th class="n">Δ</th></tr></thead><tbody>
      ${ls.map(x => `<tr><td>${esc(m.nome(x.tarefa))}</td><td>${x.campo === "ini" ? "início" : "término"}</td><td>${br(x.antes)}</td><td>${br(x.depois)}</td><td class="n">${sig(M.difDias(x.antes, x.depois))}</td></tr>`).join("")}</tbody></table></div>
      ${E.sim.sinalizacoes.length ? `<div class="box"><h4>Sinalizações</h4><ul>${E.sim.sinalizacoes.map(s => `<li>${esc(m.nome(s.tarefa))}: ${esc(s.mensagem)}</li>`).join("")}</ul></div>` : ""}`);
  });
}
