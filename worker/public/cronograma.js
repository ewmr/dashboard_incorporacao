/* Gantt do aplicativo da GPI.
   - Linhas: Etapas (subtarefas ao expandir), com as mesmas colunas, filtros e agrupamentos da Lista.
   - Arrastar: mover, mudar início ou término. Durante o arrasto só a barra se move (sem redesenhar nada);
     ao soltar, o motor recalcula a cascata pelos vínculos e mostra antes/depois.
   - Nada vai para o ClickUp sem passar pela lista de alterações pendentes e pela confirmação.
     Gravação só nos cronogramas liberados; nos demais, é simulação. Depois de gravar, o ClickUp é relido e conferido. */
import { S, api, menu, fecharMenu, mudouConfig, navegar, toast, folha, fecharFolha, aplicarListaNova } from "./aplicativo.js";
import { passa, grupos, opcoesAgrupar, menuColunas, menuFiltros, nFiltros } from "./lista.js";
import { esc, br, brc, sig, tip, curto, fechada, celula, colunasDisponiveis, C, hoje, lbDe } from "./campos.js";
import * as M from "./motor.js";

const $ = s => document.querySelector(s);
const ZOOM = { dia: 30, semana: 14, mes: 5, trimestre: 1.8 };
const ZNOME = { dia: "Dia", semana: "Semana", mes: "Mês", trimestre: "Trimestre" };
const LH = 34, CAB = 46, NOME_W = 300;
const LARG = { status: 132, responsaveis: 84, etiquetas: 150, pred: 170 };
const MES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const TRI = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M4.3 2.1 8.2 6l-3.9 3.9" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

export function configGantt(m) {
  const disp = new Set(colunasDisponiveis(m).map(c => c.id));
  return { tipo: "gantt", agrupar: "nenhum", colunas: ["ini", "fim", "duracao"].filter(c => disp.has(c)), filtros: {}, concluidas: true, recolhidos: [], busca: "",
    zoom: "mes", expandidos: [], vinculos: true, lb: true, critico: false, cor: "status" };
}

/* ---------- calendário de dias não úteis (mesmo cadastro da rotina) ---------- */
let FER = null, ferPromessa = null;
function calendario() {
  if (FER === null && !ferPromessa) ferPromessa = fetch("/api/feriados", { cache: "no-store" }).then(r => (r.ok ? r.json() : [])).catch(() => [])
    .then(f => { FER = f; if (S.cfg?.tipo === "gantt") renderGantt(); });
  return new M.Calendario(FER || [], S.lista.info.empresa === "gadens" ? "gadens" : "makeit");
}

/* ---------- rascunho: alterações pendentes do usuário (nada gravado ainda) ---------- */
export const R = { datas: new Map(), pred: new Map(), pilha: [], lista: null };
export const rascunhoAtivo = () => R.datas.size + R.pred.size > 0;
export function descartarRascunho() { R.datas.clear(); R.pred.clear(); R.pilha = []; CALC = null; }
const guardaPasso = () => { R.pilha.push({ datas: new Map(R.datas), pred: new Map(R.pred) }); if (R.pilha.length > 50) R.pilha.shift(); };
function desfazer() { const p = R.pilha.pop(); if (!p) return; R.datas = p.datas; R.pred = p.pred; CALC = null; renderGantt(); }

const predTexto = (t) => (R.pred.has(t.id) ? R.pred.get(t.id) : t.campos[C.pred] || "");
function motorTarefas(m, comRascunho) {
  return [...m.porId.values()].map(t => {
    const d = comRascunho ? R.datas.get(t.id) : null, pai = t.pai && m.porId.has(t.pai) ? t.pai : null, dur = M.lerDuracao(t.campos[C.duracao]);
    return { id: t.id, nome: t.nome, lista: "l", pai, etapa: !pai, statusTipo: t.status.tipo, ini: d ? d.ini : t.ini, fim: d ? d.fim : t.fim,
      predecessoras: comRascunho ? predTexto(t) : t.campos[C.pred] || "", ...(dur ? { duracao: dur } : {}) };
  });
}

/* cálculo: base (ClickUp como está) e simulação (com o rascunho). Só entra como alteração o que o rascunho mudou;
   o que o motor já mudaria sem o rascunho aparece à parte, como aviso. */
