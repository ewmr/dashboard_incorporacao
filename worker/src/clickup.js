/* Leitura do ClickUp pela API REST (v2), em lote e respeitando a cota.
   Escritas permitidas, e só estas (o próprio cliente recusa o resto):
   - criação de tarefas nas listas "Registro de Alteração de Prazos" (fila de registros de desvio);
   - datas de início e término e status de uma tarefa (Gantt do aplicativo; a lista é conferida antes, em app.js);
   - o campo "🔗 Predecessoras" e o campo de texto "⏱️ Duração (GPI)" de uma tarefa;
   - edição geral do aplicativo (lista conferida antes, em app.js): etiquetas, responsáveis, comentários e
     campos personalizados de tipos simples. Os campos de LB, código, "Classes datas Marco", BASELINE_* e os
     mantidos pela rotina (predecessoras de leitura, data da semana passada) são recusados aqui mesmo. */

import { CHAMADAS_POR_MINUTO, CAMPOS, TIPO_ETAPA, CAMPOS_PROIBIDOS } from "./config.js";
import { diaDeMs } from "./motor.js";

const BASE = "https://api.clickup.com/api/v2";
const espera = ms => new Promise(r => setTimeout(r, ms));
/* campos que nenhuma edição do aplicativo grava (além dos proibidos pelo nome, conferidos em app.js) */
export const CAMPOS_TRAVADOS = new Set([...CAMPOS_PROIBIDOS, CAMPOS.predecessorasLeitura, CAMPOS.semanaPassada]);
const ID_TAREFA = /^[a-z0-9]+$/;

/**
 * Cliente com limite de ritmo (janela deslizante de 60 s) e nova tentativa no HTTP 429.
 * `fetchFn` e `agora`/`dormir` podem ser trocados nos testes.
 */
