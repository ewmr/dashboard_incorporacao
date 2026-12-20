/* Gantt do aplicativo da GPI.
   - Linhas: Etapas (subtarefas ao expandir), com as mesmas colunas, filtros e agrupamentos da Lista.
   - Modo "Editar datas": arrastar barras, digitar datas e duração (calendário), mudar status,
     criar e ajustar vínculos (arrastando de uma ponta de barra para outra, ou no editor da tarefa).
   - Durante o arrasto só a barra se move; ao soltar, o motor recalcula a cascata pelos vínculos e mostra antes/depois.
   - Nada vai para o ClickUp sem passar pela lista de alterações pendentes e pela confirmação.
     Gravação só nos cronogramas liberados; nos demais, é simulação. Depois de gravar, o ClickUp é relido e conferido. */
import { S, api, menu, fecharMenu, mudouConfig, navegar, toast, folha, fecharFolha, aplicarListaNova } from "./aplicativo.js";
import { passa, grupos, opcoesAgrupar, menuColunas, menuFiltros, nFiltros } from "./lista.js";
import { esc, br, brc, sig, tip, curto, celula, colunasDisponiveis, C, hoje, lbDe, norm } from "./campos.js";
import * as M from "./motor.js";

const $ = s => document.querySelector(s);
/* pixels por dia em cada período (como no ClickUp: Semana = uma coluna por dia, Mês = uma por semana, Ano = uma por mês) */
const ZOOM = { dia: 46, semana: 28, mes: 8, trimestre: 3, ano: 1.2 };
const ZNOME = { dia: "Dia", semana: "Semana", mes: "Mês", trimestre: "Trimestre", ano: "Ano" };
const LH = 36, CAB = 48, NOME_W = 300;
const LARG = { status: 132, responsaveis: 84, etiquetas: 150, pred: 170, ini: 84, fim: 84, duracao: 70 };
const MES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const SEMANA = ["D", "S", "T", "Q", "Q", "S", "S"];
const TRI = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M4.3 2.1 8.2 6l-3.9 3.9" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const IC = {
  recolher: '<svg viewBox="0 0 24 24"><path d="M11 7 6 12l5 5M18 7l-5 5 5 5"/></svg>',
  expandir: '<svg viewBox="0 0 24 24"><path d="m6 7 5 5-5 5M13 7l5 5-5 5"/></svg>',
  hoje: '<svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/><circle cx="12" cy="15" r="1.8" fill="currentColor" stroke="none"/></svg>',
  exibir: '<svg viewBox="0 0 24 24"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/></svg>',
  colunas: '<svg viewBox="0 0 24 24"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M9.2 4.5v15M14.8 4.5v15"/></svg>',
  filtro: '<svg viewBox="0 0 24 24"><path d="M4 6h16M7 12h10M10 18h4"/></svg>',
  editar: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z"/><path d="m13.5 6.5 4 4"/></svg>',
  cadeado: '<svg viewBox="0 0 24 24"><rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/></svg>',
  seta: '<svg viewBox="0 0 12 12"><path d="m3 4.5 3 3 3-3"/></svg>',
  busca: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/></svg>',
};
/* ícones do tipo de tarefa, na cor do status: Etapa (três linhas) e subtarefa (círculo) */
const icoTipo = (st, etapa) => etapa
  ? `<svg viewBox="0 0 16 16" class="tpi" style="--c:${esc(st.cor || "#8E8E93")}"><rect x="1" y="1" width="14" height="14" rx="4" class="tpf"/><path d="M4.5 5.2h7M4.5 8h7M4.5 10.8h4.5"/></svg>`
  : `<svg viewBox="0 0 16 16" class="tpi" style="--c:${esc(st.cor || "#8E8E93")}"><circle cx="8" cy="8" r="5.6" class="${st.tipo === "done" || st.tipo === "closed" ? "tpc" : "tpo"}"/>${st.tipo === "done" || st.tipo === "closed" ? '<path d="m5.6 8.1 1.7 1.7 3.2-3.4" class="tpk"/>' : ""}</svg>`;

export function configGantt(m) {
  const disp = new Set(colunasDisponiveis(m).map(c => c.id));
  return { tipo: "gantt", agrupar: "nenhum", colunas: ["ini", "fim"].filter(c => disp.has(c)), filtros: {}, concluidas: true, recolhidos: [], busca: "",
    zoom: "semana", expandidos: [], vinculos: true, lb: true, critico: false, cor: "etiqueta" };
}

/* ---------- calendário de dias não úteis (mesmo cadastro da rotina) ---------- */
let FER = null, ferPromessa = null;
function calendario() {
  if (FER === null && !ferPromessa) ferPromessa = fetch("/api/feriados", { cache: "no-store" }).then(r => (r.ok ? r.json() : [])).catch(() => [])
    .then(f => { FER = f; if (S.cfg?.tipo === "gantt") renderGantt(); else if (S.cfg?.tipo === "vinculos") window.dispatchEvent(new Event("gpi-feriados")); });
  return new M.Calendario(FER || [], S.lista.info.empresa === "gadens" ? "gadens" : "makeit");
}

/* ---------- rascunho: alterações pendentes do usuário (nada gravado ainda) ---------- */
export const R = { datas: new Map(), pred: new Map(), status: new Map(), dur: new Map(), pilha: [] };
export const nPendentes = () => new Set([...R.datas.keys(), ...R.pred.keys(), ...R.status.keys(), ...R.dur.keys()]).size;
export const rascunhoAtivo = () => nPendentes() > 0;
export function descartarRascunho() { R.datas.clear(); R.pred.clear(); R.status.clear(); R.dur.clear(); R.pilha = []; CALC = null; }
const guardaPasso = () => { R.pilha.push({ datas: new Map(R.datas), pred: new Map(R.pred), status: new Map(R.status), dur: new Map(R.dur) }); if (R.pilha.length > 50) R.pilha.shift(); };
function desfazer() { const p = R.pilha.pop(); if (!p) return; Object.assign(R, p); CALC = null; renderGantt(); }

export const predTexto = t => (R.pred.has(t.id) ? R.pred.get(t.id) : t.campos[C.pred] || "");
const durTexto = t => (R.dur.has(t.id) ? R.dur.get(t.id) : t.campos[C.duracao] || "");
/* status com o rascunho aplicado */
export function stDe(t) {
  if (!R.status.has(t.id)) return t.status;
  const s = S.lista.m.statuses.find(x => x.nome === R.status.get(t.id));
  return s ? { nome: s.nome, cor: s.cor, tipo: s.tipo } : t.status;
}
const fechadaR = t => { const s = stDe(t); return s.tipo === "done" || s.tipo === "closed"; };
function motorTarefas(m, comRascunho) {
  return [...m.porId.values()].map(t => {
    const d = comRascunho ? R.datas.get(t.id) : null, pai = t.pai && m.porId.has(t.pai) ? t.pai : null;
    const dur = M.lerDuracao(comRascunho ? durTexto(t) : t.campos[C.duracao]);
    return { id: t.id, nome: t.nome, lista: "l", pai, etapa: !pai, statusTipo: comRascunho ? stDe(t).tipo : t.status.tipo, ini: d ? d.ini : t.ini, fim: d ? d.fim : t.fim,
      predecessoras: comRascunho ? predTexto(t) : t.campos[C.pred] || "", ...(dur ? { duracao: dur } : {}) };
  });
}

/* cálculo: base (ClickUp como está) e simulação (com o rascunho). Só entra como alteração o que o rascunho mudou;
   o que o motor já mudaria sem o rascunho aparece à parte, como aviso. */
let CALC = null;
export const invalidarCalculo = () => { CALC = null; };
/** cálculo atual (com o rascunho do Gantt, se houver), usado também pela aba Vínculos */
export const calculoAtual = () => calcular();
function calcular() {
  const m = S.lista.m, chave = S.lista.lidoEm + "|" + JSON.stringify([[...R.datas], [...R.pred], [...R.status], [...R.dur]]) + (FER ? FER.length : "-");
  if (CALC?.chave === chave) return CALC;
  const cal = calendario();
  const base = CALC?.baseChave === S.lista.lidoEm + (FER ? FER.length : "-") ? CALC.base : M.calcular(motorTarefas(m, false), { calendario: cal });
  const sim = rascunhoAtivo() ? M.calcular(motorTarefas(m, true), { calendario: cal }) : base;
  const alt = new Map();
  for (const t of m.porId.values()) {
    const b0 = base.tarefas.get(t.id), b1 = sim.tarefas.get(t.id), tem = (m.filhos.get(t.id) || []).length;
    /* campo a campo, só o que o rascunho causou: se o motor já mudaria esta data sem o rascunho (inconsistência antiga),
       uma tarefa mãe só cresce o necessário para caber as subtarefas, nunca encolhe por causa disso */
    const dep = {};
    for (const f of ["ini", "fim"]) {
      const a = t[f], x0 = b0[f], x1 = b1[f];
      dep[f] = R.datas.has(t.id) && !tem ? x1 : x0 === x1 ? a : a === x0 || !tem ? x1 : f === "ini" ? M.minDia(a, x1) : M.maxDia(a, x1);
    }
    const porMim = dep.ini !== t.ini || dep.fim !== t.fim;
    const mudaPred = R.pred.has(t.id) && (R.pred.get(t.id) || "").trim() !== (t.campos[C.pred] || "").trim();
    const mudaSt = R.status.has(t.id) && R.status.get(t.id) !== t.status.nome;
    const mudaDur = R.dur.has(t.id) && (R.dur.get(t.id) || "") !== (t.campos[C.duracao] || "");
    if (porMim || mudaPred || mudaSt || mudaDur) {
      alt.set(t.id, { id: t.id, nome: t.nome, antes: { ini: t.ini, fim: t.fim }, depois: dep,
        pred: mudaPred ? { antes: t.campos[C.pred] || "", depois: R.pred.get(t.id) } : null,
        status: mudaSt ? { antes: t.status.nome, depois: R.status.get(t.id) } : null,
        dur: mudaDur ? { antes: t.campos[C.duracao] || "", depois: R.dur.get(t.id) } : null,
        motivo: R.datas.has(t.id) || mudaPred || mudaSt || mudaDur ? "direta" : tem ? "bloco" : "vinculo" });
    }
  }
  const linhas = new Map(sim.linhas.map(l => [l.id, l]));
  const pendentesMotor = base.mudancas.filter(x => !fechadaR(m.porId.get(x.tarefa)));
  CALC = { chave, baseChave: S.lista.lidoEm + (FER ? FER.length : "-"), base, sim, alt, linhas, cal, pendentesMotor,
    data: id => (alt.has(id) ? alt.get(id).depois : { ini: m.porId.get(id).ini, fim: m.porId.get(id).fim }) };
  return CALC;
}

