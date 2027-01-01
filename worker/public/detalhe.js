/* Detalhe da tarefa: propriedades (editáveis nas listas liberadas), vínculos, campos personalizados, subtarefas,
   comentários, desvios registrados e histórico. */
import { S, navegar, api, nomeDe, toast, menu, fecharMenu } from "./aplicativo.js";
import { ic } from "./icones.js";
import { moverAbas } from "./vidro.js";
import { metaDe } from "./estrutura.js";
import { predTexto, vinculoPendente, dependeDe, lerDef, nPendentes, invalidarCalculo, DESC, editarDatas, podeDatas } from "./cronograma.js";
import { editavel, abrirEditor, nomeCampoHist, podeEditar } from "./edicao.js";
import { esc, br, brc, sig, tip, curto, fechada, avatares, avatar, valorCampo, C, lbDe, hoje, nomeLimpo, siglaDoNome, norm } from "./campos.js";
import { lerPredecessoras, difDias, diaDeMs, TIPOS } from "./motor.js";
import { acoesDetalhe, ligarDetalhe, emRascunho } from "./rascunho.js";

const $ = s => document.querySelector(s);
const ICO = {
  status: '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="5.5"/><path d="m5.6 8 1.7 1.7 3.2-3.4"/></svg>',
  pessoa: '<svg viewBox="0 0 16 16"><circle cx="8" cy="5.5" r="2.6"/><path d="M3 13.5c.6-2.6 2.6-4 5-4s4.4 1.4 5 4"/></svg>',
  data: '<svg viewBox="0 0 16 16"><rect x="2.5" y="3.5" width="11" height="10" rx="2"/><path d="M2.5 6.8h11M5.5 2v3M10.5 2v3"/></svg>',
  dur: '<svg viewBox="0 0 16 16"><circle cx="8" cy="8.5" r="5.5"/><path d="M8 5.5v3l2 1.5M6.5 1.5h3"/></svg>',
  lb: '<svg viewBox="0 0 16 16"><path d="M3 2.5v11M3 3h8l-1.6 2.5L11 8H3"/></svg>',
  tag: '<svg viewBox="0 0 16 16"><path d="M2.5 2.5h5l6 6-5 5-6-6z"/><circle cx="5.5" cy="5.5" r="1"/></svg>',
  setor: '<svg viewBox="0 0 16 16"><rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1"/><rect x="9" y="2.5" width="4.5" height="4.5" rx="1"/><rect x="2.5" y="9" width="4.5" height="4.5" rx="1"/><rect x="9" y="9" width="4.5" height="4.5" rx="1"/></svg>',
  x: '<svg viewBox="0 0 16 16"><path d="m4.5 4.5 7 7m0-7-7 7"/></svg>',
  mais: '<svg viewBox="0 0 16 16"><path d="M8 3.5v9M3.5 8h9"/></svg>',
  copia: '<svg viewBox="0 0 16 16"><rect x="5.5" y="5.5" width="8" height="8" rx="2"/><path d="M10.5 5.5v-1a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v4a2 2 0 0 0 2 2h1"/></svg>',
};
/* propriedade; com `ed` (coluna editável) o valor vira um botão que abre o editor */
const prop = (ico, nome, html, ed) => `<div class="prop"><span>${ICO[ico] || ""}${esc(nome)}</span>${ed && editavel(ed) ? `<span class="edv" data-ed="${esc(ed)}" role="button" tabindex="0">${html}</span>` : `<span>${html}</span>`}</div>`;
const vazio = '<span class="muted">—</span>';
const nomeT = t => nomeLimpo(t.nome) || curto(t.nome);

/* ---------- desvios do Registro (mesmos arquivos que o registro.html lê) ---------- */
const REG = {};
export function registros(co) {
  return (REG[co] ||= fetch(`/registro/dados-${co}.json?t=${Math.floor(Date.now() / 6e4)}`, { cache: "no-store" })
    .then(r => (r.ok ? r.json() : null)).catch(() => null));
}
export function desviosDe(dados, ids) {
  const alvo = new Set(ids);
  return (dados?.registros || []).filter(r => (r.t || []).some(id => alvo.has(id)))
    .sort((a, b) => (b.semana || b.created || "").localeCompare(a.semana || a.created || ""));
}
const empresa = () => (S.lista.info.empresa === "gadens" ? "gadens" : "makeit");

/* ---------- abrir / fechar (com animação de saída) ---------- */
const semMov = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
export function fecharDetalhe() {
  S.tarefa = null;
  document.querySelectorAll("tr.e.sel").forEach(x => x.classList.remove("sel"));
  const el = $("#det"); if (!el) return;
  if (semMov()) { el.remove(); return; }
  el.classList.add("sai");
  const fim = () => { if (el.classList.contains("sai")) el.remove(); };
  const det = el.querySelector(".det");
  det?.addEventListener("animationend", ev => { if (ev.target === det) fim(); });
  setTimeout(fim, 420);
}

