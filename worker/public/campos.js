/* Formatação de valores e colunas do aplicativo (campos nativos e personalizados do ClickUp). */
import { lerPredecessoras, predecessorasLegiveis, difDias, diaDeMs } from "./motor.js";

export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const br = d => (d ? d.slice(8, 10) + "/" + d.slice(5, 7) + "/" + d.slice(0, 4) : "—");
export const brc = d => (d ? d.slice(8, 10) + "/" + d.slice(5, 7) + "/" + d.slice(2, 4) : "—");
export const sig = n => (n == null ? "—" : (n > 0 ? "+" : n < 0 ? "−" : "") + Math.abs(n) + " d");
export const hoje = () => diaDeMs(Date.now());
export const curto = n => String(n || "").split("|").pop().replace(/^📌\s*/, "").trim();
/* nome sem os códigos do ClickUp: "📌 EMP | INC | Nome" e "EMP-COM-VIAB-Nome" viram "Nome" (códigos com número, como R01, ficam) */
export function nomeLimpo(n) {
  let s = String(n || "").replace(/^📌\s*/, "");
  if (s.includes("|")) return s.split("|").pop().trim();
  const p = s.split("-"); let i = 0;
  while (i < 3 && p.length - i > 1 && /^[A-ZÇÃÕÉ]{2,6}$/.test(p[i].trim())) i++;
  return p.slice(i).join("-").trim() || s.trim();
}
/* sigla do empreendimento no começo do nome da tarefa ("EMP | …" ou "EMP-…") */
export const siglaDoNome = n => (String(n || "").replace(/^📌\s*/, "").match(/^\s*([A-Z0-9]{2,6})\s*(?:\||-)/) || [])[1] || "";
export const norm = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
export const tip = (...l) => esc(l.filter(Boolean).join("\n"));
export const fechada = t => t.status.tipo === "done" || t.status.tipo === "closed";

/* IDs de campos com significado próprio no aplicativo */
export const C = {
  setor: "3ae0bace-da1d-4444-a177-3646d8d52894",
  pred: "8930bf39-a9af-4c94-9a12-0e416f6f8a93",
  predLeitura: "286f87fc-bd09-4c6b-a503-ed9334dc868b",
  lb: "aa589ee0-8706-4d52-8146-f69dd117c65f",
  semana: "943f0c3a-a967-4bd5-8838-b9534e672bcc",
  marco: "76d8f7b4-c8c8-406c-94b0-0abd9933143f",
  duracao: "a0175d30-acb0-431e-a633-19a527dcf051",
  codigo: "1a4d1964-1f3b-44c9-83ed-92a31741656e",
};

export function avatar(p, cls = "") {
  const ini = esc(p.iniciais || (p.nome || "?").split(/\s+/).map(x => x[0]).slice(0, 2).join("").toUpperCase());
  return `<span class="av ${cls}" style="--c:${esc(p.cor || "#8E8E93")}" data-tip="${esc(p.nome || "")}">${p.foto ? `<img src="${esc(p.foto)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ini}</span>`;
}
export const avatares = ps => (ps?.length ? `<span class="avs">${ps.slice(0, 4).map(p => avatar(p)).join("")}${ps.length > 4 ? `<span class="cap">&nbsp;+${ps.length - 4}</span>` : ""}</span>` : `<span class="muted">—</span>`);

/* valor de um campo personalizado, já em HTML */
export function valorCampo(def, v, porId) {
  if (v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length)) return null;
  const op = id => def.opcoes.find(o => o.id === id || String(o.ordem) === String(id));
  switch (def.tipo) {
    case "drop_down": { const o = op(v); return o ? `<span class="op" style="--c:${esc(o.cor || "#8E8E93")}">${esc(o.nome)}</span>` : esc(v); }
    case "labels": return (Array.isArray(v) ? v : [v]).map(id => { const o = op(id); return o ? `<span class="tg" style="--c:${esc(o.cor || "#8E8E93")}">${esc(o.nome)}</span>` : ""; }).join(" ");
    case "date": return `<span class="dt">${br(diaDeMs(v))}</span>`;
    case "checkbox": return v === true || v === "true" ? "✓" : null;
    case "number": case "formula": return `<span class="n">${esc(typeof v === "number" ? v.toLocaleString("pt-BR") : v)}</span>`;
    case "currency": return `<span class="n">${Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</span>`;
    case "users": return avatares((Array.isArray(v) ? v : [v]).map(u => ({ nome: u.username || u.email, iniciais: u.initials, cor: u.color, foto: u.profilePicture })));
    case "tasks": return (Array.isArray(v) ? v : [v]).map(x => esc(curto(x.name || porId?.get(x.id)?.nome || x.id || x))).join("; ");
    case "location": return esc(v.formatted_address || v.location?.formatted_address || "");
    case "url": return `<a href="${esc(v)}" target="_blank" rel="noopener">${esc(String(v).replace(/^https?:\/\//, "").slice(0, 40))}</a>`;
    case "attachment": return `${(Array.isArray(v) ? v.length : 1)} anexo(s)`;
    case "multi_key": return null;
    default: return esc(typeof v === "object" ? JSON.stringify(v) : v);
  }
}
/* valor comparável (para ordenar e agrupar) */
export function chaveCampo(def, v) {
  if (v === undefined || v === null || v === "") return null;
  if (def.tipo === "drop_down") { const o = def.opcoes.find(o => o.id === v || String(o.ordem) === String(v)); return o ? o.ordem : null; }
  if (def.tipo === "date") return Number(v);
  if (["number", "currency", "formula"].includes(def.tipo)) return Number(v);
  if (Array.isArray(v)) return v.length;
  return norm(typeof v === "object" ? JSON.stringify(v) : v);
}

