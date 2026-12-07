/* Vínculos: rede de dependências entre as tarefas, em camadas da esquerda para a direita. Mostra quem depende de quem,
   qual vínculo define cada data (o que "manda"), o caminho crítico, as dependências nativas do ClickUp e os problemas
   que o motor encontrou (trechos não entendidos, ciclos, vínculos não atendidos). Só leitura: edita-se no Gantt. */
import { S, menu, fecharMenu, mudouConfig, navegar, renderVisao } from "./aplicativo.js";
import { esc, tip, curto, norm, brc, C } from "./campos.js";
import { calculoAtual, critico, DESC, rascunhoAtivo, nPendentes } from "./cronograma.js";
import * as M from "./motor.js";

const $ = s => document.querySelector(s);
addEventListener("gpi-feriados", () => { if (S.cfg?.tipo === "vinculos") renderVisao(); });

export function configVinculos() {
  return { tipo: "vinculos", escopo: "etapas", isoladas: false, critico: true, nativas: true, busca: "" };
}

const defTxt = d => (d && d.n ? ` ${d.n > 0 ? "+" : "−"}${Math.abs(d.n)}${d.unidade === "uteis" ? "du" : "d"}` : "");
const raiz = (id, m) => { let t = m.porId.get(id); while (t?.pai && m.porId.has(t.pai)) t = m.porId.get(t.pai); return t?.id || id; };
const descendentes = (id, m) => (m.filhos.get(id) || []).flatMap(f => [f, ...descendentes(f, m)]);

/** Nós e arestas do escopo: "etapas" (vínculos entre subtarefas de Etapas diferentes sobem para as Etapas) ou uma Etapa. */
export function rede(m, K, cfg) {
  const noEscopo = cfg.escopo === "etapas" ? id => raiz(id, m) : (() => { const ids = new Set(descendentes(cfg.escopo, m)); return id => (ids.has(id) ? id : null); })();
  const arestas = new Map();
  const poe = (de, para, a) => {
    if (!de || !para || de === para) return;
    const k = de + ">" + para, x = arestas.get(k);
    if (!x || (a.manda && !x.manda) || (!a.via && x.via)) arestas.set(k, { de, para, ...a });
  };
  for (const t of m.porId.values()) {
    const lido = M.lerPredecessoras(t.campos[C.pred] || "");
    const linha = K.linhas.get(t.id);
    for (const v of lido.vinculos) {
      if (!m.porId.has(v.id)) continue;
      const r = linha?.restricoes?.find(x => x.pred === v.id && x.vinculo.tipo === v.tipo);
      const via = cfg.escopo === "etapas" && (noEscopo(v.id) !== v.id || noEscopo(t.id) !== t.id);
      const viol = K.sim.sinalizacoes.some(s => s.tarefa === t.id && s.tipo === "vinculo_violado" && r && s.exigida === r.exigida);
      poe(noEscopo(v.id), noEscopo(t.id), { tipo: v.tipo, def: v.def, manda: !!r?.manda && !via, viol, via, origem: { de: v.id, para: t.id } });
    }
    if (cfg.nativas) for (const d of t.dependencias) if (d.tarefa === t.id && m.porId.has(d.dependeDe))
      poe(noEscopo(d.dependeDe), noEscopo(t.id), { tipo: "nativa", nativa: true, via: cfg.escopo === "etapas" && noEscopo(t.id) !== t.id, origem: { de: d.dependeDe, para: t.id } });
  }
  const lista = [...arestas.values()];
  const ligados = new Set(lista.flatMap(a => [a.de, a.para]));
  const universo = cfg.escopo === "etapas" ? m.etapas.map(t => t.id) : descendentes(cfg.escopo, m);
  const nos = universo.filter(id => ligados.has(id) || cfg.isoladas);
  return { nos, arestas: lista };
}

/* camada = maior distância desde uma tarefa sem predecessora (ignora o que fecha ciclo) */
function camadas(nos, arestas, m, K) {
  const nivel = new Map(nos.map(id => [id, 0])), n = nos.length;
  for (let k = 0; k < n; k++) {
    let mudou = false;
    for (const a of arestas) {
      if (!nivel.has(a.de) || !nivel.has(a.para)) continue;
      const nv = nivel.get(a.de) + 1;
      if (nv > nivel.get(a.para) && nv < n) { nivel.set(a.para, nv); mudou = true; }
    }
    if (!mudou) break;
  }
  const cols = [];
  for (const id of nos) (cols[nivel.get(id)] ||= []).push(id);
  const ini = id => K.data(id).ini || "9999";
  return cols.filter(Boolean).map(c => c.sort((a, b) => ini(a).localeCompare(ini(b)) || curto(m.porId.get(a).nome).localeCompare(curto(m.porId.get(b).nome), "pt")));
}

