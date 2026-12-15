/* Levantamento mensal do Comitê de Gestão de Projetos (antes um HTML publicado no ClickUp, com arquivos .json).
   O preenchimento fica salvo no servidor (um por empresa e mês). Os dados que os cronogramas já têm — ficha, 13 marcos,
   início e término de obra e viabilidades — vêm prontos da rotina diária e a analista só confere (✓) ou corrige.
   Rota: #/comite[/<empresa>/<AAAA-MM>] */
import { S as APP, api, toast } from "./aplicativo.js";
import { esc } from "./campos.js";
import { LOGO } from "./estrutura.js";

const $ = s => document.querySelector(s);
const MARCOS = [
  ["ARR", "Reunião de arrancada"], ["DUE", "Fim da due diligence"], ["ESC", "Escritura do terreno"],
  ["P01", "1ª entrada na prefeitura"], ["ALV", "Emissão de alvará"], ["RI", "Registro de incorporação"],
  ["LAN", "Lançamento comercial"], ["PEX", "Projetos executivos 100%"], ["PJ", "Assinatura contrato PJ"],
  ["OBR", "Início de obra"], ["TER", "Término de obra"], ["CVCO", "Registro de CVCO"], ["ENT", "Entrega de chaves"]];
const SIG = k => (k === "TER" ? "TÉR" : k);
const FASES_ATUACAO = ["Pré-due", "Due", "Legalização", "Desenv. de projeto", "Liberação lançamento", "Liberação obra", "Obra"];
const SITUACOES = ["Pré-due", "Due diligence", "Desenvolvimento (pré-lançamento)", "Lançado (pré-obra)", "Em obra", "Entregue"];
const VFASES = ["V0", "V1", "V2", "V3", "V4"];
const CRED_ETAPAS = ["Não iniciado", "Criação da proposta / abertura de conta", "Análise prévia", "Análise definitiva", "Reavaliação / contestação", "DJE — análise jurídica", "Risco do empreendimento", "Minuta / assinatura PJ", "Em repasse (PLS mensal)", "Concluído"];
const CRED_STATUS = ["Em andamento", "Concluído", "Aguardando terceiros", "Pendente"];
const CIDADES = ["Curitiba", "Pinhais", "São José dos Pinhais", "Araucária", "Almirante Tamandaré", "Colombo", "Fazenda Rio Grande", "Campo Largo", "Em negociação", "Outra"];
const MACROFASES = [["Due diligence", "ARR", "DUE"], ["Prazo para lançamento", "DUE", "LAN"], ["Preparação para obra", "LAN", "OBR"], ["Desenvolvimento de obra", "OBR", "TER"], ["Prazo para entrega", "TER", "ENT"]];
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const EMPRESA = { makeit: "Make It", gadens: "Gadens" };
/* campos que vêm dos cronogramas (chave relativa ao empreendimento) e o grupo de conferência de cada um */
const FICHA_AUTO = ["nome", "codinome", "sigla", "bairro", "cidade", "situacao", "uh", "vgv"];
const grupoDe = k => (FICHA_AUTO.includes(k) ? "ficha" : k.startsWith("marcos.") ? "marcos" : k.startsWith("obra.") ? "obra" : k === "viabs" ? "viabs" : null);
const ROT_GRUPO = { ficha: "Ficha", marcos: "Marcos", obra: "Obra", viabs: "Viabilidades" };

/* ------------------------------------------------------------------ utilidades */
const clone = o => JSON.parse(JSON.stringify(o));
const num = v => (v === "" || v == null || isNaN(+v) ? null : +v);
const has = v => !(v === "" || v == null || (typeof v === "number" && isNaN(v)));
const nrm = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
function fmtData(iso) { if (!iso) return "—"; const [y, m, d] = iso.split("-"); return d ? `${d}/${m}/${y.slice(2)}` : `${MESES[+m - 1]}/${y}`; }
function fmtMes(ym) { if (!ym) return "—"; const [y, m] = ym.split("-"); return `${MESES[+m - 1]}/${y}`; }
function mesExtenso(ym) { const n = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"]; const [y, m] = ym.split("-"); return `${n[+m - 1]} de ${y}`; }
function fmtNum(v, c = 0) { if (!has(v)) return "—"; return (+v).toLocaleString("pt-BR", { minimumFractionDigits: c, maximumFractionDigits: c }); }
const fmtBRL = (v, c = 2) => (has(v) ? "R$ " + fmtNum(v, c) : "—");
const fmtPct = (v, c = 2) => (has(v) ? fmtNum(v, c) + "%" : "—");
const dias = (a, b) => Math.round((new Date(b + "T12:00") - new Date(a + "T12:00")) / 864e5);
const meses = (a, b) => dias(a, b) / 30.4375;
function addMes(ym, n) { let [y, m] = ym.split("-").map(Number); m += n; while (m > 12) { m -= 12; y++; } while (m < 1) { m += 12; y--; } return `${y}-${String(m).padStart(2, "0")}`; }
const uid = () => Math.random().toString(36).slice(2, 9);
const getPath = (o, p) => p.split(".").reduce((a, k) => (a == null ? a : a[k]), o);
function setPath(o, p, v) { const ks = p.split("."); let a = o; for (let i = 0; i < ks.length - 1; i++) { if (a[ks[i]] == null) a[ks[i]] = /^\d+$/.test(ks[i + 1]) ? [] : {}; a = a[ks[i]]; } a[ks[ks.length - 1]] = v; }
const lerLS = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const gravaLS = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const mesAtual = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };

/* ------------------------------------------------------------------ estado da página */
const C = { co: null, mes: null, S: null, versao: 0, auto: null, anteriorSalvo: null, view: { sec: "inicio", emp: null, tab: "ficha" }, salvoEm: null, salvoPor: null, erro: null, carregando: false };
let S = null; // atalho para C.S

/* ------------------------------------------------------------------ modelo */
function novoEmp(nome) {
  const e = { id: uid(), nome, codinome: "", sigla: "", lista: "", bairro: "", cidade: "", uh: null, vgv: null, situacao: "",
    fases: [], ativo: true, marcos: {}, alteracoes: {}, auto: {}, conf: {}, manual: {},
    obra: { inicio: "", termino: "", entregue: "", prazoTotal: null, prazoLanc: null, mesesExec: null, avBase: null, avPrev: null, avReal: null, orcViab: null, orcBase: null, tend: null, tendObra: null, dataBI: "", curva: [] },
    credito: { etapa: "", status: "", obs: "" }, viabs: [], obs: "" };
  MARCOS.forEach(([k]) => { e.marcos[k] = { data: "", real: false }; });
  return e;
}
function novoEstado(co, mes) {
  const mk = co === "makeit";
  return { app: "cgp-levantamento", versao: 2, empresa: EMPRESA[co], mesComite: mes, responsavel: APP.eu?.perfil?.nome || "", prazo: "", atualizadoEm: "",
    config: { limiteDias: 30, canais: mk ? ["Plataforma", "House"] : [], metasVGV: mk ? { 2026: 300, 2027: 400, 2028: 500 } : {}, metasMargem: mk ? { 2026: 20, 2027: 20, 2028: 21 } : {} },
    equipe: { pessoas: null, composicao: "", analistasInc: null, analistasLeg: null, analistasProd: null }, legalizacaoTotal: null,
    destaques: [], credito: { destaques: [], atencao: [], pls: [], acompanhamento: "" },
    comercial: { vendas: {}, canais: {}, distratos: {}, obs: "" }, emps: [], anterior: null };
}
const chaveEmp = e => e.sigla || e.nome;
/* guarda o que é preciso do mês para comparar no mês seguinte */
function snapshot(s, mes, rotulo) {
  const m = {}, o = {};
  s.emps.forEach(e => {
    const k = chaveEmp(e); m[k] = {};
    MARCOS.forEach(([c]) => { if (e.marcos[c]?.data) m[k][c] = e.marcos[c].data; });
    o[k] = { tend: e.obra.tend, tendObra: e.obra.tendObra, avReal: e.obra.avReal, prazoTotal: e.obra.prazoTotal };
  });
  return { mesComite: mes, rotulo: rotulo || "Comitê de " + mesExtenso(mes), marcos: m, obra: o };
}
/* começa o mês a partir do preenchimento do mês anterior: dados do mês em branco, conferências zeradas */
function virarMes(prev, novoMes) {
  const s = clone(prev);
  s.anterior = snapshot(prev, prev.mesComite);
  s.mesComite = novoMes; s.atualizadoEm = ""; s.prazo = "";
  s.destaques = []; s.credito.destaques = []; s.credito.atencao = []; s.credito.pls = [];
  s.comercial = { vendas: {}, canais: {}, distratos: {}, obs: "" };
  s.emps.forEach(e => { e.alteracoes = {}; e.obs = ""; e.obra.dataBI = ""; e.conf = {}; e.manual = {}; });
  return s;
}
function migrar(s) {
  s.config = Object.assign({ limiteDias: 30, canais: [], metasVGV: {}, metasMargem: {} }, s.config || {});
  s.equipe = s.equipe || {}; s.destaques = s.destaques || [];
  s.credito = Object.assign({ destaques: [], atencao: [], pls: [], acompanhamento: "" }, s.credito || {});
  s.comercial = Object.assign({ vendas: {}, canais: {}, distratos: {}, obs: "" }, s.comercial || {});
  s.emps = (s.emps || []).map(e => {
    const b = novoEmp(e.nome), od = clone(b.obra), r = Object.assign(b, e);
    r.obra = Object.assign(od, e.obra || {});
    MARCOS.forEach(([k]) => { if (!r.marcos[k]) r.marcos[k] = { data: "", real: false }; });
    r.alteracoes ||= {}; r.auto ||= {}; r.conf ||= {}; r.manual ||= {};
    r.credito = Object.assign({ etapa: "", status: "", obs: "" }, r.credito || {});
    r.viabs ||= []; r.fases ||= []; if (r.ativo === undefined) r.ativo = true;
    return r;
  });
  return s;
}

/* ------------------------------------------------------------------ dados automáticos e conferência */
const J = v => JSON.stringify(v ?? null);
const normViabs = vs => (vs || []).map(v => ({ fase: v.fase || "", data: v.data || "", uh: num(v.uh), custo: num(v.custo), preco: num(v.preco), margem: num(v.margem), pendente: !!v.pendente }));
function valorAtual(e, k) {
  if (k.startsWith("marcos.")) { const m = e.marcos[k.slice(7)] || {}; return { data: m.data || "", real: !!m.real }; }
  if (k === "viabs") return normViabs(e.viabs);
  const v = getPath(e, k); return v === "" ? null : v;
}
function aplicarValor(e, k, v) {
  if (k.startsWith("marcos.")) e.marcos[k.slice(7)] = { data: v?.data || "", real: !!v?.real };
  else if (k === "viabs") e.viabs = clone(v);
  else setPath(e, k, v);
}
const temAuto = (e, k) => Object.prototype.hasOwnProperty.call(e.auto || {}, k);
const conferido = (e, k) => e.conf[k] === J(valorAtual(e, k));
const alterado = (e, k) => temAuto(e, k) && J(valorAtual(e, k)) !== J(e.auto[k]);
const chavesAuto = e => Object.keys(e.auto || {});
const pendentesConf = (e, g) => chavesAuto(e).filter(k => (!g || grupoDe(k) === g) && !conferido(e, k));