export function abrirDetalhe(id, manterAba) {
  const m = S.lista.m, t = m.porId.get(id);
  if (!t) { fecharDetalhe(); return; }
  const abaAnt = manterAba ? $("#det .det-r .aba[aria-selected=true]")?.dataset.a : null;
  const rolagem = manterAba && $("#det")?.dataset.id === id ? [$("#det .det-l")?.scrollTop || 0, $("#dCorpo")?.scrollTop || 0] : null;
  S.tarefa = id;
  document.querySelectorAll("tr.e").forEach(x => x.classList.toggle("sel", x.dataset.id === id));
  let el = $("#det");
  if (el?.classList.contains("sai")) { el.remove(); el = null; } // reaberto durante a animação de saída
  const novo = !el;
  if (!el) { el = document.createElement("div"); el.id = "det"; document.body.append(el); }
  el.classList.toggle("entra", novo);
  el.dataset.id = id;
  const pai = t.pai && m.porId.get(t.pai), avo = pai?.pai && m.porId.get(pai.pai);
  const ehEtapa = !pai;
  // navegação entre Etapas na ordem da lista que está na tela
  const ordem = [...document.querySelectorAll("tr.e:not(.sb)")].map(x => x.dataset.id), i = ordem.indexOf(raiz(t, m).id);
  const ant = i > 0 ? ordem[i - 1] : null, prox = i >= 0 && i < ordem.length - 1 ? ordem[i + 1] : null;
  const sigla = metaDe(S.lista.lista)?.sigla || "";
  const nSub = descendentes(t.id, m).length, nVinc = contarVinculos(t, m);

  el.innerHTML = `<div class="scrim"></div><section class="det" role="dialog" aria-modal="true" aria-label="${esc(nomeT(t))}">
    <header class="det-h">
      <nav class="migalha" aria-label="Caminho"><span class="emp-ic">${ic("cronogramaEmp")}</span><a href="#" id="dLista" data-tip="Voltar ao cronograma">${esc(S.lista.lista.nome || S.lista.lista.curto)}</a>${sigla ? `<span class="sig">${esc(sigla)}</span>` : ""}${avo ? `${ic("chevR", "sep")}<a href="#" data-ir="${avo.id}">${esc(nomeT(avo))}</a>` : ""}${pai ? `${ic("chevR", "sep")}<a href="#" data-ir="${pai.id}">${esc(nomeT(pai))}</a>` : ""}${ic("chevR", "sep")}<b class="aqui">${esc(nomeT(t))}</b></nav>
      <span class="acts">
        <span class="seg-n lgb"><button class="ib" id="dAnt" ${ant ? "" : "disabled"} data-tip="Etapa anterior">${ic("chevUp")}</button><button class="ib" id="dProx" ${prox ? "" : "disabled"} data-tip="Próxima Etapa">${ic("chevD")}</button></span>
        <button class="cb lgb" id="dCopia" data-tip="Copiar o ID da tarefa">${ICO.copia}<span>${esc(t.id)}</span></button>
        ${t.nova ? "" : `<a class="cu-link lgb" href="${esc(t.url)}" target="_blank" rel="noopener" data-tip="Abrir no ClickUp">${ic("clickup")}${ic("abrir")}</a>`}
        <button class="ib fecha lgb" id="dFecha" aria-label="Fechar" data-tip="Fechar (Esc)">${ICO.x}</button>
      </span>
    </header>
    <div class="det-b">
      <div class="det-l">
        ${cabeca(t, m, ehEtapa, nSub)}
        <nav class="det-nav">${[["sResumo", "Resumo"], ["sVinc", "Vínculos", nVinc], nSub ? ["sSub", "Subtarefas", nSub] : null, ["sAtraso", "Atraso"], ["sCampos", "Campos"]]
          .filter(Boolean).map(([a, n, q], k) => `<button class="dn${k ? "" : " on"}" data-s="${a}">${n}${q ? `<span class="q">${q}</span>` : ""}</button>`).join("")}<i class="dn-ind"></i></nav>
        ${resumo(t, m)}
        ${vinculos(t, m)}
        ${subtarefas(t, m)}
        <section class="sec" id="sAtraso"><div class="sec-h"><h3>Atraso</h3><span class="n">término em relação à linha de base</span></div><div id="dAtraso"><p class="empty">Lendo os registros…</p></div></section>
        ${campos(t, m)}
      </div>
      <aside class="det-r">
        <nav class="abas" role="tablist">
          <button class="aba" role="tab" data-a="coment" aria-selected="true">Comentários</button>
          <button class="aba" role="tab" data-a="desvios" aria-selected="false">Desvios</button>
          <button class="aba" role="tab" data-a="hist" aria-selected="false">Histórico</button><i class="aba-ind"></i>
        </nav>
        <div class="corpo" id="dCorpo"></div>
      </aside>
    </div></section>`;
  el.querySelector(".scrim").onclick = () => navegar({ tarefa: null });
  el.querySelector("#dFecha").onclick = () => navegar({ tarefa: null });
  el.querySelector("#dLista").onclick = ev => { ev.preventDefault(); navegar({ tarefa: null }); };
  el.querySelector("#dAnt").onclick = () => ant && navegar({ tarefa: ant });
  el.querySelector("#dProx").onclick = () => prox && navegar({ tarefa: prox });
  el.querySelector("#dCopia").onclick = ev => { navigator.clipboard?.writeText(t.id); const s = ev.currentTarget.querySelector("span"); s.textContent = "Copiado"; setTimeout(() => { s.textContent = t.id; }, 1200); };
  el.querySelectorAll("[data-ir]").forEach(a => a.onclick = ev => { ev.preventDefault(); navegar({ tarefa: a.dataset.ir }); });
  ligarDetalhe(el, t);
  el.querySelectorAll("[data-ed]").forEach(x => {
    x.onclick = ev => { ev.stopPropagation(); abrirEditor(x, t.id, x.dataset.ed); };
    x.onkeydown = ev => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); x.click(); } };
  });
  ligarVinculos(el, t, m);
  el.querySelectorAll("[data-dt]").forEach(x => {
    x.onclick = ev => { ev.stopPropagation(); editarDatas(t.id, x, x.dataset.dt); };
    x.onkeydown = ev => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); x.click(); } };
  });
  ligarNav(el);
  const abas = el.querySelectorAll(".det-r .aba");
  abas.forEach(b => b.onclick = () => { abas.forEach(x => x.setAttribute("aria-selected", x === b)); moverAbas(el.querySelector(".det-r .abas")); direita(b.dataset.a, t, m); });
  const aba = abaAnt || "coment";
  abas.forEach(x => x.setAttribute("aria-selected", x.dataset.a === aba));
  requestAnimationFrame(() => moverAbas(el.querySelector(".det-r .abas")));
  direita(aba, t, m);
  atraso(t, m);
  if (rolagem) { el.querySelector(".det-l").scrollTop = rolagem[0]; const c = el.querySelector("#dCorpo"); if (c) c.scrollTop = rolagem[1]; }
}
const raiz = (t, m) => { let r = t; while (r.pai && m.porId.has(r.pai)) r = m.porId.get(r.pai); return r; };
const descendentes = (id, m) => (m.filhos.get(id) || []).flatMap(f => [f, ...descendentes(f, m)]);

