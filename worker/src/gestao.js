/* Home e Configurações: administradores, links úteis, cadastro complementar dos empreendimentos (bairro e dados que
   faltam no Painel de Controle), notificações e o registro das alterações de configuração.
   Nada aqui escreve no ClickUp. */

import { emCache } from "./app.js";
import { diaDeMs, somaDias } from "./motor.js";

const agora = () => new Date().toISOString();
const texto = (v, max) => { const s = String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max); return s || null; };

/* ---------- administradores ---------- */
const lista = s => String(s || "").split(",").map(x => x.trim().toLowerCase()).filter(Boolean);
/** Administrador: e-mail no segredo ADMINS (definido na Cloudflare, fora do repositório) ou marcado no app. */
export async function ehAdmin(env, email, db = env.DB) {
  if (!email) return false;
  if (lista(env.ADMINS).includes(email) || (env.DEV_EMAIL && String(env.DEV_EMAIL).toLowerCase() === email)) return true;
  const r = await db.prepare("SELECT admin FROM usuarios WHERE email = ?").bind(email).first();
  return !!r?.admin;
}
/** Lista de usuários com o papel efetivo: admin (no app ou fixo pelo segredo ADMINS) e fixo. */
export function marcarAdmins(env, us) {
  const fixos = [...lista(env.ADMINS), ...lista(env.DEV_EMAIL)];
  return us.map(u => ({ ...u, admin: !!u.admin || fixos.includes(u.email), fixo: fixos.includes(u.email) }));
}
export async function admins(env, db = env.DB) {
  const { results } = await db.prepare("SELECT email FROM usuarios WHERE admin = 1").all();
  return [...new Set([...lista(env.ADMINS), ...results.map(r => r.email)])];
}
export async function definirAdmin(env, alvo, valor, email, db = env.DB) {
  const u = await db.prepare("SELECT email, admin FROM usuarios WHERE email = ?").bind(alvo).first();
  if (!u) return { status: 404, erro: "usuário não encontrado" };
  if (lista(env.ADMINS).includes(alvo) && !valor) return { status: 400, erro: "este administrador é fixo (definido na Cloudflare)" };
  if (!valor && alvo === email && (await admins(env, db)).length <= 1) return { status: 400, erro: "você é o único administrador" };
  await db.prepare("UPDATE usuarios SET admin = ? WHERE email = ?").bind(valor ? 1 : 0, alvo).run();
  await log(db, email, "admin", alvo, { admin: !!u.admin }, { admin: valor });
  return { status: 200, ok: true };
}