/** Junta os dados dos cronogramas ao preenchimento: campos não corrigidos à mão recebem o valor do sistema. */
function aplicarAuto(s, autoEmps) {
  for (const A of autoEmps || []) {
    let e = s.emps.find(x => x.lista && x.lista === A.lista) || s.emps.find(x => !x.lista && x.sigla && x.sigla === A.sigla)
      || s.emps.find(x => !x.lista && [A.nome, A.codinome].filter(Boolean).map(nrm).some(n => n === nrm(x.nome) || (x.codinome && n === nrm(x.codinome))));
    if (!e) {
      const recente = A.marcos.ENT?.data && A.marcos.ENT.data >= addMes(s.mesComite, -3) + "-01";
      if (A.legado && !recente) continue;
      e = novoEmp(A.nome); s.emps.push(e);
    }
    /* a base de comparação pode ter sido guardada com a sigla ou o nome antigos */
    const antiga = [e.sigla, e.nome].find(k => k && k !== A.sigla && s.anterior?.marcos?.[k]);
    if (antiga && !s.anterior.marcos[A.sigla]) { s.anterior.marcos[A.sigla] = s.anterior.marcos[antiga]; if (s.anterior.obra?.[antiga]) s.anterior.obra[A.sigla] = s.anterior.obra[antiga]; }
    e.lista = A.lista;
    const au = {};
    for (const k of FICHA_AUTO) if (has(A[k])) au[k] = A[k];
    const temMarcos = Object.keys(A.marcos).length >= 2;
    for (const [k] of MARCOS) if (A.marcos[k] || temMarcos) au["marcos." + k] = { data: A.marcos[k]?.data || "", real: !!A.marcos[k]?.real };
    if (A.obra.inicio) au["obra.inicio"] = A.obra.inicio;
    if (A.obra.termino) au["obra.termino"] = A.obra.termino;
    if (A.viabs.length) au.viabs = normViabs(A.viabs);
    e.auto = au;
    for (const k of Object.keys(au)) if (!e.manual[k]) aplicarValor(e, k, au[k]);
  }
  const ordem = s => { const i = SITUACOES.indexOf(s); return i < 0 ? 99 : i; };
  if (!s.ordenado) { s.emps.sort((a, b) => ordem(a.situacao) - ordem(b.situacao) || a.nome.localeCompare(b.nome, "pt-BR")); s.ordenado = true; }
}
/** Mudança feita pela analista num campo que tem valor do sistema: vale como corrigido e conferido. */
function tocou(e, k) {
  if (!k || !temAuto(e, k)) return;
  e.manual[k] = alterado(e, k);
  if (!e.manual[k]) delete e.manual[k];
  e.conf[k] = J(valorAtual(e, k));
}
function chaveDoCaminho(rel) {
  if (FICHA_AUTO.includes(rel)) return rel;
  const m = rel.match(/^marcos\.(\w+)\./); if (m) return "marcos." + m[1];
  if (rel === "obra.inicio" || rel === "obra.termino") return rel;
  if (/^viabs(\.|$)/.test(rel)) return "viabs";
  return null;
}
function confirmar(e, k) { e.conf[k] = J(valorAtual(e, k)); }
function usarSistema(e, k) { delete e.manual[k]; aplicarValor(e, k, e.auto[k]); e.conf[k] = J(valorAtual(e, k)); }
function mostrarValor(k, v) {
  if (v == null || v === "") return "vazio";
  if (k.startsWith("marcos.")) return v.data ? fmtData(v.data) + (v.real ? " (realizado)" : "") : "sem data";
  if (k === "viabs") return `${v.length} versão(ões)`;
  if (k === "obra.inicio") return fmtMes(v);
  if (k === "obra.termino") return fmtData(v);
  if (k === "vgv") return fmtNum(v, 2) + " Mi";
  return String(v);
}
/* selo de conferência de um campo que vem do cronograma */
function selo(i, k) { return temAuto(S.emps[i], k) ? `<span class="cf-box" data-sk="${i}|${esc(k)}">${seloDentro(i, k)}</span>` : ""; }
function seloDentro(i, k) {
  const e = S.emps[i];
  const at = `data-i="${i}" data-k="${esc(k)}"`;
  if (alterado(e, k)) return `<span class="cf man" data-tip="Você corrigiu o valor do cronograma">corrigido · cronograma: ${esc(mostrarValor(k, e.auto[k]))}</span><button class="cf-l" data-a="usarAuto" ${at}>usar o do cronograma</button>`;
  if (conferido(e, k)) return `<span class="cf ok" data-tip="Conferido">✓ conferido</span>`;
  return `<button class="cf falta" data-a="conf" ${at} data-tip="Valor lido do cronograma. Confira e clique para confirmar">conferir ✓</button>`;
}
const etqAuto = `<span class="cf-src" data-tip="Preenchido automaticamente a partir do cronograma">cronograma</span>`;

/* ------------------------------------------------------------------ regras de negócio */
const emObra = e => e.situacao === "Em obra" || e.situacao === "Entregue";
const lancado = e => ["Lançado (pré-obra)", "Em obra", "Entregue"].includes(e.situacao);
const ativos = () => S.emps.filter(e => e.ativo);
function janela() { const ini = addMes(S.mesComite, -1); return { ini: ini + "-01", fim: addMes(ini, 12) + "-01", rotulo: `${fmtMes(ini)} a ${fmtMes(addMes(ini, 11))}` }; }
const antDe = e => (S.anterior ? S.anterior.marcos[e.sigla] || S.anterior.marcos[e.nome] || {} : null);
const antObraDe = e => (S.anterior?.obra ? S.anterior.obra[e.sigla] || S.anterior.obra[e.nome] || {} : {});
function alteracoesDe(e) {
  const out = []; if (!S.anterior) return out;
  const ant = antDe(e), lim = +S.config.limiteDias || 30;
  MARCOS.forEach(([k, nome]) => {
    const a = ant[k], b = e.marcos[k]?.data;
    if (a && b && a !== b) { const d = dias(a, b); if (Math.abs(d) >= lim) out.push({ k, nome, ant: a, atual: b, dif: d }); }
    else if (a && !b) out.push({ k, nome, ant: a, atual: "", dif: null, tipo: "removido" });
  });
  return out;
}
function viabMaisRecente(e) {
  if (!e.viabs.length) return null;
  return e.viabs.slice().sort((a, b) => VFASES.indexOf(b.fase) - VFASES.indexOf(a.fase) || String(b.data).localeCompare(String(a.data)))[0];
}
function checklist(e) {
  const it = [], add = (sec, ok, txt, ob) => it.push({ sec, ok: !!ok, txt, ob: !!ob });
  for (const g of ["ficha", "marcos", "obra", "viabs"]) {
    if (g === "obra" && !emObra(e)) continue;
    const tot = chavesAuto(e).filter(k => grupoDe(k) === g).length, p = pendentesConf(e, g).length;
    if (tot) add(ROT_GRUPO[g], !p, p ? `Conferir ${p} dado(s) do cronograma (${ROT_GRUPO[g]})` : `Dados do cronograma conferidos (${ROT_GRUPO[g]})`, true);
  }
  add("Ficha", e.sigla, "Sigla de 3 letras", true);
  add("Ficha", e.cidade, "Cidade", true);
  add("Ficha", e.bairro, "Bairro");
  add("Ficha", has(e.uh), "Nº de unidades", true);
  add("Ficha", has(e.vgv), "VGV", true);
  add("Ficha", e.situacao, "Situação atual", true);
  add("Ficha", e.fases.length, "Fases de atuação da Incorporação no mês");
  if (e.situacao !== "Entregue") add("Marcos", MARCOS.some(([k]) => e.marcos[k].data), "Datas dos marcos");
  alteracoesDe(e).forEach(a => { const al = e.alteracoes[a.k] || {}; add("Marcos", al.motivo && al.motivo.trim(), `Motivo da alteração: ${SIG(a.k)} (${a.dif == null ? "data removida" : (a.dif > 0 ? "+" : "") + a.dif + " dias"})`); });
  if ((emObra(e) && e.situacao !== "Entregue") || (e.situacao === "Entregue" && e.obra.entregue && e.obra.entregue >= janela().ini)) {
    const o = e.obra;
    add("Obra", o.inicio, "Início de obra"); add("Obra", o.termino, "Término previsto/realizado");
    add("Obra", has(o.prazoTotal), "Prazo total de obra"); add("Obra", has(o.mesesExec), "Meses executados");
    add("Obra", has(o.avBase) && has(o.avPrev) && has(o.avReal), "Avanço físico (base, previsto, realizado)");
    add("Obra", has(o.orcViab), "Orçado na viabilidade"); add("Obra", has(o.tend) && has(o.tendObra), "Tendências de custo");
    add("Obra", o.dataBI, "Data de atualização do BI");
  }
  add("Crédito", e.credito.etapa, "Etapa do crédito imobiliário");
  if (e.situacao !== "Entregue") add("Viabilidades", e.viabs.some(v => v.fase && has(v.margem) && has(v.uh) && has(v.custo) && has(v.preco) && v.data), "Ao menos uma viabilidade completa");
  return it;
}
const resumo = c => { const ok = c.filter(x => x.ok).length; return { ok, tot: c.length, pct: c.length ? Math.round((ok / c.length) * 100) : 100, falta: c.filter(x => x.ob && !x.ok).length, itens: c }; };
const progresso = e => resumo(checklist(e));
function checklistGeral() {
  const it = [], add = (sec, ok, txt, ob) => it.push({ sec, ok: !!ok, txt, ob: !!ob });
  add("Configuração", S.responsavel, "Responsável pelo preenchimento", true);
  const anos = anosRegua();
  anos.forEach(a => add("Configuração", has(S.config.metasVGV[a]), `Meta de VGV ${a}`));
  anos.forEach(a => add("Configuração", has(S.config.metasMargem[a]), `Margem meta ${a}`));
  add("Overview", S.destaques.length, "Destaques do período");
  add("Overview", has(S.equipe.pessoas), "Pessoas no departamento");
  add("Overview", has(S.legalizacaoTotal), "Processos de legalização em andamento");
  add("Crédito", S.credito.destaques.length || S.credito.atencao.length, "Destaques ou pontos de atenção do crédito");
  if (ativos().some(lancado)) {
    add("Comercial", S.config.canais.length, "Canais de venda cadastrados");
    const cv = somaCom("vendas"), cc = somaCom("canais");
    add("Comercial", Object.keys(S.comercial.vendas).length, "Vendas por empreendimento preenchidas (use 0 quando não houve venda)");
    add("Comercial", Math.abs(cv.vgv - cc.vgv) < 0.01 && cv.cli === cc.cli, "Soma dos canais = soma dos empreendimentos");
  }
  return it;
}
function somaCom(bloco) { let cli = 0, vgv = 0; Object.values(S.comercial[bloco] || {}).forEach(r => { cli += +r.cli || 0; vgv += +r.vgv || 0; }); return { cli, vgv }; }
function anosRegua() { const y = +S.mesComite.slice(0, 4); return [String(y), String(y + 1), String(y + 2)]; }
function totalGeral() { let ok = 0, tot = 0; ativos().forEach(e => { const p = progresso(e); ok += p.ok; tot += p.tot; }); const g = checklistGeral(); ok += g.filter(x => x.ok).length; tot += g.length; return tot ? Math.round((ok / tot) * 100) : 0; }
const faltaObrig = () => ativos().reduce((n, e) => n + progresso(e).falta, 0) + resumo(checklistGeral()).falta;

/* ------------------------------------------------------------------ salvar no servidor */
let tSalvar = 0, gravando = null, deNovo = false;
function salvar() {
  if (!S || C.erro) return;
  S.atualizadoEm = new Date().toISOString();
  pintarStatus("Salvando…");
  clearTimeout(tSalvar); tSalvar = setTimeout(() => { tSalvar = 0; gravar(); }, 700);
}
async function gravar() {
  if (gravando) { deNovo = true; return; }
  const co = C.co, mes = C.mes;
  gravando = api(`/comite/${co}/${mes}`, { method: "PUT", body: JSON.stringify({ estado: S, versao: C.versao }) });
  try {
    const r = await gravando;
    if (co === C.co && mes === C.mes) { C.versao = r.versao; C.salvoEm = r.em; C.salvoPor = r.por; pintarStatus(); }
  } catch (e) {
    C.erro = e.message; pintarStatus();
    toast("Não foi possível salvar: " + e.message);
  } finally { gravando = null; if (deNovo) { deNovo = false; gravar(); } }
}
function pintarStatus(txt) {
  const el = $("#cmtSt"); if (!el) return;
  if (C.erro) { el.innerHTML = `<span class="cmt-st err" data-tip="${esc(C.erro)}">Não salvo · <a href="javascript:location.reload()">recarregar</a></span>`; return; }
  el.textContent = txt || (C.salvoEm ? `Salvo às ${new Date(C.salvoEm).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}${C.salvoPor ? " por " + nomeDe(C.salvoPor) : ""}` : "");
}
const nomeDe = email => APP.usuarios?.find?.(u => u.email === email)?.nome?.split(" ")[0] || String(email || "").split("@")[0];

