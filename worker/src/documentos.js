/* Documentos da área da GPI:
   - anotações e atas da equipe, guardadas no D1 em Markdown, com versão (quem grava por cima de uma edição mais nova
     recebe 409 e a versão atual, nada se perde);
   - Docs do ClickUp do espaço "INC | Gestão de Projetos Inc.", só leitura (API v3);
   - relatórios semanais de IA: o Doc "Relatórios semanais da GPI (IA)", com uma página por empreendimento e uma
     subpágina por semana ("07/12/2026"), escrito por uma rotina do Claude e só lido aqui. */

import { emCache } from "./app.js";
import { TEAM } from "./config.js";

export const ESPACO_DOCS = "90131662261";            // INC | Gestão de Projetos Inc.
export const NOME_DOC_IA = "Relatórios semanais da GPI (IA)";
export const TIPOS_DOC = ["nota", "ata"];
const MAX_CONTEUDO = 200000;
const agora = () => new Date().toISOString();
const norm = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
export const urlDoc = (doc, pagina) => `https://app.clickup.com/${TEAM}/v/dc/${doc}${pagina ? "/" + pagina : ""}`;

/* ---------- anotações e atas (D1) ---------- */

/** Valida criação (sem versao) ou gravação (com versao). Campos ausentes na gravação ficam como estão. */
export function validarDocumento(b, { novo = false } = {}) {
  if (!b || typeof b !== "object") return { erro: "corpo inválido" };
  const v = {};
  if (novo || "tipo" in b) { if (!TIPOS_DOC.includes(b.tipo)) return { erro: "tipo inválido" }; v.tipo = b.tipo; }
  if (novo || "titulo" in b) { v.titulo = String(b.titulo ?? "").replace(/\s+/g, " ").trim().slice(0, 200) || "Sem título"; }
  if (novo || "conteudo" in b) {
    if (typeof (b.conteudo ?? "") !== "string") return { erro: "conteúdo inválido" };
    v.conteudo = (b.conteudo ?? "").replace(/\r\n?/g, "\n");
    if (v.conteudo.length > MAX_CONTEUDO) return { erro: "documento grande demais" };
  }
  if (novo || "lista" in b) {
    const l = b.lista == null || b.lista === "" ? null : String(b.lista);
    if (l !== null && !/^\d{6,20}$/.test(l)) return { erro: "cronograma inválido" };
    v.lista = l;
  }
  if (!novo) {
    if (!Number.isInteger(b.versao) || b.versao < 1) return { erro: "informe a versão que está sendo editada" };
    v.versao = b.versao;
    if (Object.keys(v).length === 1) return { erro: "nada para gravar" };
  }
  return v;
}