/* navegação por seções: rola até a seção e acompanha a rolagem */
function ligarNav(el) {
  const l = el.querySelector(".det-l"), bs = [...el.querySelectorAll(".dn")], ind = el.querySelector(".dn-ind");
  const marca = b => { bs.forEach(x => x.classList.toggle("on", x === b));
    ind.style.cssText = `width:${b.offsetWidth}px;transform:translateX(${b.offsetLeft}px)`; };
  bs.forEach(b => b.onclick = () => { const s = el.querySelector("#" + b.dataset.s); l.scrollTo({ top: s.offsetTop - 52, behavior: semMov() ? "auto" : "smooth" }); });
  let raf = 0;
  l.addEventListener("scroll", () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => {
    const y = l.scrollTop + 70; let at = bs[0];
    for (const b of bs) { const s = el.querySelector("#" + b.dataset.s); if (s && s.offsetTop <= y) at = b; }
    if (l.scrollTop + l.clientHeight >= l.scrollHeight - 4) at = bs[bs.length - 1];
    if (!at.classList.contains("on")) marca(at);
  }); }, { passive: true });
  requestAnimationFrame(() => marca(bs.find(b => b.classList.contains("on")) || bs[0]));
}

/* ---------- cabeça: tipo, nome e ações do rascunho ---------- */
function cabeca(t, m, ehEtapa, nSub) {
  const marco = t.campos[C.marco] === true || t.campos[C.marco] === "true";
  const cor = esc(t.status.cor || "#8E8E93");
  return `<div class="det-topo">
    <div class="det-tipo"><span class="tp-ic" style="color:${cor}">${ic(ehEtapa ? "etapa" : "subSeta")}</span>${ehEtapa ? "Etapa" : "Subtarefa"}${marco ? '<span class="pill marco">Marco</span>' : ""}${nSub ? `<span class="cap">${nSub} subtarefa(s)</span>` : ""}</div>
    <h2 class="det-tit">${esc(nomeT(t))}</h2>
    ${nomeT(t) !== t.nome ? `<p class="cap nome-int" data-tip="Nome completo no ClickUp">${esc(t.nome)}</p>` : ""}
    ${acoesDetalhe(t, m)}</div>`;
}