/* ------------------------------------------------------------------ página */
export async function paginaComite([co, mes] = []) {
  co = co === "gadens" ? "gadens" : co === "makeit" ? "makeit" : lerLS("cmt-co") || "makeit";
  mes = /^\d{4}-\d{2}$/.test(mes || "") ? mes : lerLS("cmt-mes-" + co) || mesAtual();
  if (location.hash !== `#/comite/${co}/${mes}`) { history.replaceState(null, "", `#/comite/${co}/${mes}`); }
  gravaLS("cmt-co", co); gravaLS("cmt-mes-" + co, mes);
  document.documentElement.dataset.co = co;
  if (C.co !== co || C.mes !== mes || !S) await carregar(co, mes);
  render();
}
async function carregar(co, mes) {
  if (tSalvar && S && !C.erro) { clearTimeout(tSalvar); tSalvar = 0; await gravar(); }
  while (gravando) await gravando.catch(() => {});
  Object.assign(C, { co, mes, S: null, versao: 0, auto: null, anteriorSalvo: null, erro: null, salvoEm: null, salvoPor: null, view: { sec: "inicio", emp: null, tab: "ficha" } });
  S = null;
  $("#topo").innerHTML = topoHTML();
  $("#conteudo").innerHTML = `<p class="empty" style="padding:22px">Lendo o levantamento e os cronogramas…</p>`;
  try {
    const r = await api(`/comite/${co}/${mes}`);
    if (C.co !== co || C.mes !== mes) return;
    C.auto = r.auto; C.anteriorSalvo = r.anterior;
    if (r.salvo) {
      S = C.S = migrar(r.salvo.estado); C.versao = r.salvo.versao; C.salvoEm = r.salvo.em; C.salvoPor = r.salvo.por;
      aplicarAuto(S, C.auto.emps);
    }
  } catch (e) { C.erro = e.message; }
}
function topoHTML() {
  return `<div class="tb-2 pg"><h1>Levantamento do comitê</h1><span class="sp"></span>
    <nav class="seg-co" aria-label="Empresa">${["makeit", "gadens"].map(k => `<button data-cco="${k}" aria-pressed="${C.co === k}"><img src="${LOGO[k]}" alt="">${EMPRESA[k]}</button>`).join("")}</nav>
    <label class="cmt-mes">Comitê de <input type="month" id="cmtMes" value="${esc(C.mes)}"></label>
    <span class="cmt-st" id="cmtSt"></span></div>`;
}
function ligarTopo() {
  $("#topo").querySelectorAll("[data-cco]").forEach(b => b.onclick = () => { location.hash = `#/comite/${b.dataset.cco}/${lerLS("cmt-mes-" + b.dataset.cco) || C.mes}`; });
  const m = $("#cmtMes"); if (m) m.onchange = () => { if (/^\d{4}-\d{2}$/.test(m.value)) location.hash = `#/comite/${C.co}/${m.value}`; };
  pintarStatus();
}

function render() {
  $("#topo").innerHTML = topoHTML(); ligarTopo();
  const c = $("#conteudo");
  if (C.erro && !S) { c.innerHTML = `<div class="pag"><p class="msg err">Não foi possível abrir o levantamento: ${esc(C.erro)}</p></div>`; return; }
  if (!S) { c.innerHTML = `<div class="pag cmt-w">${telaBoasVindas()}</div>`; return; }
  const main = c.querySelector(".cmt-main"), sy = main && C.view._keep ? main.scrollTop : 0;
  c.innerHTML = `<div class="cmt"><nav class="cmt-nav" id="cmtNav">${navHTML()}</nav><div class="cmt-main">${conteudo()}</div></div>`;
  c.querySelector(".cmt-main").scrollTop = sy; C.view._keep = false;
}
const rr = () => { C.view._keep = true; render(); };
function ir(sec, emp, tab) { C.view = { sec, emp: emp == null || emp === "" ? null : +emp, tab: tab || (sec === C.view.sec && +emp === C.view.emp ? C.view.tab : "ficha") }; render(); }
function atualizarNav() { const n = $("#cmtNav"); if (n) n.innerHTML = navHTML(); }
function pill(p) { if (p.falta) return `<span class="pill bad" data-tip="Itens obrigatórios ou conferências pendentes">${p.falta}</span>`; return p.pct === 100 ? `<span class="pill ok">✓</span>` : `<span class="pill mid" data-tip="Preenchido (campos opcionais incluídos)">${p.pct}%</span>`; }
function navHTML() {
  const gp = resumo(checklistGeral()), tot = totalGeral(), V = C.view;
  const a = (on, act, txt, extra = "", attrs = "") => `<a class="${on ? "on" : ""}" data-a="${act}" ${attrs}><span>${txt}</span>${extra}</a>`;
  const items = ativos().map(e => { const i = S.emps.indexOf(e); return a(V.sec === "emp" && V.emp === i, "ir", esc(e.nome), pill(progresso(e)), `data-sec="emp" data-emp="${i}"`); }).join("");
  return `<div class="cmt-sub">${esc(S.empresa)} · comitê de ${mesExtenso(S.mesComite)}</div>
    <div class="cmt-bar" data-tip="Progresso geral"><i style="width:${tot}%"></i></div><div class="cap" style="margin:4px 2px 0">${tot}% preenchido</div>
    <div class="grp">Etapas</div>
    ${a(V.sec === "inicio", "ir", "1. Configuração do mês", "", `data-sec="inicio"`)}
    ${a(V.sec === "geral", "ir", "2. Dados gerais do mês", pill(gp), `data-sec="geral"`)}
    <div class="grp">3. Empreendimentos</div>${items}
    <div class="grp">Fechamento</div>
    ${a(V.sec === "enviar", "ir", "4. Revisar e concluir", "", `data-sec="enviar"`)}
    ${a(V.sec === "relatorio", "ir", "Relatório do comitê", "", `data-sec="relatorio"`)}
    <div class="grp">Arquivo</div>
    ${a(false, "abrirArquivo", "Abrir preenchimento (.json)")}
    ${a(false, "exportar", "Baixar cópia (.json)")}
    ${APP.eu?.admin ? a(false, "apagar", `<span class="muted">Apagar este mês</span>`) : ""}`;
}
function conteudo() {
  const V = C.view;
  if (V.sec === "inicio") return telaConfig();
  if (V.sec === "geral") return telaGeral();
  if (V.sec === "emp") return telaEmp(V.emp);
  if (V.sec === "enviar") return telaEnviar();
  if (V.sec === "relatorio") return telaRelatorio();
  return "";
}

/* ---------------- componentes de formulário ---------------- */
function fld(path, label, opts = {}) {
  const v = getPath(S, path), tp = opts.type || "text";
  const cls = opts.req && !has(v) ? "cmt-vazio" : "";
  const auto = opts.auto ? selo(opts.auto[0], opts.auto[1]) : "";
  const lab = label ? `<label class="f ${opts.req ? "req" : ""}">${esc(label)}${opts.auto && temAuto(S.emps[opts.auto[0]], opts.auto[1]) ? " " + etqAuto : ""}</label>` : "";
  let inp;
  if (tp === "select") {
    const ops = opts.options.includes(v) || !has(v) ? opts.options : [...opts.options, v];
    inp = `<select data-p="${path}">${["", ...ops].map(o => `<option ${o === v ? "selected" : ""} value="${esc(o)}">${o === "" ? "— selecione —" : esc(o)}</option>`).join("")}</select>`;
  } else if (tp === "textarea") inp = `<textarea data-p="${path}" placeholder="${esc(opts.ph || "")}">${esc(v)}</textarea>`;
  else inp = `<input type="${tp}" data-p="${path}" ${tp === "number" ? 'step="any" data-num="1"' : ""} value="${esc(v == null ? "" : v)}" placeholder="${esc(opts.ph || "")}"${opts.rr ? ' data-rr="1"' : ""}>`;
  return `<div class="${cls}" ${opts.style ? `style="${opts.style}"` : ""}>${lab}${inp}${auto ? `<div class="cf-w">${auto}</div>` : ""}${opts.help ? `<div class="cap" style="margin-top:3px">${opts.help}</div>` : ""}</div>`;
}
/* edição: grava no estado, marca correção dos campos do cronograma e salva */
function aoEditar(el) {
  const p = el.dataset.p; if (!p) return false;
  let v = el.type === "checkbox" ? el.checked : el.value;
  if (el.dataset.num) v = num(v);
  setPath(S, p, v);
  const m = p.match(/^emps\.(\d+)\.(.+)$/);
  if (m) {
    const k = chaveDoCaminho(m[2]); tocou(S.emps[+m[1]], k);
    if (k) document.querySelectorAll(`[data-sk="${m[1]}|${k}"]`).forEach(x => (x.innerHTML = seloDentro(+m[1], k)));
  }
  return true;
}
let ligado = false;
function ligarEventos() {
  if (ligado) return; ligado = true;
  const dentro = el => el.closest?.(".cmt, .cmt-w, #cmtModal");
  document.addEventListener("input", ev => {
    const el = ev.target; if (!dentro(el) || !aoEditar(el)) return;
    const box = el.parentElement; if (box?.classList) box.classList.toggle("cmt-vazio", !!box.querySelector("label.req") && !has(getPath(S, el.dataset.p)));
    salvar(); atualizarNav();
  });
  document.addEventListener("change", ev => {
    const el = ev.target; if (!dentro(el) || !el.dataset.p) return;
    if (el.dataset.rr || el.tagName === "SELECT" || el.type === "checkbox" || el.type === "date" || el.type === "month") rr();
  });
  document.addEventListener("click", ev => {
    const b = ev.target.closest?.("[data-a]"); if (!b || !dentro(b)) return;
    ev.preventDefault(); acao(b.dataset.a, b.dataset, b);
  });
}

function acao(a, d) {
  const e = d.i != null ? S?.emps[+d.i] : null;
  switch (a) {
    case "ir": return ir(d.sec, d.emp, d.tab);
    case "conf": confirmar(e, d.k); salvar(); return rr();
    case "usarAuto": usarSistema(e, d.k); salvar(); return rr();
    case "confTodos": for (const k of pendentesConf(e, d.g)) if (!alterado(e, k)) confirmar(e, k); salvar(); return rr();
    case "push": { const arr = getPath(S, d.p) || []; if (!getPath(S, d.p)) setPath(S, d.p, arr); arr.push(JSON.parse(d.v)); posLista(d.p); salvar(); return rr(); }
    case "del": { getPath(S, d.p).splice(+d.idx, 1); posLista(d.p); salvar(); return rr(); }
    case "fase": { const f = e.fases, k = f.indexOf(d.f); if (k >= 0) f.splice(k, 1); else f.push(d.f); salvar(); return rr(); }
    case "addEmp": { const n = $("#novoEmp").value.trim(); if (!n) return; S.emps.push(novoEmp(n)); salvar(); return rr(); }
    case "rmEmp": return modal(`<h3>Remover ${esc(e.nome)}?</h3><p class="muted">Todos os dados dele somem deste levantamento. Para só tirá-lo da apresentação, desmarque "no comitê".</p><div class="row"><span class="sp"></span><button class="btn" data-a="fechar">Cancelar</button><button class="btn primary" data-a="rmEmpOk" data-i="${d.i}">Remover</button></div>`);
    case "rmEmpOk": S.emps.splice(+d.i, 1); fecharModal(); salvar(); return ir("inicio");
    case "addCurva": { const c = e.obra.curva, ult = c.length ? c[c.length - 1].mes : e.obra.inicio; c.push({ mes: ult ? (c.length ? addMes(ult, 1) : ult) : "", base: null, prev: null, real: null }); salvar(); return rr(); }
    case "exportar": return baixar(`comite_${S.empresa.replace(/\s+/g, "").toLowerCase()}_${S.mesComite.replace("-", "")}.json`, JSON.stringify(S, null, 1), "application/json");
    case "baixarRel": return baixar(`relatorio_comite_${S.empresa.replace(/\s+/g, "").toLowerCase()}_${S.mesComite.replace("-", "")}.html`, relatorioDocumento(), "text/html");
    case "copiarRel": { const t = $("#rep")?.innerText || ""; navigator.clipboard.writeText(t).then(() => toast("Relatório copiado como texto."), () => toast("Não foi possível copiar.")); return; }
    case "apagar": return modal(`<h3>Apagar o levantamento de ${mesExtenso(C.mes)} (${esc(S.empresa)})?</h3><p class="muted">Tudo o que foi preenchido neste mês será apagado. Baixe uma cópia antes, se quiser guardar.</p><div class="row"><span class="sp"></span><button class="btn" data-a="fechar">Cancelar</button><button class="btn perigo" data-a="apagarOk">Apagar</button></div>`);
    case "apagarOk": return apagar();
    case "fechar": return fecharModal();
    case "comecarAnterior": return comecar("anterior");
    case "comecarRetrato": return comecar("retrato");
    case "comecarArquivo": return pedirArquivo(d => comecar("arquivo", d));
    case "baseRetrato": return trocarBase("retrato");
    case "baseArquivo": return pedirArquivo(d => trocarBase("arquivo", d));
    case "abrirArquivo": return pedirArquivo(confirmarAbrir);
    case "abrirOk": return abrirPreenchimento();
  }
}
/* lista de viabilidades editada à mão: passa a valer como corrigida */
function posLista(p) { const m = p.match(/^emps\.(\d+)\.viabs$/); if (m) tocou(S.emps[+m[1]], "viabs"); }

