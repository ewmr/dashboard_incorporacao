/* =========================================================
   MOTOR DE CRONOGRAMA — núcleo compartilhado da área da GPI
   Módulo JavaScript puro, sem dependências. Usado no Worker (rotina e
   aplicação de alterações), no navegador (modo simulação) e nos testes.

   Trabalha só com dias inteiros ("AAAA-MM-DD") no fuso America/Sao_Paulo.
   A conversão de/para os milissegundos do ClickUp fica nas funções
   diaDeMs / msDeDia, que preservam o horário (ou a ausência dele).
   ========================================================= */

export const FUSO = "America/Sao_Paulo";

/* ---------- datas (dias inteiros) ---------- */

const RE_DIA = /^\d{4}-\d{2}-\d{2}$/;
export const ehDia = d => typeof d === "string" && RE_DIA.test(d);
const utc = d => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
const deUtc = ms => new Date(ms).toISOString().slice(0, 10);
export const somaDias = (d, n) => deUtc(utc(d) + n * 864e5);
export const difDias = (a, b) => Math.round((utc(b) - utc(a)) / 864e5);
export const diaDaSemana = d => new Date(utc(d)).getUTCDay(); // 0 = domingo
export const minDia = (a, b) => (!a ? b : !b ? a : a < b ? a : b);
export const maxDia = (a, b) => (!a ? b : !b ? a : a > b ? a : b);
export const br = d => (d ? d.slice(8, 10) + "/" + d.slice(5, 7) + "/" + d.slice(0, 4) : "—");