/* ---------- resumo: propriedades principais em cartões ---------- */
function resumo(t, m) {
  const lb = lbDe(t), dlb = lb && t.fim ? difDias(lb, t.fim) : null;
  const dur = t.ini && t.fim ? difDias(t.ini, t.fim) + 1 : null;
  const chip = d => (d == null ? "" : `<span class="chip ${d > 0 ? "late" : d < 0 ? "ok" : "mute"}" data-tip="Término atual em relação à linha de base">${sig(d)}</span>`);
  let h = `<section class="sec" id="sResumo"><div class="props">
      ${prop("status", "Status", `<span class="st" style="--c:${esc(t.status.cor || "#8E8E93")}">${esc(t.status.nome)}</span>`, "status")}
      ${prop("pessoa", "Responsáveis", avatares(t.responsaveis) + (t.responsaveis.length ? ` <span class="cap">${esc(t.responsaveis.map(p => p.nome).join(", "))}</span>` : ""), "responsaveis")}
      ${propData("Início", t.ini ? `<span class="dt">${br(t.ini)}</span>` : vazio, t, m, "ini")}
      ${propData("Término", t.fim ? `<span class="dt${t.fim < hoje() && !fechada(t) ? " venc" : ""}">${br(t.fim)}</span>` : vazio, t, m, "fim")}
      ${prop("dur", "Duração", dur ? `<span class="n">${dur} dias corridos</span>` : vazio)}
      ${prop("lb", "LB (término)", lb ? `<span class="dt">${br(lb)}</span> ${chip(dlb)}` : `<span class="muted">sem LB</span>`)}
      ${prop("tag", "Departamento", t.etiquetas.map(g => `<span class="tg" style="--c:${esc(g.bg || "#8E8E93")}">${esc(g.nome)}</span>`).join(" ") || vazio, "etiquetas")}
    </div>`;
  if (t.descricao) h += `<div class="desc">${esc(t.descricao)}</div>`;
  return h + "</section>";
}

/* datas: editáveis só em tarefas sem subtarefas (as Etapas com subtarefas seguem as subtarefas) */
function propData(nome, html, t, m, campo) {
  const pode = podeDatas(t, m);
  const dica = !podeEditar() ? "" : pode ? "" : (m.filhos.get(t.id) || []).length ? "As datas vêm das subtarefas" : "Concluída: as datas não mudam";
  return `<div class="prop"><span>${ICO.data}${esc(nome)}</span>${pode ? `<span class="edv" data-dt="${campo}" role="button" tabindex="0">${html}</span>` : `<span${dica ? ` data-tip="${dica}"` : ""}>${html}</span>`}</div>`;
}

/* ---------- vínculos: ler, criar e remover (as mudanças ficam pendentes e são gravadas pela revisão do Gantt) ---------- */
const defTxt = d => (d && d.n ? ` ${d.n > 0 ? "+" : "−"}${Math.abs(d.n)}${d.unidade === "uteis" ? "du" : "d"}` : "");
function sucessoras(t, m) {
  const r = [];
  for (const o of m.porId.values()) for (const v of lerPredecessoras(predTexto(o)).vinculos) if (v.id === t.id) r.push({ o, v });
  return r;
}
function contarVinculos(t, m) { return lerPredecessoras(predTexto(t)).vinculos.length + sucessoras(t, m).length + (emRascunho() ? 0 : t.dependencias.length); }
const podeVincular = t => podeEditar() && !t.nova;

function vinculos(t, m) {
  const pode = podeVincular(t);
  const nome = id => { const x = m.porId.get(id); return x ? `<a href="#" data-ir="${x.id}">${esc(nomeT(x))}</a>` : `<span class="muted">${esc(id)} (fora desta lista)</span>`; };
  const item = (tp, def, id, outro, rem, manda) => `<div class="vinc-i${manda ? " manda" : ""}"><span class="tp" data-tip="${esc(DESC[tp] || "")}">${tp}${defTxt(def)}</span>${nome(id)}${datas(outro)}${pode && rem ? `<button class="ib rm" data-rm="${esc(rem)}" data-tip="Remover vínculo">${ICO.x}</button>` : ""}</div>`;
  const lido = lerPredecessoras(predTexto(t));
  const preds = lido.vinculos.map(v => item(v.tipo, v.def, v.id, m.porId.get(v.id), `${t.id}|${v.id}|${v.tipo}`));
  const sucs = sucessoras(t, m).map(({ o, v }) => item(v.tipo, v.def, o.id, o, `${o.id}|${t.id}|${v.tipo}`, true));
  const nat = (emRascunho() ? [] : t.dependencias).map(d => d.tarefa === t.id
    ? `<div class="vinc-i"><span class="tp">Aguarda</span>${nome(d.dependeDe)}<span class="cap" style="margin-left:auto">dependência nativa</span></div>`
    : `<div class="vinc-i manda"><span class="tp">Bloqueia</span>${nome(d.tarefa)}<span class="cap" style="margin-left:auto">dependência nativa</span></div>`);
  const erros = lido.erros.map(e => `<p class="msg err" style="margin:0">Trecho do campo de predecessoras não entendido: "${esc(e.texto)}" (${esc(e.erro)})</p>`);
  const n = preds.length + sucs.length + nat.length;
  const pend = nPendentes() > 0;
  return `<section class="sec" id="sVinc"><div class="sec-h"><h3>Vínculos</h3><span class="n">${n || "nenhum"}</span>
      <span class="acts">${pode ? `<button class="cb lgb" id="vNovo" data-tip="Nova predecessora desta tarefa">${ICO.mais}<span>Predecessora</span></button>` : ""}</span></div>
    ${pend ? `<div class="v-pend"><span>Há alterações de vínculos e datas pendentes. Elas só vão para o ClickUp depois da revisão no Gantt.</span><button class="cb lgb on" id="vRevisa">Revisar no Gantt</button></div>` : ""}
    ${n || erros.length ? `<div class="vinc">
      ${preds.length ? `<span class="cap">Depende de</span>${preds.join("")}` : ""}
      ${sucs.length ? `<span class="cap">Comanda</span>${sucs.join("")}` : ""}
      ${nat.length ? `<span class="cap">Dependências do ClickUp</span>${nat.join("")}` : ""}${erros.join("")}</div>` : `<p class="empty">Sem vínculos.${pode ? " Use + Predecessora para criar." : ""}</p>`}</section>`;
}
const datas = x => (x ? `<span class="cap dt" style="margin-left:auto">${brc(x.ini)} → ${brc(x.fim)}</span>` : "");

function ligarVinculos(el, t, m) {
  const reabre = msg => { invalidarCalculo(); abrirDetalhe(t.id, true); if (msg) toast(msg); };
  el.querySelector("#vRevisa")?.addEventListener("click", () => navegar({ vis: "gantt", tarefa: null }));
  el.querySelectorAll("[data-rm]").forEach(b => b.onclick = () => {
    const [suc, pred, tp] = b.dataset.rm.split("|");
    vinculoPendente(suc, vs => vs.filter(x => !(x.id === pred && x.tipo === tp)));
    reabre("Vínculo removido. Fica pendente até a revisão no Gantt.");
  });
  const bNovo = el.querySelector("#vNovo"); if (!bNovo) return;
  bNovo.onclick = () => menu(bNovo, `<h5>Nova predecessora</h5>
    <input id="vBusca" class="vb" placeholder="Buscar tarefa desta lista" autocomplete="off">
    <div class="vb-l" id="vLista"></div>
    <div class="vl-ed"><span class="seg">${TIPOS.map(x => `<button data-tp="${x}" aria-pressed="${x === "TI"}" data-tip="${esc(DESC[x])}">${x}</button>`).join("")}</span>
    <input id="vDef" placeholder="0d" data-tip="Defasagem: 3d (corridos), 3du (úteis), -2d (antecipa)"></div>
    <hr><button class="mi" id="vCria" disabled>Criar vínculo</button>`, mn => {
    let tipo = "TI", alvo = null;
    const ja = new Set(lerPredecessoras(predTexto(t)).vinculos.map(v => v.id));
    const todas = [...m.porId.values()].filter(x => x.id !== t.id && !ja.has(x.id));
    const lista = mn.querySelector("#vLista"), cria = mn.querySelector("#vCria");
    const pinta = q => {
      const nq = norm(q || "");
      const its = todas.filter(x => !nq || norm(x.nome).includes(nq)).slice(0, 40);
      lista.innerHTML = its.map(x => `<button class="mi${x.id === alvo ? " on" : ""}" data-v="${x.id}"><span class="vb-n">${x.pai ? "↳ " : ""}${esc(nomeT(x))}</span><span class="cap dt">${brc(x.fim)}</span></button>`).join("") || `<p class="empty">Nada encontrado.</p>`;
      lista.querySelectorAll("[data-v]").forEach(b => b.onclick = () => { alvo = b.dataset.v; cria.disabled = false; lista.querySelectorAll("[data-v]").forEach(x => x.classList.toggle("on", x === b)); });
    };
    pinta(""); const bu = mn.querySelector("#vBusca"); bu.oninput = () => pinta(bu.value); setTimeout(() => bu.focus(), 30);
    mn.querySelectorAll("[data-tp]").forEach(b => b.onclick = () => { tipo = b.dataset.tp; mn.querySelectorAll("[data-tp]").forEach(x => x.setAttribute("aria-pressed", x === b)); });
    cria.onclick = () => {
      if (!alvo) return;
      const def = lerDef(mn.querySelector("#vDef").value); if (def === null) { toast("Defasagem inválida. Use 3d, 3du ou -2d."); return; }
      if (dependeDe(m, alvo, t.id)) { toast("Esse vínculo criaria um ciclo: a predecessora já depende desta tarefa."); return; }
      fecharMenu();
      vinculoPendente(t.id, vs => [...vs, { id: alvo, tipo, def }]);
      reabre(`Vínculo ${tipo} criado. Fica pendente até a revisão no Gantt.`);
    };
  });
}

/* ---------- subtarefas ---------- */
function subtarefas(t, m) {
  const f1 = m.filhos.get(t.id) || [];
  if (!f1.length) return "";
  const linha = (id, n2) => {
    const s = m.porId.get(id), lb = lbDe(s), d = lb && s.fim ? difDias(lb, s.fim) : null;
    return `<tr class="${n2 ? "n2" : ""}${fechada(s) ? " fech" : ""}" data-ir="${s.id}">
      <td class="nm">${n2 ? `<span class="sseta">${ic("subSeta")}</span>` : ""}${esc(nomeT(s))}</td>
      <td><span class="st" style="--c:${esc(s.status.cor || "#8E8E93")}">${esc(s.status.nome)}</span></td>
      <td>${avatares(s.responsaveis)}</td>
      <td class="dt">${brc(s.ini)}</td>
      <td class="dt${s.fim && s.fim < hoje() && !fechada(s) ? " venc" : ""}">${brc(s.fim)}</td>
      <td>${d == null ? vazio : `<span class="chip ${d > 0 ? "late" : d < 0 ? "ok" : "mute"}">${sig(d)}</span>`}</td></tr>`;
  };
  const linhas = f1.map(id => m.porId.get(id)).sort((a, b) => (a.ini || "9").localeCompare(b.ini || "9"))
    .flatMap(s => [linha(s.id, false), ...(m.filhos.get(s.id) || []).map(id2 => linha(id2, true))]);
  const todas = descendentes(t.id, m), abertas = todas.filter(id => !fechada(m.porId.get(id))).length;
  const pct = todas.length ? Math.round(100 * (todas.length - abertas) / todas.length) : 0;
  return `<section class="sec" id="sSub"><div class="sec-h"><h3>Subtarefas</h3><span class="n">${todas.length - abertas} de ${todas.length} concluídas</span>
      <span class="prog" data-tip="${pct}% concluídas"><i style="width:${pct}%"></i></span></div>
    <table class="subs"><thead><tr><th>Nome</th><th>Status</th><th>Resp.</th><th>Início</th><th>Término</th><th>Δ LB</th></tr></thead><tbody>${linhas.join("")}</tbody></table></section>`;
}

/* ---------- campos personalizados ---------- */
function campos(t, m) {
  const cs = m.campos.filter(c => c.tipo !== "multi_key" && c.id !== C.setor); // "Dep. p/ Gantt" só servia para colorir o Gantt do ClickUp
  const ro = podeEditar() ? cs.filter(c => !editavel("c:" + c.id)).length : 0;
  return `<section class="sec" id="sCampos"><div class="sec-h"><h3>Campos personalizados</h3><span class="n">${cs.filter(c => valorCampo(c, t.campos[c.id], m.porId) != null).length} de ${cs.length} preenchidos</span></div>
    <div class="campos">${cs.map(c => { const v = valorCampo(c, t.campos[c.id], m.porId), ed = editavel("c:" + c.id);
      return `<div class="campo${v == null ? " vazio" : ""}"><span data-tip="${tip(c.nome, c.tipo, podeEditar() && !ed ? "Somente leitura no aplicativo" : "")}">${podeEditar() && !ed ? '<i class="cad" aria-hidden="true"></i>' : ""}${esc(c.nome)}</span>${ed ? `<span class="edv" data-ed="c:${esc(c.id)}" role="button" tabindex="0">${v ?? "—"}</span>` : `<span>${v ?? "—"}</span>`}</div>`; }).join("")}</div>
    ${ro ? `<p class="cap" style="margin:6px 0 0">${ro} campo(s) com cadeado são só de leitura aqui: linha de base, código, fórmulas, pessoas, campos mantidos pela rotina e os do Gantt (predecessoras e duração).</p>` : ""}</section>`;
}

/* ---------- atraso: evolução do término em relação à LB (desvios registrados + alterações feitas pelo aplicativo) ---------- */
async function atraso(t, m) {
  const alvo = () => (S.tarefa === t.id ? $("#dAtraso") : null);
  const lb = lbDe(t);
  const [dados, hs] = await Promise.all([registros(empresa()), api(`/alteracoes?tarefa=${encodeURIComponent(t.id)}`).catch(() => null)]);
  const c = alvo(); if (!c) return;
  const desv = desviosDe(dados, [t.id]);
  const subs = desviosDe(dados, descendentes(t.id, m)).length;
  // pontos (dia, término) em ordem: cada desvio ou alteração de término muda a data
  const pts = [];
  for (const x of desv) if (x.pos) pts.push({ dia: x.semana || x.created, fim: x.pos, antes: x.pre, nota: x.tipo || "Desvio", causa: x.causa });
  for (const h of hs || []) if (h.campo === "fim" && h.ok && /^\d{4}-\d{2}-\d{2}$/.test(h.depois || "")) pts.push({ dia: diaDeMs(Date.parse(h.em)), fim: h.depois, antes: h.antes, nota: "Alterado pela área da GPI" });
  pts.sort((a, b) => (a.dia || "").localeCompare(b.dia || ""));
  const dAt = lb && t.fim ? difDias(lb, t.fim) : null;
  const atrasos = desv.filter(x => x.pre && x.pos && difDias(x.pre, x.pos) > 0), adi = desv.filter(x => x.pre && x.pos && difDias(x.pre, x.pos) < 0);
  const soma = l => l.reduce((s, x) => s + Math.abs(difDias(x.pre, x.pos)), 0);
  const kpi = (n, v, cls, dica) => `<div class="kpi" data-tip="${esc(dica)}"><span class="cap">${n}</span><b class="${cls || ""}">${v}</b></div>`;
  let h = `<div class="kpis">
    ${kpi("Δ LB agora", dAt == null ? "—" : sig(dAt), dAt > 0 ? "late" : dAt < 0 ? "ok" : "", lb ? `LB ${br(lb)} · término ${t.fim ? br(t.fim) : "sem data"}` : "Tarefa sem linha de base")}
    ${kpi("Desvios registrados", desv.length, "", subs ? `Mais ${subs} nas subtarefas` : "Nesta tarefa")}
    ${kpi("Dias de atraso", atrasos.length ? "+" + soma(atrasos) : "0", atrasos.length ? "late" : "", `${atrasos.length} registro(s) de atraso`)}
    ${kpi("Dias adiantados", adi.length ? "−" + soma(adi) : "0", adi.length ? "ok" : "", `${adi.length} registro(s) de adiantamento`)}</div>`;
  if (!lb) h += `<p class="empty">Sem linha de base: não dá para medir o atraso.</p>`;
  else if (!pts.length) h += `<p class="empty">${dados ? "Nenhuma mudança de término registrada para esta tarefa." : "Não foi possível ler o Registro de Desvios."}</p>`;
  else h += grafico(lb, t, pts);
  c.innerHTML = h;
  ligarGrafico(c);
}
function grafico(lb, t, pts) {
  // série em degraus: começa na LB (Δ 0) e muda a cada registro; termina hoje com o término atual
  const ser = [{ dia: pts[0].antes && pts[0].dia ? pts[0].dia : pts[0].dia, d: pts[0].antes ? difDias(lb, pts[0].antes) : 0, nota: "Antes do primeiro registro" }];
  for (const p of pts) ser.push({ dia: p.dia, d: difDias(lb, p.fim), nota: p.nota, causa: p.causa, fim: p.fim });
  const fimHoje = hoje() > ser[ser.length - 1].dia ? hoje() : ser[ser.length - 1].dia;
  if (t.fim) ser.push({ dia: fimHoje, d: difDias(lb, t.fim), nota: "Hoje", fim: t.fim });
  const W = 640, H = 168, pl = 40, pr = 12, pt = 12, pb = 24;
  const x0 = ser[0].dia, x1 = ser[ser.length - 1].dia, span = Math.max(1, difDias(x0, x1));
  const ds = ser.map(s => s.d), lo = Math.min(0, ...ds), hi = Math.max(0, ...ds), pad = Math.max(2, (hi - lo) * .15);
  const y0 = lo - pad, y1 = hi + pad;
  const X = dia => pl + (W - pl - pr) * difDias(x0, dia) / span, Y = d => pt + (H - pt - pb) * (1 - (d - y0) / (y1 - y0));
  let path = `M${X(ser[0].dia)},${Y(ser[0].d)}`;
  for (let k = 1; k < ser.length; k++) path += `H${X(ser[k].dia)}V${Y(ser[k].d)}`;
  const tick = [...new Set([y1, 0, y0].map(v => Math.round(v)))];
  const area = `${path}V${Y(0)}H${X(ser[0].dia)}Z`;
  return `<div class="graf"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Evolução do término em relação à linha de base">
    ${tick.map(v => `<line class="gl${v === 0 ? " z" : ""}" x1="${pl}" x2="${W - pr}" y1="${Y(v)}" y2="${Y(v)}"/><text class="gy" x="${pl - 6}" y="${Y(v) + 4}">${v > 0 ? "+" + v : v}d</text>`).join("")}
    <text class="gx" x="${pl}" y="${H - 6}">${brc(x0)}</text><text class="gx e" x="${W - pr}" y="${H - 6}">${brc(x1)}</text>
    <path class="ga" d="${area}"/><path class="gp" d="${path}"/>
    ${ser.slice(1).map(s => `<circle class="gc${s.d > 0 ? " late" : s.d < 0 ? " ok" : ""}" cx="${X(s.dia)}" cy="${Y(s.d)}" r="4" data-tip="${esc(tip(`${br(s.dia)} · ${s.nota}`, s.fim ? `Término ${br(s.fim)} (${sig(s.d)} da LB)` : "", s.causa || ""))}"/>`).join("")}
  </svg><p class="cap">Linha de base = 0. Acima da linha, a tarefa termina depois do previsto.</p></div>`;
}
function ligarGrafico(c) { c.querySelectorAll(".gc").forEach((p, k) => p.style.setProperty("--k", k)); }

/* ---------- coluna da direita ---------- */
async function direita(aba, t, m) {
  const c = $("#dCorpo"); if (!c) return;
  if (aba === "hist") {
    const ev = [["Criada", t.criada], ["Última alteração", t.atualizada], [fechada(t) ? "Fechada" : null, t.fechada]].filter(([n, v]) => n && v);
    const fixo = ev.map(([n, v]) => `<div class="reg"><div class="l1"><b>${br(diaDeMs(v))}</b>${esc(n)}</div></div>`).join("")
      + `<p class="cap">Alterações feitas direto no ClickUp aparecem na atividade de lá. <a href="${esc(t.url)}" target="_blank" rel="noopener">Abrir a atividade ↗</a></p>`;
    c.innerHTML = `<p class="empty">Lendo as alterações feitas pela área da GPI…</p>`;
    const hs = await api(`/alteracoes?tarefa=${encodeURIComponent(t.id)}`).catch(() => null);
    if (S.tarefa !== t.id || !$("#dCorpo")) return;
    const val = (cp, v) => (cp === "ini" || cp === "fim" || /^\d{4}-\d{2}-\d{2}$/.test(v || "") ? brc(v) : esc(v || "—"));
    c.innerHTML = (hs?.length ? `<p class="cap">Gravadas pela área da GPI:</p>` + hs.map(h => `<div class="reg" style="--c:${h.ok ? "var(--green)" : "var(--red)"}">
        <div class="l1"><b>${br(diaDeMs(Date.parse(h.em)))}</b>${esc(nomeCampoHist(h.campo))}<span class="cap">${esc(nomeDe(h.email))}${h.motivo !== "direta" ? " · em cascata" : ""}</span></div>
        <div class="cap">${h.campo === "comentario" ? `“${esc((h.depois || "").slice(0, 140))}${(h.depois || "").length > 140 ? "…" : ""}”`
          : h.campo === "etiqueta" || h.campo === "responsavel" ? `<b>${esc(h.depois)}</b>` : `${val(h.campo, h.antes)} → <b>${val(h.campo, h.depois)}</b>`}${h.campo === "comentario" ? "" : h.ok ? " · conferido no ClickUp" : " · não conferiu" + (h.erro ? ": " + esc(h.erro) : "")}</div></div>`).join("")
      : hs ? `<p class="empty">Nenhuma alteração feita pela área da GPI nesta tarefa.</p>` : `<p class="msg err">Não foi possível ler o histórico.</p>`) + fixo;
    return;
  }
  if (aba === "coment") return painelComentarios(c, t);
  const co = S.lista.info.empresa === "gadens" ? "gadens" : "makeit", r = raiz(t, m);
  const novo = `#/registro/${co}/${encodeURIComponent(S.lista.lista.id)}/${encodeURIComponent(r.id)}`;
  c.innerHTML = `<a class="btn primary" href="${novo}" style="text-align:center">Registrar desvio nesta Etapa</a><p class="empty">Lendo os registros…</p>`;
  const dados = await registros(co);
  if (S.tarefa !== t.id || !$("#dCorpo")) return;
  const lista = desviosDe(dados, [t.id, ...descendentes(t.id, m)]);
  const COR = { Atraso: "var(--red)", Adiantamento: "var(--green)" };
  c.innerHTML = `<a class="btn primary" href="${novo}" style="text-align:center">Registrar desvio nesta Etapa</a>
    ${!dados ? `<p class="msg err">Não foi possível ler o Registro de Desvios.</p>`
      : !lista.length ? `<p class="empty">Nenhum desvio registrado para esta tarefa${descendentes(t.id, m).length ? " nem para as subtarefas" : ""}.</p>`
      : `<p class="cap">${lista.length} registro(s), do mais recente ao mais antigo.</p>` + lista.map(x => {
        const d = x.pre && x.pos ? difDias(x.pre, x.pos) : null;
        return `<div class="reg" style="--c:${COR[x.tipo] || "var(--sep)"}">
          <div class="l1"><b>${br(x.semana || x.created)}</b><span class="pill" style="background:color-mix(in srgb,${COR[x.tipo] || "var(--gray)"} 16%,transparent)">${esc(x.tipo || "Desvio")}</span>${d != null ? `<span class="chip ${d > 0 ? "late" : d < 0 ? "ok" : "mute"}">${sig(d)}</span>` : ""}</div>
          <div><b>${esc(x.nome)}</b></div>
          ${x.pre || x.pos ? `<div class="cap dt">Término ${brc(x.pre)} → ${brc(x.pos)}</div>` : ""}
          ${x.causa ? `<div class="cap">${esc(x.causa)}${x.setor ? " · " + esc(x.setor) : ""}${x.emp ? " · " + esc(x.emp) : ""}</div>` : ""}
          ${x.desc ? `<div>${esc(x.desc)}</div>` : ""}
          ${x.id ? `<a class="cap" href="https://app.clickup.com/t/${esc(x.id)}" target="_blank" rel="noopener">Ver o registro no ClickUp ↗</a>` : ""}</div>`;
      }).join("")}`;
}