/* ---------------- começar o mês ---------------- */
async function retrato(dia) {
  const r = await api(`/comite-retrato?dia=${dia}`);
  if (!r.dia) throw new Error("nenhum retrato diário dos cronogramas encontrado");
  return { mesComite: r.dia.slice(0, 7), rotulo: `Cronogramas de ${fmtData(r.dia)} (retrato diário)`, marcos: r.marcos, obra: {} };
}
async function comecar(modo, arq) {
  try {
    let s;
    if (modo === "anterior") s = virarMes(migrar(C.anteriorSalvo.estado), C.mes);
    else if (modo === "arquivo") s = virarMes(migrar(arq), C.mes);
    else {
      s = novoEstado(C.co, C.mes);
      const dia = $("#wDia")?.value; if (dia) s.anterior = await retrato(dia);
    }
    s.empresa = EMPRESA[C.co]; s.mesComite = C.mes; s.app = "cgp-levantamento"; s.versao = 2;
    if (!s.responsavel) s.responsavel = APP.eu?.perfil?.nome || "";
    S = C.S = s; aplicarAuto(S, C.auto.emps);
    C.versao = 0; fecharModal(); C.view = { sec: "inicio", emp: null, tab: "ficha" };
    await gravar(); render();
    toast("Levantamento iniciado. Os dados dos cronogramas já estão preenchidos: confira cada um.");
  } catch (e) { toast("Não foi possível começar: " + e.message); }
}
/* abre um preenchimento já feito (o .json baixado por quem preencheu) como o levantamento deste mês, sem zerar nada */
let arqPendente = null;
function confirmarAbrir(d) {
  arqPendente = d;
  const outroMes = d.mesComite && d.mesComite !== C.mes;
  const emps = (d.emps || []).filter(e => e.ativo !== false).length;
  modal(`<h3>Abrir este preenchimento no comitê de ${mesExtenso(C.mes)}?</h3>
    <p class="muted">Arquivo da ${esc(d.empresa || EMPRESA[C.co])}${d.mesComite ? `, comitê de ${mesExtenso(d.mesComite)}` : ""}${d.responsavel ? `, preenchido por ${esc(d.responsavel)}` : ""}${d.atualizadoEm ? ` (atualizado em ${esc(fmtQuando(d.atualizadoEm))})` : ""}. ${emps} empreendimento${emps === 1 ? "" : "s"} no comitê.</p>
    <p class="muted">Tudo o que está no arquivo entra como está, com as conferências já feitas. Depois você pode revisar e alterar normalmente.</p>
    ${outroMes ? `<div class="note warn">O arquivo é do comitê de <b>${mesExtenso(d.mesComite)}</b>, mas a página está em <b>${mesExtenso(C.mes)}</b>. Se não for isso, cancele e troque o mês no alto da página.</div>` : ""}
    ${S ? `<div class="note warn">Este mês já tem um levantamento salvo. Ele será substituído pelo arquivo. Baixe uma cópia antes, se quiser guardar.</div>` : ""}
    <div class="row" style="margin-top:12px"><span class="sp"></span><button class="btn" data-a="fechar">Cancelar</button><button class="btn primary" data-a="abrirOk">Abrir preenchimento</button></div>`);
}
const fmtQuando = v => { const t = new Date(v); return isNaN(t) ? String(v) : t.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }); };
async function abrirPreenchimento() {
  const d = arqPendente; if (!d) return fecharModal();
  try {
    const s = migrar(clone(d));
    s.empresa = EMPRESA[C.co]; s.mesComite = C.mes; s.app = "cgp-levantamento"; s.versao = 2;
    S = C.S = s; aplicarAuto(S, C.auto.emps);
    arqPendente = null; fecharModal(); C.erro = null; C.view = { sec: "inicio", emp: null, tab: "ficha" };
    await gravar(); render();
    toast("Preenchimento aberto e salvo neste mês. Revise o que precisar.");
  } catch (e) { toast("Não foi possível abrir o arquivo: " + e.message); }
}
async function trocarBase(modo, arq) {
  try {
    if (modo === "retrato") { const dia = $("#baseDia").value; if (!dia) return toast("Escolha a data do retrato."); S.anterior = await retrato(dia); }
    else { const d = migrar(arq); S.anterior = snapshot(d, d.mesComite); aplicarAuto(S, C.auto.emps); }
    salvar(); rr(); toast("Base de comparação trocada.");
  } catch (e) { toast(e.message); }
}
function pedirArquivo(fn) {
  const f = document.createElement("input"); f.type = "file"; f.accept = ".json,application/json";
  f.onchange = () => {
    const a = f.files[0]; if (!a) return;
    const r = new FileReader();
    r.onload = () => {
      let d; try { d = JSON.parse(r.result); } catch { return toast("Arquivo inválido."); }
      if (!d || d.app !== "cgp-levantamento") return toast("Este arquivo não é do levantamento do comitê.");
      if (d.empresa && d.empresa !== EMPRESA[C.co]) return toast(`Este arquivo é da ${d.empresa}. Troque a empresa no alto da página.`);
      fn(d);
    };
    r.readAsText(a);
  };
  f.click();
}
async function apagar() {
  try { await api(`/comite/${C.co}/${C.mes}`, { method: "DELETE" }); fecharModal(); S = C.S = null; C.versao = 0; await carregar(C.co, C.mes); render(); toast("Levantamento apagado."); }
  catch (e) { toast(e.message); }
}

/* ---------------- boas-vindas (mês ainda sem levantamento) ---------------- */
function telaBoasVindas() {
  const ant = C.anteriorSalvo, base = addMes(C.mes, -1) + "-10";
  return `<div class="cmt-bv">
    <h2>Comitê de ${mesExtenso(C.mes)} · ${EMPRESA[C.co]}</h2>
    <p class="muted">Este mês ainda não foi iniciado. Os dados dos cronogramas (ficha, 13 marcos, início e término de obra e viabilidades) entram sozinhos; você confere cada um e preenche o resto. Tudo fica salvo no aplicativo, sem arquivo para enviar.</p>
    <div class="cmt-choice">
      <button data-a="abrirArquivo"><b>Abrir um preenchimento já feito (.json)</b><span class="muted">Use quando alguém da equipe preencheu este mês e te enviou o arquivo baixado em "Baixar cópia". Entra tudo como está, para você revisar e validar.</span></button>
      ${ant ? `<button data-a="comecarAnterior"><b>Começar a partir do comitê de ${mesExtenso(ant.mes)}</b><span class="muted">Recomendado. Copia o que não vem dos cronogramas (crédito, obra, metas, equipe) e usa as datas daquele comitê como base de comparação.</span></button>` : ""}
      <button data-a="comecarArquivo"><b>Começar a partir do arquivo do último comitê</b><span class="muted">${ant ? "Use se o arquivo for mais recente." : "Recomendado neste primeiro mês."} Escolha o .json exportado no app antigo; as datas dele viram a base de comparação.</span></button>
    </div>
    <div class="card"><h3>Sem arquivo</h3><p class="hint">Começa só com os dados dos cronogramas. As datas marco são comparadas com o retrato diário dos cronogramas da data abaixo (o mais próximo até ela).</p>
      <div class="row"><label class="f" style="margin:0">Comparar com os cronogramas de</label><input type="date" id="wDia" value="${base}" style="max-width:170px"><span class="sp"></span><button class="btn primary" data-a="comecarRetrato">Começar sem arquivo</button></div></div>
  </div>`;
}

/* ---------------- 1. configuração ---------------- */
function telaConfig() {
  const anos = anosRegua();
  const lista = S.emps.map((e, i) => `<tr><td><b>${esc(e.nome)}</b>${e.lista ? ` <span class="cap">${esc(e.sigla)} · ${esc(e.situacao || "")}</span>` : ` <span class="cap">sem cronograma</span>`}</td><td style="width:120px"><label class="row cap"><input type="checkbox" data-p="emps.${i}.ativo" ${e.ativo ? "checked" : ""}> no comitê</label></td><td style="width:40px">${e.lista ? "" : `<button class="del" data-a="rmEmp" data-i="${i}" data-tip="Remover">×</button>`}</td></tr>`).join("");
  return `<div class="top"><div><h2>1. Configuração do mês</h2><div class="meta">${esc(S.empresa)} · comitê de ${mesExtenso(S.mesComite)} · dados de ${mesExtenso(addMes(S.mesComite, -1))}</div></div></div>
  <div class="note">Os campos marcados com <span class="cf-src">cronograma</span> vêm prontos dos cronogramas do ClickUp (rotina diária${C.auto?.lido ? " de " + new Date(C.auto.lido).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : ""}). Confira cada um e clique em <b>conferir ✓</b>; se estiver errado, corrija no próprio campo. Os campos com <b style="color:var(--accent)">*</b> são obrigatórios.</div>
  <div class="note">Os dados de desempenho (destaques, crédito, comercial) são do <b>mês anterior ao comitê</b>. Os marcos mostrados no relatório são os da janela <b>${janela().rotulo}</b>.</div>
  <div class="card"><h3>Base de comparação das datas marco</h3>
    ${S.anterior ? `<div class="note okb" style="margin-bottom:10px">Comparando com: <b>${esc(S.anterior.rotulo)}</b>. Alterações de ${S.config.limiteDias} dias ou mais pedem impacto e motivo.</div>` : `<div class="note warn" style="margin-bottom:10px">Sem base de comparação: as alterações de marcos não serão calculadas.</div>`}
    <div class="row"><span class="cap">Trocar por:</span><input type="date" id="baseDia" value="${addMes(S.mesComite, -1)}-10" style="max-width:160px"><button class="btn" data-a="baseRetrato">Retrato dos cronogramas nesta data</button><button class="btn" data-a="baseArquivo">Arquivo .json do comitê anterior</button></div></div>
  <div class="card"><h3>Identificação</h3><div class="grid g3">
    ${fld("responsavel", "Responsável pelo preenchimento", { req: true })}
    ${fld("prazo", "Prazo para concluir", { type: "date" })}
    ${fld("config.limiteDias", "Alteração de marco significativa a partir de (dias)", { type: "number", rr: true })}
  </div></div>
  <div class="card"><h3>Metas (pedir ao Eduardo, se não souber)</h3><p class="hint">Usadas na régua de lançamentos e na análise de viabilidades.</p>
    <table><tr><th>Ano de lançamento</th>${anos.map(a => `<th>${a}</th>`).join("")}</tr>
    <tr><td>Meta de VGV lançado (R$ milhões)</td>${anos.map(a => `<td>${fld("config.metasVGV." + a, "", { type: "number" })}</td>`).join("")}</tr>
    <tr><td>Margem líquida meta (%)</td>${anos.map(a => `<td>${fld("config.metasMargem." + a, "", { type: "number" })}</td>`).join("")}</tr></table></div>
  <div class="card"><h3>Canais de venda</h3>
    <input value="${esc(S.config.canais.join(", "))}" data-canais="1" placeholder="Ex.: Plataforma, House, Imobiliárias"><div class="cap" style="margin-top:4px">Separados por vírgula.</div></div>
  <div class="card"><h3>Empreendimentos</h3><p class="hint">Vêm dos cronogramas da ${esc(S.empresa)}. Desmarque "no comitê" para tirar um empreendimento da apresentação sem apagar o histórico.</p>
    <table>${lista}</table>
    <div class="row" style="margin-top:10px"><input id="novoEmp" placeholder="Empreendimento sem cronograma no ClickUp" style="max-width:320px"><button class="btn" data-a="addEmp">+ Adicionar</button></div></div>
  <div class="row"><span class="sp"></span><button class="btn primary" data-a="ir" data-sec="geral">Próximo: dados gerais →</button></div>`;
}

