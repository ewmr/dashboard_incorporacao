/* API do aplicativo da área da GPI: estrutura dos cronogramas, tarefas ao vivo do ClickUp (com os campos
   personalizados), perfis de usuário, visualizações salvas e a gravação de datas e vínculos feita pelo Gantt
   (só nas listas liberadas em LISTAS_PERMITIDAS; hoje, só a lista de teste). */

import { ClickUp, CAMPOS_TRAVADOS } from "./clickup.js";
import { diaDeMs, msDeDia, ehDia, lerPredecessoras, lerDuracao } from "./motor.js";
import { CAMPOS, NOMES_PROIBIDOS } from "./config.js";

/* cliente do ClickUp; no desenvolvimento local (DEV_EMAIL, só em localhost) pode apontar para uma API simulada */
export const clienteApp = (env, local) => new ClickUp(env.CLICKUP_TOKEN || (local ? "dev" : ""), { ...(local && env.CLICKUP_BASE ? { base: env.CLICKUP_BASE } : {}), camposGravaveis: [env.CAMPO_DURACAO] });

/* pastas de cronogramas lidas pelo aplicativo (iguais às do etapas_sync.py) e a lista de teste */
export const ESTRUTURA = [
  { empresa: "makeit", nome: "Make It", pastas: [
    { id: "901316256175", nome: "Due Diligence" },
    { id: "901316256189", nome: "Incorporação" },
  ] },
  { empresa: "gadens", nome: "Gadens", pastas: [{ id: "901318303880", nome: "Incorporação" }] },
];
/* cronogramas padrão (espaço da GPI): abertos em modo rascunho, as edições ficam só no aplicativo (src/rascunho.js) */
export const PASTAS_PADRAO = [
  { id: "901317865156", nome: "Make It", empresa: "makeit" },
  { id: "901317865215", nome: "Gadens", empresa: "gadens" },
];
export const LISTA_TESTE = { id: "901321778134", nome: "Cronograma para testes PMO", empresa: "makeit" };
const EXCLUI = /\(c[oó]pia\)|c[oó]pia|teste|tempor[aá]rio/i;
const agora = () => new Date().toISOString();

/* "EP | Arena" -> "Arena"; "LIB | Now (Matsu I)" -> "Now (Matsu I)" */
export const nomeCurto = n => String(n || "").split("|").pop().trim();

/* cache do Cloudflare (por data center) para não gastar a cota do ClickUp a cada clique */
export async function emCache(chave, segundos, fresco, gerar) {
  const cache = typeof caches !== "undefined" ? caches.default : null;
  const req = new Request("https://cache.gpi.interno/" + encodeURIComponent(chave));
  if (cache && !fresco) { const r = await cache.match(req); if (r) return r.json(); }
  const dados = await gerar();
  if (cache) await cache.put(req, new Response(JSON.stringify(dados), { headers: { "content-type": "application/json", "cache-control": `max-age=${segundos}` } }));
  return dados;
}

export async function apagarCache(chave) {
  if (typeof caches === "undefined") return;
  await caches.default.delete(new Request("https://cache.gpi.interno/" + encodeURIComponent(chave))).catch(() => {});
}

export async function estrutura(env, { cliente = null, fresco = false } = {}) {
  return emCache("estrutura-v2", 600, fresco, async () => {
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
    const padrao = [];
    for (const p of PASTAS_PADRAO) {
      const d = await cu.get(`/folder/${p.id}/list`, { archived: false }).catch(() => ({ lists: [] }));
      padrao.push({ ...p, listas: (d.lists || []).map(l => ({ id: l.id, nome: l.name, curto: nomeCurto(l.name), tarefas: l.task_count ?? null })) });
    }
    out.push({ empresa: "padrao", nome: "Cronogramas padrão", pastas: padrao });
    out.push({ empresa: "teste", nome: "Testes", pastas: [{ id: "teste", nome: "Lista de teste", listas: [{ ...LISTA_TESTE, curto: LISTA_TESTE.nome, tarefas: null }] }] });
    return { lidoEm: agora(), empresas: out };
  });
}