let CALC = null;
function calcular() {
  const m = S.lista.m, chave = S.lista.lidoEm + "|" + JSON.stringify([...R.datas]) + JSON.stringify([...R.pred]) + (FER ? FER.length : "-");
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
    if (porMim || mudaPred) {
      alt.set(t.id, { id: t.id, nome: t.nome, antes: { ini: t.ini, fim: t.fim }, depois: dep,
        pred: mudaPred ? { antes: t.campos[C.pred] || "", depois: R.pred.get(t.id) } : null,
        motivo: R.datas.has(t.id) || mudaPred ? "direta" : tem ? "bloco" : "vinculo" });
    }
  }
  const linhas = new Map(sim.linhas.map(l => [l.id, l]));
  const pendentesMotor = base.mudancas.filter(x => !fechada(m.porId.get(x.tarefa)));
  CALC = { chave, baseChave: S.lista.lidoEm + (FER ? FER.length : "-"), base, sim, alt, linhas, cal, pendentesMotor,
    data: id => (alt.has(id) ? alt.get(id).depois : { ini: m.porId.get(id).ini, fim: m.porId.get(id).fim }) };
  return CALC;
}

/* situação para o arrasto: concluída não se move; iniciada só muda o término; bloco (com subtarefas) só se move inteiro */
function situacao(t, m) {
  if (fechada(t)) return "concluida";
  const desc = id => (m.filhos.get(id) || []).flatMap(f => [f, ...desc(f)]);
  return [t, ...desc(t.id).map(x => m.porId.get(x))].some(x => x.status.tipo !== "open") ? "iniciada" : "nao_iniciada";
}
const folhas = (id, m) => { const f = m.filhos.get(id) || []; return f.length ? f.flatMap(x => folhas(x, m)) : [id]; };