/* partes de data e hora de um instante no fuso de São Paulo */
function partes(ms) {
  const f = new Intl.DateTimeFormat("en-CA", {
    timeZone: FUSO, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  });
  const p = Object.fromEntries(f.formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return { dia: `${p.year}-${p.month}-${p.day}`, h: +p.hour, m: +p.minute, s: +p.second };
}
/* deslocamento do fuso (ms a somar ao horário local para chegar ao UTC) num instante */
function offsetMs(ms) {
  const p = partes(ms);
  const local = utc(p.dia) + ((p.h * 60 + p.m) * 60 + p.s) * 1000;
  return Math.round((Math.floor(ms / 1000) * 1000 - local) / 60000) * 60000;
}

/** Milissegundos do ClickUp -> dia no fuso de São Paulo. */
export function diaDeMs(ms) {
  if (ms === null || ms === undefined || ms === "" || Number(ms) === 0) return null;
  return partes(Number(ms)).dia;
}

/**
 * Dia -> milissegundos para gravar no ClickUp.
 * Mantém o horário local da data original (msOriginal), inclusive quando a
 * tarefa é "sem horário": o ClickUp continua vendo o mesmo horário-base, só
 * o dia muda. Sem data original, usa 12:00 local (longe da virada do dia).
 */
export function msDeDia(dia, msOriginal) {
  let h = 12, m = 0, s = 0, extra = 0;
  if (msOriginal !== null && msOriginal !== undefined && msOriginal !== "") {
    const n = Number(msOriginal), p = partes(n);
    h = p.h; m = p.m; s = p.s; extra = n % 1000;
  }
  const local = utc(dia) + ((h * 60 + m) * 60 + s) * 1000 + extra;
  let ms = local + offsetMs(local);
  ms = local + offsetMs(ms); // segunda passada para o caso raro de troca de horário de verão
  return ms;
}

/* ---------- calendário de dias não úteis ---------- */

/**
 * feriados: [{ini, fim?, nome, abrangencia: "makeit" | "gadens" | "ambas"}]
 * empresa:  "makeit" | "gadens" | null (null = considera todos os feriados)
 */
export class Calendario {
  constructor(feriados = [], empresa = null) {
    this.naoUteis = new Map();
    for (const f of feriados) {
      if (!ehDia(f.ini)) continue;
      const ab = f.abrangencia || "ambas";
      if (empresa && ab !== "ambas" && ab !== empresa) continue;
      const fim = ehDia(f.fim) ? f.fim : f.ini;
      for (let d = f.ini; d <= fim; d = somaDias(d, 1)) this.naoUteis.set(d, f.nome || "Feriado");
    }
  }
  ehUtil(d) { const w = diaDaSemana(d); return w !== 0 && w !== 6 && !this.naoUteis.has(d); }
  motivo(d) { const w = diaDaSemana(d); return w === 0 ? "domingo" : w === 6 ? "sábado" : this.naoUteis.get(d) || null; }
  /** o próprio dia, se útil, ou o próximo dia útil */
  proximoUtil(d) { let x = d; while (!this.ehUtil(x)) x = somaDias(x, 1); return x; }
  /** o próprio dia, se útil, ou o dia útil anterior */
  anteriorUtil(d) { let x = d; while (!this.ehUtil(x)) x = somaDias(x, -1); return x; }
  /** anda n dias úteis a partir de d (n pode ser negativo). Com n = 0 devolve d ajustado ao dia útil. */
  somaUteis(d, n) {
    let x = n >= 0 ? this.proximoUtil(d) : this.anteriorUtil(d);
    const passo = n >= 0 ? 1 : -1;
    for (let k = Math.abs(n); k > 0; k--) { x = somaDias(x, passo); while (!this.ehUtil(x)) x = somaDias(x, passo); }
    return x;
  }
  /** dias úteis de a até b, contando os dois extremos */
  contaUteis(a, b) {
    if (b < a) return -this.contaUteis(b, a);
    let n = 0; for (let x = a; x <= b; x = somaDias(x, 1)) if (this.ehUtil(x)) n++;
    return n;
  }
  /** distância em dias úteis de a até b (0 quando a = b; negativa se b < a) */
  distanciaUteis(a, b) {
    if (a === b) return 0;
    if (b > a) { let n = 0, x = a; while (x < b) { x = somaDias(x, 1); if (this.ehUtil(x)) n++; } return n; }
    return -this.distanciaUteis(b, a);
  }
}

/* ---------- durações ---------- */

/*
 * Unidade padrão = dias corridos. Dias úteis só quando pedidos com "du":
 *   "15d"  = 15 dias corridos      "15du" = 15 dias úteis (pelo calendário de dias não úteis)
 *   "e15d" também é aceito como corridos (forma antiga, explícita).
 */
const RE_DUR = /^(e?)(\d+)(du|d)$/;
export function lerDuracao(txt) {
  const m = String(txt ?? "").trim().toLowerCase().replace(/\s+/g, "").match(RE_DUR);
  if (!m || (m[1] && m[3] === "du")) return null;
  return { n: +m[2], unidade: m[3] === "du" ? "uteis" : "corridos" };
}
export const formataDuracao = d => (d ? d.n + (d.unidade === "uteis" ? "du" : "d") : "");

/** término a partir do início e da duração (os dois extremos contam: 1d = mesmo dia). */
export function fimPorDuracao(ini, dur, cal) {
  if (!ini || !dur || dur.n < 1) return ini;
  return dur.unidade === "uteis" ? cal.somaUteis(ini, dur.n - 1) : somaDias(ini, dur.n - 1);
}
/** duração entre início e término, em dias corridos salvo quando pedido em dias úteis. */
export function duracaoEntre(ini, fim, cal, unidade = "corridos") {
  if (!ini || !fim) return null;
  return { n: unidade === "uteis" ? cal.contaUteis(ini, fim) : difDias(ini, fim) + 1, unidade };
}

/* ---------- campo "🔗 Predecessoras" ---------- */

export const TIPOS = ["TI", "II", "TT", "IT"];
const RE_ID = /^[a-z0-9][a-z0-9-]*$/;
const RE_DEF = /^([+-]?)(e?)([+-]?)(\d+)(du|d)$/;

/**
 * Lê o texto do campo. Exemplos válidos:
 *   "17tpepd0b8p"  "17tpepd0b8p II"  "17tpepd0b8p TI 15d; 86b2x91kq TT; 86b3a07mp II -5du"
 * Defasagem: "15d" = dias corridos (padrão); "15du" = dias úteis.
 * Devolve {vinculos: [{id, tipo, def: {n, unidade}, texto}], erros: [{texto, erro}]}.
 */
export function lerPredecessoras(txt) {
  const vinculos = [], erros = [];
  for (const bruto of String(txt ?? "").split(";")) {
    const texto = bruto.trim().replace(/\s+/g, " ");
    if (!texto) continue;
    const tk = texto.split(" ");
    const id = tk[0].toLowerCase();
    if (!RE_ID.test(id)) { erros.push({ texto, erro: "ID da tarefa inválido" }); continue; }
    let tipo = null, def = null, erro = null;
    for (const t0 of tk.slice(1)) {
      const t = t0.toUpperCase();
      if (TIPOS.includes(t)) { if (tipo || def) { erro = "tipo repetido ou fora de ordem"; break; } tipo = t; continue; }
      const m = t0.toLowerCase().match(RE_DEF);
      if (m) {
        if (def) { erro = "defasagem repetida"; break; }
        if (m[1] && m[3]) { erro = "sinal repetido na defasagem"; break; }
        if (m[2] && m[5] === "du") { erro = `defasagem ambígua: ${t0} (use "d" para corridos ou "du" para úteis)`; break; }
        const sinal = (m[1] || m[3]) === "-" ? -1 : 1;
        def = { n: sinal * +m[4], unidade: m[5] === "du" ? "uteis" : "corridos" };
        continue;
      }
      erro = /^[a-z]{2}$/i.test(t0) ? `tipo de vínculo inválido: ${t0}` : `trecho não reconhecido: ${t0}`;
      break;
    }
    if (erro) { erros.push({ texto, erro }); continue; }
    vinculos.push({ id, tipo: tipo || "TI", def: def || { n: 0, unidade: "corridos" }, texto });
  }
  return { vinculos, erros };
}

const textoDef = d => (d && d.n !== 0 ? d.n + (d.unidade === "uteis" ? "du" : "d") : "");
/** Texto canônico de um vínculo (o que a área da GPI grava no campo). */
export function formataVinculo(v) {
  const d = textoDef(v.def);
  return `${v.id}${v.tipo && v.tipo !== "TI" ? " " + v.tipo : d ? " TI" : ""}${d ? " " + d : ""}`;
}
export const formataPredecessoras = vs => vs.map(formataVinculo).join("; ");

/** Versão legível ("Registro de Incorporação (TI +15d); Aprovação do Stand (TT)") */
export function predecessorasLegiveis(vs, nomeDe) {
  return vs.map(v => {
    const d = v.def && v.def.n !== 0 ? ` ${v.def.n > 0 ? "+" : "−"}${Math.abs(v.def.n)}d${v.def.unidade === "uteis" ? " úteis" : ""}` : "";
    return `${nomeDe(v.id) || v.id} (${v.tipo}${d})`;
  }).join("; ");
}

/* ---------- restrições ---------- */

/**
 * Data exigida pela restrição de um vínculo sobre a sucessora.
 * TI e II restringem o início; TT e IT, o término.
 * TI tem um dia implícito: sem defasagem, a sucessora começa no dia seguinte ao término
 * (dia corrido; com defasagem em "du", o próximo dia útil e a contagem em dias úteis a partir dele).
 */
export function dataExigida(v, pred, cal) {
  const base = v.tipo === "TI" || v.tipo === "TT" ? pred.fim : pred.ini;
  if (!base) return null;
  const { n, unidade } = v.def;
  if (v.tipo === "TI") return unidade === "uteis" ? cal.somaUteis(somaDias(base, 1), n) : somaDias(base, 1 + n);
  return unidade === "uteis" ? cal.somaUteis(base, n) : somaDias(base, n);
}
export const restringe = tipo => (tipo === "TI" || tipo === "II" ? "ini" : "fim");

/* ---------- cálculo do cronograma ---------- */

const fechado = t => t === "done" || t === "closed";

/**
 * tarefas: [{id, nome, lista, pai, etapa: bool, statusTipo: "open"|"custom"|"done"|"closed",
 *            ini, fim, predecessoras: "texto do campo", duracao?: {n, unidade}}]
 * opcoes:  {calendario: Calendario}
 *
 * Qualquer tarefa pode ter predecessoras e qualquer tarefa pode ser predecessora
 * (Etapa com Etapa, subtarefa com Etapa, Etapa com subtarefa, subtarefa com subtarefa).
 * Só não vale depender de si mesma, da própria tarefa mãe (ou avó) nem das próprias subtarefas,
 * porque as datas da mãe são derivadas das filhas.
 *
 * Toda tarefa com subtarefas é um bloco: as datas dela são derivadas das descendentes,
 * e quando ela se move, as descendentes se movem juntas.
 *
 * Devolve {tarefas: Map id -> {ini, fim}, linhas, etapas, mudancas, sinalizacoes, erros}.
 * Nada é gravado: o resultado é a prévia que a rotina, a área da GPI e a simulação usam.
 */
export function calcular(tarefas, opcoes = {}) {
  const cal = opcoes.calendario || new Calendario();
  const porId = new Map(tarefas.map(t => [t.id, { ...t }]));
  const filhos = new Map();
  for (const t of porId.values()) if (t.pai && porId.has(t.pai)) {
    if (!filhos.has(t.pai)) filhos.set(t.pai, []);
    filhos.get(t.pai).push(t.id);
  }
  const temFilhos = id => (filhos.get(id) || []).length > 0;
  const descendentes = id => {
    const out = [], pilha = [...(filhos.get(id) || [])];
    while (pilha.length) { const x = pilha.pop(); out.push(x); pilha.push(...(filhos.get(x) || [])); }
    return out;
  };
  const ancestrais = id => { const out = []; let t = porId.get(id); while (t && t.pai && porId.has(t.pai)) { out.push(t.pai); t = porId.get(t.pai); } return out; };
  const etapaDe = id => { if (porId.get(id)?.etapa) return id; return ancestrais(id).find(a => porId.get(a).etapa) || null; };
  const erros = [], sinalizacoes = [], mudancas = [];
  const nome = id => porId.get(id)?.nome || id;

  /* datas de um bloco: menor início e maior término entre as descendentes com data */
  function derivadas(id) {
    const t = porId.get(id);
    if (!temFilhos(id)) return { ini: t.ini, fim: t.fim, donoFim: null, bloco: false };
    let ini = null, fim = null, donoFim = null;
    for (const d of descendentes(id).map(x => porId.get(x))) {
      ini = minDia(ini, d.ini);
      if (d.fim && (!fim || d.fim > fim)) fim = d.fim;
    }
    /* dona do término: a tarefa de nível mais baixo (sem filhas) que define o maior término */
    donoFim = descendentes(id).filter(x => !temFilhos(x) && porId.get(x).fim === fim).sort()[0] || null;
    if (!ini && !fim) return { ini: t.ini, fim: t.fim, donoFim: null, bloco: true };
    return { ini: ini || t.ini, fim: fim || t.fim, donoFim, bloco: true };
  }
  const situacao = id => {
    const t = porId.get(id);
    if (fechado(t.statusTipo)) return "concluida";
    return [t, ...descendentes(id).map(x => porId.get(x))].some(x => x.statusTipo && x.statusTipo !== "open") ? "iniciada" : "nao_iniciada";
  };

  /* vínculos validados de cada tarefa */
  const links = new Map(); // sucessora -> [{v, pred}]
  for (const t of porId.values()) {
    const txt = (t.predecessoras || "").trim();
    if (!txt) continue;
    const { vinculos, erros: es } = lerPredecessoras(txt);
    es.forEach(x => erros.push({ tarefa: t.id, ...x }));
    const ok = [], anc = new Set(ancestrais(t.id)), desc = new Set(descendentes(t.id));
    for (const v of vinculos) {
      const p = porId.get(v.id);
      let erro = null;
      if (!p) erro = "tarefa predecessora não encontrada nesta lista";
      else if (p.lista && t.lista && p.lista !== t.lista) erro = "predecessora em outra lista (não há vínculos entre listas)";
      else if (p.id === t.id) erro = "a tarefa não pode depender de si mesma";
      else if (anc.has(p.id)) erro = "a tarefa não pode depender da própria tarefa mãe";
      else if (desc.has(p.id)) erro = "a tarefa não pode depender das próprias subtarefas";
      else if (ok.some(o => o.v.id === v.id && o.v.tipo === v.tipo)) erro = "vínculo repetido";
      if (erro) { erros.push({ tarefa: t.id, texto: v.texto, erro }); continue; }
      ok.push({ v, pred: p.id });
    }
    if (ok.length) links.set(t.id, ok);
  }

  /* ordem de cálculo: cada tarefa tem dois momentos —
     B (aplica os próprios vínculos e move o bloco) e F (datas finais, derivadas das filhas).
     B(mãe) -> B(filha); F(filha) -> F(mãe); B(x) -> F(x); vínculo P -> S: F(P) -> B(S). */
  const ids = [...porId.keys()];
  const montaGrafo = () => {
    const adj = new Map();
    const liga = (a, b) => { if (!adj.has(a)) adj.set(a, []); adj.get(a).push(b); };
    for (const id of ids) {
      adj.has("B" + id) || adj.set("B" + id, []); adj.has("F" + id) || adj.set("F" + id, []);
      liga("B" + id, "F" + id);
      for (const c of filhos.get(id) || []) { liga("B" + id, "B" + c); liga("F" + c, "F" + id); }
    }
    for (const [s, ls] of links) for (const l of ls) liga("F" + l.pred, "B" + s);
    return adj;
  };
  let adj = montaGrafo();
  const comp = componentes(adj);
  let tirou = false;
  for (const [s, ls] of links) {
    const manter = ls.filter(l => {
      if (comp.get("F" + l.pred) === comp.get("B" + s)) { erros.push({ tarefa: s, texto: l.v.texto, erro: "ciclo de vínculos" }); tirou = true; return false; }
      return true;
    });
    if (manter.length) links.set(s, manter); else links.delete(s);
  }
  if (tirou) adj = montaGrafo();
  const ordem = topologica(adj);

  const atuais = new Map([...porId.values()].map(t => [t.id, { ini: t.ini, fim: t.fim }]));
  const linhas = new Map();
  const linhaDe = id => {
    if (!linhas.has(id)) {
      const t = porId.get(id), d = derivadas(id);
      linhas.set(id, {
        id, nome: t.nome, etapa: !!t.etapa, pai: t.pai || null, situacao: situacao(id),
        atual: { ...atuais.get(id) }, derivada: { ini: d.ini, fim: d.fim }, donoFim: d.donoFim,
        calculada: { ini: d.ini, fim: d.fim }, delta: 0, manda: null, restricoes: [], acao: "nenhuma", motivo: [],
      });
    }
    return linhas.get(id);
  };
  const candidatos = (id, cur) => (links.get(id) || []).map(l => {
    const exig = dataExigida(l.v, derivadas(l.pred), cal), alvo = restringe(l.v.tipo);
    const r = { vinculo: l.v, pred: l.pred, alvo, exigida: exig, atual: cur[alvo] };
    const ini = !exig || !cur.ini ? null : alvo === "ini" ? exig : inicioParaTermino(cur, exig);
    return { r, ini };
  });

  for (const no of ordem) {
    const id = no.slice(1), t = porId.get(id);
    if (no[0] === "B") {
      if (!links.has(id)) continue;
      const linha = linhaDe(id), cur = derivadas(id), sit = linha.situacao;
      const cands = candidatos(id, cur);
      linha.restricoes = cands.map(c => c.r);
      const validos = cands.filter(c => c.ini);
      if (!validos.length) continue;
      const top = validos.reduce((a, b) => (b.ini > a.ini ? b : a));
      linha.manda = top.r.pred; top.r.manda = true;
      const delta = difDias(cur.ini, top.ini);
      if (sit === "nao_iniciada") {
        if (delta !== 0) {
          moverBloco(id, top.ini, cur.ini);
          linha.delta = delta; linha.acao = "mover";
          linha.motivo.push(`${delta > 0 ? "adiada" : "antecipada"} ${Math.abs(delta)} d pelo vínculo com ${nome(top.r.pred)} (${formataVinculo(top.r.vinculo)})`);
        }
      } else if (sit === "iniciada") {
        for (const c of validos.filter(c => c.ini > cur.ini)) {
          linha.acao = "sinalizar";
          const msg = `Iniciada: o vínculo ${formataVinculo(c.r.vinculo)} pede ${c.r.alvo === "ini" ? "início" : "término"} em ${br(c.r.exigida)}, mas o início não pode mudar`;
          sinalizacoes.push({ tarefa: id, tipo: "vinculo_violado", mensagem: msg, exigida: c.r.exigida, atual: cur[c.r.alvo] });
          linha.motivo.push(msg);
        }
      }
    } else {
      if (!temFilhos(id)) continue;
      const d = derivadas(id), sit = situacao(id);
      if (sit !== "concluida") { t.ini = d.ini; t.fim = d.fim; }
      const a = atuais.get(id);
      if (sit !== "concluida" && (a.ini !== d.ini || a.fim !== d.fim)) {
        const linha = linhaDe(id);
        if (linha.acao === "nenhuma") linha.acao = "ajustar_mae";
        if (!linha.motivo.some(m => m.startsWith("datas"))) linha.motivo.unshift("datas diferentes das subtarefas");
      }
      /* conferência: depois de ajustadas as filhas, os vínculos da própria mãe continuam atendidos? */
      if (links.has(id) && sit !== "concluida") for (const c of candidatos(id, d)) {
        if (c.ini && c.ini > d.ini && linhaDe(id).acao !== "sinalizar" && sit === "nao_iniciada") {
          const msg = `Depois de ajustadas as subtarefas, o vínculo ${formataVinculo(c.r.vinculo)} deixou de ser atendido`;
          sinalizacoes.push({ tarefa: id, tipo: "conflito_subtarefas", mensagem: msg, exigida: c.r.exigida, atual: d[c.r.alvo] });
          linhaDe(id).motivo.push(msg);
        }
      }
    }
  }

  for (const t of porId.values()) {
    const a = atuais.get(t.id);
    for (const campo of ["ini", "fim"]) if (a[campo] !== t[campo]) mudancas.push({ tarefa: t.id, nome: t.nome, campo, antes: a[campo], depois: t[campo], etapa: etapaDe(t.id) });
    if (t.etapa) linhaDe(t.id);
  }
  for (const l of linhas.values()) {
    const d = derivadas(l.id); l.calculada = { ini: porId.get(l.id).ini, fim: porId.get(l.id).fim }; l.donoFim = d.donoFim;
  }
  const todas = [...linhas.values()];
  return {
    tarefas: new Map([...porId.values()].map(t => [t.id, { ini: t.ini, fim: t.fim }])),
    linhas: todas, etapas: todas.filter(l => l.etapa), mudancas, sinalizacoes, erros,
  };

  /* desloca o bloco para começar em novoIni: cada tarefa sem filhas mantém o afastamento em relação
     ao início do bloco e a própria duração (dias corridos, salvo duração informada em dias úteis) */
  function moverBloco(id, novoIni, iniBloco) {
    for (const x of [id, ...descendentes(id)]) {
      const t = porId.get(x);
      if (temFilhos(x) || (!t.ini && !t.fim)) continue;
      const iniT = t.ini || t.fim;
      const uteis = t.duracao?.unidade === "uteis";
      const dur = t.duracao || duracaoEntre(iniT, t.fim || iniT, cal, "corridos");
      const novoIniT = uteis ? cal.somaUteis(novoIni, cal.distanciaUteis(iniBloco, iniT)) : somaDias(novoIni, difDias(iniBloco, iniT));
      if (t.ini) { t.ini = novoIniT; if (t.fim) t.fim = fimPorDuracao(novoIniT, dur, cal); }
      else t.fim = novoIniT;
    }
  }
}

/* início que o bloco precisa ter para terminar em `fimExigido`, mantendo a extensão em dias corridos */
function inicioParaTermino(cur, fimExigido) {
  if (!cur.fim || !cur.ini) return null;
  return somaDias(fimExigido, -difDias(cur.ini, cur.fim));
}

/* componentes fortemente conexos (Tarjan, iterativo): nó -> número do componente */
function componentes(adj) {
  let idx = 0, nc = 0; const ind = new Map(), low = new Map(), pilha = [], naPilha = new Set(), comp = new Map();
  for (const raiz of adj.keys()) {
    if (ind.has(raiz)) continue;
    const trab = [[raiz, 0]];
    ind.set(raiz, idx); low.set(raiz, idx); idx++; pilha.push(raiz); naPilha.add(raiz);
    while (trab.length) {
      const top = trab[trab.length - 1], [v, i] = top, viz = adj.get(v) || [];
      if (i < viz.length) {
        top[1]++;
        const w = viz[i];
        if (!ind.has(w)) { ind.set(w, idx); low.set(w, idx); idx++; pilha.push(w); naPilha.add(w); trab.push([w, 0]); }
        else if (naPilha.has(w)) low.set(v, Math.min(low.get(v), ind.get(w)));
      } else {
        trab.pop();
        if (trab.length) { const u = trab[trab.length - 1][0]; low.set(u, Math.min(low.get(u), low.get(v))); }
        if (low.get(v) === ind.get(v)) { let w; do { w = pilha.pop(); naPilha.delete(w); comp.set(w, nc); } while (w !== v); nc++; }
      }
    }
  }
  return comp;
}
function topologica(adj) {
  const grau = new Map([...adj.keys()].map(k => [k, 0]));
  for (const vs of adj.values()) for (const w of vs) grau.set(w, (grau.get(w) || 0) + 1);
  const fila = [...grau].filter(([, g]) => g === 0).map(([k]) => k), out = [];
  while (fila.length) { const v = fila.shift(); out.push(v); for (const w of adj.get(v) || []) { grau.set(w, grau.get(w) - 1); if (grau.get(w) === 0) fila.push(w); } }
  return out;
}

/* ---------- dependências nativas do ClickUp (Fase 1: só relatório) ---------- */

/**
 * dependencias: [{tarefa, dependeDe, lagMs?}] como na API.
 * Propõe o vínculo TI equivalente no campo da sucessora (defasagem em dias corridos), sem duplicar.
 */
export function propostasNativas(tarefas, dependencias) {
  const porId = new Map(tarefas.map(t => [t.id, t]));
  const out = [];
  for (const d of dependencias) {
    const s = porId.get(d.tarefa), p = porId.get(d.dependeDe);
    if (!s || !p) continue;
    const ja = lerPredecessoras(s.predecessoras || "").vinculos.some(v => v.id === p.id);
    const v = { id: p.id, tipo: "TI", def: { n: d.lagMs ? Math.round(d.lagMs / 864e5) : 0, unidade: "corridos" } };
    out.push({ sucessora: s.id, predecessora: p.id, vinculo: formataVinculo(v), jaNoCampo: ja, acao: ja ? "remover nativa" : "acrescentar ao campo e remover nativa" });
  }
  return out;
}
