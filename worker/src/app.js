/* API do aplicativo da área da GPI: estrutura dos cronogramas, tarefas ao vivo do ClickUp (com os campos
   personalizados), perfis de usuário e visualizações salvas. Somente LEITURA do ClickUp. */

import { ClickUp } from "./clickup.js";
import { diaDeMs } from "./motor.js";

/* cliente do ClickUp; no desenvolvimento local (DEV_EMAIL, só em localhost) pode apontar para uma API simulada */
export const clienteApp = (env, local) => new ClickUp(env.CLICKUP_TOKEN || (local ? "dev" : ""), local && env.CLICKUP_BASE ? { base: env.CLICKUP_BASE } : {});

/* pastas de cronogramas lidas pelo aplicativo (iguais às do etapas_sync.py) e a lista de teste */
export const ESTRUTURA = [
  { empresa: "makeit", nome: "Make It", pastas: [
    { id: "901316256175", nome: "Due Diligence" },
    { id: "901316256189", nome: "Incorporação" },
  ] },
  { empresa: "gadens", nome: "Gadens", pastas: [{ id: "901318303880", nome: "Incorporação" }] },
];
export const LISTA_TESTE = { id: "901321778134", nome: "Cronograma para testes PMO", empresa: "makeit" };
const EXCLUI = /\(c[oó]pia\)|c[oó]pia|teste|tempor[aá]rio/i;
const agora = () => new Date().toISOString();

/* "EP | Arena" -> "Arena"; "LIB | Now (Matsu I)" -> "Now (Matsu I)" */
export const nomeCurto = n => String(n || "").split("|").pop().trim();

/* cache do Cloudflare (por data center) para não gastar a cota do ClickUp a cada clique */
async function emCache(chave, segundos, fresco, gerar) {
  const cache = typeof caches !== "undefined" ? caches.default : null;
  const req = new Request("https://cache.gpi.interno/" + encodeURIComponent(chave));
  if (cache && !fresco) { const r = await cache.match(req); if (r) return r.json(); }
  const dados = await gerar();
  if (cache) await cache.put(req, new Response(JSON.stringify(dados), { headers: { "content-type": "application/json", "cache-control": `max-age=${segundos}` } }));
  return dados;
}

export async function estrutura(env, { cliente = null, fresco = false } = {}) {
  return emCache("estrutura-v1", 600, fresco, async () => {
    const cu = cliente;
    const out = [];
    for (const e of ESTRUTURA) {
      const pastas = [];
      for (const p of e.pastas) {
        const d = await cu.get(`/folder/${p.id}/list`, { archived: false });
        const listas = (d.lists || []).filter(l => !EXCLUI.test(l.name))
          .map(l => ({ id: l.id, nome: l.name, curto: nomeCurto(l.name), tarefas: l.task_count ?? null }));
        pastas.push({ ...p, listas });
      }
      out.push({ empresa: e.empresa, nome: e.nome, pastas });
    }
    out.push({ empresa: "teste", nome: "Testes", pastas: [{ id: "teste", nome: "Lista de teste", listas: [{ ...LISTA_TESTE, curto: LISTA_TESTE.nome, tarefas: null }] }] });
    return { lidoEm: agora(), empresas: out };
  });
}

/* a lista precisa estar na estrutura (cronogramas reais ou a lista de teste) */
export function listaNaEstrutura(est, id) {
  for (const e of est.empresas) for (const p of e.pastas) for (const l of p.listas) if (l.id === id) return { ...l, empresa: e.empresa === "teste" ? "makeit" : e.empresa, pasta: p.nome, grupo: e.nome };
  return null;
}

/* ---------- normalização para o aplicativo ---------- */

export function campoDef(c) {
  const ops = c.type_config?.options || [];
  return {
    id: c.id, nome: c.name, tipo: c.type,
    opcoes: ops.map((o, i) => ({ id: o.id, nome: o.name ?? o.label, cor: o.color || null, ordem: o.orderindex ?? i })),
  };
}

export function tarefaApp(t) {
  const campos = {};
  for (const c of t.custom_fields || []) if (c.value !== undefined && c.value !== null && c.value !== "") campos[c.id] = c.value;
  return {
    id: t.id, nome: t.name, pai: t.parent || null, tipo: t.custom_item_id ?? null,
    status: { nome: t.status?.status || "", cor: t.status?.color || null, tipo: t.status?.type || "open" },
    ini: diaDeMs(t.start_date), fim: diaDeMs(t.due_date),
    responsaveis: (t.assignees || []).map(a => ({ id: a.id, nome: a.username || a.email || "", iniciais: a.initials || "", cor: a.color || null, foto: a.profilePicture || null })),
    etiquetas: (t.tags || []).map(g => ({ nome: g.name, bg: g.tag_bg || null, fg: g.tag_fg || null })),
    campos,
    descricao: String(t.text_content || "").slice(0, 6000),
    dependencias: (t.dependencies || []).map(d => ({ tarefa: d.task_id, dependeDe: d.depends_on })),
    criada: t.date_created || null, atualizada: t.date_updated || null, fechada: t.date_closed || null,
    url: t.url || `https://app.clickup.com/t/${t.id}`,
  };
}