/* ---------- caminho crítico: do maior término para trás, pelo vínculo que manda ou pela subtarefa dona do término ---------- */
function critico(m, K, raizes) {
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

/* ---------- desenho ---------- */
let primeiraVez = new Set();
export function renderGantt() {
  const m = S.lista.m, cfg = S.cfg, K = calcular(), px = ZOOM[cfg.zoom] || ZOOM.mes;
  const gravavel = !!S.lista.info.gravavel, editando = !!S.gEditando;
  const disp = new Map(colunasDisponiveis(m).map(c => [c.id, c]));
  const cols = cfg.colunas.filter(c => disp.has(c));
  const vis = m.etapas.filter(t => passa({ ...t, ...K.data(t.id) }, cfg, m));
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
  const d0 = M.somaDias(datas[0], -14), d1 = M.somaDias(datas[datas.length - 1], 45);
  const nd = M.difDias(d0, d1) + 1, W = nd * px, H = rows.length * LH;
  const X = d => M.difDias(d0, d) * px;
  const LW = NOME_W + cols.reduce((s, c) => s + (LARG[c] || 88), 0);
  const crit = cfg.critico ? critico(m, K, m.etapas) : new Set();

  /* cabeçalho da escala */
  let cab1 = "", cab2 = "", fundo = "";
  const cal = K.cal;
  for (let d = d0; d <= d1; d = M.somaDias(d, 1)) {
    const x = X(d), dd = d.slice(8, 10), seg = M.diaDaSemana(d) === 1;
    if (cfg.zoom === "trimestre") {
      if (d.endsWith("-01-01") || d === d0) cab1 += `<span style="left:${x}px">${d.slice(0, 4)}</span>`;
      if (dd === "01") { cab2 += `<span style="left:${x}px">${MES[+d.slice(5, 7) - 1]}</span>`; fundo += `<line x1="${x}" x2="${x}" y1="0" y2="${H}" class="gm"/>`; }
    } else {
      if (dd === "01" || d === d0) { cab1 += `<span style="left:${x}px">${MES[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}</span>`; fundo += `<line x1="${x}" x2="${x}" y1="0" y2="${H}" class="gm"/>`; }
      if (cfg.zoom === "dia") cab2 += `<span class="${cal.ehUtil(d) ? "" : "nu"}" style="left:${x}px;width:${px}px;text-align:center;padding:0">${dd}</span>`;
      else if (seg) { cab2 += `<span style="left:${x}px">${cfg.zoom === "mes" ? dd : dd + "/" + d.slice(5, 7)}</span>`; fundo += `<line x1="${x}" x2="${x}" y1="0" y2="${H}" class="gs"/>`; }
    }
    if ((cfg.zoom === "dia" || cfg.zoom === "semana") && !cal.ehUtil(d)) fundo += `<rect x="${x}" y="0" width="${px}" height="${H}" class="nu"><title>${esc(br(d) + " · " + (cal.motivo(d) || ""))}</title></rect>`;
  }
  const xh = X(hoje()) + px / 2;
  fundo += `<line x1="${xh}" x2="${xh}" y1="0" y2="${H}" class="hoje"/>`;

  /* barras e linhas */
  let esq = "", dir = "";
  rows.forEach((r, i) => {
    const y = i * LH;
    if (r.g) {
      const rec = cfg.recolhidos.includes(r.g.k);
      esq += `<div class="gl gg" style="top:${y}px;width:${LW}px"><button class="tri" data-g="${esc(r.g.k)}" aria-expanded="${!rec}">${TRI}</button><span class="dot" style="--c:${esc(r.g.cor)}"></span><b>${esc(r.g.nome)}</b><span class="n">${r.g.its.length}</span></div>`;
      dir += `<div class="gb gg" style="top:${y}px"></div>`;
      return;
    }
    const t = r.t, d = K.data(t.id), a = K.alt.get(t.id), nf = (m.filhos.get(t.id) || []).length, ab = exp.has(t.id);
    const tv = { ...t, ini: d.ini, fim: d.fim };
    esq += `<div class="gl${t.id === S.tarefa ? " sel" : ""}${a ? " mud" : ""}" style="top:${y}px;width:${LW}px" data-id="${t.id}">
      <span class="gn" style="width:${NOME_W}px;padding-left:${10 + r.n * 18}px">${nf ? `<button class="tri" data-x="${t.id}" aria-expanded="${ab}" aria-label="${ab ? "Recolher" : "Expandir"} subtarefas">${TRI}</button>` : '<span class="tri-v"></span>'}<span class="t" data-tip="${tip(t.nome)}">${esc(curto(t.nome))}</span>${nf ? `<span class="sub">${nf}</span>` : ""}</span>
      ${cols.map(c => `<span class="gc" style="width:${LARG[c] || 88}px">${celula(c, tv, m)}</span>`).join("")}</div>`;
    dir += `<div class="gb${a ? " mud" : ""}" style="top:${y}px" data-id="${t.id}">${barra(t, d, a, nf, X, px, cfg, m, crit, editando, K)}</div>`;
  });

  /* setas de vínculo */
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
        const p = x2 >= x1 + 14 ? `M${x1} ${y1}H${x1 + 7}V${y2}H${x2 - 2}` : `M${x1} ${y1}H${x1 + 7}V${ym}H${x2 - 9}V${y2}H${x2 - 2}`;
        setas += `<path d="${p}" class="${cls}" marker-end="url(#ponta${cls ? "-" + cls : ""})"><title>${esc(curto(m.porId.get(v.id).nome) + " → " + curto(t.nome) + " (" + M.formataVinculo(v) + ")")}</title></path>`;
      }
    }
  }

  const nAlt = K.alt.size;
  const scroll = $(".gt") ? { x: $(".gt").scrollLeft, y: $(".gt").scrollTop, z: $(".gt").dataset.z, d0: $(".gt").dataset.d0 } : null;
  $("#conteudo").innerHTML = `
    <div class="ctrl">
      <button class="btn" id="bAgr">Agrupar: ${esc(opcoesAgrupar(m).find(([k]) => k === cfg.agrupar)?.[1] || "Sem agrupamento")}</button>
      <button class="btn${nFiltros(cfg) ? " on" : ""}" id="bFil">Filtros${nFiltros(cfg) ? " · " + nFiltros(cfg) : ""}</button>
      <button class="btn" id="bCol">Colunas · ${cols.length}</button>
      <button class="btn${cfg.concluidas ? " on" : ""}" id="bConc">${cfg.concluidas ? "Ocultar" : "Mostrar"} concluídas</button>
      <span class="seg" role="group" aria-label="Escala">${Object.keys(ZOOM).map(z => `<button data-z="${z}" aria-pressed="${cfg.zoom === z}">${ZNOME[z]}</button>`).join("")}</span>
      <button class="btn" id="bHoje">Hoje</button>
      <button class="btn" id="bExibir">Exibir</button>
      <span class="sp"></span>
      ${K.pendentesMotor.length ? `<span class="chip mute" data-tip="${tip("Sem nenhuma alteração sua, o motor já ajustaria " + K.pendentesMotor.length + " data(s) deste cronograma pelos vínculos:", ...K.pendentesMotor.slice(0, 12).map(x => "• " + curto(x.nome) + ": " + (x.campo === "ini" ? "início " : "término ") + brc(x.antes) + " → " + brc(x.depois)), K.pendentesMotor.length > 12 ? "…" : "", "Essas datas não entram nas suas alterações.")}">⚠ ${K.pendentesMotor.length} ajuste(s) do motor</span>` : ""}
      <button class="btn${editando ? " edit" : ""}" id="bTrava" data-tip="${editando ? "Clique para travar as barras de novo" : "As barras estão travadas. Clique para poder arrastar."}">${editando ? "✎ Editando datas" : "🔒 Protegido"}</button>
      <span class="lbl" data-tip="${gravavel ? "As alterações deste cronograma podem ser gravadas no ClickUp, sempre com confirmação." : "Este cronograma ainda não está liberado para gravação. Arrastar serve para simular; nada vai para o ClickUp."}">${gravavel ? "Gravação liberada" : "Somente simulação"}</span>
      <label class="busca"><svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="7" cy="7" r="4.5"/><path d="m10.5 10.5 3 3"/></svg><input id="bBusca" placeholder="Buscar Etapa" value="${esc(cfg.busca || "")}" autocomplete="off"></label>
    </div>
    <div class="gt${editando ? " editando" : ""}" data-z="${cfg.zoom}" data-d0="${d0}" style="--lh:${LH}px;--cab:${CAB}px;--lw:${LW}px">
      <div class="gt-in" style="width:${LW + W}px">
        <div class="gt-top"><div class="gt-c" style="width:${LW}px"><span class="gn" style="width:${NOME_W}px">Etapa</span>${cols.map(c => `<span class="gc" style="width:${LARG[c] || 88}px">${esc(disp.get(c)?.nome || c)}</span>`).join("")}</div>
          <div class="gt-h" style="width:${W}px"><div class="h1">${cab1}</div><div class="h2">${cab2}</div><span class="hj" style="left:${xh}px">Hoje</span></div></div>
        <div class="gt-body"><div class="gt-e" style="width:${LW}px;height:${H}px">${esq}</div>
          <div class="gt-d" style="width:${W}px;height:${H}px">
            <svg class="gt-f" width="${W}" height="${H}">${fundo}</svg>
            ${dir}
            <svg class="gt-s" width="${W}" height="${H}"><defs>${["", "-manda", "-crit", "-viol"].map(k => `<marker id="ponta${k}" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L8 4L0 8z" class="mk${k}"/></marker>`).join("")}</defs>${setas}</svg>
          </div></div>
      </div>
      ${rows.length ? "" : '<p class="empty" style="position:sticky;left:0;padding:22px">Nenhuma Etapa com estes filtros.</p>'}
    </div>
    ${nAlt ? pendentes(K, gravavel) : ""}`;

  /* rolagem: mantém a posição; na primeira vez (ou ao trocar a escala), centra no hoje */
  const gt = $(".gt");
  if (scroll && scroll.z === cfg.zoom && scroll.d0 === d0) { gt.scrollLeft = scroll.x; gt.scrollTop = scroll.y; }
  else if (scroll && scroll.z !== cfg.zoom) {
    const pxA = ZOOM[scroll.z], diaCentro = M.somaDias(scroll.d0, Math.round((scroll.x + (gt.clientWidth - LW) / 2) / pxA));
    gt.scrollLeft = X(diaCentro) - (gt.clientWidth - LW) / 2; gt.scrollTop = scroll.y;
  } else if (!primeiraVez.has(S.lista.lista.id + cfg.zoom) || !scroll) { primeiraVez.add(S.lista.lista.id + cfg.zoom); 
    // começa no hoje; se o cronograma inteiro está longe do hoje, começa na primeira Etapa
    const ds = m.etapas.flatMap(t => [K.data(t.id).ini, K.data(t.id).fim]).filter(Boolean).sort();
    const alvo = ds.length && (hoje() < ds[0] || hoje() > ds[ds.length - 1]) ? X(ds[0]) + (gt.clientWidth - LW) * 0.1 : xh;
    gt.scrollLeft = Math.max(0, alvo - (gt.clientWidth - LW) * 0.3); }

  ligar(m, cfg, K, X, px, d0, LW);
}

function barra(t, d, a, nf, X, px, cfg, m, crit, editando, K) {
  if (!d.ini && !d.fim) return "";
  const ini = d.ini || d.fim, fim = d.fim || d.ini, x = X(ini), w = Math.max((M.difDias(ini, fim) + 1) * px, 3);
  const cor = cfg.cor === "setor" ? (m.defs.get(C.setor)?.opcoes.find(o => o.id === t.campos[C.setor])?.cor || "#8E8E93") : t.status.cor || "#8E8E93";
  const marco = (t.campos[C.marco] === true || t.campos[C.marco] === "true") && ini === fim;
  const sit = situacao(t, m), lb = cfg.lb ? lbDe(t) : null;
  const pode = editando && sit !== "concluida";
  const dica = tip(curto(t.nome), `${brc(ini)} → ${brc(fim)} · ${M.difDias(ini, fim) + 1} d`, t.status.nome, lb ? `LB (término): ${brc(lb)} (${sig(M.difDias(lb, fim))})` : "",
    a ? `Antes: ${brc(a.antes.ini)} → ${brc(a.antes.fim)}` : "", editando ? (sit === "concluida" ? "Concluída: não se move." : nf ? "Bloco: arraste para mover com todas as subtarefas." : sit === "iniciada" ? "Iniciada: só o término pode mudar." : "Arraste para mover; as pontas mudam início ou término.") : "Clique para abrir. Destrave (🔒) para arrastar.");
  let h = "";
  if (a && (a.antes.ini || a.antes.fim)) { const ai = a.antes.ini || a.antes.fim, af = a.antes.fim || a.antes.ini; h += `<span class="fant" style="left:${X(ai)}px;width:${Math.max((M.difDias(ai, af) + 1) * px, 3)}px"></span>`; }
  if (lb) { const xl = X(lb) + px; h += `<span class="lbm${lb < fim ? " passou" : ""}" style="left:${xl - 1}px" data-tip="LB (término): ${br(lb)}"></span>`; if (lb < fim) h += `<span class="lbx" style="left:${xl}px;width:${X(fim) + px - xl}px"></span>`; }
  const cls = ["bar", nf ? "bloco" : "", marco ? "marco" : "", crit.has(t.id) ? "crit" : "", fechada(t) ? "fech" : "", a ? "mud" : "", pode ? "pode" : ""].filter(Boolean).join(" ");
  if (marco) h += `<span class="${cls}" data-id="${t.id}" data-ini="${ini}" data-fim="${fim}" data-sit="${sit}" data-nf="${nf}" style="left:${x + px / 2 - 8}px;--c:${esc(cor)}" data-tip="${dica}"></span>`;
  else h += `<span class="${cls}" data-id="${t.id}" data-ini="${ini}" data-fim="${fim}" data-sit="${sit}" data-nf="${nf}" style="left:${x}px;width:${w}px;--c:${esc(cor)}" data-tip="${dica}">${pode && !nf && w >= 26 ? `${sit === "iniciada" ? "" : '<i class="h1"></i>'}<i class="h2"></i>` : ""}</span>`;
  h += `<span class="rot" style="left:${(marco ? x + px / 2 + 12 : x + w + 6)}px">${esc(curto(t.nome))}</span>`;
  return h;
}

function pendentes(K, gravavel) {
  const n = K.alt.size, dir = [...K.alt.values()].filter(a => a.motivo === "direta").length;
  return `<div class="pend" role="region" aria-label="Alterações pendentes">
    <b>${n} tarefa(s) alterada(s)</b><span class="cap">${dir} por você, ${n - dir} em cascata pelos vínculos e blocos</span>
    <button class="btn" id="pVer">Ver alterações</button><button class="btn" id="pDesf" ${R.pilha.length ? "" : "disabled"}>Desfazer</button><button class="btn" id="pDesc">Descartar</button>
    ${gravavel ? `<button class="btn primary" id="pAplica">Gravar no ClickUp</button>` : `<span class="cap" data-tip="Este cronograma ainda não está liberado para gravação.">Só simulação</span>`}</div>`;
}

/* ---------- interações ---------- */
function ligar(m, cfg, K, X, px, d0, LW) {
  const c = $("#conteudo"), gt = $(".gt");
  c.querySelectorAll(".gl[data-id]").forEach(el => el.onclick = ev => { if (!ev.target.closest("button")) navegar({ tarefa: el.dataset.id }); });
  c.querySelectorAll("button[data-x]").forEach(b => b.onclick = ev => { ev.stopPropagation(); const id = b.dataset.x; cfg.expandidos = cfg.expandidos.includes(id) ? cfg.expandidos.filter(x => x !== id) : [...cfg.expandidos, id]; renderGantt(); });
  c.querySelectorAll("button[data-g]").forEach(b => b.onclick = () => { const k = b.dataset.g; cfg.recolhidos = cfg.recolhidos.includes(k) ? cfg.recolhidos.filter(x => x !== k) : [...cfg.recolhidos, k]; mudouConfig(); });
  c.querySelectorAll(".seg [data-z]").forEach(b => b.onclick = () => { cfg.zoom = b.dataset.z; mudouConfig(); });
  $("#bHoje").onclick = () => gt.scrollTo({ left: Math.max(0, X(hoje()) - (gt.clientWidth - LW) * 0.3), behavior: "smooth" });
  $("#bConc").onclick = () => { cfg.concluidas = !cfg.concluidas; mudouConfig(); };
  $("#bTrava").onclick = () => { S.gEditando = !S.gEditando; renderGantt(); };
  $("#bAgr").onclick = ev => menu(ev.currentTarget, `<h5>Agrupar por</h5>${opcoesAgrupar(m).map(([k, n]) => `<button class="mi" data-k="${esc(k)}" aria-checked="${cfg.agrupar === k}">${esc(n)}<span class="ck">✓</span></button>`).join("")}`,
    mn => mn.querySelectorAll(".mi").forEach(b => b.onclick = () => { cfg.agrupar = b.dataset.k; cfg.recolhidos = []; fecharMenu(); mudouConfig(); }));
  $("#bCol").onclick = ev => menuColunas(ev.currentTarget, m, new Map(colunasDisponiveis(m).map(x => [x.id, x])));
  $("#bFil").onclick = ev => menuFiltros(ev.currentTarget, m);
  $("#bExibir").onclick = ev => menu(ev.currentTarget, `<h5>Exibir</h5>
    ${[["vinculos", "Setas dos vínculos"], ["lb", "LB (término)"], ["critico", "Caminho crítico"]].map(([k, n]) => `<label class="mi"><input type="checkbox" data-k="${k}" ${cfg[k] ? "checked" : ""}><span>${n}</span></label>`).join("")}
    <hr><h5>Cor das barras</h5>${[["status", "Status"], ["setor", "Dep. p/ Gantt"]].map(([k, n]) => `<button class="mi" data-cor="${k}" aria-checked="${cfg.cor === k}">${n}<span class="ck">✓</span></button>`).join("")}
    <hr><button class="mi" id="eTudo">Expandir todas as Etapas</button><button class="mi" id="eNada">Recolher todas</button>`, mn => {
    mn.querySelectorAll("input[data-k]").forEach(x => x.onchange = () => { cfg[x.dataset.k] = x.checked; mudouConfig(); });
    mn.querySelectorAll("[data-cor]").forEach(b => b.onclick = () => { cfg.cor = b.dataset.cor; fecharMenu(); mudouConfig(); });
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
  arrastar(gt, m, K, px, d0);
}

/* arrasto: só a barra muda durante o movimento (transform), sem redesenhar; o resto acontece ao soltar */
function arrastar(gt, m, K, px, d0) {
  gt.addEventListener("pointerdown", ev => {
    const bar = ev.target.closest(".bar"); if (!bar || ev.button !== 0) return;
    const id = bar.dataset.id, t = m.porId.get(id), sit = bar.dataset.sit, nf = +bar.dataset.nf;
    const modo = ev.target.classList.contains("h1") ? "ini" : ev.target.classList.contains("h2") ? "fim" : "mover";
    const x0 = ev.clientX, ini0 = bar.dataset.ini, fim0 = bar.dataset.fim, left0 = parseFloat(bar.style.left), w0 = parseFloat(bar.style.width) || 16;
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
const datasNovas = (modo, ini, fim, dd) => (modo === "mover" ? { ini: M.somaDias(ini, dd), fim: M.somaDias(fim, dd) } : modo === "ini" ? { ini: M.somaDias(ini, dd), fim } : { ini, fim: M.somaDias(fim, dd) });
function avisoTrava(sit, modo, nf) {
  if (!S.gEditando) toast("As barras estão protegidas. Clique em 🔒 Protegido para poder arrastar.");
  else if (sit === "concluida") toast("Tarefa concluída: as datas não se movem.");
  else if (sit === "iniciada") toast("Tarefa iniciada: o início não muda; arraste a ponta direita para mudar o término.");
  else if (nf) toast("Bloco com subtarefas: arraste a barra inteira para mover tudo junto.");
}

/* ao soltar: grava no rascunho; se a tarefa é comandada por um vínculo, a defasagem desse vínculo absorve a mudança
   (senão o motor a puxaria de volta). Depois o motor recalcula a cascata. */
function aplicarArrasto(t, modo, novo, m, K) {
  guardaPasso();
  const atual = K.data(t.id), nf = (m.filhos.get(t.id) || []).length;
  if (nf) {
    const delta = M.difDias(atual.ini || atual.fim, novo.ini || novo.fim);
    for (const f of folhas(t.id, m)) { const d = K.data(f); if (!d.ini && !d.fim) continue; R.datas.set(f, { ini: d.ini && M.somaDias(d.ini, delta), fim: d.fim && M.somaDias(d.fim, delta) }); }
  } else R.datas.set(t.id, { ini: novo.ini, fim: novo.fim });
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
  const cascata = K2.alt.size - (K.alt.has(t.id) ? K.alt.size : K.alt.size + 1);
  if (obtido !== pedido) {
    const quem = K2.linhas.get(t.id)?.restricoes?.find(x => x.manda);
    toast(`Não dá para ${modo === "fim" ? "terminar" : "começar"} em ${brc(pedido)}: ${quem ? `o vínculo com ${curto(m.porId.get(quem.pred)?.nome || quem.pred)} exige ${brc(quem.exigida)}` : "restrição do cronograma"}.`);
  } else toast(`${curto(t.nome)}: ${brc(d2.ini)} → ${brc(d2.fim)}.${msgVinc}${cascata > 0 ? ` ${cascata} tarefa(s) em cascata.` : ""}`);
  renderGantt();
}

/* ---------- revisar e gravar ---------- */
function verAlteracoes(K, gravar) {
  const m = S.lista.m, lst = [...K.alt.values()].sort((a, b) => (a.motivo === "direta" ? 0 : 1) - (b.motivo === "direta" ? 0 : 1) || (a.depois.ini || "").localeCompare(b.depois.ini || ""));
  const MOT = { direta: "por você", vinculo: "pelo vínculo", bloco: "bloco (subtarefas)" };
  const dt = (a, b) => (a === b ? `<span class="muted">${brc(a)}</span>` : `${brc(a)} → <b>${brc(b)}</b> <span class="chip ${M.difDias(a || b, b || a) > 0 ? "late" : "ok"}">${sig(a && b ? M.difDias(a, b) : null)}</span>`);
  const gravavel = !!S.lista.info.gravavel;
  folha(`<h2>${gravar ? "Gravar no ClickUp" : "Alterações pendentes"}</h2>
    <p class="cap" style="margin:0">${lst.length} tarefa(s). ${gravavel ? "Antes de gravar, o ClickUp é relido: se alguém tiver mudado alguma destas tarefas depois da sua leitura, nada é gravado. Depois, tudo é relido e conferido." : "Este cronograma está em simulação: nada será gravado."}</p>
    <div class="alt-l"><table class="subs"><thead><tr><th>Tarefa</th><th>Início</th><th>Término</th><th>Origem</th></tr></thead><tbody>
    ${lst.map(a => `<tr><td class="nm">${esc(curto(a.nome))}${a.pred ? `<div class="cap">Predecessoras: <s>${esc(a.pred.antes || "—")}</s> → <b>${esc(a.pred.depois || "—")}</b></div>` : ""}</td><td>${dt(a.antes.ini, a.depois.ini)}</td><td>${dt(a.antes.fim, a.depois.fim)}</td><td class="cap">${MOT[a.motivo]}</td></tr>`).join("")}
    </tbody></table></div>
    <div class="acts"><button class="btn" id="aFecha">Fechar</button>${gravavel ? `<button class="btn primary" id="aGrava">Gravar ${lst.length} tarefa(s) no ClickUp</button>` : ""}</div>`, f => {
    f.style.width = "min(860px, calc(100% - 32px))";
    f.querySelector("#aFecha").onclick = fecharFolha;
    f.querySelector("#aGrava")?.addEventListener("click", () => gravarAlteracoes(lst, f));
  });
}

async function gravarAlteracoes(lst, f) {
  const m = S.lista.m, b = f.querySelector("#aGrava");
  const alteracoes = lst.map(a => ({ id: a.id, motivo: a.motivo,
    ...(a.depois.ini !== a.antes.ini ? { ini: a.depois.ini } : {}), ...(a.depois.fim !== a.antes.fim ? { fim: a.depois.fim } : {}),
    ...(a.pred ? { predecessoras: a.pred.depois } : {}) })).filter(a => a.ini || a.fim || a.predecessoras !== undefined);
  const base = Object.fromEntries(alteracoes.map(a => [a.id, m.porId.get(a.id).atualizada]));
  const seg = Math.ceil((alteracoes.length + 8) / 30 * 60);
  b.disabled = true; b.textContent = `Gravando e conferindo… ${seg > 20 ? `(até ${Math.ceil(seg / 60)} min pelo limite do ClickUp)` : ""}`;
  try {
    const r = await api("/alteracoes", { method: "POST", body: JSON.stringify({ lista: S.lista.lista.id, base, alteracoes }) });
    descartarRascunho();
    aplicarListaNova(r.lista);
    if (r.falhas.length) {
      folha(`<h2>Gravação com problemas</h2><p class="msg err">${r.gravadas} campo(s) conferido(s); ${r.falhas.length} não conferem com o ClickUp:</p>
        <div class="alt-l">${r.falhas.map(x => `<div class="reg" style="--c:var(--red)"><b>${esc(curto(x.nome))}</b><span class="cap">${x.campo === "ini" ? "Início" : x.campo === "fim" ? "Término" : "Predecessoras"}: pedido ${esc(x.depois)}, no ClickUp ${esc(x.lido ?? "—")}${x.erro ? " · " + esc(x.erro) : ""}</span></div>`).join("")}</div>
        <div class="acts"><button class="btn primary" id="okF">Entendi</button></div>`, g => g.querySelector("#okF").onclick = fecharFolha);
    } else { fecharFolha(); toast(`${new Set(r.registros.map(x => x.tarefa)).size} tarefa(s) gravada(s) no ClickUp e conferida(s) relendo o cronograma.`); }
  } catch (e) {
    b.disabled = false; b.textContent = "Tentar de novo";
    const quem = (e.dados?.conflitos || []).map(x => curto(x.nome)).join("; ");
    const msg = e.status === 409 ? `Alguém mudou no ClickUp, depois da sua leitura: ${quem || "tarefas deste cronograma"}. Nada foi gravado. Clique em "Lido às…" para ler de novo (as alterações pendentes serão descartadas) e refaça.` : "Nada foi gravado: " + e.message;
    f.querySelector(".acts").insertAdjacentHTML("beforebegin", `<p class="msg err">${esc(msg)}</p>`);
  }
}