/* situação: concluída não se move; iniciada só muda o término; bloco (com subtarefas) só se move inteiro */
function situacao(t, m) {
  if (fechadaR(t)) return "concluida";
  const desc = id => (m.filhos.get(id) || []).flatMap(f => [f, ...desc(f)]);
  return [t, ...desc(t.id).map(x => m.porId.get(x))].some(x => stDe(x).tipo !== "open") ? "iniciada" : "nao_iniciada";
}
const folhas = (id, m) => { const f = m.filhos.get(id) || []; return f.length ? f.flatMap(x => folhas(x, m)) : [id]; };

/* ---------- caminho crítico: do maior término para trás, pelo vínculo que manda ou pela subtarefa dona do término ---------- */
export function critico(m, K, raizes) {
  const ids = new Set(); let fim = null, cur = null;
  for (const t of raizes) { const d = K.data(t.id); if (d.fim && (!fim || d.fim > fim)) { fim = d.fim; cur = t.id; } }
  for (let g = 0; cur && g < 300 && !ids.has(cur); g++) {
    ids.add(cur);
    const l = K.linhas.get(cur), r = l?.restricoes?.find(x => x.manda), d = K.data(cur);
    if (r && r.exigida && r.exigida === (r.alvo === "ini" ? d.ini : d.fim)) { cur = r.pred; continue; }
    const fs = m.filhos.get(cur) || [];
    cur = fs.length ? fs.find(x => K.data(x).fim === d.fim) || null : null;
  }
  return ids;
}

/* ---------- escala: cabeçalho de dois níveis, linhas verticais e dias não úteis conforme o período ---------- */
function escala(d0, d1, X, px, zoom, cal, H) {
  let c1 = "", c2 = "", f = "";
  const linha = (x, cls) => (f += `<line x1="${x}" x2="${x}" y1="0" y2="${H}" class="${cls}"/>`);
  const hachura = zoom === "dia" || zoom === "semana" || zoom === "mes";
  for (let d = d0; d <= d1; d = M.somaDias(d, 1)) {
    const x = X(d), dd = +d.slice(8, 10), mm = +d.slice(5, 7), w = M.diaDaSemana(d), mes1 = dd === 1;
    if (hachura && !cal.ehUtil(d)) f += `<rect x="${x}" y="0" width="${px}" height="${H}" class="nu"><title>${esc(br(d) + " · " + (cal.motivo(d) || ""))}</title></rect>`;
    if (zoom === "dia" || zoom === "semana") {
      if (w === 1) { const fimS = M.somaDias(d, 6); c1 += `<span style="left:${x}px">${dd} ${MES[mm - 1]} – ${+fimS.slice(8, 10)} ${MES[+fimS.slice(5, 7) - 1]}</span>`; }
      c2 += `<span class="dc${cal.ehUtil(d) ? "" : " nu"}${d === hoje() ? " hj" : ""}" style="left:${x}px;width:${px}px">${zoom === "dia" ? `<i>${SEMANA[w]}</i>` : ""}${dd}</span>`;
      linha(x, w === 1 ? "gw" : "gd");
    } else if (zoom === "mes") {
      if (mes1 || d === d0) c1 += `<span style="left:${x}px">${MES[mm - 1]} ${d.slice(0, 4)}</span>`;
      if (w === 1) { c2 += `<span style="left:${x}px">${dd}</span>`; linha(x, "gw"); }
      if (mes1) linha(x, "gm");
    } else {
      const tri = mes1 && (mm - 1) % 3 === 0;
      if (zoom === "trimestre" ? tri || d === d0 : (mes1 && mm === 1) || d === d0) c1 += `<span style="left:${x}px">${zoom === "trimestre" ? `T${Math.floor((mm - 1) / 3) + 1} ${d.slice(0, 4)}` : d.slice(0, 4)}</span>`;
      if (mes1) { c2 += `<span style="left:${x}px">${zoom === "ano" ? MES[mm - 1][0].toUpperCase() : MES[mm - 1]}</span>`; linha(x, (zoom === "ano" ? mm === 1 : tri) ? "gm" : "gw"); }
    }
  }
  return { c1, c2, f };
}