const NW = 236, NH = 58, GX = 86, GY = 16, P = 24;

export function renderVinculos() {
  const m = S.lista.m, cfg = S.cfg, K = calculoAtual();
  if (cfg.escopo !== "etapas" && !m.porId.has(cfg.escopo)) cfg.escopo = "etapas";
  const { nos, arestas } = rede(m, K, cfg);
  const crit = cfg.critico ? critico(m, K, m.etapas) : new Set();
  const cols = camadas(nos, arestas, m, K);
  const pos = new Map();
  cols.forEach((c, i) => c.forEach((id, j) => pos.set(id, { x: P + i * (NW + GX), y: P + j * (NH + GY) })));
  const W = P * 2 + Math.max(1, cols.length) * (NW + GX) - GX, H = P * 2 + Math.max(1, ...cols.map(c => c.length)) * (NH + GY) - GY;
  const busca = norm(cfg.busca || ""), acha = id => busca && norm(m.porId.get(id).nome).includes(busca);

  /* arestas */
  let svg = "";
  for (const a of arestas) {
    const p1 = pos.get(a.de), p2 = pos.get(a.para);
    if (!p1 || !p2) continue;
    const x1 = p1.x + NW, y1 = p1.y + NH / 2, x2 = p2.x, y2 = p2.y + NH / 2;
    const dx = Math.max(40, Math.abs(x2 - x1) / 2);
    const d = x2 > x1 ? `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2 - 2},${y2}`
      : `M${x1},${y1} C${x1 + 60},${y1} ${x1 + 60},${Math.max(y1, y2) + NH} ${(x1 + x2) / 2},${Math.max(y1, y2) + NH} S${x2 - 60},${y2} ${x2 - 2},${y2}`;
    const ehCrit = crit.has(a.de) && crit.has(a.para) && (a.manda || K.linhas.get(a.para)?.manda === a.de);
    const cls = [a.nativa ? "nat" : "", a.via ? "via" : "", a.manda ? "manda" : "", a.viol ? "viol" : "", ehCrit ? "crit" : ""].filter(Boolean).join(" ");
    const nomeP = curto(m.porId.get(a.origem.de)?.nome), nomeS = curto(m.porId.get(a.origem.para)?.nome);
    const rot = a.nativa ? "aguarda" : a.tipo + defTxt(a.def);
    const dica = tip(a.nativa ? "Dependência nativa do ClickUp" : `Vínculo ${rot}`, `${nomeP} → ${nomeS}`, a.nativa ? "Não entra no cálculo: converta em vínculo no campo de predecessoras." : DESC[a.tipo],
      a.via ? "Vínculo entre subtarefas destas Etapas." : "", a.viol ? "Não atendido: a sucessora já começou antes da data exigida." : a.manda ? `É este vínculo que define a data de ${nomeS}.` : "", ehCrit ? "No caminho crítico." : "");
    const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
    svg += `<g class="ar ${cls}" data-de="${a.de}" data-para="${a.para}" data-tip="${dica}"><path d="${d}" class="hit"/><path d="${d}" class="ln" marker-end="url(#vp-${a.viol ? "viol" : ehCrit ? "crit" : a.manda ? "manda" : "n"})"/>
      ${arestas.length <= 80 && x2 > x1 ? `<text x="${mx}" y="${my - 5}" class="rot">${esc(rot)}</text>` : ""}</g>`;
  }

  /* nós */
  const nosHtml = nos.map(id => {
    const t = m.porId.get(id), p = pos.get(id); if (!p) return "";
    const dt = K.data(id), l = K.linhas.get(id), alt = K.alt.get(id);
    const mandaNome = l?.manda ? curto(m.porId.get(l.manda)?.nome || l.manda) : null;
    const r = l?.restricoes?.find(x => x.manda);
    const motor = K.sim.tarefas.get(id), muda = !!motor && (motor.ini !== dt.ini || motor.fim !== dt.fim);
    const dMotor = muda && dt.fim && motor.fim ? M.difDias(dt.fim, motor.fim) : null;
    const nSub = (m.filhos.get(id) || []).length;
    const dica = tip(t.nome, `${brc(dt.ini)} → ${brc(dt.fim)}`, mandaNome ? `Data definida por ${mandaNome} (${r ? r.vinculo.tipo + defTxt(r.vinculo.def) : ""})` : "Sem predecessora que defina a data",
      muda ? `O motor calcula ${brc(motor.ini)} → ${brc(motor.fim)}` : "", alt ? "Alterada no rascunho do Gantt" : "", "Clique para abrir · duplo clique para ver as subtarefas");
    return `<div class="vn${crit.has(id) ? " crit" : ""}${acha(id) ? " achou" : ""}${alt ? " alt" : ""}" data-id="${id}" style="left:${p.x}px;top:${p.y}px;width:${NW}px;height:${NH}px;--c:${esc(t.status.cor || "#8E8E93")}" data-tip="${dica}" tabindex="0">
      <b>${esc(curto(t.nome))}</b>
      <span class="vn-d"><span class="dt">${brc(dt.ini)} → ${brc(dt.fim)}</span>${dMotor ? `<span class="chip ${dMotor > 0 ? "late" : "ok"}">motor ${dMotor > 0 ? "+" : "−"}${Math.abs(dMotor)} d</span>` : ""}${nSub && cfg.escopo === "etapas" ? `<span class="cap">↳ ${nSub}</span>` : ""}</span></div>`;
  }).join("");

  /* problemas que o motor encontrou */
  const nomeDe = id => curto(m.porId.get(id)?.nome || id);
  const probs = [
    ...K.sim.erros.filter(e => e.tarefa).map(e => ({ id: e.tarefa, tipo: "Trecho não entendido", txt: `"${e.texto}": ${e.erro}` })),
    ...K.sim.sinalizacoes.map(s => ({ id: s.tarefa, tipo: s.tipo === "vinculo_violado" ? "Vínculo não atendido" : "Subtarefas fora da mãe", txt: s.mensagem })),
  ];
  const nEtapasLig = cfg.escopo === "etapas" ? nos.length : null;
  const escopoNome = cfg.escopo === "etapas" ? "Todas as Etapas" : "Etapa: " + curto(m.porId.get(cfg.escopo).nome);

  $("#conteudo").innerHTML = `
    <div class="ctrl">
      <button class="btn" id="bEsc">${esc(escopoNome)}</button>
      <button class="btn" id="bExi">Exibir</button>
      ${cfg.escopo !== "etapas" ? `<button class="btn" id="bVolta">← Todas as Etapas</button>` : ""}
      <span class="sp"></span>
      <span class="vl-leg"><i class="lg manda"></i>define a data<i class="lg crit"></i>caminho crítico<i class="lg n"></i>outro vínculo${cfg.nativas ? '<i class="lg nat"></i>nativa' : ""}</span>
      <label class="busca"><svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="7" cy="7" r="4.5"/><path d="m10.5 10.5 3 3"/></svg><input id="bBusca" placeholder="Destacar tarefa" value="${esc(cfg.busca || "")}" autocomplete="off"></label>
      <span class="lbl">${arestas.length} vínculo(s)${nEtapasLig != null ? ` · ${nEtapasLig} de ${m.etapas.length} Etapas` : ""}</span>
    </div>
    ${rascunhoAtivo() ? `<p class="msg" style="margin:10px 20px 0">Mostrando a rede com as ${nPendentes()} alteração(ões) pendente(s) do Gantt.</p>` : ""}
    <div class="vrede">${nos.length ? `<div class="vcanvas" style="width:${W}px;height:${H}px">
      <svg width="${W}" height="${H}" class="vsvg"><defs>${["n", "manda", "crit", "viol"].map(k => `<marker id="vp-${k}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" class="mk-${k}"/></marker>`).join("")}</defs>${svg}</svg>${nosHtml}</div>`
      : `<div class="vazio-card"><h2>Nenhum vínculo ${cfg.escopo === "etapas" ? "entre as Etapas" : "nesta Etapa"}</h2><p>Os vínculos vêm do campo 🔗 Predecessoras e são criados no Gantt, no modo Editar datas (arrastando da ponta de uma barra até outra).</p></div>`}</div>
    ${probs.length ? `<section class="vprob"><h3>Problemas nos vínculos <span class="n">${probs.length}</span></h3>${probs.map(p => `<button class="vp" data-ir="${esc(p.id)}"><span class="pill">${esc(p.tipo)}</span><b>${esc(nomeDe(p.id))}</b><span class="cap">${esc(p.txt)}</span></button>`).join("")}</section>` : ""}`;

  const c = $("#conteudo");
  c.querySelectorAll(".vn").forEach(el => {
    el.onclick = () => navegar({ tarefa: el.dataset.id });
    el.ondblclick = ev => { ev.preventDefault(); if ((m.filhos.get(el.dataset.id) || []).length) { cfg.escopo = el.dataset.id; mudouConfig(); } };
    el.onmouseenter = () => foco(c, el.dataset.id, arestas);
    el.onmouseleave = () => foco(c, null);
  });
  c.querySelectorAll("[data-ir]").forEach(b => b.onclick = () => navegar({ tarefa: b.dataset.ir }));
  $("#bVolta")?.addEventListener("click", () => { cfg.escopo = "etapas"; mudouConfig(); });
  const bb = $("#bBusca"); bb.oninput = () => { cfg.busca = bb.value; clearTimeout(bb.t); bb.t = setTimeout(() => { mudouConfig(); const b = $("#bBusca"); b.focus(); b.setSelectionRange(b.value.length, b.value.length); const x = c.querySelector(".vn.achou"); x?.scrollIntoView({ block: "center", inline: "center", behavior: "smooth" }); }, 250); };
  $("#bEsc").onclick = ev => menu(ev.currentTarget, `<h5>Mostrar</h5><button class="mi" data-e="etapas" aria-checked="${cfg.escopo === "etapas"}">Todas as Etapas<span class="ck">✓</span></button><hr><h5>Subtarefas de uma Etapa</h5>
      ${m.etapas.filter(t => (m.filhos.get(t.id) || []).length).sort((a, b) => (a.ini || "9").localeCompare(b.ini || "9")).map(t => `<button class="mi" data-e="${t.id}" aria-checked="${cfg.escopo === t.id}">${esc(curto(t.nome))}<span class="ck">✓</span></button>`).join("") || '<p class="cap" style="padding:4px 8px">Nenhuma Etapa com subtarefas.</p>'}`,
    mn => mn.querySelectorAll("[data-e]").forEach(b => b.onclick = () => { cfg.escopo = b.dataset.e; fecharMenu(); mudouConfig(); }));
  $("#bExi").onclick = ev => menu(ev.currentTarget, `<h5>Exibir</h5>
      <label class="mi"><input type="checkbox" data-k="critico" ${cfg.critico ? "checked" : ""}><span>Caminho crítico</span></label>
      <label class="mi"><input type="checkbox" data-k="nativas" ${cfg.nativas ? "checked" : ""}><span>Dependências nativas do ClickUp</span></label>
      <label class="mi"><input type="checkbox" data-k="isoladas" ${cfg.isoladas ? "checked" : ""}><span>Tarefas sem vínculo</span></label>`,
    mn => mn.querySelectorAll("[data-k]").forEach(x => x.onchange = () => { cfg[x.dataset.k] = x.checked; mudouConfig(); }));
  requestAnimationFrame(() => { const ct = document.querySelector(".ctrl"); if (ct) document.documentElement.style.setProperty("--ctrl-h", ct.offsetHeight + "px"); });
}

/* ao passar o mouse num nó: destaca predecessoras e sucessoras diretas */
function foco(c, id, arestas = []) {
  const cv = c.querySelector(".vcanvas"); if (!cv) return;
  cv.classList.toggle("foco", !!id);
  c.querySelectorAll(".vn.viz,.ar.viz").forEach(x => x.classList.remove("viz"));
  if (!id) return;
  c.querySelector(`.vn[data-id="${id}"]`)?.classList.add("viz");
  for (const a of arestas) if (a.de === id || a.para === id) {
    c.querySelector(`.ar[data-de="${a.de}"][data-para="${a.para}"]`)?.classList.add("viz");
    c.querySelector(`.vn[data-id="${a.de === id ? a.para : a.de}"]`)?.classList.add("viz");
  }
}