/* ---------- colunas ---------- */
/* colunas nativas; os campos personalizados entram como "c:<id>" */
export const NATIVAS = [
  { id: "status", nome: "Status" },
  { id: "responsaveis", nome: "Responsáveis" },
  { id: "ini", nome: "Início" },
  { id: "fim", nome: "Término" },
  { id: "duracao", nome: "Duração" },
  { id: "lb", nome: "LB (término)" },
  { id: "dlb", nome: "Δ LB" },
  { id: "etiquetas", nome: "Departamento" },
  { id: "pred", nome: "Predecessoras" },
  { id: "subtarefas", nome: "Subtarefas" },
  { id: "atualizada", nome: "Atualizada em" },
];
export const PADRAO_COLUNAS = ["status", "responsaveis", "etiquetas", "ini", "fim", "duracao", "pred", "dlb"];
const OCULTAR = new Set([C.lb, C.pred, C.predLeitura]); // já viram colunas nativas

export function colunasDisponiveis(m) {
  return [...NATIVAS, ...m.campos.filter(c => !OCULTAR.has(c.id) && c.tipo !== "multi_key").map(c => ({ id: "c:" + c.id, nome: c.nome, campo: c }))];
}

export function celula(col, t, m) {
  switch (col) {
    case "status": return `<span class="st" style="--c:${esc(t.status.cor || "#8E8E93")}">${esc(t.status.nome)}</span>`;
    case "responsaveis": return avatares(t.responsaveis);
    case "ini": return `<span class="dt">${brc(t.ini)}</span>`;
    case "fim": return `<span class="dt${t.fim && t.fim < hoje() && !fechada(t) ? " venc" : ""}">${brc(t.fim)}</span>`;
    case "duracao": return t.ini && t.fim ? `<span class="n">${difDias(t.ini, t.fim) + 1}d</span>` : "<span class='muted'>—</span>";
    case "lb": return `<span class="dt">${brc(lbDe(t))}</span>`;
    case "dlb": { const lb = lbDe(t), d = lb && t.fim ? difDias(lb, t.fim) : null; return d == null ? `<span class='muted'${lb ? ` data-tip="LB: ${br(lb)}"` : ""}>—</span>` : `<span class="chip ${d > 0 ? "late" : d < 0 ? "ok" : "mute"}" data-tip="LB (término): ${br(lb)}">${sig(d)}</span>`; }
    case "etiquetas": return t.etiquetas.map(g => `<span class="tg" style="--c:${esc(g.bg || "#8E8E93")}">${esc(g.nome)}</span>`).join(" ") || "<span class='muted'>—</span>";
    case "pred": { const vs = lerPredecessoras(t.campos[C.pred] || "").vinculos; return vs.length ? `<span class="pred">${esc(predecessorasLegiveis(vs, id => nomeLimpo(m.porId.get(id)?.nome || "")))}</span>` : "<span class='muted'>—</span>"; }
    case "subtarefas": { const n = (m.filhos.get(t.id) || []).length; return n ? `<span class="n">${n}</span>` : "<span class='muted'>—</span>"; }
    case "atualizada": return t.atualizada ? `<span class="dt">${brc(diaDeMs(t.atualizada))}</span>` : "—";
  }
  if (col.startsWith("c:")) { const def = m.defs.get(col.slice(2)); return def ? (valorCampo(def, t.campos[def.id], m.porId) ?? "<span class='muted'>—</span>") : ""; }
  return "";
}
export function chave(col, t, m) {
  switch (col) {
    case "nome": return norm(curto(t.nome));
    case "status": return m.ordemStatus.get(t.status.nome) ?? 99;
    case "responsaveis": return norm(t.responsaveis[0]?.nome || "~");
    case "ini": return t.ini || "9999";
    case "fim": return t.fim || "9999";
    case "duracao": return t.ini && t.fim ? difDias(t.ini, t.fim) : -1;
    case "lb": return lbDe(t) || "9999";
    case "dlb": return lbDe(t) && t.fim ? difDias(lbDe(t), t.fim) : -9999;
    case "etiquetas": return norm(t.etiquetas[0]?.nome || "~");
    case "subtarefas": return (m.filhos.get(t.id) || []).length;
    case "atualizada": return Number(t.atualizada || 0);
  }
  if (col.startsWith("c:")) { const def = m.defs.get(col.slice(2)); return def ? chaveCampo(def, t.campos[def.id]) ?? "~" : "~"; }
  return "";
}
export const lbDe = t => (t.campos[C.lb] ? diaDeMs(t.campos[C.lb]) : null);