export class ClickUp {
  constructor(token, { fetchFn = fetch, porMinuto = CHAMADAS_POR_MINUTO, agora = () => Date.now(), dormir = espera, base = BASE, camposGravaveis = [] } = {}) {
    if (!token) throw new Error("CLICKUP_TOKEN ausente");
    // fetch não pode ser chamado como método de outro objeto no runtime da Cloudflare ("Illegal invocation")
    this.base = base; this.base3 = base.replace(/\/api\/v2\/?$/, "") + "/api/v3"; this.token = token; this.fetch = (...a) => fetchFn(...a); this.porMinuto = porMinuto; this.agora = agora; this.dormir = dormir;
    this.janela = []; this.chamadas = 0;
    this.camposGravaveis = new Set([CAMPOS.predecessoras, ...camposGravaveis.filter(Boolean)]);
  }
  async ritmo() {
    for (;;) {
      const t = this.agora();
      this.janela = this.janela.filter(x => t - x < 60000);
      if (this.janela.length < this.porMinuto) { this.janela.push(t); return; }
      await this.dormir(60000 - (t - this.janela[0]) + 50);
    }
  }
  async get(caminho, params = {}) {
    const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => [k, String(v)]));
    return this.req("GET", `${this.base}${caminho}${q.toString() ? "?" + q : ""}`, caminho);
  }
  /** Leitura na API v3 (Docs). */
  async get3(caminho, params = {}) {
    const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => [k, String(v)]));
    return this.req("GET", `${this.base3}${caminho}${q.toString() ? "?" + q : ""}`, "v3" + caminho);
  }
  /** Criação de tarefa. Só usada pela fila de registros de desvio (listas "Registro de Alteração de Prazos"). */
  async post(caminho, corpo) {
    if (!/^\/list\/(901312786569|1400450000011724)\/task$/.test(caminho)) throw new Error("escrita não permitida: " + caminho);
    return this.req("POST", `${this.base}${caminho}`, caminho, corpo);
  }
  /** Datas e status de uma tarefa. Só start_date / due_date (e os indicadores de horário) e status. */
  async put(caminho, corpo) {
    if (!/^\/task\/[a-z0-9]+$/.test(caminho)) throw new Error("escrita não permitida: " + caminho);
    const ok = ["start_date", "due_date", "start_date_time", "due_date_time", "status", "assignees"];
    const fora = Object.keys(corpo || {}).filter(k => !ok.includes(k));
    if (corpo && "status" in corpo && (typeof corpo.status !== "string" || !corpo.status.trim() || corpo.status.length > 60)) throw new Error("status inválido");
    if (corpo && "assignees" in corpo) {
      const a = corpo.assignees, ids = x => Array.isArray(x) && x.every(n => Number.isInteger(n) && n > 0);
      if (!a || typeof a !== "object" || Object.keys(a).some(k => !["add", "rem"].includes(k)) || !ids(a.add || []) || !ids(a.rem || [])) throw new Error("responsáveis inválidos");
    }
    if (fora.length || !Object.keys(corpo || {}).length) throw new Error("alteração não permitida: " + (fora.join(", ") || "vazia"));
    return this.req("PUT", `${this.base}${caminho}`, caminho, corpo);
  }
  /** Campo personalizado: só o "🔗 Predecessoras" e os campos de texto liberados (o "⏱️ Duração (GPI)"). */
  async campo(tarefa, campoId, valor) {
    if (!this.camposGravaveis.has(campoId)) throw new Error("campo não permitido: " + campoId);
    if (!/^[a-z0-9]+$/.test(tarefa) || typeof valor !== "string") throw new Error("alteração de campo inválida");
    const caminho = `/task/${tarefa}/field/${campoId}`;
    return this.req("POST", `${this.base}${caminho}`, caminho, { value: valor });
  }
  /** Campo personalizado da edição geral: valor já no formato do ClickUp; null apaga o campo; datas vão sem horário. */
  async campoLivre(tarefa, campoId, valor, { semHorario = false } = {}) {
    if (CAMPOS_TRAVADOS.has(campoId) || this.camposGravaveis.has(campoId)) throw new Error("campo não permitido: " + campoId);
    if (!ID_TAREFA.test(tarefa) || !/^[\w-]{6,64}$/.test(campoId)) throw new Error("alteração de campo inválida");
    const caminho = `/task/${tarefa}/field/${campoId}`;
    if (valor === null) return this.req("DELETE", `${this.base}${caminho}`, caminho);
    const tipoOk = ["string", "number", "boolean"].includes(typeof valor) || (Array.isArray(valor) && valor.every(x => typeof x === "string"));
    if (!tipoOk) throw new Error("valor de campo inválido");
    return this.req("POST", `${this.base}${caminho}`, caminho, { value: valor, ...(semHorario ? { value_options: { time: false } } : {}) });
  }
  /** Etiqueta (já existente no espaço) colocada ou tirada de uma tarefa. */
  async etiqueta(tarefa, nome, colocar) {
    if (!ID_TAREFA.test(tarefa) || typeof nome !== "string" || !nome.trim() || nome.length > 60) throw new Error("etiqueta inválida");
    const caminho = `/task/${tarefa}/tag/${encodeURIComponent(nome)}`;
    return this.req(colocar ? "POST" : "DELETE", `${this.base}${caminho}`, caminho);
  }
  /** Comentário numa tarefa (sem notificar todos). */
  async comentar(tarefa, texto) {
    if (!ID_TAREFA.test(tarefa) || typeof texto !== "string" || !texto.trim() || texto.length > 5000) throw new Error("comentário inválido");
    const caminho = `/task/${tarefa}/comment`;
    return this.req("POST", `${this.base}${caminho}`, caminho, { comment_text: texto, notify_all: false });
  }
  async req(metodo, url, caminho, corpo) {
    for (let tentativa = 0; ; tentativa++) {
      await this.ritmo();
      this.chamadas++;
      const r = await this.fetch(url, { method: metodo, headers: { Authorization: this.token, ...(corpo ? { "Content-Type": "application/json" } : {}) }, ...(corpo ? { body: JSON.stringify(corpo) } : {}) });
      if (r.status === 429 && tentativa < 5) {
        const reset = Number(r.headers.get("X-RateLimit-Reset")) * 1000;
        const ms = reset && reset > this.agora() ? reset - this.agora() + 500 : 15000 * (tentativa + 1);
        await this.dormir(Math.min(ms, 65000));
        continue;
      }
      if (r.status >= 500 && tentativa < 2) { await this.dormir(3000 * (tentativa + 1)); continue; }
      if (!r.ok) throw new Error(`ClickUp ${r.status} em ${caminho}: ${(await r.text()).slice(0, 200)}`);
      return r.json();
    }
  }
  /** Todas as tarefas da lista, com subtarefas e fechadas, paginando (100 por página). */
  async tarefasDaLista(listaId) {
    const out = [];
    for (let page = 0; page < 100; page++) {
      const d = await this.get(`/list/${listaId}/task`, { subtasks: true, include_closed: true, archived: false, page });
      out.push(...(d.tasks || []));
      if (d.last_page !== false || !(d.tasks || []).length) break;
    }
    return out;
  }
}