/* ---------------- 2. dados gerais ---------------- */
const pushBtn = (p, v, txt) => `<button class="lnk" data-a="push" data-p="${p}" data-v="${esc(JSON.stringify(v))}">${txt}</button>`;
const delBtn = (p, i) => `<button class="del" data-a="del" data-p="${p}" data-idx="${i}" aria-label="Remover">×</button>`;
function listaTexto(path, ph, comEmp) {
  const arr = getPath(S, path) || [], opts = ativos().map(e => e.nome);
  const linhas = arr.map((it, i) => `<tr>
    ${comEmp ? `<td style="width:200px"><select data-p="${path}.${i}.emp"><option value="">— geral —</option>${opts.map(o => `<option ${it.emp === o ? "selected" : ""}>${esc(o)}</option>`).join("")}</select></td>` : ""}
    <td><input data-p="${path}.${i}.texto" value="${esc(it.texto)}" placeholder="${esc(ph)}"></td><td style="width:36px">${delBtn(path, i)}</td></tr>`).join("");
  return `<table>${linhas}</table>${pushBtn(path, { emp: "", texto: "" }, "+ adicionar item")}`;
}
function telaGeral() {
  const lanc = ativos().filter(lancado), canais = S.config.canais;
  const linhaCom = (bloco, nome) => { const p = `comercial.${bloco}.${nome.replace(/\./g, "·")}`; return `<tr><td>${esc(nome)}</td><td style="width:140px">${fld(p + ".cli", "", { type: "number" })}</td><td style="width:220px">${fld(p + ".vgv", "", { type: "number" })}</td></tr>`; };
  const sv = somaCom("vendas"), sc = somaCom("canais"), sd = somaCom("distratos");
  const fecha = Math.abs(sv.vgv - sc.vgv) < 0.01 && sv.cli === sc.cli;
  return `<div class="top"><div><h2>2. Dados gerais do mês</h2><div class="meta">Referentes a ${mesExtenso(addMes(S.mesComite, -1))}</div></div></div>
  <div class="card"><h3>Overview — destaques do período</h3><p class="hint">Avanços relevantes do mês, um por linha. Ex.: "Aprovação PGRCC Zago", "Pré-lançamento Horizon".</p>
    ${listaTexto("destaques", "Descreva o avanço", true)}</div>
  <div class="card"><h3>Overview — equipe</h3><p class="hint">Números do time de Incorporação no fim do mês.</p><div class="grid g4">
    ${fld("equipe.pessoas", "Pessoas no departamento", { type: "number" })}
    ${S.empresa === "Gadens" ? fld("equipe.analistasInc", "Analistas de incorporação", { type: "number" }) : fld("equipe.analistasLeg", "Analistas de legalização", { type: "number" }) + fld("equipe.analistasProd", "Analistas de produto (inclui arquitetura)", { type: "number" })}
    ${fld("legalizacaoTotal", "Processos de legalização em andamento", { type: "number", help: "Total somando todos os empreendimentos (alvará, PGRCC, SINAFLOR, retificação, RI etc.)" })}
    ${fld("equipe.composicao", "Composição (texto)", { ph: "Ex.: Gerente, Coordenadora, 2 supervisoras, 7 analistas e 2 estagiárias", style: "grid-column:1/-1" })}
  </div></div>
  <div class="card"><h3>Crédito imobiliário</h3><p class="hint">Com o time de Crédito. A etapa de cada empreendimento fica na ficha dele (aba Crédito); aqui ficam os destaques e o acompanhamento do mês.</p>
    <h4>Destaques do período</h4>${listaTexto("credito.destaques", "Ex.: Silva Jardim: fechamento de demanda mínima (7 contratos: R$ 1.673.260,47)", true)}
    <h4>Pontos de atenção / riscos</h4>${listaTexto("credito.atencao", "Ex.: PJ do Now: previsão de emissão da minuta em novembro", true)}
    <h4>PLS do mês</h4>
    <table><tr><th>Mês de referência</th><th>Nº de obras</th><th>Valor (R$)</th><th></th></tr>
    ${S.credito.pls.map((r, i) => `<tr><td>${fld(`credito.pls.${i}.mes`, "", { type: "month" })}</td><td>${fld(`credito.pls.${i}.obras`, "", { type: "number" })}</td><td>${fld(`credito.pls.${i}.valor`, "", { type: "number" })}</td><td style="width:36px">${delBtn("credito.pls", i)}</td></tr>`).join("")}</table>
    ${pushBtn("credito.pls", { mes: "", obras: null, valor: null }, "+ adicionar PLS")}
    <div style="margin-top:10px">${fld("credito.acompanhamento", "Outros itens do acompanhamento mensal", { type: "textarea", ph: "Ex.: planilha de recebíveis (Ares Juvevê); ateste" })}</div></div>
  <div class="card"><h3>Fechamento comercial</h3><p class="hint">Vendas e distratos do mês, do Power BI/planilha do Comercial. Informe <b>0</b> quando não houve venda. VGV em reais (ex.: 4689856.56).</p>
    ${lanc.length ? "" : `<div class="note warn">Nenhum empreendimento está como lançado. Confira a situação na ficha de cada um.</div>`}
    <h4>Vendas por empreendimento</h4><table><tr><th>Empreendimento</th><th>Nº de clientes</th><th>VGV (R$)</th></tr>${lanc.map(e => linhaCom("vendas", e.nome)).join("")}
      <tr><td><b>Total</b></td><td class="num"><b>${sv.cli}</b></td><td class="num"><b>${fmtBRL(sv.vgv)}</b></td></tr></table>
    <h4>Vendas por canal de venda</h4>${canais.length ? `<table><tr><th>Canal</th><th>Nº de clientes</th><th>VGV (R$)</th></tr>${canais.map(c => linhaCom("canais", c)).join("")}
      <tr><td><b>Total</b></td><td class="num"><b>${sc.cli}</b></td><td class="num"><b>${fmtBRL(sc.vgv)}</b></td></tr></table>` : `<div class="note warn">Cadastre os canais de venda na Configuração do mês.</div>`}
    ${sv.cli || sc.cli ? `<div class="note ${fecha ? "okb" : "err"}">${fecha ? "A soma dos canais bate com a soma dos empreendimentos." : `A soma dos canais (${sc.cli} clientes, ${fmtBRL(sc.vgv)}) <b>não bate</b> com a dos empreendimentos (${sv.cli} clientes, ${fmtBRL(sv.vgv)}). Confira com o Comercial.`}</div>` : ""}
    <h4>Distratos por empreendimento</h4><table><tr><th>Empreendimento</th><th>Nº de clientes</th><th>VGV (R$)</th></tr>${lanc.map(e => linhaCom("distratos", e.nome)).join("")}
      <tr><td><b>Total</b></td><td class="num"><b>${sd.cli}</b></td><td class="num"><b>${fmtBRL(sd.vgv)}</b></td></tr></table>
    <div style="margin-top:10px">${fld("comercial.obs", "Observações do comercial", { type: "textarea" })}</div></div>
  <div class="row"><button class="btn" data-a="ir" data-sec="inicio">← Configuração</button><span class="sp"></span>${ativos().length ? `<button class="btn primary" data-a="ir" data-sec="emp" data-emp="${S.emps.indexOf(ativos()[0])}">Próximo: empreendimentos →</button>` : ""}</div>`;
}

