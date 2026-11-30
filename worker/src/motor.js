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

/** "15d" = 15 dias úteis; "e15d" = 15 dias corridos ("decorridos"). */
export function lerDuracao(txt) {
  const m = String(txt ?? "").trim().toLowerCase().replace(/\s+/g, "").match(/^(e?)(\d+)d$/);
  return m ? { n: +m[2], unidade: m[1] ? "corridos" : "uteis" } : null;
}
export const formataDuracao = d => (d ? (d.unidade === "corridos" ? "e" : "") + d.n + "d" : "");

/** término a partir do início e da duração (os dois extremos contam: 1d = mesmo dia). */
export function fimPorDuracao(ini, dur, cal) {
  if (!ini || !dur || dur.n < 1) return ini;
  return dur.unidade === "corridos" ? somaDias(ini, dur.n - 1) : cal.somaUteis(ini, dur.n - 1);
}
/** duração entre início e término; sem unidade informada, usa dias úteis quando os dois extremos são úteis. */
export function duracaoEntre(ini, fim, cal, unidade) {
  if (!ini || !fim) return null;
  const u = unidade || (cal.ehUtil(ini) && cal.ehUtil(fim) ? "uteis" : "corridos");
  return { n: u === "corridos" ? difDias(ini, fim) + 1 : cal.contaUteis(ini, fim), unidade: u };
}

/* ---------- campo "🔗 Predecessoras" ---------- */

export const TIPOS = ["TI", "II", "TT", "IT"];
const RE_ID = /^[a-z0-9][a-z0-9-]*$/;
const RE_DEF = /^([+-]?)(e?)([+-]?)(\d+)d$/;

/**
 * Lê o texto do campo. Exemplos válidos:
 *   "17tpepd0b8p"  "17tpepd0b8p II"  "17tpepd0b8p TI e15d; 86b2x91kq TT; 86b3a07mp II e-5d"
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
        const sinal = (m[1] || m[3]) === "-" ? -1 : 1;
        def = { n: sinal * +m[4], unidade: m[2] ? "corridos" : "uteis" };
        continue;
      }
      erro = /^[a-z]{2}$/i.test(t0) ? `tipo de vínculo inválido: ${t0}` : `trecho não reconhecido: ${t0}`;
      break;
    }
    if (erro) { erros.push({ texto, erro }); continue; }
    vinculos.push({ id, tipo: tipo || "TI", def: def || { n: 0, unidade: "uteis" }, texto });
  }
  return { vinculos, erros };
}

/** Texto canônico de um vínculo (o que a área da GPI grava no campo). */
export function formataVinculo(v) {
  const d = v.def && v.def.n !== 0 ? " " + (v.def.unidade === "corridos" ? "e" : "") + v.def.n + "d" : "";
  return `${v.id}${v.tipo && v.tipo !== "TI" ? " " + v.tipo : d ? " TI" : ""}${d}`;
}
export const formataPredecessoras = vs => vs.map(formataVinculo).join("; ");

/** Versão legível ("Registro de Incorporação (TI +15d); Aprovação do Stand (TT)") */
export function predecessorasLegiveis(vs, nomeDe) {
  return vs.map(v => {
    const d = v.def && v.def.n !== 0 ? ` ${v.def.n > 0 ? "+" : "−"}${Math.abs(v.def.n)}d${v.def.unidade === "corridos" ? " corridos" : ""}` : "";
    return `${nomeDe(v.id) || v.id} (${v.tipo}${d})`;
  }).join("; ");
}

/* ---------- restrições ---------- */

/**
 * Data exigida pela restrição de um vínculo sobre a sucessora.
 * TI e II restringem o início; TT e IT, o término.
 * TI tem um dia implícito: sem defasagem, a sucessora começa no dia (útil) seguinte ao término.
 */
export function dataExigida(v, pred, cal) {
  const base = v.tipo === "TI" || v.tipo === "TT" ? pred.fim : pred.ini;
  if (!base) return null;
  const { n, unidade } = v.def;
  if (v.tipo === "TI") {
    return unidade === "corridos" ? somaDias(base, 1 + n) : cal.somaUteis(somaDias(base, 1), n);
  }
  return unidade === "corridos" ? somaDias(base, n) : cal.somaUteis(base, n);
}
export const restringe = tipo => (tipo === "TI" || tipo === "II" ? "ini" : "fim");

/* ---------- cálculo do cronograma ---------- */

const fechado = t => t === "done" || t === "closed";