/* ---------- normalização: tarefa da API -> modelo do motor ---------- */

const campo = (t, id) => (t.custom_fields || []).find(c => c.id === id);
const texto = (t, id) => { const v = campo(t, id)?.value; return typeof v === "string" ? v : v == null ? "" : String(v); };
const opcao = c => {
  if (!c || c.value === undefined || c.value === null) return null;
  const ops = c.type_config?.options || [];
  const o = ops.find(o => o.id === c.value || String(o.orderindex) === String(c.value));
  return o ? o.name || o.label : null;
};

/**
 * Converte as tarefas cruas de uma lista. `campoDuracao` é o ID do campo de texto opcional
 * "⏱️ Duração (GPI)" ("15d" corridos, "15du" úteis); sem ele, toda duração é em dias corridos.
 * `tiposEtapa`: IDs de tipo de tarefa tratados como Etapa (padrão: 1004, "Etapa").
 */
export function normalizar(cruas, { lerDuracao, campoDuracao, tiposEtapa = [TIPO_ETAPA] } = {}) {
  return cruas.map(t => {
    const dur = campoDuracao && lerDuracao ? lerDuracao(texto(t, campoDuracao)) : null;
    return {
      id: t.id,
      nome: t.name,
      lista: t.list?.id || null,
      pai: t.parent || null,
      // Etapa = tarefa mãe (sem pai) com o tipo de tarefa "Etapa" (ou outro tipo configurado em ETAPA_TIPOS)
      etapa: !t.parent && tiposEtapa.includes(Number(t.custom_item_id)),
      status: t.status?.status || null,
      statusTipo: t.status?.type || "open",
      ini: diaDeMs(t.start_date),
      fim: diaDeMs(t.due_date),
      ms: { ini: t.start_date || null, fim: t.due_date || null },
      predecessoras: texto(t, CAMPOS.predecessoras).trim(),
      predecessorasLeitura: texto(t, CAMPOS.predecessorasLeitura),
      lbFim: diaDeMs(campo(t, CAMPOS.lbFim)?.value),
      semanaPassada: diaDeMs(campo(t, CAMPOS.semanaPassada)?.value),
      setor: opcao(campo(t, CAMPOS.setor)),
      marco: campo(t, CAMPOS.marco)?.value === true || campo(t, CAMPOS.marco)?.value === "true",
      codigo: (campo(t, CAMPOS.codigo)?.value || []).map(v => (campo(t, CAMPOS.codigo).type_config?.options || []).find(o => o.id === v)?.label).filter(Boolean),
      responsaveis: (t.assignees || []).map(a => a.username || a.email).filter(Boolean),
      ...(dur ? { duracao: dur } : {}),
      atualizada: t.date_updated || null,
      url: t.url || `https://app.clickup.com/t/${t.id}`,
    };
  });
}

/** Dependências nativas ("aguardando"): [{tarefa, dependeDe, lagMs}] sem repetir. */
export function dependenciasNativas(cruas) {
  const vistas = new Set(), out = [];
  for (const t of cruas) for (const d of t.dependencies || []) {
    const k = `${d.task_id}>${d.depends_on}`;
    if (!d.task_id || !d.depends_on || vistas.has(k)) continue;
    vistas.add(k);
    out.push({ tarefa: d.task_id, dependeDe: d.depends_on, lagMs: Number(d.lag_ms || d.lag || 0) || 0 });
  }
  return out;
}