/* ---------- registro das alterações de configuração ---------- */
export async function log(db, email, tipo, ref, antes, depois) {
  await db.prepare("INSERT INTO config_log (em, email, tipo, ref, antes, depois) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(agora(), email, tipo, ref == null ? null : String(ref), antes == null ? null : JSON.stringify(antes), depois == null ? null : JSON.stringify(depois)).run();
}
export async function historicoConfig(db, limite = 100) {
  const { results } = await db.prepare("SELECT * FROM config_log ORDER BY id DESC LIMIT ?").bind(limite).all();
  return results.map(r => ({ ...r, antes: r.antes ? JSON.parse(r.antes) : null, depois: r.depois ? JSON.parse(r.depois) : null }));
}

/* ---------- links úteis ---------- */
export function validarLink(b) {
  if (!b || typeof b !== "object") return { erro: "corpo inválido" };
  const nome = texto(b.nome, 60), url = String(b.url || "").trim();
  if (!nome) return { erro: "informe o nome" };
  if (!/^https:\/\/[^\s"'<>]+$/i.test(url) || url.length > 600) return { erro: "o endereço precisa começar com https://" };
  const empresa = ["makeit", "gadens"].includes(b.empresa) ? b.empresa : null;
  const sigla = texto(b.sigla, 3)?.toUpperCase() || nome.split(/\s+/).map(p => p[0]).join("").slice(0, 2).toUpperCase();
  return { nome, url, descricao: texto(b.descricao, 80), sigla, empresa };
}
export async function links(db) {
  const { results } = await db.prepare("SELECT * FROM links ORDER BY ordem, id").all();
  return results;
}
export async function criarLink(db, v, email) {
  const ts = agora();
  const r = await db.prepare("INSERT INTO links (nome, url, descricao, sigla, empresa, ordem, criado_por, criado_em, atualizado_por, atualizado_em) VALUES (?, ?, ?, ?, ?, (SELECT COALESCE(MAX(ordem), 0) + 1 FROM links), ?, ?, ?, ?) RETURNING *")
    .bind(v.nome, v.url, v.descricao, v.sigla, v.empresa, email, ts, email, ts).first();
  await log(db, email, "link", r.id, null, v);
  return r;
}
export async function alterarLink(db, id, v, email) {
  const antes = await db.prepare("SELECT * FROM links WHERE id = ?").bind(id).first();
  if (!antes) return null;
  const r = await db.prepare("UPDATE links SET nome = ?, url = ?, descricao = ?, sigla = ?, empresa = ?, atualizado_por = ?, atualizado_em = ? WHERE id = ? RETURNING *")
    .bind(v.nome, v.url, v.descricao, v.sigla, v.empresa, email, agora(), id).first();
  await log(db, email, "link", id, { nome: antes.nome, url: antes.url, descricao: antes.descricao, sigla: antes.sigla, empresa: antes.empresa }, v);
  return r;
}
export async function excluirLink(db, id, email) {
  const antes = await db.prepare("SELECT * FROM links WHERE id = ?").bind(id).first();
  if (!antes) return false;
  await db.prepare("DELETE FROM links WHERE id = ?").bind(id).run();
  await log(db, email, "link", id, { nome: antes.nome, url: antes.url, descricao: antes.descricao, sigla: antes.sigla, empresa: antes.empresa }, null);
  return true;
}
/** Nova ordem: lista de IDs na ordem desejada. */
export async function ordenarLinks(db, ids, email) {
  if (!Array.isArray(ids) || !ids.every(Number.isInteger)) return false;
  await db.batch(ids.map((id, i) => db.prepare("UPDATE links SET ordem = ? WHERE id = ?").bind(i + 1, id)));
  await log(db, email, "links-ordem", null, null, ids);
  return true;
}

/* ---------- cadastro complementar dos empreendimentos ---------- */
export function validarCadastro(b) {
  if (!b || typeof b !== "object") return { erro: "corpo inválido" };
  const uh = b.uh === "" || b.uh == null ? null : Number(b.uh);
  if (uh !== null && !(Number.isInteger(uh) && uh > 0 && uh < 100000)) return { erro: "número de UH inválido" };
  return { bairro: texto(b.bairro, 80), cidade: texto(b.cidade, 80), linha: texto(b.linha, 60), uh };
}
export async function cadastros(db) {
  const { results } = await db.prepare("SELECT * FROM cadastros").all();
  return results;
}
export async function salvarCadastro(db, listaId, v, email) {
  const antes = await db.prepare("SELECT bairro, cidade, linha, uh FROM cadastros WHERE lista = ?").bind(listaId).first();
  if (!v.bairro && !v.cidade && !v.linha && v.uh == null) await db.prepare("DELETE FROM cadastros WHERE lista = ?").bind(listaId).run();
  else await db.prepare(`INSERT INTO cadastros (lista, bairro, cidade, linha, uh, atualizado_por, atualizado_em) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(lista) DO UPDATE SET bairro = excluded.bairro, cidade = excluded.cidade, linha = excluded.linha, uh = excluded.uh, atualizado_por = excluded.atualizado_por, atualizado_em = excluded.atualizado_em`)
    .bind(listaId, v.bairro, v.cidade, v.linha, v.uh, email, agora()).run();
  await log(db, email, "cadastro", listaId, antes || null, v);
  return { lista: listaId, ...v };
}
/**
 * Empreendimentos do Painel + cadastro do app (vale por cima) + cronogramas da estrutura que não estão no Painel.
 * `estr` é a lista plana de cronogramas da estrutura: [{ id, curto, empresa }].
 */
export function juntarEmpreendimentos(painel, cads, estr = []) {
  const porLista = new Map(painel.map(e => [e.lista, { ...e, origem: "painel" }]));
  for (const l of estr) if (!porLista.has(l.id) && l.empresa !== "teste" && l.empresa !== "padrao") porLista.set(l.id, { lista: l.id, nome: l.curto, empresa: l.empresa, cidade: null, bairro: null, linha: null, uh: null, fase: null, faseNome: null, grupo: null, origem: "estrutura" });
  for (const c of cads) {
    const e = porLista.get(c.lista); if (!e) continue;
    const cad = {};
    for (const k of ["bairro", "cidade", "linha", "uh"]) if (c[k] != null && c[k] !== "") { cad[k] = e[k] ?? null; e[k] = c[k]; }
    e.cadastro = { campos: Object.keys(cad), painel: cad, por: c.atualizado_por, em: c.atualizado_em };
  }
  return [...porLista.values()];
}

/* ---------- notificações ---------- */
const JANELA = 14; // dias
const hojeSP = () => diaDeMs(Date.now());

/** Etapas cujo término mudou de um retrato diário para o seguinte (retratos em historico/etapas-AAAA-MM-DD.json). */
export function mudancasDeTermino(retratos, etapas) {
  const out = [];
  for (let i = 1; i < retratos.length; i++) {
    const [dia0, a] = retratos[i - 1], [dia, b] = retratos[i];
    const porLista = new Map();
    for (const [id, e] of etapas) {
      if (!(id in a) || !(id in b) || a[id] === b[id]) continue;
      if (!porLista.has(e.lista)) porLista.set(e.lista, []);
      porLista.get(e.lista).push({ tarefa: id, nome: e.nome, antes: a[id], depois: b[id] });
    }
    for (const [l, its] of porLista) {
      const e = etapas.get(its[0].tarefa);
      out.push({ id: `t:${l}:${dia}`, tipo: "termino", em: `${dia}T09:17:00.000Z`, desde: dia0, lista: l, listaNome: e.listaNome, co: e.co, itens: its });
    }
  }
  return out;
}

async function json(url) {
  const r = await fetch(url, { cf: { cacheTtl: 600 } });
  return r.ok ? r.json() : null;
}
/** Mudanças de término das Etapas nos últimos dias, dos retratos diários publicados com o Painel; cache de 1 h. */
export async function terminosRecentes(fonte, { dias = JANELA } = {}) {
  const hoje = hojeSP();
  return emCache("notif-termos-v1-" + hoje, 3600, false, async () => {
    const dados = (await Promise.all(["makeit", "gadens"].map(co => json(`${fonte}/registro/dados-${co}.json`)))).filter(Boolean);
    const etapas = new Map();
    for (const d of dados) for (const l of d.listas || []) for (const e of l.etapas || [])
      etapas.set(e.id, { nome: e.name, lista: l.id, listaNome: l.short || l.name, co: d.co });
    const datas = Array.from({ length: dias + 1 }, (_, i) => somaDias(hoje, i - dias));
    const retratos = (await Promise.all(datas.map(async dia => { const r = await json(`${fonte}/historico/etapas-${dia}.json`).catch(() => null); return r?.t ? [dia, r.t] : null; }))).filter(Boolean);
    return mudancasDeTermino(retratos, etapas);
  });
}

/** Avisos dos últimos dias para uma pessoa (sem as ações dela mesma), do mais novo ao mais antigo. */
export async function notificacoes(env, email, { fonte, db = env.DB, relatoriosIA = async () => [] } = {}) {
  const desde = new Date(Date.now() - JANELA * 86400e3).toISOString();
  const [termos, alts, docs, ia, lida] = await Promise.all([
    terminosRecentes(fonte).catch(() => []),
    db.prepare(`SELECT lote, MIN(em) AS em, email, lista, COUNT(*) AS n, GROUP_CONCAT(DISTINCT campo) AS campos, MIN(nome) AS nome, SUM(ok) AS ok
      FROM alteracoes WHERE em > ? AND email != ? GROUP BY lote ORDER BY em DESC LIMIT 100`).bind(desde, email).all().then(r => r.results),
    db.prepare(`SELECT id, tipo, titulo, lista, criado_por, criado_em, atualizado_por, atualizado_em FROM documentos
      WHERE apagado_em IS NULL AND atualizado_em > ? AND atualizado_por != ? ORDER BY atualizado_em DESC LIMIT 100`).bind(desde, email).all().then(r => r.results),
    relatoriosIA(desde).catch(() => []),
    db.prepare("SELECT notificacoes_em FROM leituras WHERE email = ?").bind(email).first(),
  ]);
  const itens = [
    ...termos.filter(t => t.em > desde),
    ...alts.map(a => ({ id: "a:" + a.lote, tipo: "app", em: a.em, quem: a.email, lista: a.lista, n: a.n, campos: String(a.campos || "").split(","), nome: a.nome, erro: a.ok < a.n })),
    ...docs.map(d => ({ id: `d:${d.id}:${d.atualizado_em}`, tipo: "doc", em: d.atualizado_em, quem: d.atualizado_por, doc: d.id, docTipo: d.tipo, titulo: d.titulo, lista: d.lista, novo: d.criado_em === d.atualizado_em })),
    ...ia,
  ].sort((a, b) => b.em.localeCompare(a.em));
  const vistoEm = lida?.notificacoes_em || desde;
  return { vistoEm, novas: itens.filter(i => i.em > vistoEm).length, itens: itens.slice(0, 150) };
}
export async function marcarVistas(db, email, em = agora()) {
  await db.prepare("INSERT INTO leituras (email, notificacoes_em) VALUES (?, ?) ON CONFLICT(email) DO UPDATE SET notificacoes_em = excluded.notificacoes_em").bind(email, em).run();
}

/* ---------- rotinas e retratos ---------- */
/** Retratos diários e semanais guardados no repositório (pasta historico), pela API pública do GitHub; cache de 1 h. */
export async function retratos({ fresco = false } = {}) {
  return emCache("retratos-v1", 3600, fresco, async () => {
    const r = await fetch("https://api.github.com/repos/ewmr/dashboard_incorporacao/contents/historico", { headers: { "User-Agent": "gpi-worker", Accept: "application/vnd.github+json" } });
    if (!r.ok) throw new Error("GitHub " + r.status);
    const itens = (await r.json()).filter(f => f.type === "file" && /\.json$/.test(f.name)).map(f => {
      const m = f.name.match(/^(.*?)-(\d{4}-\d{2}-\d{2})\.json$/);
      return m ? { tipo: m[1], dia: m[2], tamanho: f.size } : null;
    }).filter(Boolean);
    return { lidoEm: agora(), itens };
  });
}