/* a lista precisa estar na estrutura (cronogramas reais ou a lista de teste) */
export function listaNaEstrutura(est, id) {
  for (const e of est.empresas) for (const p of e.pastas) for (const l of p.listas) if (l.id === id) return { ...l, empresa: e.empresa === "teste" ? "makeit" : e.empresa === "padrao" ? p.empresa : e.empresa, pasta: p.nome, grupo: e.nome, rascunho: e.empresa === "padrao" };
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
  return emCache("lista-v2-" + id, 60, fresco, async () => {
    const cu = cliente;
    const [info, campos, tarefas] = [await cu.get(`/list/${id}`), await cu.get(`/list/${id}/field`), await cu.tarefasDaLista(id)];
    return {
      lidoEm: agora(),
      lista: { id, nome: info.name, curto: nomeCurto(info.name),
        statuses: (info.statuses || []).map(s => ({ nome: s.status, cor: s.color, tipo: s.type, ordem: s.orderindex })) },
      campos: (campos.fields || []).map(campoDef).map(c => ({ ...c, editavel: campoEditavel(c, env) })),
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
  return db.prepare("SELECT email, nome, cargo, cor, foto, tema, criado_em, atualizado_em FROM usuarios WHERE email = ?").bind(email).first();
}
export async function salvarPerfil(db, email, p) {
  await db.prepare(`INSERT INTO usuarios (email, nome, cargo, cor, foto, criado_em, atualizado_em) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(email) DO UPDATE SET nome = excluded.nome, cargo = excluded.cargo, cor = excluded.cor, foto = excluded.foto, atualizado_em = excluded.atualizado_em`)
    .bind(email, p.nome, p.cargo, p.cor, p.foto, ...Array(2).fill(agora())).run();
  return perfil(db, email);
}
/* tema do usuário: cor de destaque (hex) e modo claro/escuro/automático; só grava se o perfil já existir */
export function validarTema(b) {
  const acento = b && /^#[0-9a-f]{6}$/i.test(b.acento || "") ? b.acento.toUpperCase() : null;
  const modo = ["claro", "escuro", "auto"].includes(b?.modo) ? b.modo : "auto";
  return acento ? { acento, modo } : { erro: "cor inválida" };
}
export async function salvarTema(db, email, t) {
  await db.prepare("UPDATE usuarios SET tema = ? WHERE email = ?").bind(JSON.stringify(t), email).run();
  return t;
}
export async function usuarios(db) {
  const { results } = await db.prepare("SELECT email, nome, cargo, cor, foto, admin, criado_em FROM usuarios ORDER BY nome").all();
  return results;
}

/* ---------- visualizações salvas (compartilhadas) ---------- */

const TIPOS_VIS = ["lista", "gantt", "quadro", "vinculos"];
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

/* ---------- alterações feitas pelo Gantt (datas e vínculos) ---------- */

export const MAX_ALTERACOES = 60;
/** corpo: {lista, base: {id: date_updated lido}, alteracoes: [{id, ini?, fim?, predecessoras?, motivo?}]} */
export function validarAlteracoes(b, { max = MAX_ALTERACOES } = {}) {
  if (!b || typeof b !== "object" || !Array.isArray(b.alteracoes)) return { erro: "corpo inválido" };
  const lista = String(b.lista || "");
  if (!/^\d+$/.test(lista)) return { erro: "lista inválida" };
  if (!b.alteracoes.length) return { erro: "nenhuma alteração" };
  if (b.alteracoes.length > max) return { erro: `no máximo ${max} tarefas por vez` };
  const base = b.base && typeof b.base === "object" ? b.base : {};
  const vistas = new Set(), alteracoes = [];
  for (const a of b.alteracoes) {
    const id = String(a?.id || "");
    if (!/^[a-z0-9]+$/.test(id)) return { erro: "ID de tarefa inválido" };
    if (vistas.has(id)) return { erro: "tarefa repetida: " + id };
    vistas.add(id);
    const x = { id, motivo: ["direta", "vinculo", "bloco"].includes(a.motivo) ? a.motivo : "direta" };
    for (const c of ["ini", "fim"]) if (a[c] !== undefined) { if (!ehDia(a[c])) return { erro: `data inválida em ${id}` }; x[c] = a[c]; }
    if (x.ini && x.fim && x.fim < x.ini) return { erro: `término antes do início em ${id}` };
    if (a.predecessoras !== undefined) {
      const txt = String(a.predecessoras);
      if (txt.length > 600) return { erro: "campo de predecessoras longo demais" };
      const lido = lerPredecessoras(txt);
      if (lido.erros.length) return { erro: `predecessoras inválidas em ${id}: ${lido.erros[0].erro}` };
      if (lido.vinculos.some(v => v.id === id)) return { erro: `a tarefa ${id} não pode depender de si mesma` };
      x.predecessoras = txt.trim();
    }
    if (a.status !== undefined) {
      const st = String(a.status).trim();
      if (!st || st.length > 60) return { erro: `status inválido em ${id}` };
      x.status = st;
    }
    if (a.duracao !== undefined) {
      const d = String(a.duracao).trim();
      if (d && !lerDuracao(d)) return { erro: `duração inválida em ${id} (use 15d ou 15du)` };
      x.duracao = d;
    }
    if (["ini", "fim", "predecessoras", "status", "duracao"].every(k => x[k] === undefined)) return { erro: `nada a alterar em ${id}` };
    if (base[id] === undefined) return { erro: `falta a versão lida da tarefa ${id}` };
    alteracoes.push(x);
  }
  return { lista, base, alteracoes };
}

const valorCampo = (t, id) => { const v = (t.custom_fields || []).find(c => c.id === id)?.value; return v == null ? "" : String(v); };

/**
 * Aplica as alterações no ClickUp com segurança:
 * 1. relê a lista e recusa tudo se alguma tarefa mudou depois da leitura do usuário (ninguém sobrescreve ninguém);
 * 2. grava só o que é diferente do ClickUp (datas mantêm o horário original);
 * 3. relê a lista e confere tarefa por tarefa; cada alteração vai para o D1 com o resultado da conferência.
 */
export async function aplicarAlteracoes(env, v, email, { cliente, db = env.DB } = {}) {
  const cu = cliente;
  const cruas = new Map((await cu.tarefasDaLista(v.lista)).map(t => [t.id, t]));
  const fora = v.alteracoes.filter(a => !cruas.has(a.id)).map(a => a.id);
  if (fora.length) return { status: 400, erro: "tarefa fora deste cronograma: " + fora.join(", ") };
  const conflitos = v.alteracoes.filter(a => String(cruas.get(a.id).date_updated || "") !== String(v.base[a.id] ?? ""))
    .map(a => ({ id: a.id, nome: cruas.get(a.id).name }));
  if (conflitos.length) return { status: 409, erro: "alguém alterou estas tarefas no ClickUp depois da sua leitura", conflitos };

  /* status: só os do próprio cronograma; duração: só se o campo estiver configurado */
  let statuses = null;
  if (v.alteracoes.some(a => a.status !== undefined)) {
    statuses = ((await cu.get(`/list/${v.lista}`)).statuses || []).map(s => s.status);
    const ruim = v.alteracoes.find(a => a.status !== undefined && !statuses.some(s => s.toLowerCase() === a.status.toLowerCase()));
    if (ruim) return { status: 400, erro: `status "${ruim.status}" não existe neste cronograma` };
  }
  if (v.alteracoes.some(a => a.duracao !== undefined) && !env.CAMPO_DURACAO) return { status: 400, erro: "campo de duração não configurado" };

  const lote = crypto.randomUUID(), em = new Date().toISOString(), registros = [];
  for (const a of v.alteracoes) {
    const t = cruas.get(a.id), atual = { ini: diaDeMs(t.start_date), fim: diaDeMs(t.due_date), predecessoras: valorCampo(t, CAMPOS.predecessoras),
      status: t.status?.status || "", duracao: env.CAMPO_DURACAO ? valorCampo(t, env.CAMPO_DURACAO) : "" };
    const corpo = {};
    const mudaSt = a.status !== undefined && a.status.toLowerCase() !== atual.status.toLowerCase();
    if (mudaSt) corpo.status = statuses.find(s => s.toLowerCase() === a.status.toLowerCase());
    if (a.ini !== undefined && a.ini !== atual.ini) corpo.start_date = msDeDia(a.ini, t.start_date || t.due_date);
    if (a.fim !== undefined && a.fim !== atual.fim) corpo.due_date = msDeDia(a.fim, t.due_date || t.start_date);
    const novoIni = a.ini ?? atual.ini, novoFim = a.fim ?? atual.fim;
    const regs = [];
    if (corpo.start_date) regs.push({ campo: "ini", antes: atual.ini, depois: a.ini });
    if (corpo.due_date) regs.push({ campo: "fim", antes: atual.fim, depois: a.fim });
    const mudaPred = a.predecessoras !== undefined && a.predecessoras !== atual.predecessoras.trim();
    if (mudaPred) regs.push({ campo: "predecessoras", antes: atual.predecessoras, depois: a.predecessoras });
    if (mudaSt) regs.push({ campo: "status", antes: atual.status, depois: corpo.status });
    const mudaDur = a.duracao !== undefined && a.duracao !== atual.duracao.trim();
    if (mudaDur) regs.push({ campo: "duracao", antes: atual.duracao, depois: a.duracao });
    let erro = null;
    if (novoIni && novoFim && novoFim < novoIni) erro = "término ficaria antes do início";
    else {
      try {
        if (Object.keys(corpo).length) await cu.put(`/task/${a.id}`, corpo);
        if (mudaPred) await cu.campo(a.id, CAMPOS.predecessoras, a.predecessoras);
        if (mudaDur) await cu.campo(a.id, env.CAMPO_DURACAO, a.duracao);
      } catch (e) { erro = String(e.message || e).slice(0, 300); }
    }
    for (const r of regs) registros.push({ ...r, tarefa: a.id, nome: t.name, motivo: a.motivo, erro });
  }

  /* conferência: relê do ClickUp (e já devolve a lista atualizada para a tela) */
  const fresca = await lista(env, v.lista, { cliente: cu, fresco: true });
  const porId = new Map(fresca.tarefas.map(t => [t.id, t]));
  for (const r of registros) {
    const t = porId.get(r.tarefa);
    r.lido = !t ? null : r.campo === "predecessoras" ? (t.campos[CAMPOS.predecessoras] || "") : r.campo === "status" ? t.status.nome
      : r.campo === "duracao" ? (t.campos[env.CAMPO_DURACAO] || "") : t[r.campo];
    r.ok = !r.erro && String(r.lido ?? "").trim().toLowerCase() === String(r.depois ?? "").trim().toLowerCase();
  }
  if (db && registros.length) {
    await db.batch(registros.map(r => db.prepare("INSERT INTO alteracoes (lote, em, email, lista, tarefa, nome, campo, antes, depois, motivo, ok, erro) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(lote, em, email, v.lista, r.tarefa, r.nome, r.campo, r.antes ?? null, r.depois ?? null, r.motivo, r.ok ? 1 : 0, r.erro)));
  }
  return { status: 200, lote, gravadas: registros.filter(r => r.ok).length, falhas: registros.filter(r => !r.ok), registros, lista: fresca };
}

export async function historicoAlteracoes(db, { tarefa, lista, limite = 200 }) {
  const { results } = tarefa
    ? await db.prepare("SELECT * FROM alteracoes WHERE tarefa = ? ORDER BY id DESC LIMIT ?").bind(tarefa, limite).all()
    : await db.prepare("SELECT * FROM alteracoes WHERE lista = ? ORDER BY id DESC LIMIT ?").bind(lista, limite).all();
  return results;
}

/* ---------- empreendimentos: dados do painel (dados.json, publicado pela rotina diária) ---------- */
/* fase tática (EP, AP...) e estratégica (agrupamento da gaveta de cronogramas), como no Painel de Controle */
export const FASE_TATICA = { DUE: "Due Diligence", EP: "Estudo Preliminar", AP: "Anteprojeto", ALV: "Aprovação / Alvará", LAN: "Liberação p/ Lançamento", LIB: "Liberação para Obra", OBR: "Em obra", ENT: "Entrega" };
export const faseEstrategica = f => !f ? null : f === "DUE" ? "DUE" : ["EP", "AP", "ALV", "LAN"].includes(f) ? "DEV" : f;

/* "Rua X, 362, Portão, Curitiba - PR, 81320" -> "Portão" (a parte antes de "Cidade - UF") */
export function bairroDoEndereco(end, cidade) {
  const p = String(end || "").split(",").map(s => s.trim()).filter(Boolean);
  const i = p.findIndex(s => /\s-\s?[A-Z]{2}$/.test(s) || (cidade && s.toLowerCase().startsWith(cidade.toLowerCase())));
  const b = i > 0 ? p[i - 1] : null;
  return b && !/^\d/.test(b) && !/^(rua|av|avenida|r\.|al\.|alameda|rodovia|estrada)\b/i.test(b) ? b : null;
}

export function empreendimentosDoPainel(dados) {
  return (dados?.empreendimentos || []).filter(e => e.lista_id).map(e => {
    const vig = (e.viabilidades || []).find(v => v.situacao === "Vigente") || (e.viabilidades || []).at(-1);
    return {
      lista: String(e.lista_id), nome: e.nome, sigla: e.sigla || null, empresa: /gadens/i.test(e.incorporadora || "") ? "gadens" : "makeit",
      cidade: e.cidade || null, bairro: e.bairro || bairroDoEndereco(e.endereco, e.cidade), linha: e.linha || null,
      uh: vig?.unidades ? Math.round(vig.unidades) : null, fase: e.fase || null, faseNome: FASE_TATICA[e.fase] || null, grupo: faseEstrategica(e.fase),
    };
  });
}

export async function empreendimentos(fonte, { fresco = false } = {}) {
  return emCache("empreendimentos-v1", 900, fresco, async () => {
    const r = await fetch(fonte + "/dados.json", { cf: { cacheTtl: 300 } });
    if (!r.ok) throw new Error("dados do painel indisponíveis (HTTP " + r.status + ")");
    return empreendimentosDoPainel(await r.json());
  });
}

/* ---------- edição geral: etiquetas, responsáveis, status e campos personalizados (uma alteração por vez) ---------- */

/* tipos de campo editáveis no aplicativo; fórmulas, pessoas, tarefas, anexos e localização ficam só para leitura */
export const TIPOS_EDITAVEIS = ["drop_down", "labels", "short_text", "text", "number", "currency", "date", "checkbox", "url", "email"];
/* campos que o aplicativo trata em outro lugar (Gantt) ou que só a rotina mantém */
const CAMPOS_DO_GANTT = id => id === CAMPOS.predecessoras || id === CAMPOS.duracao;

/** O campo pode ser editado pela edição geral? (nunca LB, código, BASELINE_*, Classes datas Marco, campos da rotina) */
export function campoEditavel(def, env = {}) {
  if (!def || !TIPOS_EDITAVEIS.includes(def.tipo)) return false;
  if (CAMPOS_TRAVADOS.has(def.id) || CAMPOS_DO_GANTT(def.id) || def.id === env.CAMPO_DURACAO) return false;
  return !NOMES_PROIBIDOS.some(re => re.test(String(def.nome || "").trim()));
}

/** Etiquetas do espaço e membros com acesso ao cronograma (para os seletores); cache de 10 min. */
export async function opcoesLista(env, id, { cliente, fresco = false } = {}) {
  return emCache("opcoes-v1-" + id, 600, fresco, async () => {
    const info = await cliente.get(`/list/${id}`);
    const [membros, tags] = [await cliente.get(`/list/${id}/member`).catch(() => ({ members: [] })),
      info.space?.id ? await cliente.get(`/space/${info.space.id}/tag`).catch(() => ({ tags: [] })) : { tags: [] }];
    return {
      membros: (membros.members || []).map(a => ({ id: a.id, nome: a.username || a.email || "", email: a.email || null, iniciais: a.initials || "", cor: a.color || null, foto: a.profilePicture || null }))
        .sort((a, b) => a.nome.localeCompare(b.nome, "pt")),
      etiquetas: (tags.tags || []).map(g => ({ nome: g.name, bg: g.tag_bg || null, fg: g.tag_fg || null })).sort((a, b) => a.nome.localeCompare(b.nome, "pt")),
    };
  });
}

/** corpo: {lista, tarefa, base (date_updated lido), op: {tipo: "etiqueta"|"responsavel"|"status"|"campo", ...}} */
export function validarEdicao(b) {
  if (!b || typeof b !== "object" || !b.op || typeof b.op !== "object") return { erro: "corpo inválido" };
  const lista = String(b.lista || ""), tarefa = String(b.tarefa || ""), op = b.op;
  if (!/^\d+$/.test(lista)) return { erro: "lista inválida" };
  if (!/^[a-z0-9]+$/.test(tarefa)) return { erro: "ID de tarefa inválido" };
  const base = b.base == null ? null : String(b.base);
  if (op.tipo === "etiqueta" || op.tipo === "responsavel") {
    if (!["add", "rem"].includes(op.acao)) return { erro: "ação inválida" };
    if (op.tipo === "etiqueta") {
      const nome = String(op.nome || "").trim();
      if (!nome || nome.length > 60) return { erro: "etiqueta inválida" };
      return { lista, tarefa, base, op: { tipo: "etiqueta", acao: op.acao, nome } };
    }
    const id = Number(op.id);
    if (!Number.isInteger(id) || id <= 0) return { erro: "responsável inválido" };
    return { lista, tarefa, base, op: { tipo: "responsavel", acao: op.acao, id } };
  }
  if (base == null) return { erro: "falta a versão lida da tarefa" };
  if (op.tipo === "status") {
    const nome = String(op.nome || "").trim();
    if (!nome || nome.length > 60) return { erro: "status inválido" };
    return { lista, tarefa, base, op: { tipo: "status", nome } };
  }
  if (op.tipo === "campo") {
    const campo = String(op.campo || "");
    if (!/^[\w-]{6,64}$/.test(campo)) return { erro: "campo inválido" };
    if (op.valor !== null && op.valor !== undefined && JSON.stringify(op.valor).length > 4000) return { erro: "valor grande demais" };
    return { lista, tarefa, base, op: { tipo: "campo", campo, valor: op.valor ?? null } };
  }
  if (op.tipo === "pai") {
    const pai = String(op.pai || "");
    if (!/^[a-z0-9]+$/.test(pai) || pai === tarefa) return { erro: "tarefa mãe inválida" };
    return { lista, tarefa, base, op: { tipo: "pai", pai } };
  }
  return { erro: "tipo de edição desconhecido" };
}

/**
 * Valor digitado -> formato do ClickUp, para cada tipo editável. Devolve {valor, semHorario?, texto} ou {erro}.
 * `texto` é a forma legível guardada no histórico e usada na conferência.
 */
export function valorParaClickUp(def, v) {
  if (v === null || v === "" || (Array.isArray(v) && !v.length)) return { valor: null, texto: "" };
  const op = id => def.opcoes.find(o => o.id === id);
  switch (def.tipo) {
    case "drop_down": { const o = op(String(v)); return o ? { valor: o.id, texto: o.nome } : { erro: "opção inexistente" }; }
    case "labels": {
      const ids = (Array.isArray(v) ? v : [v]).map(String);
      if (ids.some(i => !op(i))) return { erro: "opção inexistente" };
      return { valor: [...new Set(ids)], texto: [...new Set(ids)].map(i => op(i).nome).sort().join(", ") };
    }
    case "short_text": case "text": { const t = String(v).trim(); return t.length > 3000 ? { erro: "texto longo demais" } : { valor: t, texto: t }; }
    case "url": { const t = String(v).trim(); return /^https?:\/\/\S+$/i.test(t) && t.length <= 1000 ? { valor: t, texto: t } : { erro: "endereço inválido (use http:// ou https://)" }; }
    case "email": { const t = String(v).trim(); return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t) ? { valor: t, texto: t } : { erro: "e-mail inválido" }; }
    case "number": case "currency": {
      const n = typeof v === "number" ? v : Number(String(v).replace(/\./g, "").replace(",", "."));
      return Number.isFinite(n) ? { valor: n, texto: String(n) } : { erro: "número inválido" };
    }
    case "date": return ehDia(String(v)) ? { valor: msDeDia(String(v), null), semHorario: true, texto: String(v) } : { erro: "data inválida" };
    case "checkbox": return { valor: v === true || v === "true", texto: v === true || v === "true" ? "sim" : "não" };
  }
  return { erro: "tipo de campo não editável" };
}

/** Valor lido do ClickUp -> mesma forma legível de valorParaClickUp (para conferir e para o histórico). */
export function textoDoCampo(def, v) {
  if (v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length)) return "";
  const op = x => def.opcoes.find(o => o.id === x || String(o.ordem) === String(x));
  switch (def.tipo) {
    case "drop_down": return op(v)?.nome ?? String(v);
    case "labels": return (Array.isArray(v) ? v : [v]).map(x => op(x)?.nome ?? String(x)).sort().join(", ");
    case "number": case "currency": return String(Number(v));
    case "date": return diaDeMs(v) || "";
    case "checkbox": return v === true || v === "true" ? "sim" : "não";
    default: return String(v).trim();
  }
}

/**
 * Aplica uma edição com a mesma segurança do Gantt: a tarefa precisa ser deste cronograma; status e campos recusam
 * se a tarefa mudou no ClickUp depois da leitura; depois de gravar, relê a tarefa, confere e registra no D1.
 * Etiquetas e responsáveis são acréscimos ou retiradas pontuais e não conflitam com outras alterações.
 */
export async function aplicarEdicao(env, v, email, { cliente, db = env.DB } = {}) {
  const cu = cliente, op = v.op;
  const t = await cu.get(`/task/${v.tarefa}`);
  if (String(t.list?.id || "") !== v.lista) return { status: 400, erro: "tarefa fora deste cronograma" };
  if ((op.tipo === "status" || op.tipo === "campo" || op.tipo === "pai") && String(t.date_updated || "") !== v.base)
    return { status: 409, erro: "alguém alterou esta tarefa no ClickUp depois da sua leitura; atualize e tente de novo", tarefa: tarefaApp(t) };

  let reg, gravar, conferir;
  if (op.tipo === "etiqueta") {
    const tem = (x) => (x.tags || []).some(g => g.name.toLowerCase() === op.nome.toLowerCase());
    if (op.acao === "add") {
      const doEspaco = (await opcoesLista(env, v.lista, { cliente: cu })).etiquetas;
      if (!doEspaco.some(g => g.nome.toLowerCase() === op.nome.toLowerCase())) return { status: 400, erro: `a etiqueta "${op.nome}" não existe neste espaço do ClickUp` };
    }
    reg = { campo: "etiqueta", antes: (t.tags || []).map(g => g.name).join(", "), depois: (op.acao === "add" ? "+ " : "− ") + op.nome };
    gravar = () => (tem(t) === (op.acao === "add") ? null : cu.etiqueta(v.tarefa, op.nome, op.acao === "add"));
    conferir = x => tem(x) === (op.acao === "add");
  } else if (op.tipo === "responsavel") {
    const tem = x => (x.assignees || []).some(a => Number(a.id) === op.id);
    const membro = op.acao === "add" ? (await opcoesLista(env, v.lista, { cliente: cu })).membros.find(m => m.id === op.id) : (t.assignees || []).find(a => Number(a.id) === op.id);
    if (op.acao === "add" && !membro) return { status: 400, erro: "esta pessoa não tem acesso a este cronograma no ClickUp" };
    const nome = membro?.nome || membro?.username || String(op.id);
    reg = { campo: "responsavel", antes: (t.assignees || []).map(a => a.username || a.email).join(", "), depois: (op.acao === "add" ? "+ " : "− ") + nome };
    gravar = () => (tem(t) === (op.acao === "add") ? null : cu.put(`/task/${v.tarefa}`, { assignees: { [op.acao]: [op.id] } }));
    conferir = x => tem(x) === (op.acao === "add");
  } else if (op.tipo === "pai") {
    /* tornar subtarefa de outra tarefa do mesmo cronograma (o ClickUp não permite o caminho inverso pela API) */
    const p = await cu.get(`/task/${op.pai}`);
    if (String(p.list?.id || "") !== v.lista) return { status: 400, erro: "a nova tarefa mãe é de outro cronograma" };
    for (let x = p, n = 0; x?.parent && n < 8; n++) { if (x.parent === v.tarefa) return { status: 400, erro: "a nova tarefa mãe é subtarefa desta tarefa" }; x = await cu.get(`/task/${x.parent}`); }
    reg = { campo: "pai", antes: t.parent || "", depois: op.pai };
    gravar = () => (t.parent === op.pai ? null : cu.put(`/task/${v.tarefa}`, { parent: op.pai }));
    conferir = x => String(x.parent || "") === op.pai;
  } else if (op.tipo === "status") {
    const statuses = ((await cu.get(`/list/${v.lista}`)).statuses || []).map(s => s.status);
    const nome = statuses.find(s => s.toLowerCase() === op.nome.toLowerCase());
    if (!nome) return { status: 400, erro: `status "${op.nome}" não existe neste cronograma` };
    reg = { campo: "status", antes: t.status?.status || "", depois: nome };
    gravar = () => (nome.toLowerCase() === reg.antes.toLowerCase() ? null : cu.put(`/task/${v.tarefa}`, { status: nome }));
    conferir = x => String(x.status?.status || "").toLowerCase() === nome.toLowerCase();
  } else {
    const def = ((await cu.get(`/list/${v.lista}/field`)).fields || []).map(campoDef).find(c => c.id === op.campo);
    if (!def) return { status: 400, erro: "campo inexistente neste cronograma" };
    if (!campoEditavel(def, env)) return { status: 403, erro: `o campo "${def.nome}" não pode ser alterado pelo aplicativo` };
    const novo = valorParaClickUp(def, op.valor);
    if (novo.erro) return { status: 400, erro: `${def.nome}: ${novo.erro}` };
    const lido = x => textoDoCampo(def, (x.custom_fields || []).find(c => c.id === def.id)?.value);
    reg = { campo: "c:" + def.id, nome: def.nome, antes: lido(t), depois: novo.texto };
    gravar = () => (lido(t) === novo.texto ? null : cu.campoLivre(v.tarefa, def.id, novo.valor, { semHorario: !!novo.semHorario }));
    conferir = x => lido(x) === novo.texto;
  }

  let erro = null;
  try { await gravar(); } catch (e) { erro = String(e.message || e).slice(0, 300); }
  const fresca = await cu.get(`/task/${v.tarefa}`);
  const ok = !erro && conferir(fresca);
  if (db) await db.prepare("INSERT INTO alteracoes (lote, em, email, lista, tarefa, nome, campo, antes, depois, motivo, ok, erro) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(crypto.randomUUID(), new Date().toISOString(), email, v.lista, v.tarefa, t.name, reg.campo, reg.antes ?? null, reg.depois ?? null, "direta", ok ? 1 : 0, erro).run();
  await apagarCache("lista-v2-" + v.lista);
  return { status: ok ? 200 : 502, ok, erro: ok ? undefined : erro || "o ClickUp não confirmou a alteração", tarefa: tarefaApp(fresca), registro: { ...reg, ok } };
}

/* ---------- comentários ---------- */

/* o comentário é gravado pelo token da GPI; a primeira linha guarda quem escreveu pelo aplicativo */
const MARCA = /^✍️ (.{1,80}?) · pela área da GPI\n/;
export const textoComentario = (nome, texto) => `✍️ ${String(nome).replace(/\n/g, " ").slice(0, 80)} · pela área da GPI\n${texto}`;

export function comentarioApp(c) {
  const bruto = String(c.comment_text ?? "").replace(/\r/g, "");
  const m = bruto.match(MARCA), u = c.user || {};
  return {
    id: String(c.id), em: c.date ? Number(c.date) : null, texto: m ? bruto.slice(m[0].length) : bruto, peloApp: !!m,
    autor: m ? { nome: m[1], iniciais: "", cor: null, foto: null } : { nome: u.username || u.email || "—", iniciais: u.initials || "", cor: u.color || null, foto: u.profilePicture || null },
    respostas: Number(c.reply_count || 0),
  };
}

/** Comentários de uma tarefa (do mais recente ao mais antigo, como o ClickUp devolve). */
export async function comentarios(tarefa, { cliente }) {
  const d = await cliente.get(`/task/${tarefa}/comment`);
  return (d.comments || []).map(comentarioApp);
}

export function validarComentario(b) {
  if (!b || typeof b !== "object") return { erro: "corpo inválido" };
  const lista = String(b.lista || ""), tarefa = String(b.tarefa || ""), texto = String(b.texto || "").replace(/\r/g, "").trim();
  if (!/^\d+$/.test(lista)) return { erro: "lista inválida" };
  if (!/^[a-z0-9]+$/.test(tarefa)) return { erro: "ID de tarefa inválido" };
  if (!texto) return { erro: "escreva o comentário" };
  if (texto.length > 4000) return { erro: "comentário longo demais (máximo de 4.000 caracteres)" };
  return { lista, tarefa, texto };
}

export async function comentar(env, v, email, nome, { cliente, db = env.DB } = {}) {
  const t = await cliente.get(`/task/${v.tarefa}`);
  if (String(t.list?.id || "") !== v.lista) return { status: 400, erro: "tarefa fora deste cronograma" };
  await cliente.comentar(v.tarefa, textoComentario(nome || email.split("@")[0], v.texto));
  if (db) await db.prepare("INSERT INTO alteracoes (lote, em, email, lista, tarefa, nome, campo, antes, depois, motivo, ok, erro) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(crypto.randomUUID(), new Date().toISOString(), email, v.lista, v.tarefa, t.name, "comentario", null, v.texto.slice(0, 500), "direta", 1, null).run();
  return { status: 201, comentarios: await comentarios(v.tarefa, { cliente }) };
}