/* ---------------- 3. empreendimento ---------------- */
const btnConfTodos = (i, g) => { const e = S.emps[i], p = pendentesConf(e, g).filter(k => !alterado(e, k)).length; return p ? `<button class="btn mini" data-a="confTodos" data-i="${i}" data-g="${g}" data-tip="Confirma de uma vez os ${p} valores do cronograma desta seção que ainda não foram conferidos">✓ Conferi os ${p} desta seção</button>` : ""; };
function telaEmp(i) {
  const e = S.emps[i]; if (!e) return "";
  const p = progresso(e);
  const secOk = sec => { const it = p.itens.filter(x => x.sec === sec); if (!it.length) return `<span class="pill">—</span>`; const ok = it.filter(x => x.ok).length, fo = it.filter(x => x.ob && !x.ok).length; return fo ? `<span class="pill bad">${fo}</span>` : ok === it.length ? `<span class="pill ok">✓</span>` : `<span class="pill mid">${ok}/${it.length}</span>`; };
  const tabs = [["ficha", "Ficha"], ["marcos", "Marcos"], ["obra", "Obra"], ["credito", "Crédito"], ["viabs", "Viabilidades"]];
  const T = C.view.tab, corpo = { ficha: abaFicha, marcos: abaMarcos, obra: abaObra, credito: abaCredito, viabs: abaViabs }[T]?.(e, i) || "";
  const at = ativos(), pos = at.indexOf(e), ti = tabs.findIndex(t => t[0] === T);
  const prox = ti < tabs.length - 1 ? `<button class="btn primary" data-a="ir" data-sec="emp" data-emp="${i}" data-tab="${tabs[ti + 1][0]}">Próximo: ${tabs[ti + 1][1]} →</button>`
    : pos < at.length - 1 ? `<button class="btn primary" data-a="ir" data-sec="emp" data-emp="${S.emps.indexOf(at[pos + 1])}" data-tab="ficha">Próximo empreendimento: ${esc(at[pos + 1].nome)} →</button>`
      : `<button class="btn primary" data-a="ir" data-sec="enviar">Revisar e concluir →</button>`;
  const falta = p.itens.filter(x => !x.ok).sort((a, b) => b.ob - a.ob);
  const rotAba = { ficha: "Ficha", marcos: "Marcos", obra: "Obra", credito: "Crédito", viabs: "Viabilidades" };
  return `<div class="top"><div><h2>${esc(e.nome)}${e.codinome ? ` <span class="muted" style="font-weight:400">(${esc(e.codinome)})</span>` : ""}</h2><div class="meta">${esc(e.situacao || "situação não informada")} · ${p.ok} de ${p.tot} itens prontos${e.lista ? ` · <a href="#/l/${esc(e.lista)}">abrir o cronograma</a>` : ""}</div></div><div style="width:200px"><div class="cmt-bar"><i style="width:${p.pct}%"></i></div></div></div>
  <div class="tabs">${tabs.map(t => `<a class="${T === t[0] ? "on" : ""}" data-a="ir" data-sec="emp" data-emp="${i}" data-tab="${t[0]}">${t[1]} ${secOk(rotAba[t[0]])}</a>`).join("")}</div>
  ${corpo}
  ${falta.length ? `<div class="card"><h3>Ainda pendente neste empreendimento</h3><p class="hint" style="margin-bottom:6px">Os itens <b>obrigatórios</b> incluem a conferência dos dados que vieram do cronograma. Os demais são opcionais.</p><ul class="cmt-pend">${falta.map(itemPend).join("")}</ul></div>` : ""}
  <div class="row"><span class="sp"></span>${prox}</div>`;
}
function abaFicha(e, i) {
  const P = `emps.${i}`, A = k => ({ auto: [i, k] });
  const chips = FASES_ATUACAO.map(f => `<span class="chip ${e.fases.includes(f) ? "on" : ""}" data-a="fase" data-i="${i}" data-f="${esc(f)}">${f}</span>`).join("");
  return `<div class="card"><div class="row"><h3>Identificação</h3><span class="sp"></span>${btnConfTodos(i, "ficha")}</div><p class="hint">Nome, cidade e situação vêm do cadastro e da fase do cronograma; UH e VGV, da viabilidade vigente (lista Controle de Viabilidades).</p><div class="grid g3">
    ${fld(P + ".nome", "Nome comercial", { req: true, ...A("nome") })}
    ${fld(P + ".codinome", "Codinome / nome do terreno", { ph: "Ex.: Porto Rico", ...A("codinome") })}
    ${fld(P + ".sigla", "Sigla (3 letras)", { req: true, ph: "Ex.: EDG", ...A("sigla") })}
    ${fld(P + ".bairro", "Bairro", A("bairro"))}
    ${fld(P + ".cidade", "Cidade", { req: true, type: "select", options: CIDADES, ...A("cidade") })}
    ${fld(P + ".situacao", "Situação atual", { req: true, type: "select", options: SITUACOES, ...A("situacao") })}
    ${fld(P + ".uh", "Nº de unidades (UH)", { req: true, type: "number", ...A("uh") })}
    ${fld(P + ".vgv", "VGV (R$ milhões)", { req: true, type: "number", ph: "Ex.: 165.45", ...A("vgv") })}
  </div></div>
  <div class="card"><h3>Fases de atuação da Incorporação no mês</h3><p class="hint">Marque todas as fases em que o time atuou neste empreendimento no mês.</p><div class="chips">${chips}</div></div>
  <div class="card"><h3>Observações para o Eduardo</h3>${fld(P + ".obs", "", { type: "textarea", ph: "Qualquer coisa que ele precise saber sobre este empreendimento neste mês" })}</div>`;
}
function abaMarcos(e, i) {
  const P = `emps.${i}`, ant = antDe(e), lim = +S.config.limiteDias || 30;
  const alts = alteracoesDe(e), altK = new Set(alts.map(a => a.k));
  const linhas = MARCOS.map(([k, nome]) => {
    const m = e.marcos[k], a = ant && ant[k];
    let dif = "";
    if (a && m.data && a !== m.data) { const d = dias(a, m.data); dif = `<span style="color:${d > 0 ? "var(--red-ink)" : "var(--green-ink)"};font-weight:600">${d > 0 ? "+" : ""}${d} d</span>`; }
    else if (a && !m.data) dif = `<span class="muted">removida</span>`;
    const extra = altK.has(k) ? `<tr class="flag"><td></td><td colspan="${ant ? 6 : 4}"><div class="grid" style="grid-template-columns:1fr 2fr;gap:10px;padding:4px 0 8px">
        ${fld(`${P}.alteracoes.${k}.impacto`, "Impacto no lançamento", { ph: "Ex.: RI previsto para final de dezembro (ou —)" })}
        ${fld(`${P}.alteracoes.${k}.motivo`, "Motivo da alteração (2 a 4 linhas, linguagem de comitê)", { type: "textarea" })}</div></td></tr>` : "";
    return `<tr class="${altK.has(k) ? "flag" : ""}"><td style="width:58px"><b>${SIG(k)}</b></td><td>${nome}</td><td style="width:160px"><input type="date" data-p="${P}.marcos.${k}.data" value="${esc(m.data)}"></td>
      <td style="width:100px"><label class="row cap"><input type="checkbox" data-p="${P}.marcos.${k}.real" ${m.real ? "checked" : ""}> realizado</label></td>
      ${ant ? `<td style="width:90px" class="muted">${fmtData(a)}</td><td style="width:80px">${dif}</td>` : ""}<td class="cf-td">${selo(i, "marcos." + k)}</td></tr>${extra}`;
  }).join("");
  return `<div class="card"><div class="row"><h3>Datas dos 13 marcos</h3><span class="sp"></span>${btnConfTodos(i, "marcos")}</div><p class="hint">Vêm das tarefas com "🗓️ Código tarefa" do cronograma (término; "realizado" quando a tarefa está concluída). Confira cada linha. Marco que não se aplica fica em branco.</p>
    ${ant ? `<div class="note">Comparando com: <b>${esc(S.anterior.rotulo)}</b>. Mudanças de ${lim} dias ou mais ficam destacadas, com espaço para impacto e motivo.</div>` : ""}
    <table><tr><th>Sigla</th><th>Marco</th><th>Data</th><th></th>${ant ? "<th>Anterior</th><th>Diferença</th>" : ""}<th>Conferência</th></tr>${linhas}</table></div>
  <div class="card"><h3>Registros de atraso</h3><p class="hint" style="margin:0">O gráfico de motivos de atraso sai sozinho dos registros feitos no <b>Registro de Desvios</b> do aplicativo; não precisa exportar planilha.</p></div>`;
}
function abaObra(e, i) {
  const P = `emps.${i}.obra`, o = e.obra;
  if (!emObra(e)) return `<div class="card"><h3>Obra</h3><p class="hint" style="margin:0">Só se aplica a empreendimentos com situação <b>Em obra</b> ou <b>Entregue</b>. Situação atual: ${esc(e.situacao || "não informada")}.</p></div>`;
  const antO = antObraDe(e);
  const desvio = (t, ref) => (has(t) && has(ref) ? fmtBRL(t - ref) : "—");
  const curva = (o.curva || []).map((r, k) => `<tr><td>${fld(`${P}.curva.${k}.mes`, "", { type: "month" })}</td><td>${fld(`${P}.curva.${k}.base`, "", { type: "number" })}</td><td>${fld(`${P}.curva.${k}.prev`, "", { type: "number" })}</td><td>${fld(`${P}.curva.${k}.real`, "", { type: "number" })}</td><td style="width:36px">${delBtn(`${P}.curva`, k)}</td></tr>`).join("");
  return `<div class="card"><div class="row"><h3>Prazo</h3><span class="sp"></span>${btnConfTodos(i, "obra")}</div><p class="hint">Início e término vêm do cronograma (Início de Obra e Término de Obra). O resto, do Power BI da Engenharia.</p><div class="grid g4">
    ${fld(P + ".inicio", "Início de obra", { type: "month", auto: [i, "obra.inicio"] })}
    ${fld(P + ".termino", "Término previsto / realizado", { type: "date", auto: [i, "obra.termino"] })}
    ${fld(P + ".entregue", "Data de entrega das chaves (se entregue)", { type: "date" })}
    ${fld(P + ".dataBI", "Data de atualização mostrada no BI", { type: "date" })}
    ${fld(P + ".prazoTotal", "Prazo total de obra hoje (meses)", { type: "number" })}
    ${fld(P + ".prazoLanc", "Prazo previsto no lançamento (meses)", { type: "number" })}
    ${fld(P + ".mesesExec", "Meses executados", { type: "number" })}
    <div><label class="f">Estouro de prazo</label><div style="padding:7px 0">${has(o.prazoTotal) && has(o.prazoLanc) ? `${o.prazoTotal - o.prazoLanc} meses` : "—"}</div></div>
  </div></div>
  <div class="card"><h3>Avanço físico acumulado (%)</h3><div class="grid g3">
    ${fld(P + ".avBase", "Base", { type: "number" })}${fld(P + ".avPrev", "Previsto", { type: "number" })}${fld(P + ".avReal", "Realizado", { type: "number" })}</div>
    <h4>Curva mensal (opcional, para o gráfico)</h4><p class="hint">Uma linha por mês desde o início da obra, com o acumulado de cada curva.</p>
    <table><tr><th>Mês</th><th>Base %</th><th>Previsto %</th><th>Realizado %</th><th></th></tr>${curva}</table>
    <button class="lnk" data-a="addCurva" data-i="${i}">+ adicionar mês</button></div>
  <div class="card"><h3>Custos (R$)</h3><div class="grid g4">
    ${fld(P + ".orcViab", "Orçado na viabilidade", { type: "number" })}
    ${fld(P + ".orcBase", "Orçamento base da obra", { type: "number" })}
    ${fld(P + ".tend", "Tendência", { type: "number" })}
    ${fld(P + ".tendObra", "Tendência obra", { type: "number" })}</div>
    <table style="margin-top:12px"><tr><th></th><th class="num">Estouro vs. viabilidade</th><th class="num">Aumento no mês</th></tr>
    <tr><td>Tendência</td><td class="num">${desvio(o.tend, o.orcViab)}</td><td class="num">${desvio(o.tend, antO.tend)}</td></tr>
    <tr><td>Tendência obra</td><td class="num">${desvio(o.tendObra, o.orcViab)}</td><td class="num">${desvio(o.tendObra, antO.tendObra)}</td></tr></table>
    <p class="cap" style="margin-bottom:0">Calculado automaticamente. O aumento no mês compara com ${S.anterior ? esc(S.anterior.rotulo) : "o mês anterior"}.</p></div>`;
}
function abaCredito(e, i) {
  const P = `emps.${i}.credito`;
  return `<div class="card"><h3>Crédito imobiliário</h3><p class="hint">Levantar com o time de Crédito em que etapa o empreendimento está.</p><div class="grid g2">
    ${fld(P + ".etapa", "Etapa atual", { type: "select", options: CRED_ETAPAS })}
    ${fld(P + ".status", "Status", { type: "select", options: CRED_STATUS })}
    ${fld(P + ".obs", "Detalhe (ex.: novo laudo, previsão da minuta PJ, demanda mínima)", { type: "textarea", style: "grid-column:1/-1" })}</div></div>`;
}
function abaViabs(e, i) {
  const P = `emps.${i}.viabs`;
  const linhas = e.viabs.map((v, k) => `<tr>
    <td style="width:90px"><select data-p="${P}.${k}.fase">${["", ...VFASES].map(f => `<option ${v.fase === f ? "selected" : ""}>${f}</option>`).join("")}</select></td>
    <td style="width:150px"><input type="month" data-p="${P}.${k}.data" value="${esc(v.data)}"></td>
    <td><input type="number" step="any" data-num="1" data-p="${P}.${k}.uh" value="${esc(v.uh)}"></td>
    <td><input type="number" step="any" data-num="1" data-p="${P}.${k}.custo" value="${esc(v.custo)}"></td>
    <td><input type="number" step="any" data-num="1" data-p="${P}.${k}.preco" value="${esc(v.preco)}"></td>
    <td><input type="number" step="any" data-num="1" data-p="${P}.${k}.margem" value="${esc(v.margem)}"></td>
    <td style="width:120px"><label class="row cap"><input type="checkbox" data-p="${P}.${k}.pendente" ${v.pendente ? "checked" : ""}> pend. aprovação</label></td>
    <td style="width:36px">${delBtn(P, k)}</td></tr>`).join("");
  const dup = e.viabs.some((a, x) => e.viabs.some((b, y) => y > x && has(a.margem) && a.margem === b.margem && a.uh === b.uh && a.fase !== b.fase));
  return `<div class="card"><div class="row"><h3>Viabilidades (todas as versões)</h3>${etqAuto}<span class="sp"></span>${selo(i, "viabs")}</div><p class="hint">Vêm da lista "Controle de Viabilidades" do ClickUp (simulações ficam de fora). Custo e preço em reais; margem em %. Confira a tabela inteira e clique em conferir.</p>
    ${dup ? `<div class="note warn">Duas versões têm margem e unidades idênticas. Confira se uma não foi preenchida copiando a outra.</div>` : ""}
    <table><tr><th>Fase</th><th>Data de elaboração</th><th>Unidades</th><th>Custo m² construído</th><th>Preço médio de venda (por unidade)</th><th>Margem líquida %</th><th></th><th></th></tr>${linhas}</table>
    ${pushBtn(P, { fase: "", data: "", uh: e.uh, custo: null, preco: null, margem: null }, "+ adicionar viabilidade")}</div>`;
}