/* ---------- desenho ---------- */
let primeiraVez = new Set();
const semTabela = () => { try { return localStorage.getItem("gantt-sem-tabela") === "1"; } catch { return false; } };
export function renderGantt() {
  if (S.cfg?.tipo !== "gantt") { const f = FORA; FORA = null; f?.(); return; } // editor de datas aberto pela Lista ou pelo painel
  const m = S.lista.m, cfg = S.cfg, K = calcular(), px = ZOOM[cfg.zoom] || ZOOM.semana;
  const gravavel = !!S.lista.info.gravavel, editando = !!S.gEditando, tabela = !semTabela();
  const disp = new Map(colunasDisponiveis(m).map(c => [c.id, c]));
  const cols = cfg.colunas.filter(c => disp.has(c));
  const vis = m.etapas.filter(t => passa({ ...t, ...K.data(t.id), status: stDe(t) }, cfg, m));
  const gs = grupos(vis, cfg, m);
  const porIni = (a, b) => (K.data(a.id).ini || K.data(a.id).fim || "9").localeCompare(K.data(b.id).ini || K.data(b.id).fim || "9");

  /* linhas visíveis */
  const rows = [], exp = new Set(cfg.expandidos);
  const poe = (t, n) => { rows.push({ t, n }); if (exp.has(t.id) && n < 2) (m.filhos.get(t.id) || []).map(id => m.porId.get(id)).sort(porIni).forEach(f => poe(f, n + 1)); };
  for (const g of gs) {
    if (gs.length > 1 || cfg.agrupar !== "nenhum") rows.push({ g });
    if (!cfg.recolhidos.includes(g.k)) g.its.sort(porIni).forEach(t => poe(t, 0));
  }
  const idx = new Map(); rows.forEach((r, i) => r.t && idx.set(r.t.id, i));
  const visivel = id => { let t = m.porId.get(id); while (t && !idx.has(t.id)) t = m.porId.get(t.pai); return t ? t.id : null; };

  /* escala */
  const datas = [...m.porId.values()].flatMap(t => { const d = K.data(t.id); return [d.ini, d.fim, t.ini, t.fim, lbDe(t)]; }).concat([hoje()]).filter(Boolean).sort();
  const folga = { dia: [7, 21], semana: [10, 30], mes: [21, 60], trimestre: [45, 120], ano: [90, 240] }[cfg.zoom] || [14, 45];
  const d0 = segunda(M.somaDias(datas[0], -folga[0])), d1 = M.somaDias(datas[datas.length - 1], folga[1]);
  const nd = M.difDias(d0, d1) + 1, W = nd * px, H = Math.max(rows.length * LH, 1);
  const X = d => M.difDias(d0, d) * px;
  const LW = tabela ? NOME_W + cols.reduce((s, c) => s + (LARG[c] || 88), 0) : 0;
  const crit = cfg.critico ? critico(m, K, m.etapas) : new Set();
  const { c1, c2, f } = escala(d0, d1, X, px, cfg.zoom, K.cal, H);
  const xh = X(hoje()) + px / 2;
  const fundo = f + `<line x1="${xh}" x2="${xh}" y1="0" y2="${H}" class="hoje"/>`;

  /* barras e linhas; subtarefas ganham um fundo mais escuro (o "pacote" da Etapa) */
  let esq = "", dir = "";
  rows.forEach((r, i) => {
    const y = i * LH;
    if (r.g) {
      const rec = cfg.recolhidos.includes(r.g.k);
      esq += `<div class="gl gg" style="top:${y}px;width:${LW}px"><button class="tri" data-g="${esc(r.g.k)}" aria-expanded="${!rec}">${TRI}</button><span class="dot" style="--c:${esc(r.g.cor)}"></span><b>${esc(r.g.nome)}</b><span class="n">${r.g.its.length}</span></div>`;
      dir += `<div class="gb gg" style="top:${y}px"></div>`;
      return;
    }
    const t = r.t, d = K.data(t.id), a = K.alt.get(t.id), nf = (m.filhos.get(t.id) || []).length, ab = exp.has(t.id), st = stDe(t);
    const tv = { ...t, ini: d.ini, fim: d.fim, status: st, campos: { ...t.campos, [C.pred]: predTexto(t) } };
    const sub = r.n > 0 ? ` sub n${r.n}` : ab && nf ? " mae" : "";
    const sit = situacao(t, m);
    const cel = c => {
      const ed = editando && ["ini", "fim", "duracao"].includes(c) && sit !== "concluida" && !nf ? " ed" : editando && c === "pred" ? " ed" : "";
      const txt = c === "duracao" && d.ini && d.fim ? `<span class="n">${esc(durTexto(t) || M.difDias(d.ini, d.fim) + 1 + " d")}</span>` : celula(c, tv, m);
      return `<span class="gc${ed}" data-c="${c}" style="width:${LARG[c] || 88}px">${txt}</span>`;
    };
    if (tabela) esq += `<div class="gl${t.id === S.tarefa ? " sel" : ""}${a ? " mud" : ""}${sub}" style="top:${y}px;width:${LW}px" data-id="${t.id}">
      <span class="gn" style="width:${NOME_W}px;padding-left:${8 + r.n * 20}px">${nf ? `<button class="tri" data-x="${t.id}" aria-expanded="${ab}" aria-label="${ab ? "Recolher" : "Expandir"} subtarefas">${TRI}</button>` : '<span class="tri-v"></span>'}<button class="tpb${editando ? " ed" : ""}${a?.status ? " mudst" : ""}" data-st="${t.id}" data-tip="${tip(st.nome, editando ? "Clique para mudar o status" : "")}">${icoTipo(st, !t.pai)}</button><span class="t" data-tip="${tip(t.nome)}">${esc(curto(t.nome))}</span>${nf ? `<span class="sub">${nf}</span>` : ""}</span>
      ${cols.map(cel).join("")}</div>`;
    dir += `<div class="gb${a ? " mud" : ""}${sub}" style="top:${y}px" data-id="${t.id}">${barra(t, d, a, nf, X, px, cfg, m, crit, editando, sit, st)}</div>`;
  });

  /* setas de vínculo (passar o mouse mostra o vínculo; no modo de edição, clicar permite mudar ou remover) */
  let setas = "";
  if (cfg.vinculos) {
    for (const r of rows) {
      if (!r.t) continue;
      const t = r.t, vs = M.lerPredecessoras(predTexto(t)).vinculos; if (!vs.length) continue;
      const l = K.linhas.get(t.id), sin = new Set(K.sim.sinalizacoes.filter(s => s.tarefa === t.id).map(s => s.exigida));
      for (const v of vs) {
        const pid = visivel(v.id); if (!pid || pid === t.id || !m.porId.has(v.id)) continue;
        const pd = K.data(v.id), sd = K.data(t.id); if (!(pd.ini || pd.fim) || !(sd.ini || sd.fim)) continue;
        const x1 = v.tipo === "TI" || v.tipo === "TT" ? X(pd.fim || pd.ini) + px : X(pd.ini || pd.fim);
        const x2 = v.tipo === "TI" || v.tipo === "II" ? X(sd.ini || sd.fim) : X(sd.fim || sd.ini) + px;
        const y1 = idx.get(pid) * LH + LH / 2, y2 = idx.get(t.id) * LH + LH / 2;
        const r0 = l?.restricoes?.find(x => x.pred === v.id && x.vinculo.tipo === v.tipo);
        const cls = r0 && sin.has(r0.exigida) ? "viol" : crit.has(t.id) && crit.has(v.id) && r0?.manda ? "crit" : r0?.manda ? "manda" : "";
        const ym = y2 > y1 ? y2 - LH / 2 : y2 + LH / 2;
        const sai = v.tipo === "TI" || v.tipo === "TT" ? 8 : -8, ent = v.tipo === "TI" || v.tipo === "II" ? -8 : 8;
        const xa = x1 + sai, direto = ent < 0 ? xa <= x2 + ent : xa >= x2 + ent, xf = x2 + (ent > 0 ? 2 : -2);
        const p = direto ? `M${x1} ${y1}H${xa}V${y2}H${xf}` : `M${x1} ${y1}H${xa}V${ym}H${x2 + ent}V${y2}H${xf}`;
        const nomeP = curto(m.porId.get(v.id).nome), nomeS = curto(t.nome), def = M.formataVinculo(v).split(" ").slice(1).join(" ") || "TI";
        const dica = tip(`Vínculo ${def}`, `${nomeP} → ${nomeS}`, DESC[v.tipo], cls === "viol" ? "Não atendido: a sucessora já começou." : r0?.manda ? `É este vínculo que define a data de ${nomeS}.` : "", editando ? "Clique para mudar ou remover." : "");
        setas += `<g class="sv ${cls}" data-s="${t.id}" data-p="${v.id}" data-tp="${v.tipo}" data-tip="${dica}"><path d="${p}" class="hit"/><path d="${p}" class="ln" marker-end="url(#ponta${cls ? "-" + cls : ""})"/></g>`;
      }
    }
  }

  const nAlt = K.alt.size;
  const scroll = $(".gt") ? { x: $(".gt").scrollLeft, y: $(".gt").scrollTop, z: $(".gt").dataset.z, d0: $(".gt").dataset.d0, lw: +$(".gt").dataset.lw } : null;
  $("#conteudo").innerHTML = `
    <div class="ctrl gctrl">
      <button class="btn icon" id="bTab" data-tip="${tabela ? "Recolher as colunas e ver só o gráfico" : "Mostrar as colunas"}" aria-pressed="${!tabela}">${tabela ? IC.recolher : IC.expandir}</button>
      <button class="btn" id="bHoje" data-tip="Ir para hoje">${IC.hoje}Hoje</button>
      <button class="btn" id="bZoom">${ZNOME[cfg.zoom] || "Semana"}${IC.seta}</button>
      <button class="btn" id="bExibir">${IC.exibir}Exibir${IC.seta}</button>
      <button class="btn icon" id="bCol" data-tip="Colunas · ${cols.length}">${IC.colunas}</button>
      <button class="btn icon${nFiltros(cfg) ? " on" : ""}" id="bFil" data-tip="Filtros${nFiltros(cfg) ? " · " + nFiltros(cfg) + " ativo(s)" : ""}">${IC.filtro}${nFiltros(cfg) ? `<i class="nb">${nFiltros(cfg)}</i>` : ""}</button>
      <span class="sp"></span>
      ${K.pendentesMotor.length ? `<span class="chip mute" data-tip="${tip("Sem nenhuma alteração sua, o motor já ajustaria " + K.pendentesMotor.length + " data(s) deste cronograma pelos vínculos:", ...K.pendentesMotor.slice(0, 12).map(x => "• " + curto(x.nome) + ": " + (x.campo === "ini" ? "início " : "término ") + brc(x.antes) + " → " + brc(x.depois)), K.pendentesMotor.length > 12 ? "…" : "", "Essas datas não entram nas suas alterações.")}">⚠ ${K.pendentesMotor.length} ajuste(s) do motor</span>` : ""}
      ${editando && S.lista.info.rascunho ? `<span class="lbl" data-tip="As alterações vão para o rascunho do aplicativo, não para o ClickUp.">Rascunho</span>` : editando ? `<span class="lbl" data-tip="${gravavel ? "As alterações deste cronograma podem ser gravadas no ClickUp, sempre com confirmação." : "Este cronograma ainda não está liberado para gravação. Editar serve para simular; nada vai para o ClickUp."}">${gravavel ? "Gravação liberada" : "Somente simulação"}</span>` : ""}
      <button class="btn${editando ? " edit" : ""}" id="bTrava" data-tip="${editando ? "Sair do modo de edição (as alterações pendentes continuam guardadas)" : "Editar datas, durações, status e vínculos"}">${editando ? IC.editar + "Editando" : IC.cadeado + "Editar datas"}</button>
      <label class="busca">${IC.busca}<input id="bBusca" placeholder="Buscar" value="${esc(cfg.busca || "")}" autocomplete="off"></label>
    </div>
    <div class="gt${editando ? " editando" : ""}${tabela ? "" : " sem-tab"}" data-z="${cfg.zoom}" data-d0="${d0}" data-lw="${LW}" style="--lh:${LH}px;--cab:${CAB}px;--lw:${LW}px">
      <div class="gt-in" style="width:${LW + W}px">
        <div class="gt-top">${tabela ? `<div class="gt-c" style="width:${LW}px"><span class="gn" style="width:${NOME_W}px">Nome</span>${cols.map(c => `<span class="gc" style="width:${LARG[c] || 88}px">${esc(c === "ini" ? "Início" : c === "fim" ? "Término" : disp.get(c)?.nome || c)}</span>`).join("")}</div>` : ""}
          <div class="gt-h" style="width:${W}px"><div class="h1">${c1}</div><div class="h2">${c2}</div>${cfg.zoom === "dia" || cfg.zoom === "semana" ? "" : `<span class="hj" style="left:${xh}px">Hoje</span>`}</div></div>
        <div class="gt-body">${tabela ? `<div class="gt-e" style="width:${LW}px;height:${H}px">${esq}</div>` : ""}
          <div class="gt-d" style="width:${W}px;height:${H}px">
            <svg class="gt-f" width="${W}" height="${H}"><defs><pattern id="hach" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" class="hl"/></pattern></defs>${fundo}</svg>
            ${dir}
            <svg class="gt-s" width="${W}" height="${H}"><defs>${["", "-manda", "-crit", "-viol"].map(k => `<marker id="ponta${k}" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L8 4L0 8z" class="mk${k}"/></marker>`).join("")}</defs>${setas}<path id="novoLink" class="novo" d=""/></svg>
          </div></div>
      </div>
      ${rows.length ? "" : '<p class="empty" style="position:sticky;left:0;padding:22px">Nenhuma Etapa com estes filtros.</p>'}
    </div>
    ${nAlt ? pendentes(K, gravavel) : ""}`;

  /* rolagem: mantém a posição; na primeira vez (ou ao trocar o período), centra no hoje */
  const gt = $(".gt"), larg = () => gt.clientWidth - LW;
  if (scroll && scroll.z === cfg.zoom && scroll.d0 === d0) { gt.scrollLeft = scroll.x; gt.scrollTop = scroll.y; }
  else if (scroll && scroll.z !== cfg.zoom && ZOOM[scroll.z]) {
    const diaCentro = M.somaDias(scroll.d0, Math.round((scroll.x + (gt.clientWidth - scroll.lw) / 2) / ZOOM[scroll.z]));
    gt.scrollLeft = X(diaCentro) - larg() / 2; gt.scrollTop = scroll.y;
  } else if (!primeiraVez.has(S.lista.lista.id + cfg.zoom) || !scroll) { primeiraVez.add(S.lista.lista.id + cfg.zoom);
    // começa no hoje; se o cronograma inteiro está longe do hoje, começa na primeira Etapa
    const ds = m.etapas.flatMap(t => [K.data(t.id).ini, K.data(t.id).fim]).filter(Boolean).sort();
    const alvo = ds.length && (hoje() < ds[0] || hoje() > ds[ds.length - 1]) ? X(ds[0]) + larg() * 0.1 : xh;
    gt.scrollLeft = Math.max(0, alvo - larg() * 0.3); }

  ligar(m, cfg, K, X, px, d0, LW);
}
const segunda = d => M.somaDias(d, -((M.diaDaSemana(d) + 6) % 7));
export const DESC = {
  TI: "Término → Início: a sucessora começa depois que a predecessora termina.",
  II: "Início → Início: a sucessora começa junto (ou depois) do início da predecessora.",
  TT: "Término → Término: a sucessora termina junto (ou depois) do término da predecessora.",
  IT: "Início → Término: a sucessora termina depois do início da predecessora.",
};

/* cor da barra: pela etiqueta (departamento; a primeira, se houver mais de uma), pelo "Dep. p/ Gantt" ou pelo status */
const CINZA = "#8E8E93";
function corBarra(t, cfg, m, st) {
  if (cfg.cor === "etiqueta") return t.etiquetas?.find(g => g.bg)?.bg || CINZA;
  if (cfg.cor === "setor") { const v = t.campos[C.setor]; return m.defs.get(C.setor)?.opcoes.find(o => o.id === v || String(o.ordem) === String(v))?.cor || CINZA; }
  return st.cor || CINZA;
}
function barra(t, d, a, nf, X, px, cfg, m, crit, editando, sit, st) {
  if (!d.ini && !d.fim) return "";
  const ini = d.ini || d.fim, fim = d.fim || d.ini, x = X(ini), w = Math.max((M.difDias(ini, fim) + 1) * px, 4);
  const cor = corBarra(t, cfg, m, st);
  const marco = (t.campos[C.marco] === true || t.campos[C.marco] === "true") && ini === fim;
  const lb = cfg.lb ? lbDe(t) : null;
  const pode = editando && sit !== "concluida";
  const dica = tip(curto(t.nome), `${brc(ini)} → ${brc(fim)} · ${M.difDias(ini, fim) + 1} d`, st.nome, lb ? `LB (término): ${brc(lb)} (${sig(M.difDias(lb, fim))})` : "",
    a && (a.antes.ini !== a.depois.ini || a.antes.fim !== a.depois.fim) ? `Antes: ${brc(a.antes.ini)} → ${brc(a.antes.fim)}` : "",
    editando ? (sit === "concluida" ? "Concluída: não se move." : nf ? "Etapa com subtarefas: arraste para mover tudo junto." : sit === "iniciada" ? "Iniciada: só o término pode mudar." : "Arraste para mover; as pontas mudam início ou término. Puxe o círculo de uma ponta até outra barra para criar um vínculo.") : "Clique para abrir. Use Editar datas para mudar.");
  let h = "";
  if (a && (a.antes.ini || a.antes.fim) && (a.antes.ini !== a.depois.ini || a.antes.fim !== a.depois.fim)) { const ai = a.antes.ini || a.antes.fim, af = a.antes.fim || a.antes.ini; h += `<span class="fant" style="left:${X(ai)}px;width:${Math.max((M.difDias(ai, af) + 1) * px, 4)}px"></span>`; }
  if (lb) { const xl = X(lb) + px; h += `<span class="lbm${lb < fim ? " passou" : ""}" style="left:${xl - 1}px" data-tip="LB (término): ${br(lb)}"></span>`; if (lb < fim) h += `<span class="lbx" style="left:${xl}px;width:${X(fim) + px - xl}px"></span>`; }
  const cls = ["bar", marco ? "marco" : "", crit.has(t.id) ? "crit" : "", st.tipo === "done" || st.tipo === "closed" ? "fech" : "", a ? "mud" : "", pode ? "pode" : ""].filter(Boolean).join(" ");
  const pontas = editando ? `<i class="lk lk-i" data-lado="I"></i><i class="lk lk-f" data-lado="T"></i>` : "";
  if (marco) h += `<span class="${cls}" data-id="${t.id}" data-ini="${ini}" data-fim="${fim}" data-sit="${sit}" data-nf="${nf}" style="left:${x + px / 2 - 9}px;--c:${esc(cor)}" data-tip="${dica}">${pontas}</span>`;
  else h += `<span class="${cls}" data-id="${t.id}" data-ini="${ini}" data-fim="${fim}" data-sit="${sit}" data-nf="${nf}" style="left:${x}px;width:${w}px;--c:${esc(cor)}" data-tip="${dica}">${pode && !nf && w >= 26 ? `${sit === "iniciada" ? "" : '<i class="h1"></i>'}<i class="h2"></i>` : ""}${pontas}</span>`;
  h += `<span class="rot" style="left:${(marco ? x + px / 2 + 14 : x + w + 8)}px">${esc(curto(t.nome))}</span>`;
  return h;
}

function pendentes(K, gravavel) {
  const n = K.alt.size, dir = [...K.alt.values()].filter(a => a.motivo === "direta").length;
  return `<div class="pend" role="region" aria-label="Alterações pendentes">
    <b>${n} tarefa(s) alterada(s)</b><span class="cap">${dir} por você, ${n - dir} em cascata pelos vínculos e blocos</span>
    <button class="btn" id="pVer">Ver alterações</button><button class="btn" id="pDesf" ${R.pilha.length ? "" : "disabled"}>Desfazer</button><button class="btn" id="pDesc">Descartar</button>
    ${S.lista.info.rascunho ? `<button class="btn primary" id="pAplica">Salvar no rascunho</button>` : gravavel ? `<button class="btn primary" id="pAplica">Gravar no ClickUp</button>` : `<span class="cap" data-tip="Este cronograma ainda não está liberado para gravação.">Só simulação</span>`}</div>`;
}

/* ---------- interações ---------- */
function ligar(m, cfg, K, X, px, d0, LW) {
  const c = $("#conteudo"), gt = $(".gt");
  c.querySelectorAll(".gl[data-id]").forEach(el => el.onclick = ev => {
    if (ev.target.closest("button")) return;
    const cel = ev.target.closest(".gc.ed");
    if (cel) { editorTarefa(m.porId.get(el.dataset.id), cel, cel.dataset.c); return; }
    navegar({ tarefa: el.dataset.id });
  });
  c.querySelectorAll("button[data-st]").forEach(b => b.onclick = ev => {
    ev.stopPropagation();
    if (!S.gEditando) { navegar({ tarefa: b.dataset.st }); return; }
    menuStatus(m.porId.get(b.dataset.st), b);
  });
  c.querySelectorAll("button[data-x]").forEach(b => b.onclick = ev => { ev.stopPropagation(); const id = b.dataset.x; cfg.expandidos = cfg.expandidos.includes(id) ? cfg.expandidos.filter(x => x !== id) : [...cfg.expandidos, id]; renderGantt(); });
  c.querySelectorAll("button[data-g]").forEach(b => b.onclick = () => { const k = b.dataset.g; cfg.recolhidos = cfg.recolhidos.includes(k) ? cfg.recolhidos.filter(x => x !== k) : [...cfg.recolhidos, k]; mudouConfig(); });
  $("#bTab").onclick = () => { try { localStorage.setItem("gantt-sem-tabela", semTabela() ? "0" : "1"); } catch {} renderGantt(); };
  $("#bHoje").onclick = () => gt.scrollTo({ left: Math.max(0, X(hoje()) - (gt.clientWidth - LW) * 0.3), behavior: "smooth" });
  $("#bZoom").onclick = ev => menu(ev.currentTarget, `<h5>Período</h5>${Object.keys(ZOOM).map(z => `<button class="mi" data-z="${z}" aria-checked="${cfg.zoom === z}">${ZNOME[z]}<span class="ck">✓</span></button>`).join("")}`,
    mn => mn.querySelectorAll("[data-z]").forEach(b => b.onclick = () => { cfg.zoom = b.dataset.z; fecharMenu(); mudouConfig(); }));
  $("#bTrava").onclick = () => { S.gEditando = !S.gEditando; renderGantt(); };
  $("#bCol").onclick = ev => menuColunas(ev.currentTarget, m, new Map(colunasDisponiveis(m).map(x => [x.id, x])));
  $("#bFil").onclick = ev => menuFiltros(ev.currentTarget, m);
  $("#bExibir").onclick = ev => menu(ev.currentTarget, `<h5>Exibir</h5>
    ${[["vinculos", "Setas dos vínculos"], ["lb", "LB (término)"], ["critico", "Caminho crítico"], ["concluidas", "Tarefas concluídas"]].map(([k, n]) => `<label class="mi"><input type="checkbox" data-k="${k}" ${cfg[k] ? "checked" : ""}><span>${n}</span></label>`).join("")}
    <hr><h5>Cor das barras</h5>${[["etiqueta", "Etiqueta (departamento)"], ["status", "Status"], ["setor", "Dep. p/ Gantt"]].map(([k, n]) => `<button class="mi" data-cor="${k}" aria-checked="${cfg.cor === k}">${n}<span class="ck">✓</span></button>`).join("")}
    <hr><h5>Agrupar por</h5>${opcoesAgrupar(m).map(([k, n]) => `<button class="mi" data-agr="${esc(k)}" aria-checked="${cfg.agrupar === k}">${esc(n)}<span class="ck">✓</span></button>`).join("")}
    <hr><button class="mi" id="eTudo">Expandir todas as Etapas</button><button class="mi" id="eNada">Recolher todas</button>`, mn => {
    mn.querySelectorAll("input[data-k]").forEach(x => x.onchange = () => { cfg[x.dataset.k] = x.checked; mudouConfig(); });
    mn.querySelectorAll("[data-cor]").forEach(b => b.onclick = () => { cfg.cor = b.dataset.cor; fecharMenu(); mudouConfig(); });
    mn.querySelectorAll("[data-agr]").forEach(b => b.onclick = () => { cfg.agrupar = b.dataset.agr; cfg.recolhidos = []; fecharMenu(); mudouConfig(); });
    mn.querySelector("#eTudo").onclick = () => { cfg.expandidos = m.etapas.filter(t => (m.filhos.get(t.id) || []).length).map(t => t.id); fecharMenu(); renderGantt(); };
    mn.querySelector("#eNada").onclick = () => { cfg.expandidos = []; fecharMenu(); renderGantt(); };
  });
  const busca = $("#bBusca"); busca.oninput = () => { cfg.busca = busca.value; clearTimeout(busca.t); busca.t = setTimeout(() => { renderGantt(); const b = $("#bBusca"); b.focus(); b.setSelectionRange(b.value.length, b.value.length); }, 250); };
  $("#pVer")?.addEventListener("click", () => verAlteracoes(K));
  $("#pDesf")?.addEventListener("click", desfazer);
  $("#pDesc")?.addEventListener("click", () => { if (confirm("Descartar todas as alterações pendentes?")) { descartarRascunho(); renderGantt(); } });
  $("#pAplica")?.addEventListener("click", () => verAlteracoes(K, true));
  /* passar o mouse numa linha destaca a mesma linha do outro lado */
  gt.addEventListener("mouseover", ev => { const el = ev.target.closest("[data-id]"); const id = el?.closest(".gl,.gb")?.dataset.id; gt.querySelectorAll(".hov").forEach(x => x.classList.remove("hov")); if (id) gt.querySelectorAll(`.gl[data-id="${id}"],.gb[data-id="${id}"]`).forEach(x => x.classList.add("hov")); });
  /* setas: no modo de edição, clicar abre o ajuste do vínculo */
  gt.querySelectorAll(".gt-s .sv").forEach(g => g.addEventListener("click", ev => { if (!S.gEditando) return; ev.stopPropagation(); menuVinculo(m, g.dataset.s, g.dataset.p, g.dataset.tp, ev); }));
  arrastar(gt, m, K, px, d0);
}

/* ---------- status ---------- */
function menuStatus(t, ancora) {
  const atual = stDe(t).nome;
  const grupos = [["open", "Não iniciado"], ["custom", "Em andamento"], ["done", "Concluído"], ["closed", "Fechado"]];
  menu(ancora, `<h5>Status de ${esc(curto(t.nome))}</h5>${grupos.map(([tp, n]) => {
    const ss = S.lista.m.statuses.filter(s => s.tipo === tp); if (!ss.length) return "";
    return `<div class="cap" style="padding:4px 8px 2px">${n}</div>` + ss.map(s => `<button class="mi" data-s="${esc(s.nome)}" aria-checked="${s.nome === atual}"><span class="st" style="--c:${esc(s.cor)}">${esc(s.nome)}</span><span class="ck">✓</span></button>`).join("");
  }).join("")}${R.status.has(t.id) ? `<hr><button class="mi" data-s="${esc(t.status.nome)}">Voltar ao status do ClickUp (${esc(t.status.nome)})</button>` : ""}`, mn => mn.querySelectorAll("[data-s]").forEach(b => b.onclick = () => {
    fecharMenu(); guardaPasso();
    if (b.dataset.s === t.status.nome) R.status.delete(t.id); else R.status.set(t.id, b.dataset.s);
    CALC = null; toast(`${curto(t.nome)}: status ${b.dataset.s}.`); renderGantt();
  }));
}

/* ---------- vínculos ---------- */
/* alteração de vínculo vinda de fora do Gantt (painel da tarefa): entra nas alterações pendentes, revisadas e gravadas pelo Gantt */
export function vinculoPendente(id, fn) { guardaPasso(); editarPred(id, fn); CALC = null; }
function editarPred(id, fn) {
  const m = S.lista.m, t = m.porId.get(id), vs = M.lerPredecessoras(predTexto(t)).vinculos;
  const novos = fn(vs);
  const txt = M.formataPredecessoras(novos);
  if (txt === (t.campos[C.pred] || "").trim()) R.pred.delete(id); else R.pred.set(id, txt);
}
function menuVinculo(m, sid, pid, tp, ev) {
  const t = m.porId.get(sid), v = M.lerPredecessoras(predTexto(t)).vinculos.find(x => x.id === pid && x.tipo === tp); if (!v) return;
  const ancora = document.createElement("span"); ancora.style.cssText = `position:fixed;left:${ev.clientX}px;top:${ev.clientY}px`; document.body.append(ancora);
  menu(ancora, `<h5>Vínculo</h5><p class="cap" style="margin:0 8px 6px">${esc(curto(m.porId.get(pid).nome))} → ${esc(curto(t.nome))}</p>
    <div class="vl-ed"><span class="seg">${M.TIPOS.map(x => `<button data-tp="${x}" aria-pressed="${x === v.tipo}" data-tip="${esc(DESC[x])}">${x}</button>`).join("")}</span>
    <input id="vDef" value="${esc(v.def.n ? v.def.n + (v.def.unidade === "uteis" ? "du" : "d") : "")}" placeholder="0d" data-tip="Defasagem: 3d (corridos), 3du (úteis), -2d (antecipa)"></div>
    <hr><button class="mi" id="vAplica">Aplicar</button><button class="mi" id="vRemove" style="color:var(--red-ink)">Remover vínculo</button>`, mn => {
    let tipo = v.tipo;
    mn.querySelectorAll("[data-tp]").forEach(b => b.onclick = () => { tipo = b.dataset.tp; mn.querySelectorAll("[data-tp]").forEach(x => x.setAttribute("aria-pressed", x === b)); });
    mn.querySelector("#vAplica").onclick = () => {
      const def = lerDef(mn.querySelector("#vDef").value); if (def === null) { toast("Defasagem inválida. Use 3d, 3du ou -2d."); return; }
      fecharMenu(); ancora.remove(); guardaPasso();
      editarPred(sid, vs => vs.map(x => (x.id === pid && x.tipo === tp ? { ...x, tipo, def } : x)));
      CALC = null; renderGantt();
    };
    mn.querySelector("#vRemove").onclick = () => { fecharMenu(); ancora.remove(); guardaPasso(); editarPred(sid, vs => vs.filter(x => !(x.id === pid && x.tipo === tp))); CALC = null; toast("Vínculo removido."); renderGantt(); };
  });
}
export const lerDef = txt => { const s = String(txt || "").trim(); if (!s || s === "0") return { n: 0, unidade: "corridos" }; const v = M.lerPredecessoras("x TI " + s); return v.erros.length || !v.vinculos.length ? null : v.vinculos[0].def; };
function criarVinculo(m, origem, ladoO, destino, ladoD) {
  if (origem === destino) return;
  const tipo = (ladoO === "T" ? "T" : "I") + (ladoD === "I" ? "I" : "T");
  const t = m.porId.get(destino), vs = M.lerPredecessoras(predTexto(t)).vinculos;
  if (vs.some(x => x.id === origem)) { toast("Essas tarefas já têm um vínculo. Clique na seta para mudar."); return; }
  if (dependeDe(m, origem, destino)) { toast("Esse vínculo criaria um ciclo: a predecessora já depende desta tarefa."); return; }
  guardaPasso();
  editarPred(destino, x => [...x, { id: origem, tipo, def: { n: 0, unidade: "corridos" } }]);
  CALC = null;
  toast(`Vínculo ${tipo} criado: ${curto(m.porId.get(origem).nome)} → ${curto(t.nome)}.`);
  renderGantt();
}
/* `a` depende (direta ou indiretamente) de `b`? */
export function dependeDe(m, a, b, vistos = new Set()) {
  if (a === b) return true; if (vistos.has(a)) return false; vistos.add(a);
  const t = m.porId.get(a); if (!t) return false;
  return M.lerPredecessoras(predTexto(t)).vinculos.some(v => dependeDe(m, v.id, b, vistos));
}

/* ---------- datas fora do Gantt (Lista e painel da tarefa) ----------
   Só tarefas sem subtarefas e não concluídas. O mesmo editor do Gantt calcula a cascata dos vínculos;
   em seguida abre a revisão para gravar no ClickUp (ou guardar como pendente). */
let FORA = null;
export const podeDatas = (t, m = S.lista.m) => !!S.lista?.info?.gravavel && !(m.filhos.get(t.id) || []).length && situacao(t, m) !== "concluida";
export function editarDatas(id, ancora, foco) {
  const m = S.lista.m, t = m.porId.get(id);
  if (!t || !podeDatas(t, m)) return;
  FORA = () => { if (nPendentes()) verAlteracoes(calcular(), true); };
  editorTarefa(t, ancora, foco);
}

/* ---------- editor da tarefa: início, término e duração (com calendário) e vínculos ---------- */
function editorTarefa(t, ancora, foco) {
  const m = S.lista.m, K = calcular(), cal = K.cal, d = K.data(t.id), sit = situacao(t, m), nf = (m.filhos.get(t.id) || []).length;
  const durAtual = M.lerDuracao(durTexto(t));
  let ini = d.ini, fim = d.fim, unidade = durAtual?.unidade || "corridos", campo = foco === "fim" ? "fim" : "ini";
  let preds = M.lerPredecessoras(predTexto(t)).vinculos.map(v => ({ ...v }));
  const sucs = () => [...m.porId.values()].filter(x => x.id !== t.id).flatMap(x => M.lerPredecessoras(predTexto(x)).vinculos.filter(v => v.id === t.id).map(v => ({ ...v, suc: x.id })));
  let sucsEd = sucs();
  const travaIni = sit === "iniciada" || sit === "concluida" || nf, travaFim = sit === "concluida" || nf;
  const hoje0 = ini || fim || hoje(); let ano = +hoje0.slice(0, 4), mes = +hoje0.slice(5, 7) - 1;
  const durDe = () => (ini && fim ? M.duracaoEntre(ini, fim, cal, unidade) : null);
  const nome = id => curto(m.porId.get(id)?.nome || id);

  fecharMenu();
  const pop = menu(ancora, `<div class="ed-pop"></div>`, null);
  pop.classList.add("ed-menu");
  const el = pop.querySelector(".ed-pop");
  const pinta = () => {
    const dur = durDe();
    const iniM = new Date(ano, mes, 1), dias = new Date(ano, mes + 1, 0).getDate(), pre = iniM.getDay();
    let g = SEMANA.map(s => `<span class="cw">${s}</span>`).join("") + "<span></span>".repeat(pre);
    for (let k = 1; k <= dias; k++) {
      const iso = `${ano}-${String(mes + 1).padStart(2, "0")}-${String(k).padStart(2, "0")}`;
      const dentro = ini && fim && iso >= ini && iso <= fim;
      g += `<button class="cd${cal.ehUtil(iso) ? "" : " nu"}${dentro ? " in" : ""}${iso === ini ? " a" : ""}${iso === fim ? " b" : ""}${iso === hoje() ? " hj" : ""}" data-d="${iso}" ${cal.motivo(iso) && !cal.ehUtil(iso) && !["sábado", "domingo"].includes(cal.motivo(iso)) ? `data-tip="${esc(cal.motivo(iso))}"` : ""}>${k}</button>`;
    }
    el.innerHTML = `<div class="ed-h"><b>${esc(curto(t.nome))}</b><span class="cap">${nf ? "Etapa com subtarefas: as datas vêm das subtarefas." : sit === "iniciada" ? "Iniciada: só o término pode mudar." : sit === "concluida" ? "Concluída: as datas não mudam." : "Clique num campo e escolha o dia no calendário, ou digite."}</span></div>
      <div class="ed-f">
        <label class="${campo === "ini" ? "foc" : ""}" data-campo="ini">Início<input id="eIni" value="${ini ? brc(ini) : ""}" placeholder="dd/mm/aa" ${travaIni ? "disabled" : ""}></label>
        <label class="${campo === "fim" ? "foc" : ""}" data-campo="fim">Término<input id="eFim" value="${fim ? brc(fim) : ""}" placeholder="dd/mm/aa" ${travaFim ? "disabled" : ""}></label>
        <label data-tip="Dias corridos: 10d · Dias úteis: 10du (pula fins de semana e feriados)">Duração<input id="eDur" value="${dur ? M.formataDuracao(dur) : ""}" placeholder="10d ou 10du" ${travaFim ? "disabled" : ""}></label>
      </div>
      <div class="ed-cal"><div class="cal-h"><button class="btn icon" data-m="-1" aria-label="Mês anterior">‹</button><b>${["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"][mes]} ${ano}</b><button class="btn icon" data-m="1" aria-label="Próximo mês">›</button></div><div class="cal-g">${g}</div></div>
      <div class="ed-v">
        <div class="ed-vh"><b>Predecessoras</b><button class="btn mini" id="addP">+ Adicionar</button></div>
        ${preds.length ? preds.map((v, i) => linhaV(v, i, "p", nome(v.id))).join("") : `<p class="cap" style="margin:2px 0">Nenhuma.</p>`}
        <div class="ed-vh"><b>Sucessoras</b><button class="btn mini" id="addS">+ Adicionar</button></div>
        ${sucsEd.length ? sucsEd.map((v, i) => linhaV(v, i, "s", nome(v.suc))).join("") : `<p class="cap" style="margin:2px 0">Nenhuma.</p>`}
        <div id="eBusca" hidden><input placeholder="Buscar tarefa deste cronograma" autocomplete="off"><div class="ed-res"></div></div>
      </div>
      <div class="ed-a"><button class="btn" id="eCanc">Cancelar</button><button class="btn primary" id="eOk">Aplicar</button></div>`;
    ligarEd();
  };
  const linhaV = (v, i, k, n) => `<div class="ed-vl" data-k="${k}" data-i="${i}"><span class="t" data-tip="${esc(n)}">${esc(n)}</span>
    <select data-f="tipo">${M.TIPOS.map(x => `<option ${x === v.tipo ? "selected" : ""}>${x}</option>`).join("")}</select>
    <input data-f="def" value="${esc(v.def.n ? v.def.n + (v.def.unidade === "uteis" ? "du" : "d") : "")}" placeholder="0d">
    <button class="btn icon mini" data-f="rm" aria-label="Remover">✕</button></div>`;
  const lerData = s => { const x = String(s || "").trim().match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/); if (!x) return null; const a = x[3] ? (x[3].length === 2 ? "20" + x[3] : x[3]) : String(ano); const iso = `${a}-${x[2].padStart(2, "0")}-${x[1].padStart(2, "0")}`; return M.ehDia(iso) ? iso : null; };
  const poeIni = v => { if (!v) return; const dur = durDe(); ini = v; if (dur) fim = M.fimPorDuracao(ini, dur, cal); else if (!fim || fim < ini) fim = ini; };
  const poeFim = v => { if (!v) return; fim = v < (ini || v) ? ini : v; if (!ini) ini = fim; };
  function ligarEd() {
    el.querySelectorAll("label[data-campo]").forEach(l => l.onmousedown = () => { campo = l.dataset.campo; el.querySelectorAll("label[data-campo]").forEach(x => x.classList.toggle("foc", x === l)); });
    el.querySelectorAll("[data-m]").forEach(b => b.onclick = () => { mes += +b.dataset.m; if (mes < 0) { mes = 11; ano--; } if (mes > 11) { mes = 0; ano++; } pinta(); });
    el.querySelectorAll(".cd[data-d]").forEach(b => b.onclick = () => {
      if (campo === "ini" && !travaIni) { poeIni(b.dataset.d); campo = travaFim ? "ini" : "fim"; }
      else if (!travaFim) { poeFim(b.dataset.d); }
      pinta();
    });
    const eI = el.querySelector("#eIni"), eF = el.querySelector("#eFim"), eD = el.querySelector("#eDur");
    eI.onchange = () => { const v = lerData(eI.value); if (v) poeIni(v); else toast("Data inválida: use dd/mm/aa."); pinta(); };
    eF.onchange = () => { const v = lerData(eF.value); if (v) poeFim(v); else toast("Data inválida: use dd/mm/aa."); pinta(); };
    eD.onchange = () => {
      const s = eD.value.trim().toLowerCase().replace(/\s+/g, ""), x = s.match(/^(\d+)(du|d)?$/);
      if (!x || +x[1] < 1) { toast("Duração inválida: use 10d (corridos) ou 10du (úteis)."); pinta(); return; }
      unidade = x[2] === "du" ? "uteis" : x[2] === "d" ? "corridos" : unidade;
      if (!ini) ini = fim || hoje();
      fim = M.fimPorDuracao(ini, { n: +x[1], unidade }, cal); pinta();
    };
    [eI, eF, eD].forEach(i => i.onkeydown = ev => { if (ev.key === "Enter") { ev.preventDefault(); i.onchange(); } });
    el.querySelectorAll(".ed-vl").forEach(r => {
      const arr = r.dataset.k === "p" ? preds : sucsEd, v = arr[+r.dataset.i];
      r.querySelector('[data-f="tipo"]').onchange = ev => { v.tipo = ev.target.value; };
      r.querySelector('[data-f="def"]').onchange = ev => { const d2 = lerDef(ev.target.value); if (d2) v.def = d2; else { toast("Defasagem inválida. Use 3d, 3du ou -2d."); ev.target.value = ""; } };
      r.querySelector('[data-f="rm"]').onclick = () => { arr.splice(+r.dataset.i, 1); pinta(); };
    });
    const abreBusca = k => {
      const b = el.querySelector("#eBusca"); b.hidden = false; b.dataset.k = k; const i = b.querySelector("input"); i.value = ""; i.focus();
      i.placeholder = k === "p" ? "Predecessora: buscar tarefa" : "Sucessora: buscar tarefa";
      i.oninput = () => {
        const q = norm(i.value), ja = new Set([t.id, ...(k === "p" ? preds.map(x => x.id) : sucsEd.map(x => x.suc))]);
        const rs = q ? [...m.porId.values()].filter(x => !ja.has(x.id) && norm(curto(x.nome)).includes(q)).slice(0, 8) : [];
        b.querySelector(".ed-res").innerHTML = rs.map(x => `<button class="mi" data-id="${x.id}">${esc(curto(x.nome))}${x.pai ? `<span class="cap" style="margin-left:auto">${esc(curto(m.porId.get(x.pai)?.nome || ""))}</span>` : ""}</button>`).join("") || (q ? `<p class="cap" style="margin:4px 8px">Nada encontrado.</p>` : "");
        b.querySelectorAll("[data-id]").forEach(x => x.onclick = () => {
          const id = x.dataset.id;
          if (k === "p" ? dependeDe(m, id, t.id) : dependeDe(m, t.id, id)) { toast("Esse vínculo criaria um ciclo."); return; }
          if (k === "p") preds.push({ id, tipo: "TI", def: { n: 0, unidade: "corridos" } }); else sucsEd.push({ id: t.id, suc: id, tipo: "TI", def: { n: 0, unidade: "corridos" } });
          pinta();
        });
      };
    };
    el.querySelector("#addP").onclick = () => abreBusca("p");
    el.querySelector("#addS").onclick = () => abreBusca("s");
    el.querySelector("#eCanc").onclick = fecharMenu;
    el.querySelector("#eOk").onclick = aplicar;
  }
  function aplicar() {
    fecharMenu(); guardaPasso();
    /* vínculos: predecessoras desta tarefa e, nas sucessoras, o vínculo que aponta para esta */
    editarPred(t.id, () => preds);
    const antes = sucs();
    const tocadas = new Set([...antes.map(x => x.suc), ...sucsEd.map(x => x.suc)]);
    for (const sid of tocadas) editarPred(sid, vs => [...vs.filter(v => v.id !== t.id), ...sucsEd.filter(x => x.suc === sid).map(({ suc, ...v }) => v)]);
    /* datas */
    const mudouD = ini !== d.ini || fim !== d.fim;
    CALC = null;
    if (mudouD && !nf) { aplicarDatas(t, { ini, fim }, ini !== d.ini ? "mover" : "fim", m, calcular(), unidade, true); return; }
    renderGantt();
  }
  pinta();
  /* reposiciona dentro da tela depois de desenhado */
  requestAnimationFrame(() => { const r = pop.getBoundingClientRect(); if (r.bottom > innerHeight - 8) pop.style.top = Math.max(8, innerHeight - r.height - 8) + "px"; });
}

/* arrasto: só a barra muda durante o movimento (transform), sem redesenhar; o resto acontece ao soltar.
   No modo de edição, puxar o círculo de uma ponta até outra barra cria um vínculo. */
function arrastar(gt, m, K, px, d0) {
  gt.addEventListener("pointerdown", ev => {
    if (ev.button !== 0) return;
    const ponta = ev.target.closest(".lk");
    if (ponta && S.gEditando) { ligarArrastando(ev, ponta, gt, m); return; }
    const bar = ev.target.closest(".bar"); if (!bar) return;
    const id = bar.dataset.id, t = m.porId.get(id), sit = bar.dataset.sit, nf = +bar.dataset.nf;
    const modo = ev.target.classList.contains("h1") ? "ini" : ev.target.classList.contains("h2") ? "fim" : "mover";
    const x0 = ev.clientX, ini0 = bar.dataset.ini, fim0 = bar.dataset.fim, w0 = parseFloat(bar.style.width) || 18;
    const pode = S.gEditando && sit !== "concluida" && !(sit === "iniciada" && modo !== "fim");
    let dd = 0, mexeu = false, raf = 0, ultimoX = x0, rolar = 0;
    const etiq = document.createElement("div"); etiq.className = "arr-tip";
    bar.setPointerCapture(ev.pointerId);
    const pinta = () => {
      raf = 0;
      const novo = datasNovas(modo, ini0, fim0, dd);
      if (modo === "mover") bar.style.transform = `translateX(${dd * px}px)`;
      else if (modo === "ini") { bar.style.transform = `translateX(${dd * px}px)`; bar.style.width = Math.max(w0 - dd * px, px) + "px"; }
      else bar.style.width = Math.max(w0 + dd * px, px) + "px";
      etiq.textContent = `${brc(novo.ini)} → ${brc(novo.fim)} · ${M.difDias(novo.ini, novo.fim) + 1} d${dd ? ` (${dd > 0 ? "+" : "−"}${Math.abs(dd)} d)` : ""}`;
      const r = bar.getBoundingClientRect(); etiq.style.left = Math.min(r.left, innerWidth - 220) + "px"; etiq.style.top = r.top - 30 + "px";
    };
    const move = e => {
      ultimoX = e.clientX;
      if (!mexeu && Math.abs(e.clientX - x0) < 4) return;
      if (!mexeu) {
        mexeu = true;
        if (!pode) { soltar(); avisoTrava(sit, modo, nf); return; }
        document.body.append(etiq); bar.classList.add("arrastando"); $("#tip").hidden = true;
      }
      const sx = gt.scrollLeft - sx0;
      dd = Math.round((e.clientX - x0 + sx) / px);
      if (modo === "ini" && M.somaDias(ini0, dd) > fim0) dd = M.difDias(ini0, fim0);
      if (modo === "fim" && M.somaDias(fim0, dd) < ini0) dd = -M.difDias(ini0, fim0);
      const g = gt.getBoundingClientRect();
      rolar = e.clientX > g.right - 40 ? 12 : e.clientX < g.left + (parseFloat(gt.style.getPropertyValue("--lw")) || 0) + 40 ? -12 : 0;
      if (!raf) raf = requestAnimationFrame(pinta);
    };
    const sx0 = gt.scrollLeft;
    const auto = setInterval(() => { if (rolar && mexeu) { gt.scrollLeft += rolar; move({ clientX: ultimoX }); } }, 16);
    const soltar = () => { clearInterval(auto); bar.removeEventListener("pointermove", move); bar.removeEventListener("pointerup", fim); bar.removeEventListener("pointercancel", cancela); etiq.remove(); };
    const cancela = () => { soltar(); bar.style.transform = ""; bar.style.width = w0 + "px"; bar.classList.remove("arrastando"); };
    const fim = () => {
      soltar();
      if (!mexeu) { navegar({ tarefa: id }); return; }
      if (!pode) return;
      bar.classList.remove("arrastando");
      if (!dd) { bar.style.transform = ""; bar.style.width = w0 + "px"; return; }
      aplicarArrasto(t, modo, datasNovas(modo, ini0, fim0, dd), m, K);
    };
    bar.addEventListener("pointermove", move); bar.addEventListener("pointerup", fim); bar.addEventListener("pointercancel", cancela);
    ev.preventDefault();
  });
}
/* puxar uma linha da ponta de uma barra até outra: ponta direita = término, esquerda = início */
function ligarArrastando(ev, ponta, gt, m) {
  ev.preventDefault(); ev.stopPropagation();
  const bar = ponta.closest(".bar"), origem = bar.dataset.id, ladoO = ponta.dataset.lado;
  const svg = gt.querySelector(".gt-s"), linha = svg.querySelector("#novoLink"), base = svg.getBoundingClientRect();
  const pr = ponta.getBoundingClientRect(), x1 = pr.left + pr.width / 2 - base.left, y1 = pr.top + pr.height / 2 - base.top;
  ponta.setPointerCapture(ev.pointerId);
  gt.classList.add("ligando");
  let alvo = null;
  const move = e => {
    const b = svg.getBoundingClientRect(), x2 = e.clientX - b.left, y2 = e.clientY - b.top;
    linha.setAttribute("d", `M${x1} ${y1}C${x1 + (ladoO === "T" ? 40 : -40)} ${y1} ${x2 + (x2 > x1 ? -40 : 40)} ${y2} ${x2} ${y2}`);
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest(".bar");
    gt.querySelectorAll(".bar.alvo").forEach(x => x.classList.remove("alvo", "ai", "at"));
    alvo = el && el.dataset.id !== origem ? el : null;
    if (alvo) { const r = alvo.getBoundingClientRect(); alvo.classList.add("alvo", e.clientX < r.left + r.width / 2 ? "ai" : "at"); }
  };
  const fim = e => {
    ponta.removeEventListener("pointermove", move); ponta.removeEventListener("pointerup", fim); ponta.removeEventListener("pointercancel", fim);
    linha.setAttribute("d", ""); gt.classList.remove("ligando");
    if (alvo) { const lado = alvo.classList.contains("ai") ? "I" : "T"; alvo.classList.remove("alvo", "ai", "at"); criarVinculo(m, origem, ladoO, alvo.dataset.id, lado); }
  };
  ponta.addEventListener("pointermove", move); ponta.addEventListener("pointerup", fim); ponta.addEventListener("pointercancel", fim);
}
const datasNovas = (modo, ini, fim, dd) => (modo === "mover" ? { ini: M.somaDias(ini, dd), fim: M.somaDias(fim, dd) } : modo === "ini" ? { ini: M.somaDias(ini, dd), fim } : { ini, fim: M.somaDias(fim, dd) });
function avisoTrava(sit, modo, nf) {
  if (!S.gEditando) toast("Para mudar datas, clique em Editar datas.");
  else if (sit === "concluida") toast("Tarefa concluída: as datas não se movem.");
  else if (sit === "iniciada") toast("Tarefa iniciada: o início não muda; arraste a ponta direita para mudar o término.");
  else if (nf) toast("Etapa com subtarefas: arraste a barra inteira para mover tudo junto.");
}

function aplicarArrasto(t, modo, novo, m, K) { aplicarDatas(t, novo, modo, m, K, null, false); }

/* grava no rascunho; se a tarefa é comandada por um vínculo, a defasagem desse vínculo absorve a mudança
   (senão o motor a puxaria de volta). Se a tarefa tem o campo de duração (ou a duração foi pedida em dias úteis),
   ele acompanha as datas novas. Depois o motor recalcula a cascata. */
function aplicarDatas(t, novo, modo, m, K, unidade, jaGuardou) {
  if (!jaGuardou) guardaPasso();
  const atual = K.data(t.id), nf = (m.filhos.get(t.id) || []).length;
  if (nf) {
    const delta = M.difDias(atual.ini || atual.fim, novo.ini || novo.fim);
    for (const f of folhas(t.id, m)) { const d = K.data(f); if (!d.ini && !d.fim) continue; R.datas.set(f, { ini: d.ini && M.somaDias(d.ini, delta), fim: d.fim && M.somaDias(d.fim, delta) }); }
  } else {
    R.datas.set(t.id, { ini: novo.ini, fim: novo.fim });
    const durCampo = M.lerDuracao(t.campos[C.duracao]), un = unidade || durCampo?.unidade;
    if ((durCampo || un === "uteis") && novo.ini && novo.fim) {
      const txt = M.formataDuracao(M.duracaoEntre(novo.ini, novo.fim, K.cal, un || "corridos"));
      if (txt === (t.campos[C.duracao] || "")) R.dur.delete(t.id); else R.dur.set(t.id, txt);
    }
  }
  /* vínculo que manda: ajusta a defasagem para a nova data valer */
  const l = K.linhas.get(t.id), r = l?.restricoes?.find(x => x.manda);
  let msgVinc = "";
  if (r && r.exigida && situacao(t, m) === "nao_iniciada" && (modo !== "fim" || r.alvo === "fim")) {
    const alvoNovo = r.alvo === "ini" ? novo.ini : novo.fim, alvoAtual = r.alvo === "ini" ? atual.ini : atual.fim;
    if (alvoNovo !== alvoAtual) {
      const dif = r.vinculo.def.unidade === "uteis" ? K.cal.distanciaUteis(alvoAtual, alvoNovo) : M.difDias(alvoAtual, alvoNovo);
      const vs = M.lerPredecessoras(predTexto(t)).vinculos;
      const v = vs.find(x => x.id === r.vinculo.id && x.tipo === r.vinculo.tipo);
      if (v && dif) { v.def = { ...v.def, n: v.def.n + dif }; R.pred.set(t.id, M.formataPredecessoras(vs)); msgVinc = ` Defasagem do vínculo com ${curto(m.porId.get(v.id)?.nome || v.id)} agora é ${M.formataVinculo(v).split(" ").slice(1).join(" ") || "0"}.`; }
    }
  }
  CALC = null;
  const K2 = calcular(), d2 = K2.data(t.id), pedido = nf ? novo.ini : modo === "fim" ? novo.fim : novo.ini, obtido = nf ? d2.ini : modo === "fim" ? d2.fim : d2.ini;
  const cascata = [...K2.alt.values()].filter(a => a.motivo !== "direta").length - [...K.alt.values()].filter(a => a.motivo !== "direta").length;
  if (obtido !== pedido) {
    const quem = K2.linhas.get(t.id)?.restricoes?.find(x => x.manda);
    toast(`Não dá para ${modo === "fim" ? "terminar" : "começar"} em ${brc(pedido)}: ${quem ? `o vínculo com ${curto(m.porId.get(quem.pred)?.nome || quem.pred)} exige ${brc(quem.exigida)}` : "restrição do cronograma"}.`);
  } else toast(`${curto(t.nome)}: ${brc(d2.ini)} → ${brc(d2.fim)}.${msgVinc}${cascata > 0 ? ` ${cascata} tarefa(s) em cascata.` : ""}`);
  renderGantt();
}

/* ---------- revisar e gravar ---------- */
function verAlteracoes(K, gravar) {
  const lst = [...K.alt.values()].sort((a, b) => (a.motivo === "direta" ? 0 : 1) - (b.motivo === "direta" ? 0 : 1) || (a.depois.ini || "").localeCompare(b.depois.ini || ""));
  const MOT = { direta: "por você", vinculo: "pelo vínculo", bloco: "bloco (subtarefas)" };
  const dt = (a, b) => (a === b ? `<span class="muted">${brc(a)}</span>` : `${brc(a)} → <b>${brc(b)}</b> <span class="chip ${M.difDias(a || b, b || a) > 0 ? "late" : "ok"}">${sig(a && b ? M.difDias(a, b) : null)}</span>`);
  const gravavel = !!S.lista.info.gravavel;
  const extra = a => [a.status ? `Status: <s>${esc(a.status.antes)}</s> → <b>${esc(a.status.depois)}</b>` : "", a.dur ? `Duração: <s>${esc(a.dur.antes || "—")}</s> → <b>${esc(a.dur.depois || "—")}</b>` : "",
    a.pred ? `Predecessoras: <s>${esc(predLegivel(a.pred.antes) || "—")}</s> → <b>${esc(predLegivel(a.pred.depois) || "—")}</b>` : ""].filter(Boolean).map(x => `<div class="cap">${x}</div>`).join("");
  const rasc = !!S.lista.info.rascunho;
  folha(`<h2>${gravar ? (rasc ? "Salvar no rascunho" : "Gravar no ClickUp") : "Alterações pendentes"}</h2>
    <p class="cap" style="margin:0">${lst.length} tarefa(s). ${rasc ? "Vai para o rascunho deste cronograma padrão, no aplicativo. Nada é gravado no ClickUp." : gravavel ? "Antes de gravar, o ClickUp é relido: se alguém tiver mudado alguma destas tarefas depois da sua leitura, nada é gravado. Depois, tudo é relido e conferido." : "Este cronograma está em simulação: nada será gravado."}</p>
    <div class="alt-l"><table class="subs"><thead><tr><th>Tarefa</th><th>Início</th><th>Término</th><th>Origem</th></tr></thead><tbody>
    ${lst.map(a => `<tr><td class="nm">${esc(curto(a.nome))}${extra(a)}</td><td>${dt(a.antes.ini, a.depois.ini)}</td><td>${dt(a.antes.fim, a.depois.fim)}</td><td class="cap">${MOT[a.motivo]}</td></tr>`).join("")}
    </tbody></table></div>
    <div class="acts"><button class="btn" id="aFecha">Fechar</button>${gravavel ? `<button class="btn primary" id="aGrava">${rasc ? `Salvar ${lst.length} tarefa(s) no rascunho` : `Gravar ${lst.length} tarefa(s) no ClickUp`}</button>` : ""}</div>`, f => {
    f.style.width = "min(860px, calc(100% - 32px))";
    f.querySelector("#aFecha").onclick = fecharFolha;
    f.querySelector("#aGrava")?.addEventListener("click", () => gravarAlteracoes(lst, f));
  });
}
/* "86abc TI 3d" -> "Nome da tarefa TI 3d" */
function predLegivel(txt) {
  const m = S.lista.m;
  return M.lerPredecessoras(txt).vinculos.map(v => `${curto(m.porId.get(v.id)?.nome || v.id)} ${M.formataVinculo(v).split(" ").slice(1).join(" ") || "TI"}`).join("; ");
}

async function gravarAlteracoes(lst, f) {
  const m = S.lista.m, b = f.querySelector("#aGrava");
  const alteracoes = lst.map(a => ({ id: a.id, motivo: a.motivo,
    ...(a.depois.ini !== a.antes.ini ? { ini: a.depois.ini } : {}), ...(a.depois.fim !== a.antes.fim ? { fim: a.depois.fim } : {}),
    ...(a.pred ? { predecessoras: a.pred.depois } : {}), ...(a.status ? { status: a.status.depois } : {}), ...(a.dur ? { duracao: a.dur.depois } : {}) }))
    .filter(a => a.ini || a.fim || a.predecessoras !== undefined || a.status || a.duracao !== undefined);
  const base = Object.fromEntries(alteracoes.map(a => [a.id, m.porId.get(a.id).atualizada]));
  const seg = Math.ceil((alteracoes.length * 1.5 + 8) / 30 * 60);
  b.disabled = true; b.textContent = S.lista.info.rascunho ? "Salvando…" : `Gravando e conferindo… ${seg > 20 ? `(até ${Math.ceil(seg / 60)} min pelo limite do ClickUp)` : ""}`;
  try {
    const r = await api("/alteracoes", { method: "POST", body: JSON.stringify({ lista: S.lista.lista.id, base, alteracoes }) });
    descartarRascunho();
    aplicarListaNova(r.lista);
    const NOME = { ini: "Início", fim: "Término", predecessoras: "Predecessoras", status: "Status", duracao: "Duração" };
    if (r.falhas.length) {
      folha(`<h2>Gravação com problemas</h2><p class="msg err">${r.gravadas} campo(s) conferido(s); ${r.falhas.length} não conferem com o ClickUp:</p>
        <div class="alt-l">${r.falhas.map(x => `<div class="reg" style="--c:var(--red)"><b>${esc(curto(x.nome))}</b><span class="cap">${NOME[x.campo] || x.campo}: pedido ${esc(x.depois)}, no ClickUp ${esc(x.lido ?? "—")}${x.erro ? " · " + esc(x.erro) : ""}</span></div>`).join("")}</div>
        <div class="acts"><button class="btn primary" id="okF">Entendi</button></div>`, g => g.querySelector("#okF").onclick = fecharFolha);
    } else { fecharFolha(); toast(S.lista.info.rascunho ? `${new Set(r.registros.map(x => x.tarefa)).size} tarefa(s) salva(s) no rascunho.` : `${new Set(r.registros.map(x => x.tarefa)).size} tarefa(s) gravada(s) no ClickUp e conferida(s) relendo o cronograma.`); }
  } catch (e) {
    b.disabled = false; b.textContent = "Tentar de novo";
    const quem = (e.dados?.conflitos || []).map(x => curto(x.nome)).join("; ");
    const msg = e.status === 409 ? `Alguém mudou no ClickUp, depois da sua leitura: ${quem || "tarefas deste cronograma"}. Nada foi gravado. Clique em atualizar (barra inferior) para ler de novo (as alterações pendentes serão descartadas) e refaça.` : "Nada foi gravado: " + e.message;
    f.querySelector(".acts").insertAdjacentHTML("beforebegin", `<p class="msg err">${esc(msg)}</p>`);
  }
}