/**
 * tarefas: [{id, nome, lista, pai, etapa: bool, statusTipo: "open"|"custom"|"done"|"closed",
 *            ini, fim, predecessoras: "texto do campo", duracao?: {n, unidade}}]
 * opcoes:  {calendario: Calendario, listas?: [ids permitidos]}
 *
 * Devolve {tarefas: Map id -> {ini, fim}, etapas: [...], mudancas: [...], sinalizacoes: [...], erros: [...]}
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
  const descendentes = id => {
    const out = [], pilha = [...(filhos.get(id) || [])];
    while (pilha.length) { const x = pilha.pop(); out.push(x); pilha.push(...(filhos.get(x) || [])); }
    return out;
  };
  const etapaDe = id => { let t = porId.get(id); while (t && !t.etapa && t.pai) t = porId.get(t.pai); return t && t.etapa ? t.id : null; };
  const etapas = [...porId.values()].filter(t => t.etapa);
  const erros = [], sinalizacoes = [], mudancas = [];

  /* datas derivadas da Etapa: menor início e maior término entre as descendentes com data */
  function derivadas(eid) {
    const ds = descendentes(eid).map(x => porId.get(x));
    let ini = null, fim = null, donoFim = null;
    for (const d of ds) {
      ini = minDia(ini, d.ini);
      if (d.fim && (!fim || d.fim > fim)) { fim = d.fim; donoFim = d.id; }
    }
    const e = porId.get(eid);
    if (!ds.length || (!ini && !fim)) return { ini: e.ini, fim: e.fim, donoFim: null, comSubs: ds.length > 0 };
    return { ini: ini || e.ini, fim: fim || e.fim, donoFim, comSubs: true };
  }
  const situacao = e => {
    if (fechado(e.statusTipo)) return "concluida";
    const algumIniciado = [e, ...descendentes(e.id).map(x => porId.get(x))].some(t => t.statusTipo && t.statusTipo !== "open");
    return algumIniciado ? "iniciada" : "nao_iniciada";
  };

  /* vínculos de cada Etapa, validados */
  const links = new Map(); // sucessora -> [{v, predId, predEtapa}]
  for (const t of porId.values()) {
    const txt = (t.predecessoras || "").trim();
    if (!txt) continue;
    if (!t.etapa) { erros.push({ tarefa: t.id, texto: txt, erro: "vínculos só valem em Etapas (tarefa mãe)" }); continue; }
    const { vinculos, erros: es } = lerPredecessoras(txt);
    es.forEach(x => erros.push({ tarefa: t.id, ...x }));
    const ok = [];
    for (const v of vinculos) {
      const p = porId.get(v.id);
      if (!p) { erros.push({ tarefa: t.id, texto: v.texto, erro: "tarefa predecessora não encontrada nesta lista" }); continue; }
      if (p.lista && t.lista && p.lista !== t.lista) { erros.push({ tarefa: t.id, texto: v.texto, erro: "predecessora em outra lista (não há vínculos entre listas)" }); continue; }
      const pe = etapaDe(p.id);
      if (p.id === t.id || pe === t.id) { erros.push({ tarefa: t.id, texto: v.texto, erro: "a Etapa não pode depender de si mesma" }); continue; }
      if (ok.some(o => o.v.id === v.id && o.v.tipo === v.tipo)) { erros.push({ tarefa: t.id, texto: v.texto, erro: "vínculo repetido" }); continue; }
      ok.push({ v, predId: p.id, predEtapa: pe });
    }
    if (ok.length) links.set(t.id, ok);
  }

  /* ciclos: vínculos de Etapas em ciclo não são aplicados */
  const adj = new Map(etapas.map(e => [e.id, []]));
  for (const [s, ls] of links) for (const l of ls) if (l.predEtapa) adj.get(l.predEtapa)?.push(s);
  const emCiclo = acharCiclos(adj);
  for (const [s, ls] of links) {
    const manter = ls.filter(l => {
      if (l.predEtapa && emCiclo.has(l.predEtapa) && emCiclo.has(s) && alcanca(adj, s, l.predEtapa)) {
        erros.push({ tarefa: s, texto: l.v.texto, erro: "ciclo de vínculos" }); return false;
      }
      return true;
    });
    if (manter.length) links.set(s, manter); else links.delete(s);
  }

  /* ordem topológica (Kahn) sobre as Etapas */
  const grau = new Map(etapas.map(e => [e.id, 0]));
  for (const [s, ls] of links) for (const l of ls) if (l.predEtapa && l.predEtapa !== s) grau.set(s, grau.get(s) + 1);
  const fila = etapas.filter(e => grau.get(e.id) === 0).map(e => e.id), ordem = [];
  const sucessoras = new Map();
  for (const [s, ls] of links) for (const l of ls) if (l.predEtapa) { if (!sucessoras.has(l.predEtapa)) sucessoras.set(l.predEtapa, []); sucessoras.get(l.predEtapa).push(s); }
  while (fila.length) {
    const id = fila.shift(); ordem.push(id);
    for (const s of sucessoras.get(id) || []) { grau.set(s, grau.get(s) - 1); if (grau.get(s) === 0) fila.push(s); }
  }

  /* datas atuais (antes do cálculo), para o relatório */
  const atuais = new Map([...porId.values()].map(t => [t.id, { ini: t.ini, fim: t.fim }]));
  const datasDe = id => { const t = porId.get(id); return t.etapa ? derivadas(id) : { ini: t.ini, fim: t.fim }; };
  const resultadoEtapas = [];

  for (const eid of ordem) {
    const e = porId.get(eid), der = derivadas(eid), sit = situacao(e);
    const linha = {
      id: eid, nome: e.nome, situacao: sit,
      atual: { ini: atuais.get(eid).ini, fim: atuais.get(eid).fim },
      derivada: { ini: der.ini, fim: der.fim }, donoFim: der.donoFim,
      calculada: { ini: der.ini, fim: der.fim }, delta: 0, manda: null, restricoes: [], acao: "nenhuma", motivo: [],
    };
    if (der.comSubs && (e.ini !== der.ini || e.fim !== der.fim)) linha.motivo.push("datas da Etapa diferentes das subtarefas");

    /* restrições dos vínculos */
    const cands = [];
    for (const l of links.get(eid) || []) {
      const pd = datasDe(l.predId), exig = dataExigida(l.v, pd, cal);
      const alvo = restringe(l.v.tipo);
      const r = { vinculo: l.v, pred: l.predId, alvo, exigida: exig, atual: der[alvo] };
      linha.restricoes.push(r);
      if (!exig || !der.ini) continue;
      const iniNecessario = alvo === "ini" ? exig : inicioParaTermino(der, exig, eid, cal);
      cands.push({ r, ini: iniNecessario });
    }
    if (cands.length && der.ini) {
      const top = cands.reduce((a, b) => (b.ini > a.ini ? b : a));
      linha.manda = top.r.pred;
      top.r.manda = true;
      const novoIni = top.ini, delta = difDias(der.ini, novoIni);
      if (sit === "nao_iniciada") {
        if (delta !== 0) {
          moverBloco(eid, novoIni, der);
          const d2 = derivadas(eid);
          linha.calculada = { ini: d2.ini, fim: d2.fim };
          linha.delta = delta; linha.acao = "mover";
          linha.motivo.push(`${delta > 0 ? "adiada" : "antecipada"} ${Math.abs(delta)} d pelo vínculo com ${porId.get(top.r.pred)?.nome || top.r.pred} (${formataVinculo(top.r.vinculo)})`);
        }
      } else if (sit === "iniciada") {
        const violadas = cands.filter(c => c.ini > der.ini);
        if (violadas.length) {
          linha.acao = "sinalizar";
          for (const c of violadas) {
            const msg = `Etapa iniciada: o vínculo ${formataVinculo(c.r.vinculo)} pede ${c.r.alvo === "ini" ? "início" : "término"} em ${br(c.r.exigida)}, mas o início não pode mudar`;
            sinalizacoes.push({ tarefa: eid, tipo: "vinculo_violado", mensagem: msg, exigida: c.r.exigida, atual: der[c.r.alvo] });
            linha.motivo.push(msg);
          }
        }
      }
    }

    /* a própria Etapa acompanha as subtarefas */
    const fin = derivadas(eid);
    if (sit !== "concluida" && fin.comSubs) { e.ini = fin.ini; e.fim = fin.fim; }
    if (linha.acao === "nenhuma" && sit !== "concluida" && fin.comSubs && (atuais.get(eid).ini !== fin.ini || atuais.get(eid).fim !== fin.fim)) linha.acao = "ajustar_etapa";
    linha.calculada = { ini: e.ini, fim: e.fim };
    resultadoEtapas.push(linha);
  }

  for (const t of porId.values()) {
    const a = atuais.get(t.id);
    for (const campo of ["ini", "fim"]) if (a[campo] !== t[campo]) mudancas.push({ tarefa: t.id, nome: t.nome, campo, antes: a[campo], depois: t[campo], etapa: etapaDe(t.id) });
  }

  return {
    tarefas: new Map([...porId.values()].map(t => [t.id, { ini: t.ini, fim: t.fim }])),
    etapas: resultadoEtapas, mudancas, sinalizacoes, erros,
  };

  /* desloca a Etapa inteira para começar em novoIni: cada descendente mantém o afastamento
     em relação ao início do bloco e a própria duração, cada um na sua unidade */
  function moverBloco(eid, novoIni, der) {
    const iniBloco = der.ini;
    const mover = [eid, ...descendentes(eid)].map(x => porId.get(x)).filter(t => t.etapa ? !filhos.get(t.id)?.length : true);
    for (const t of mover) {
      if (!t.ini && !t.fim) continue;
      const iniT = t.ini || t.fim;
      const unidade = t.duracao?.unidade || (cal.ehUtil(iniBloco) && cal.ehUtil(iniT) && (!t.fim || cal.ehUtil(t.fim)) ? "uteis" : "corridos");
      const dur = t.duracao || duracaoEntre(t.ini || t.fim, t.fim || t.ini, cal, unidade);
      const novoIniT = unidade === "uteis" ? cal.somaUteis(novoIni, cal.distanciaUteis(iniBloco, iniT)) : somaDias(novoIni, difDias(iniBloco, iniT));
      const novoFimT = fimPorDuracao(novoIniT, dur, cal);
      if (t.ini) t.ini = novoIniT;
      if (t.fim) t.fim = t.ini ? novoFimT : novoIniT;
    }
  }
}