/* ---------------- 4. revisar ---------------- */
function itemPend(x) { return `<li>${x.ob ? `<span class="tag ob">obrigatório</span>` : ""}<span class="tag">${x.sec}</span>${esc(x.txt)}</li>`; }
function telaEnviar() {
  const g = checklistGeral().filter(x => !x.ok).sort((a, b) => b.ob - a.ob);
  const porEmp = ativos().map(e => ({ e, f: progresso(e).itens.filter(x => !x.ok).sort((a, b) => b.ob - a.ob) })).filter(x => x.f.length);
  const tot = totalGeral(), fo = faltaObrig();
  const semConf = ativos().reduce((n, e) => n + pendentesConf(e).length, 0);
  return `<div class="top"><div><h2>4. Revisar e concluir</h2><div class="meta">${tot}% preenchido</div></div></div>
  ${fo ? `<div class="note err">Faltam <b>${fo}</b> itens obrigatórios${semConf ? `, entre eles <b>${semConf}</b> dado(s) do cronograma ainda não conferido(s)` : ""}.</div>` : `<div class="note okb">Tudo o que é obrigatório está pronto, inclusive a conferência dos dados dos cronogramas. ${tot < 100 ? "Os itens em branco abaixo são opcionais. " : ""}Avise o Eduardo: ele vê tudo no Relatório do comitê.</div>`}
  <div class="card"><h3>Como concluir</h3><ol style="line-height:1.8;margin:0;padding-left:20px">
    <li>Resolva os itens obrigatórios abaixo.</li>
    <li>Avise o Eduardo. Não precisa exportar nem enviar arquivo: o levantamento fica salvo aqui.</li>
    <li>No mês que vem, abra o novo mês e clique em <b>Começar a partir do comitê de ${mesExtenso(S.mesComite)}</b>.</li></ol>
    <div class="row" style="margin-top:14px"><button class="btn primary" data-a="ir" data-sec="relatorio">Ver o relatório</button></div></div>
  <div class="card"><h3>O que ainda está pendente</h3><p class="hint">Obrigatórios primeiro. O resto é opcional.</p>
    ${g.length ? `<h4>Dados gerais</h4><ul class="cmt-pend">${g.map(itemPend).join("")}</ul>` : ""}
    ${porEmp.map(x => `<h4><a data-a="ir" data-sec="emp" data-emp="${S.emps.indexOf(x.e)}" style="cursor:pointer;color:var(--accent)">${esc(x.e.nome)}</a></h4><ul class="cmt-pend">${x.f.map(itemPend).join("")}</ul>`).join("")}
    ${!g.length && !porEmp.length ? `<p class="muted" style="margin:0">Tudo preenchido.</p>` : ""}</div>`;
}