/* ---------- comentários (lidos do ClickUp; escritos pelo aplicativo nas listas liberadas) ---------- */
const COM = new Map(); // tarefa -> comentários já lidos (mostrados enquanto relê)
const quando = ms => { if (!ms) return ""; const d = new Date(ms), dia = diaDeMs(ms), hh = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  return (dia === hoje() ? "hoje" : br(dia)) + " às " + hh; };
const linkar = txt => esc(txt).replace(/https?:\/\/[^\s<]+/g, u => `<a href="${u}" target="_blank" rel="noopener">${u.length > 60 ? u.slice(0, 57) + "…" : u}</a>`);

function desenharComentarios(c, t, lista, erro) {
  const pode = podeEditar() && !emRascunho();
  const caixa = pode ? `<div class="com-novo"><textarea id="cTexto" rows="3" placeholder="Escreva um comentário (⌘/Ctrl + Enter envia)"></textarea>
      <div class="com-acts"><span class="cap">Vai para o ClickUp com o seu nome.</span><button class="btn primary" id="cEnvia">Comentar</button></div></div>`
    : `<p class="cap">Comentários só de leitura neste cronograma${emRascunho() ? " (cronograma padrão em rascunho)" : ": a gravação está liberada apenas na lista de teste"}.</p>`;
  const itens = lista == null ? `<p class="empty">Lendo os comentários no ClickUp…</p>`
    : !lista.length ? `<p class="empty">Nenhum comentário nesta tarefa.</p>`
    : lista.map(x => `<div class="com"><div class="com-h">${avatar(x.autor)}<b>${esc(x.autor.nome)}</b>${x.peloApp ? '<span class="pill">pela área da GPI</span>' : ""}<span class="cap">${esc(quando(x.em))}</span></div>
        <div class="com-t">${linkar(x.texto)}</div>${x.respostas ? `<a class="cap" href="${esc(t.url)}" target="_blank" rel="noopener">${x.respostas} resposta(s) no ClickUp ↗</a>` : ""}</div>`).join("");
  const rascunho = c.querySelector("#cTexto")?.value || "";
  c.innerHTML = caixa + (erro ? `<p class="msg err">${esc(erro)}</p>` : "") + `<div class="coms">${itens}</div>`;
  const ta = c.querySelector("#cTexto"), bt = c.querySelector("#cEnvia");
  if (!ta) return;
  ta.value = rascunho;
  const envia = async () => {
    const texto = ta.value.trim(); if (!texto) { ta.focus(); return; }
    bt.disabled = ta.disabled = true; bt.textContent = "Enviando…";
    try {
      const r = await api("/comentarios", { method: "POST", body: JSON.stringify({ lista: S.lista.lista.id, tarefa: t.id, texto }) });
      COM.set(t.id, r.comentarios); ta.value = "";
      if (S.tarefa === t.id && document.body.contains(c)) desenharComentarios(c, t, r.comentarios);
      toast("Comentário publicado no ClickUp.");
    } catch (e) {
      bt.disabled = ta.disabled = false; bt.textContent = "Comentar";
      toast("Não publicou: " + e.message);
    }
  };
  bt.onclick = envia;
  ta.onkeydown = ev => { if (ev.key === "Enter" && (ev.metaKey || ev.ctrlKey)) { ev.preventDefault(); envia(); } };
}

async function painelComentarios(c, t) {
  if (t.nova) { c.innerHTML = `<p class="cap">Tarefa criada no rascunho: ainda não existe no ClickUp, então não tem comentários.</p>`; return; }
  desenharComentarios(c, t, COM.get(t.id) ?? null);
  try {
    const lista = await api(`/comentarios?tarefa=${encodeURIComponent(t.id)}`);
    COM.set(t.id, lista);
    if (S.tarefa === t.id && document.body.contains(c) && $("#det .det-r .aba[aria-selected=true]")?.dataset.a === "coment") desenharComentarios(c, t, lista);
  } catch (e) {
    if (S.tarefa === t.id && document.body.contains(c)) desenharComentarios(c, t, COM.get(t.id) || [], "Não foi possível ler os comentários: " + e.message);
  }
}