/** Lista com status, campos e tarefas (Etapas e subtarefas), lida ao vivo; cache curto de 60 s. */
export async function lista(env, id, { cliente = null, fresco = false } = {}) {
  return emCache("lista-v1-" + id, 60, fresco, async () => {
    const cu = cliente;
    const [info, campos, tarefas] = [await cu.get(`/list/${id}`), await cu.get(`/list/${id}/field`), await cu.tarefasDaLista(id)];
    return {
      lidoEm: agora(),
      lista: { id, nome: info.name, curto: nomeCurto(info.name),
        statuses: (info.statuses || []).map(s => ({ nome: s.status, cor: s.color, tipo: s.type, ordem: s.orderindex })) },
      campos: (campos.fields || []).map(campoDef),
      tarefas: tarefas.map(tarefaApp),
      chamadas: cu.chamadas,
    };
  });
}

/* ---------- perfis ---------- */

export function validarPerfil(b) {
  if (!b || typeof b !== "object") return { erro: "corpo inválido" };
  const nome = String(b.nome || "").trim().slice(0, 80);
  if (!nome) return { erro: "informe o nome" };
  const foto = b.foto ? String(b.foto) : null;
  if (foto && (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(foto) || foto.length > 300000)) return { erro: "foto inválida ou grande demais" };
  const cor = b.cor && /^#[0-9a-f]{6}$/i.test(b.cor) ? b.cor : null;
  return { nome, cargo: String(b.cargo || "").trim().slice(0, 80) || null, cor, foto };
}
export async function perfil(db, email) {
  return db.prepare("SELECT email, nome, cargo, cor, foto, criado_em, atualizado_em FROM usuarios WHERE email = ?").bind(email).first();
}
export async function salvarPerfil(db, email, p) {
  await db.prepare(`INSERT INTO usuarios (email, nome, cargo, cor, foto, criado_em, atualizado_em) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(email) DO UPDATE SET nome = excluded.nome, cargo = excluded.cargo, cor = excluded.cor, foto = excluded.foto, atualizado_em = excluded.atualizado_em`)
    .bind(email, p.nome, p.cargo, p.cor, p.foto, ...Array(2).fill(agora())).run();
  return perfil(db, email);
}
export async function usuarios(db) {
  const { results } = await db.prepare("SELECT email, nome, cargo, cor, foto FROM usuarios ORDER BY nome").all();
  return results;
}

/* ---------- visualizações salvas (compartilhadas) ---------- */

const TIPOS_VIS = ["lista", "gantt"];
export function validarVisualizacao(b) {
  if (!b || typeof b !== "object") return { erro: "corpo inválido" };
  const nome = String(b.nome || "").trim().slice(0, 60);
  if (!nome) return { erro: "informe o nome da visualização" };
  const lista = String(b.lista || "");
  if (!(lista === "*" || /^\d+$/.test(lista))) return { erro: "lista inválida" };
  const tipo = TIPOS_VIS.includes(b.tipo) ? b.tipo : "lista";
  const config = JSON.stringify(b.config || {});
  if (config.length > 20000) return { erro: "configuração grande demais" };
  return { nome, lista, tipo, config };
}
export async function visualizacoes(db, lista) {
  const { results } = await db.prepare("SELECT * FROM visualizacoes WHERE lista = ? OR lista = '*' ORDER BY ordem, id").bind(lista).all();
  return results.map(v => ({ ...v, config: JSON.parse(v.config) }));
}
export async function criarVisualizacao(db, v, email) {
  const ts = agora();
  const r = await db.prepare("INSERT INTO visualizacoes (lista, nome, tipo, config, ordem, criado_por, criado_em, atualizado_por, atualizado_em) VALUES (?, ?, ?, ?, (SELECT COALESCE(MAX(ordem), 0) + 1 FROM visualizacoes WHERE lista = ?), ?, ?, ?, ?) RETURNING *")
    .bind(v.lista, v.nome, v.tipo, v.config, v.lista, email, ts, email, ts).first();
  return { ...r, config: JSON.parse(r.config) };
}
export async function alterarVisualizacao(db, id, v, email) {
  const r = await db.prepare("UPDATE visualizacoes SET nome = ?, tipo = ?, config = ?, atualizado_por = ?, atualizado_em = ? WHERE id = ? RETURNING *")
    .bind(v.nome, v.tipo, v.config, email, agora(), id).first();
  return r ? { ...r, config: JSON.parse(r.config) } : null;
}
export async function excluirVisualizacao(db, id) {
  const r = await db.prepare("DELETE FROM visualizacoes WHERE id = ?").bind(id).run();
  return r.meta?.changes > 0;
}