/* início que o bloco precisa ter para terminar em `fimExigido`, mantendo a forma do bloco */
function inicioParaTermino(der, fimExigido, eid, cal) {
  if (!der.fim) return null;
  const uteis = cal.ehUtil(der.ini) && cal.ehUtil(der.fim);
  return uteis ? cal.somaUteis(fimExigido, -cal.distanciaUteis(der.ini, der.fim)) : somaDias(fimExigido, -difDias(der.ini, der.fim));
}

/* nós que fazem parte de algum ciclo (Tarjan) */
function acharCiclos(adj) {
  let idx = 0; const ind = new Map(), low = new Map(), pilha = [], naPilha = new Set(), out = new Set();
  const visita = v => {
    ind.set(v, idx); low.set(v, idx); idx++; pilha.push(v); naPilha.add(v);
    for (const w of adj.get(v) || []) {
      if (!ind.has(w)) { visita(w); low.set(v, Math.min(low.get(v), low.get(w))); }
      else if (naPilha.has(w)) low.set(v, Math.min(low.get(v), ind.get(w)));
    }
    if (low.get(v) === ind.get(v)) {
      const comp = []; let w;
      do { w = pilha.pop(); naPilha.delete(w); comp.push(w); } while (w !== v);
      if (comp.length > 1 || (adj.get(v) || []).includes(v)) comp.forEach(x => out.add(x));
    }
  };
  for (const v of adj.keys()) if (!ind.has(v)) visita(v);
  return out;
}
function alcanca(adj, de, ate) {
  const vistos = new Set([de]), pilha = [de];
  while (pilha.length) { const v = pilha.pop(); if (v === ate) return true; for (const w of adj.get(v) || []) if (!vistos.has(w)) { vistos.add(w); pilha.push(w); } }
  return false;
}

/* ---------- dependências nativas do ClickUp (Fase 1: só relatório) ---------- */

/**
 * dependencias: [{tarefa, dependeDe, tipo: 0|1, lagMs?}] como na API (tipo 1 = "aguardando").
 * Propõe o vínculo TI equivalente no campo da sucessora, sem duplicar o que já existe.
 */
export function propostasNativas(tarefas, dependencias) {
  const porId = new Map(tarefas.map(t => [t.id, t]));
  const out = [];
  for (const d of dependencias) {
    const s = porId.get(d.tarefa), p = porId.get(d.dependeDe);
    if (!s || !p) continue;
    const ja = lerPredecessoras(s.predecessoras || "").vinculos.some(v => v.id === p.id);
    const lagDias = d.lagMs ? Math.round(d.lagMs / 864e5) : 0;
    const v = { id: p.id, tipo: "TI", def: { n: lagDias, unidade: "corridos" } };
    if (!lagDias) v.def = { n: 0, unidade: "uteis" };
    out.push({ sucessora: s.id, predecessora: p.id, vinculo: formataVinculo(v), jaNoCampo: ja, acao: ja ? "remover nativa" : "acrescentar ao campo e remover nativa" });
  }
  return out;
}