const resumo = md => String(md || "").replace(/^#+\s*|[*_~`>]|\[( |x)\]\s*|\[([^\]]*)\]\([^)]*\)/gim, (m, _c, t) => t ?? "").replace(/\s+/g, " ").trim().slice(0, 180);
const meta = d => ({ id: d.id, tipo: d.tipo, titulo: d.titulo, lista: d.lista, versao: d.versao, criado_por: d.criado_por, criado_em: d.criado_em, atualizado_por: d.atualizado_por, atualizado_em: d.atualizado_em, trecho: resumo(d.conteudo) });

export async function documentos(db, { lista } = {}) {
  const q = lista ? db.prepare("SELECT * FROM documentos WHERE apagado_em IS NULL AND lista = ? ORDER BY atualizado_em DESC LIMIT 300").bind(lista)
    : db.prepare("SELECT * FROM documentos WHERE apagado_em IS NULL ORDER BY atualizado_em DESC LIMIT 1000");
  const { results } = await q.all();
  return results.map(meta);
}
export async function documento(db, id) {
  return db.prepare("SELECT id, tipo, titulo, conteudo, lista, versao, criado_por, criado_em, atualizado_por, atualizado_em FROM documentos WHERE id = ? AND apagado_em IS NULL").bind(id).first();
}
export async function criarDocumento(db, v, email) {
  const ts = agora();
  return db.prepare("INSERT INTO documentos (tipo, titulo, conteudo, lista, versao, criado_por, criado_em, atualizado_por, atualizado_em) VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?) RETURNING id, tipo, titulo, conteudo, lista, versao, criado_por, criado_em, atualizado_por, atualizado_em")
    .bind(v.tipo, v.titulo, v.conteudo, v.lista, email, ts, email, ts).first();
}
/** Grava só se ninguém gravou depois da versão editada; senão devolve 409 com a versão atual. */
export async function salvarDocumento(db, id, v, email) {
  const sets = [], vals = [];
  for (const k of ["tipo", "titulo", "conteudo", "lista"]) if (k in v) { sets.push(`${k} = ?`); vals.push(v[k]); }
  const r = await db.prepare(`UPDATE documentos SET ${sets.join(", ")}, versao = versao + 1, atualizado_por = ?, atualizado_em = ? WHERE id = ? AND versao = ? AND apagado_em IS NULL
    RETURNING id, tipo, titulo, conteudo, lista, versao, criado_por, criado_em, atualizado_por, atualizado_em`).bind(...vals, email, agora(), id, v.versao).first();
  if (r) return { status: 200, documento: r };
  const atual = await documento(db, id);
  return atual ? { status: 409, erro: "outra pessoa gravou este documento antes", documento: atual } : { status: 404, erro: "documento não encontrado" };
}
export async function apagarDocumento(db, id, email) {
  const r = await db.prepare("UPDATE documentos SET apagado_em = ?, apagado_por = ? WHERE id = ? AND apagado_em IS NULL").bind(agora(), email, id).run();
  return r.meta?.changes > 0;
}

/* ---------- Docs do ClickUp (só leitura) ---------- */

/** Docs do espaço da GPI (no espaço ou nas pastas dele), do mais recente ao mais antigo; cache de 10 min. */
export async function docsClickUp(env, { cliente, fresco = false } = {}) {
  return emCache("docs-v1", 600, fresco, async () => {
    const pastas = (await cliente.get(`/space/${ESPACO_DOCS}/folder`, { archived: false })).folders || [];
    const onde = new Map([[ESPACO_DOCS, null], ...pastas.map(p => [String(p.id), p.name])]);
    const out = [];
    let cursor;
    for (let i = 0; i < 20; i++) {
      const d = await cliente.get3(`/workspaces/${TEAM}/docs`, { limit: 100, deleted: false, archived: false, cursor });
      for (const doc of d.docs || []) {
        const pai = String(doc.parent?.id ?? "");
        if (doc.deleted || doc.archived || !onde.has(pai)) continue;
        out.push({ id: doc.id, nome: doc.name || "Sem título", pasta: onde.get(pai), criado: +doc.date_created || null, atualizado: +doc.date_updated || +doc.date_created || null,
          ia: norm(doc.name) === norm(NOME_DOC_IA), url: urlDoc(doc.id) });
      }
      cursor = d.next_cursor;
      if (!cursor || !(d.docs || []).length) break;
    }
    out.sort((a, b) => (b.atualizado || 0) - (a.atualizado || 0));
    return { lidoEm: agora(), docs: out };
  });
}

const pagina = p => ({
  id: p.id, nome: p.name || "Sem título", conteudo: p.content || "", atualizado: +p.date_updated || +p.date_edited || +p.date_created || null,
  paginas: (p.pages || []).filter(x => !x.deleted && !x.archived).map(pagina),
});
/** Páginas de um Doc do espaço da GPI, em árvore, com o conteúdo em Markdown; cache de 5 min. */
export async function paginasDoc(env, docId, { cliente, fresco = false } = {}) {
  if (!/^[\w-]{1,40}$/.test(docId)) return null;
  const { docs } = await docsClickUp(env, { cliente });
  const doc = docs.find(d => d.id === docId);
  if (!doc) return null;
  return emCache("doc-v1-" + docId, 300, fresco, async () => {
    const ps = await cliente.get3(`/workspaces/${TEAM}/docs/${docId}/pages`, { max_page_depth: -1, content_format: "text/md" });
    return { doc, lidoEm: agora(), paginas: (Array.isArray(ps) ? ps : ps.pages || []).filter(x => !x.deleted && !x.archived).map(pagina) };
  });
}

/* "07/12/2026" (ou "Semana de 07/12/2026") -> "2026-12-07" */
export function dataDaSemana(nome) {
  const m = String(nome || "").match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  return m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : null;
}
/** A página do empreendimento: a que tem o link do cronograma no texto ou o nome igual ao do cronograma. */
export function paginaDoEmpreendimento(paginas, lista) {
  const nomes = [lista.nome, lista.curto].filter(Boolean).map(norm);
  return paginas.find(p => new RegExp(`/li/${lista.id}(\\b|/|$)`).test(p.conteudo)) || paginas.find(p => nomes.includes(norm(p.nome))) || null;
}

/** Relatórios de IA de um cronograma: as semanas, da mais recente para a mais antiga. */
export async function relatorios(env, lista, { cliente, fresco = false } = {}) {
  const { docs } = await docsClickUp(env, { cliente, fresco });
  const doc = docs.find(d => d.ia);
  if (!doc) return { doc: null, semanas: [] };
  const { paginas } = await paginasDoc(env, doc.id, { cliente, fresco });
  const pag = paginaDoEmpreendimento(paginas, lista);
  if (!pag) return { doc, pagina: null, semanas: [] };
  const semanas = pag.paginas.map(p => ({ id: p.id, nome: p.nome, data: dataDaSemana(p.nome), conteudo: p.conteudo, atualizado: p.atualizado, url: urlDoc(doc.id, p.id) }))
    .sort((a, b) => (b.data || "").localeCompare(a.data || "") || (b.atualizado || 0) - (a.atualizado || 0));
  return { doc, pagina: { id: pag.id, nome: pag.nome, url: urlDoc(doc.id, pag.id) }, semanas };
}

/** Semanas de relatório de IA escritas desde `desde` (para as notificações). */
export async function relatoriosRecentes(env, desde, { cliente } = {}) {
  const { docs } = await docsClickUp(env, { cliente });
  const doc = docs.find(d => d.ia);
  if (!doc) return [];
  const { paginas } = await paginasDoc(env, doc.id, { cliente });
  const ms = Date.parse(desde), out = [];
  for (const p of paginas) for (const s of p.paginas) if (s.atualizado && s.atualizado > ms)
    out.push({ id: `r:${s.id}:${s.atualizado}`, tipo: "ia", em: new Date(s.atualizado).toISOString(), titulo: `${p.nome} · ${s.nome}`, doc: doc.id, pagina: s.id });
  return out;
}