/* ---------------- relatório ---------------- */
function telaRelatorio() {
  return `<div class="top noprint"><div><h2>Relatório do comitê</h2><div class="meta">Dados prontos para montar a apresentação, na ordem dos slides</div></div>
    <div class="row"><button class="btn" data-a="copiarRel">Copiar texto</button><button class="btn" data-a="baixarRel">Baixar relatório (.html)</button></div></div>
    <div id="rep">${relatorioHTML()}</div>`;
}
const tbl = (cab, linhas, numCols = []) => `<table><tr>${cab.map((c, i) => `<th class="${numCols.includes(i) ? "num" : ""}">${c}</th>`).join("")}</tr>${linhas.map(l => `<tr>${l.map((c, i) => `<td class="${numCols.includes(i) ? "num" : ""}">${c}</td>`).join("")}</tr>`).join("")}</table>`;
const listaRep = arr => (arr && arr.length ? `<ul>${arr.map(d => `<li>${esc(d.texto)}${d.emp ? ` <span class="muted">(${esc(d.emp)})</span>` : ""}</li>`).join("")}</ul>` : `<p class="muted">—</p>`);
function contagem(regs, campo) {
  const m = new Map();
  for (const r of regs) { const k = r[campo] || "Não informado", x = m.get(k) || { nome: k, n: 0, dias: 0 }; x.n++; x.dias += Math.max(0, r.dias || 0); m.set(k, x); }
  return [...m.values()].sort((a, b) => b.n - a.n || b.dias - a.dias);
}
function relatorioHTML() {
  const A = ativos(), jan = janela(), mesDados = mesExtenso(addMes(S.mesComite, -1)), pend = faltaObrig();
  let h = `<div class="card rep"><h3>Comitê de Gestão de Projetos — Incorporação ${esc(S.empresa)}</h3>
    <div class="muted">Comitê de ${mesExtenso(S.mesComite)} · dados de ${mesDados} · preenchido por ${esc(S.responsavel || "—")} · atualizado em ${S.atualizadoEm ? new Date(S.atualizadoEm).toLocaleString("pt-BR") : "—"}</div>
    <div class="note ${pend ? "warn" : "okb"}" style="margin:12px 0 0">${pend ? `${pend} itens obrigatórios pendentes (lista no fim).` : "Itens obrigatórios completos e dados dos cronogramas conferidos."}</div></div>`;

  // 1 overview
  const porFase = FASES_ATUACAO.map(f => { const es = A.filter(e => e.fases.includes(f)); return [f, es.length, f === "Pré-due" ? "—" : `R$ ${fmtNum(es.reduce((s, e) => s + (+e.vgv || 0), 0), 0)} Mi`, es.map(e => esc(e.nome)).join(", ")]; });
  const ativosMes = A.filter(e => e.fases.length).length, leg = has(S.legalizacaoTotal) ? S.legalizacaoTotal : "—", eq = S.equipe;
  const porAnalista = (n, rot) => `<div><b>${has(n) && n ? fmtNum(A.length / n, 0) : "—"}</b><span>projetos por ${rot}${has(n) && n ? ` (${n} analistas)` : ""}</span></div>`;
  h += `<div class="card rep"><h3>1. Overview</h3>
    <div class="cmt-kpi"><div><b>${ativosMes}</b><span>projetos ativos no mês</span></div><div><b>${has(eq.pessoas) ? eq.pessoas : "—"}</b><span>pessoas no departamento</span></div><div><b>${leg}</b><span>processos de legalização em andamento</span></div>
      ${S.empresa === "Gadens" ? porAnalista(eq.analistasInc, "analista de incorporação") : porAnalista(eq.analistasLeg, "analista de legalização") + porAnalista(eq.analistasProd, "analista de produto")}</div>
    ${eq.composicao ? `<p class="cap">Equipe: ${esc(eq.composicao)}</p>` : ""}
    <h4>Projetos por fase de atuação</h4>${tbl(["Fase", "Nº projetos", "VGV", "Empreendimentos"], porFase, [1, 2])}
    <h4>Destaques do período</h4>${S.destaques.length ? listaRep(S.destaques) : `<p class="muted">Nenhum destaque informado.</p>`}
    <h4>Crédito imobiliário — etapa por empreendimento</h4>${tbl(["Empreendimento", "Etapa", "Status", "Detalhe"], A.map(e => [esc(e.nome), esc(e.credito.etapa || "—"), esc(e.credito.status || "—"), esc(e.credito.obs || "")]))}
    <h4>Crédito — destaques</h4>${listaRep(S.credito.destaques)}
    <h4>Crédito — pontos de atenção / riscos</h4>${listaRep(S.credito.atencao)}
    <h4>Acompanhamento mensal</h4>${S.credito.pls.length ? `<ul>${S.credito.pls.map(p => `<li>PLS de ${fmtMes(p.mes)} (${has(p.obras) ? p.obras : "—"} obras = ${fmtBRL(p.valor)})</li>`).join("")}</ul>` : ""}${S.credito.acompanhamento ? `<p>${esc(S.credito.acompanhamento)}</p>` : ""}</div>`;

  // 2 portfólio
  const anos = anosRegua();
  const lancs = A.filter(e => e.marcos.LAN.data).sort((a, b) => a.marcos.LAN.data.localeCompare(b.marcos.LAN.data));
  let regua = "";
  anos.forEach(a => {
    const es = lancs.filter(e => e.marcos.LAN.data.startsWith(a)), tot = es.reduce((s, e) => s + (+e.vgv || 0), 0), meta = S.config.metasVGV[a];
    regua += `<h4>${a} — R$ ${fmtNum(tot, 2)} MM VGV ${has(meta) ? `· meta R$ ${fmtNum(meta, 0)} MM (${fmtNum((tot / meta) * 100, 0)}%)` : "· meta não informada"}</h4>
      ${es.length ? tbl(["Lançamento", "Empreendimento", "Cidade", "UH", "VGV (R$ MM)"], es.map(e => [fmtMes(e.marcos.LAN.data.slice(0, 7)), esc(e.nome), esc(e.cidade), fmtNum(e.uh), fmtNum(e.vgv, 2)]), [3, 4]) : `<p class="muted">Nenhum lançamento previsto.</p>`}`;
  });
  const fora = A.filter(e => !e.marcos.LAN.data && !lancado(e));
  const vgvTot = A.filter(e => e.situacao !== "Entregue").reduce((s, e) => s + (+e.vgv || 0), 0);
  const macro = A.map(e => [esc(e.nome), ...MACROFASES.map(([, a, b]) => { const da = e.marcos[a].data, db = e.marcos[b].data; return da && db ? `${fmtData(da)} → ${fmtData(db)}<br><span class="cap">${fmtNum(meses(da, db), 1)} meses</span>` : da || db ? `${fmtData(da)} → ${fmtData(db)}` : "—"; }), e.marcos.PJ.data ? fmtData(e.marcos.PJ.data) : "—"]);
  const medias = MACROFASES.map(([n, a, b]) => { const v = A.filter(e => e.marcos[a].data && e.marcos[b].data && e.marcos[a].real && e.marcos[b].real).map(e => meses(e.marcos[a].data, e.marcos[b].data)); return [n, v.length ? fmtNum(v.reduce((s, x) => s + x, 0) / v.length, 1) + " meses" : "—", v.length]; });
  h += `<div class="card rep"><h3>2. Portfólio macro</h3>
    <div class="cmt-kpi"><div><b>${A.filter(e => e.situacao !== "Entregue").length}</b><span>empreendimentos no portfólio</span></div><div><b>R$ ${fmtNum(vgvTot / 1000, 2)} Bi</b><span>VGV total (exceto entregues)</span></div></div>
    <h4>Régua de lançamentos</h4>${regua}
    ${fora.length ? `<p class="cap">Sem data de lançamento: ${fora.map(e => esc(e.nome)).join(", ")}.</p>` : ""}
    <h4>Linha do tempo das macrofases</h4>${tbl(["Empreendimento", ...MACROFASES.map(m => m[0]), "Assinatura PJ"], macro)}
    <h4>Médias históricas (marcos realizados)</h4>${tbl(["Macrofase", "Média", "Nº de casos"], medias, [1, 2])}
    <h4>Onde cada projeto está</h4>${tbl(["Empreendimento", "Situação", "Último marco realizado", "Próximo marco"], A.map(e => { const r = MARCOS.filter(([k]) => e.marcos[k].real && e.marcos[k].data).pop(), p = MARCOS.find(([k]) => !e.marcos[k].real && e.marcos[k].data); return [esc(e.nome), esc(e.situacao || "—"), r ? `${SIG(r[0])} ${fmtData(e.marcos[r[0]].data)}` : "—", p ? `${SIG(p[0])} ${fmtData(e.marcos[p[0]].data)}` : "—"]; }))}</div>`;

  // 3 cronogramas
  const naJanela = d => d && d >= jan.ini && d < jan.fim;
  const porMarco = MARCOS.map(([k, n]) => { const es = A.filter(e => naJanela(e.marcos[k].data)).sort((a, b) => a.marcos[k].data.localeCompare(b.marcos[k].data)); return [`<b>${SIG(k)}</b> ${n}`, es.length, es.map(e => `${esc(e.sigla || e.nome)} ${fmtData(e.marcos[k].data)}`).join(" · ")]; });
  const totMarcos = porMarco.reduce((s, r) => s + r[1], 0);
  const porEmp = A.map(e => { const ms = MARCOS.filter(([k]) => naJanela(e.marcos[k].data)).sort((a, b) => e.marcos[a[0]].data.localeCompare(e.marcos[b[0]].data)); return ms.length ? [`<b>${esc(e.nome)}</b>${e.codinome ? ` (${esc(e.codinome)})` : ""}<br><span class="cap">${esc(e.bairro)}${e.bairro ? ", " : ""}${esc(e.cidade)} · ${fmtNum(e.uh)} UH · VGV ${fmtNum(e.vgv, 0)} Mi</span>`, ms.map(([k]) => `${SIG(k)} ${fmtData(e.marcos[k].data)}`).join(" · ")] : null; }).filter(Boolean);
  const alts = []; A.forEach(e => alteracoesDe(e).forEach(a => { const al = e.alteracoes[a.k] || {}; alts.push([esc(e.nome), esc(a.nome), fmtData(a.ant), a.atual ? fmtData(a.atual) : "removida", a.dif == null ? "—" : (a.dif > 0 ? "+" : "") + a.dif, esc(al.impacto || "—"), al.motivo ? esc(al.motivo) : `<span style="color:var(--red-ink)">sem motivo informado</span>`]); }));
  const regs = C.auto?.desvios || [];
  const atr = regs.length ? `<p class="cap">${regs.length} registro(s) de desvio em ${mesDados} (Registro de Desvios).</p>
      ${tbl(["Causa", "Registros", "Dias de atraso somados"], contagem(regs, "causa").map(x => [esc(x.nome), x.n, x.dias]), [1, 2])}
      ${tbl(["Setor", "Registros", "Dias de atraso somados"], contagem(regs, "setor").map(x => [esc(x.nome), x.n, x.dias]), [1, 2])}
      ${tbl(["Empreendimento", "Registros", "Dias de atraso somados"], contagem(regs, "emp").map(x => [esc(x.nome), x.n, x.dias]), [1, 2])}` : `<p class="muted">Nenhum registro de desvio em ${mesDados}.</p>`;
  h += `<div class="card rep"><h3>3. Report de cronogramas</h3>
    <p class="cap">Janela de ${jan.rotulo}. Total de <b>${totMarcos}</b> marcos previstos.</p>
    <h4>Marcos nos próximos 12 meses, por empreendimento</h4>${porEmp.length ? tbl(["Empreendimento", "Marcos"], porEmp) : `<p class="muted">Nenhum marco na janela.</p>`}
    <h4>Datas marco por tipo</h4>${tbl(["Marco", "Qtde", "Empreendimentos e datas"], porMarco, [1])}
    <h4>Alterações significativas nas datas marco</h4>${S.anterior ? `<p class="cap">Comparação com ${esc(S.anterior.rotulo)}; diferenças de ${S.config.limiteDias} dias ou mais.</p>${alts.length ? tbl(["Emp.", "Etapa", "Data anterior", "Data atual", "Dif. (dias)", "Impacto lanç.", "Motivo"], alts, [4]) : `<p class="muted">Nenhuma alteração significativa.</p>`}` : `<p class="muted">Sem base de comparação neste mês.</p>`}
    <h4>Motivos de atraso</h4>${atr}</div>`;

  // 4 obra
  const obras = A.filter(emObra);
  h += `<div class="card rep"><h3>4. Análise de obra</h3>${obras.length ? obras.map(e => { const o = e.obra, ao = antObraDe(e);
    return `<h4>${esc(e.nome).toUpperCase()}: ${esc(e.bairro)}, ${esc(e.cidade)} · ${fmtNum(e.uh)} UH</h4>
    ${tbl(["Item", "Valor"], [
      ["Início de obra", fmtMes(o.inicio)], [e.situacao === "Entregue" ? "Término realizado" : "Término previsto", fmtData(o.termino)],
      ...(o.entregue ? [["Entregue em", fmtData(o.entregue)]] : []),
      ["Prazo total de obra", `${has(o.prazoTotal) ? o.prazoTotal : "—"} meses${has(o.prazoLanc) ? ` (${o.prazoLanc} no lançamento)` : ""}`], ["Meses executados", has(o.mesesExec) ? o.mesesExec : "—"],
      ["Avanço físico — base / previsto / realizado", `${fmtPct(o.avBase)} / ${fmtPct(o.avPrev)} / ${fmtPct(o.avReal)}`],
      ["Orçado na viabilidade", fmtBRL(o.orcViab)], ...(has(o.orcBase) ? [["Orçamento base da obra", fmtBRL(o.orcBase)]] : []),
      ["Tendência", `${fmtBRL(o.tend)} · estouro ${has(o.tend) && has(o.orcViab) ? fmtBRL(o.tend - o.orcViab) : "—"} · aumento no mês ${has(o.tend) && has(ao.tend) ? fmtBRL(o.tend - ao.tend) : "—"}`],
      ["Tendência obra", `${fmtBRL(o.tendObra)} · estouro ${has(o.tendObra) && has(o.orcViab) ? fmtBRL(o.tendObra - o.orcViab) : "—"} · aumento no mês ${has(o.tendObra) && has(ao.tendObra) ? fmtBRL(o.tendObra - ao.tendObra) : "—"}`],
      ["Atualização do BI", fmtData(o.dataBI)]])}
    ${(o.curva || []).length ? `<details><summary class="cap">Curva de avanço (${o.curva.length} meses)</summary>${tbl(["Mês", "Base", "Previsto", "Realizado"], o.curva.map(r => [fmtMes(r.mes), fmtPct(r.base), fmtPct(r.prev), fmtPct(r.real)]), [1, 2, 3])}</details>` : ""}`; }).join("") : `<p class="muted">Nenhum empreendimento em obra.</p>`}</div>`;

  // 5 comercial
  const blocoCom = (titulo, bloco, chaves) => { const rows = chaves.map(k => [k, S.comercial[bloco][k.replace(/\./g, "·")] || {}]).filter(([, r]) => (+r.cli || 0) > 0 || (+r.vgv || 0) > 0); const t = rows.reduce((s, [, r]) => s + (+r.vgv || 0), 0), c = rows.reduce((s, [, r]) => s + (+r.cli || 0), 0);
    return `<h4>${titulo}</h4>${rows.length ? tbl(["Nome", "Nº de clientes", "VGV", "% VGV"], [...rows.map(([k, r]) => [esc(k), fmtNum(r.cli), fmtBRL(r.vgv), t ? fmtPct(((+r.vgv || 0) / t) * 100) : "—"]), ["<b>Total</b>", `<b>${c}</b>`, `<b>${fmtBRL(t)}</b>`, ""]], [1, 2, 3]) : `<p class="muted">Sem registros.</p>`}`; };
  const sv = somaCom("vendas"), sc = somaCom("canais");
  h += `<div class="card rep"><h3>5. Fechamento comercial — ${mesDados}</h3>
    ${(sv.cli || sc.cli) && !(Math.abs(sv.vgv - sc.vgv) < 0.01 && sv.cli === sc.cli) ? `<div class="note err">Canais não fecham com empreendimentos — conferir antes de montar o slide.</div>` : ""}
    ${blocoCom("Vendas por empreendimento", "vendas", A.map(e => e.nome))}${blocoCom("Vendas por canal de venda", "canais", S.config.canais)}${blocoCom("Distratos por empreendimento", "distratos", A.map(e => e.nome))}
    ${S.comercial.obs ? `<p>${esc(S.comercial.obs)}</p>` : ""}</div>`;

  // 6 viabilidades
  const todas = []; A.forEach(e => e.viabs.forEach(v => { if (v.fase && has(v.margem)) todas.push({ e, v }); }));
  const medF = VFASES.map(f => { const vs = todas.filter(x => x.v.fase === f); if (!vs.length) return [f, 0, "—", ""]; const ord = vs.slice().sort((a, b) => a.v.margem - b.v.margem); return [f, vs.length, fmtPct(vs.reduce((s, x) => s + +x.v.margem, 0) / vs.length), `${esc(ord[0].e.nome)} ${fmtPct(ord[0].v.margem, 1)} a ${esc(ord.at(-1).e.nome)} ${fmtPct(ord.at(-1).v.margem, 1)}`]; });
  const ult = A.filter(e => e.situacao !== "Entregue").map(e => ({ e, v: viabMaisRecente(e) })).filter(x => x.v).sort((a, b) => VFASES.indexOf(a.v.fase) - VFASES.indexOf(b.v.fase) || a.e.nome.localeCompare(b.e.nome));
  const medC = ult.length ? ult.reduce((s, x) => s + (+x.v.margem || 0), 0) / ult.length : null;
  const metas = anos.map(a => (has(S.config.metasMargem[a]) ? `${fmtNum(S.config.metasMargem[a], 0)}% (${a})` : null)).filter(Boolean).join(" · ");
  h += `<div class="card rep"><h3>6. Viabilidades</h3>${metas ? `<p class="cap">Margem meta: ${metas}</p>` : ""}
    <h4>Margem líquida média por fase</h4>${tbl(["Fase", "Nº viabilidades", "Média", "Extremos"], medF, [1, 2])}
    <h4>Viabilidade mais recente de cada empreendimento</h4>${tbl(["Empreendimento", "Fase", "Data de elaboração", "Unidades", "Custo m² construído", "Preço de venda médio", "Margem líquida"], [...ult.map(x => [esc(x.e.nome), x.v.fase + (x.v.pendente ? ' <span class="cap">(pend.)</span>' : ""), fmtMes(x.v.data), fmtNum(x.v.uh), fmtBRL(x.v.custo, 0), fmtBRL(x.v.preco, 0), `<b>${fmtPct(x.v.margem)}</b>`]), [`<b>Média da carteira (${ult.length})</b>`, "", "", `<b>${fmtNum(ult.reduce((s, x) => s + (+x.v.uh || 0), 0))}</b> (total)`, "", "", `<b>${fmtPct(medC)}</b>`]], [3, 4, 5, 6])}</div>`;

  const obs = A.filter(e => e.obs && e.obs.trim());
  if (obs.length) h += `<div class="card rep"><h3>Observações da analista</h3><ul>${obs.map(e => `<li><b>${esc(e.nome)}:</b> ${esc(e.obs)}</li>`).join("")}</ul></div>`;
  const pg = checklistGeral().filter(x => !x.ok), pe = A.map(e => ({ e, f: progresso(e).itens.filter(x => !x.ok) })).filter(x => x.f.length);
  const lin = arr => { const o = arr.filter(x => x.ob), op = arr.filter(x => !x.ob); return (o.length ? `<b style="color:var(--red-ink)">Obrigatório:</b> ${o.map(x => esc(x.txt)).join("; ")}. ` : "") + (op.length ? `<span class="muted">Em branco (opcional): ${op.map(x => esc(x.txt)).join("; ")}.</span>` : ""); };
  if (pg.length || pe.length) h += `<div class="card rep"><h3>O que ficou pendente</h3>${pg.length ? `<p><b>Gerais</b> — ${lin(pg)}</p>` : ""}${pe.map(x => `<p><b>${esc(x.e.nome)}</b> — ${lin(x.f)}</p>`).join("")}</div>`;
  return h;
}
function relatorioDocumento() {
  const css = [...document.styleSheets].map(s => { try { return [...s.cssRules].map(r => r.cssText).join("\n"); } catch { return ""; } }).join("\n");
  return `<!DOCTYPE html><html lang="pt-BR" data-co="${C.co}"><head><meta charset="utf-8"><title>Relatório — Comitê ${esc(S.empresa)} ${esc(S.mesComite)}</title><style>${css} body{background:#EDEDED;overflow:auto;height:auto} .cmt-rel{max-width:1100px;margin:0 auto;padding:24px}</style></head><body><div class="cmt cmt-rel">${relatorioHTML()}</div></body></html>`;
}
function baixar(nome, conteudo, tipo) {
  const b = new Blob([conteudo], { type: tipo }), a = document.createElement("a");
  a.href = URL.createObjectURL(b); a.download = nome; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000); toast("Download iniciado: " + nome);
}
function modal(html) { fecharModal(); const d = document.createElement("div"); d.className = "cmt-modal"; d.id = "cmtModal"; d.innerHTML = `<div class="box">${html}</div>`; d.addEventListener("click", ev => { if (ev.target === d) fecharModal(); }); document.body.appendChild(d); }
function fecharModal() { $("#cmtModal")?.remove(); }

/* canais de venda: um campo de texto que vira lista */
document.addEventListener("change", ev => { if (ev.target.dataset?.canais && S) { S.config.canais = ev.target.value.split(",").map(x => x.trim()).filter(Boolean); salvar(); rr(); } });
ligarEventos();

/* para os testes em Node */
export const _t = { aplicarAuto, novoEstado: (co, mes) => novoEstado(co, mes), virarMes, migrar, snapshot, conferido, alterado, tocou, pendentesConf, chaveDoCaminho, usarSistema, confirmar, set S(v) { S = v; }, get S() { return S; } };
