/* Rascunho dos cronogramas padrão (pasta "Cronogramas Padrão" do espaço da GPI).
   Enquanto o novo cronograma padrão é desenhado, as edições ficam SÓ no aplicativo (D1, tabela rascunho_tarefas):
   nada é gravado no ClickUp. A tela lê o ClickUp e aplica o rascunho por cima: tarefas alteradas, criadas e excluídas.
   O motor (vínculos TI, II, TT, IT com d/du, durações) roda igual, porque o rascunho usa o mesmo formato de tarefa. */

import * as App from "./app.js";
import { CAMPOS } from "./config.js";
import { ehDia, lerPredecessoras, lerDuracao, formataVinculo, formataPredecessoras, difDias } from "./motor.js";

const agora = () => new Date().toISOString();
const ID = /^[a-z0-9]+$/;
export const novoId = () => "n" + Array.from(crypto.getRandomValues(new Uint8Array(10)), b => "0123456789abcdefghijklmnopqrstuvwxyz"[b % 36]).join("");

/* ---------- leitura: ClickUp + rascunho ---------- */

export async function linhas(db, lista) {
  const { results } = await db.prepare("SELECT id, dados, nova, apagada, email, em FROM rascunho_tarefas WHERE lista = ?").bind(lista).all();
  return results;
}

/**
 * Vínculos nativos do ClickUp ("aguardando") convertidos para o formato do aplicativo, nas tarefas que ainda não
 * têm o campo "🔗 Predecessoras": todos Término → Início, com a defasagem em dias corridos que reproduz as datas
 * atuais (sucessora começa em término da predecessora + 1 + defasagem). Ficam só no rascunho, nada vai ao ClickUp.
 * Ignora predecessoras fora da lista e vínculos entre a tarefa e a própria mãe/avó ou subtarefas (o motor recusa).
 */
export function converterNativos(tarefas) {
  const por = new Map(tarefas.map(t => [t.id, t]));
  const ancestrais = t => { const out = new Set(); let x = t; while (x?.pai && !out.has(x.pai)) { out.add(x.pai); x = por.get(x.pai); } return out; };
  return tarefas.map(t => {
    if ((t.campos?.[CAMPOS.predecessoras] || "").trim()) return t;
    const anc = ancestrais(t);
    const preds = [...new Set((t.dependencias || []).filter(d => d.tarefa === t.id && d.dependeDe !== t.id).map(d => d.dependeDe))]
      .map(id => por.get(id)).filter(p => p && !anc.has(p.id) && !ancestrais(p).has(t.id));
    if (!preds.length) return t;
    const vs = preds.map(p => ({ id: p.id, tipo: "TI", def: { n: p.fim && t.ini ? difDias(p.fim, t.ini) - 1 : 0, unidade: "corridos" } }));
    return { ...t, campos: { ...t.campos, [CAMPOS.predecessoras]: formataPredecessoras(vs) }, vinculosNativos: preds.length };
  });
}

/** Aplica o rascunho sobre a lista lida do ClickUp (função pura, testada em Node). */
export function mesclar(base, rows) {
  base = { ...base, tarefas: converterNativos(base.tarefas) };
  const por = new Map(rows.map(r => [r.id, r]));
  const apagadas = new Set(rows.filter(r => r.apagada).map(r => r.id));
  const tarefas = [];
  for (const t of base.tarefas) {
    if (apagadas.has(t.id)) continue;
    const r = por.get(t.id);
    tarefas.push(r ? { ...JSON.parse(r.dados), alterada: true } : t);
  }
  for (const r of rows) if (r.nova && !r.apagada) tarefas.push({ ...JSON.parse(r.dados), nova: true });
  // subtarefas de tarefas excluídas somem junto
  const ids = new Set(tarefas.map(t => t.id));
  let vivas = tarefas;
  for (let i = 0; i < 4; i++) vivas = vivas.filter(t => !t.pai || ids.has(t.pai)), ids.clear(), vivas.forEach(t => ids.add(t.id));
  const ult = rows.map(r => r.em).sort().at(-1) || null;
  return { ...base, tarefas: vivas,
    rascunho: { novas: rows.filter(r => r.nova && !r.apagada).length, alteradas: rows.filter(r => !r.nova && !r.apagada).length,
      apagadas: rows.filter(r => !r.nova && r.apagada).length, ultima: ult ? { em: ult, email: rows.find(r => r.em === ult).email } : null } };
}

export async function lista(env, id, { cliente, fresco = false, db = env.DB } = {}) {
  return mesclar(await App.lista(env, id, { cliente, fresco }), await linhas(db, id));
}

async function salvar(db, lista, t, email, { nova = false, apagada = false } = {}) {
  const dados = { ...t }; delete dados.alterada; delete dados.nova;
  dados.atualizada = String(Date.now());
  await db.prepare(`INSERT INTO rascunho_tarefas (lista, id, dados, nova, apagada, email, em) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(lista, id) DO UPDATE SET dados = excluded.dados, apagada = excluded.apagada, email = excluded.email, em = excluded.em`)
    .bind(lista, t.id, JSON.stringify(dados), nova ? 1 : 0, apagada ? 1 : 0, email, agora()).run();
  return dados;
}
async function log(db, lista, regs, email) {
  if (!db || !regs.length) return;
  const lote = "rascunho-" + crypto.randomUUID(), em = agora();
  await db.batch(regs.map(r => db.prepare("INSERT INTO alteracoes (lote, em, email, lista, tarefa, nome, campo, antes, depois, motivo, ok, erro) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL)")
    .bind(lote, em, email, lista, r.tarefa, r.nome, r.campo, r.antes ?? null, r.depois ?? null, "rascunho")));
}
const nova = (db, lista, id) => db.prepare("SELECT nova FROM rascunho_tarefas WHERE lista = ? AND id = ?").bind(lista, id).first().then(r => !!r?.nova);

/* ---------- Gantt: datas, vínculos, status e duração (mesmo corpo de /api/app/alteracoes) ---------- */

export const MAX_ALTERACOES = 3000;
export async function aplicarAlteracoes(env, v, email, { cliente, db = env.DB } = {}) {
  const atual = await lista(env, v.lista, { cliente, db });
  const por = new Map(atual.tarefas.map(t => [t.id, t]));
  const fora = v.alteracoes.filter(a => !por.has(a.id)).map(a => a.id);
  if (fora.length) return { status: 400, erro: "tarefa fora deste cronograma: " + fora.join(", ") };
  const registros = [], salvar = [];
  for (const a of v.alteracoes) {
    const t = structuredClone(por.get(a.id)), regs = [];
    const muda = (campo, antes, depois) => { if (String(antes ?? "") !== String(depois ?? "")) regs.push({ campo, antes, depois }); };
    if (a.ini !== undefined) { muda("ini", t.ini, a.ini); t.ini = a.ini; }
    if (a.fim !== undefined) { muda("fim", t.fim, a.fim); t.fim = a.fim; }
    if (t.ini && t.fim && t.fim < t.ini) return { status: 400, erro: `término antes do início em ${t.nome}` };
    if (a.predecessoras !== undefined) { muda("predecessoras", t.campos[CAMPOS.predecessoras] || "", a.predecessoras); if (a.predecessoras) t.campos[CAMPOS.predecessoras] = a.predecessoras; else delete t.campos[CAMPOS.predecessoras]; }
    if (a.duracao !== undefined && env.CAMPO_DURACAO) { muda("duracao", t.campos[env.CAMPO_DURACAO] || "", a.duracao); if (a.duracao) t.campos[env.CAMPO_DURACAO] = a.duracao; else delete t.campos[env.CAMPO_DURACAO]; }
    if (a.status !== undefined) {
      const s = atual.lista.statuses.find(x => x.nome.toLowerCase() === a.status.toLowerCase());
      if (!s) return { status: 400, erro: `status "${a.status}" não existe neste cronograma` };
      muda("status", t.status.nome, s.nome); t.status = { nome: s.nome, cor: s.cor, tipo: s.tipo };
    }
    if (!regs.length) continue;
    salvar.push(t);
    for (const r of regs) registros.push({ ...r, tarefa: t.id, nome: t.nome, motivo: a.motivo, ok: true });
  }
  // tudo numa transação só (lotes de 100 comandos), em vez de um comando por tarefa
  const em = agora(), versao = String(Date.now());
  const cmds = salvar.map(t => {
    const dados = { ...t, atualizada: versao }; delete dados.alterada; delete dados.nova;
    return db.prepare(`INSERT INTO rascunho_tarefas (lista, id, dados, nova, apagada, email, em) VALUES (?, ?, ?, ?, 0, ?, ?)
      ON CONFLICT(lista, id) DO UPDATE SET dados = excluded.dados, apagada = 0, email = excluded.email, em = excluded.em`)
      .bind(v.lista, t.id, JSON.stringify(dados), t.nova ? 1 : 0, email, em);
  });
  const lote = "rascunho-" + crypto.randomUUID();
  cmds.push(...registros.map(r => db.prepare("INSERT INTO alteracoes (lote, em, email, lista, tarefa, nome, campo, antes, depois, motivo, ok, erro) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL)")
    .bind(lote, em, email, v.lista, r.tarefa, r.nome, r.campo, r.antes ?? null, r.depois ?? null, "rascunho")));
  for (let i = 0; i < cmds.length; i += 100) await db.batch(cmds.slice(i, i + 100));
  return { status: 200, lote: "rascunho", gravadas: registros.length, falhas: [], registros, lista: await lista(env, v.lista, { cliente, db }) };
}

/* ---------- edição geral: etiquetas, responsáveis, status, campos, nome e exclusão ---------- */

export function validarEdicao(b) {
  const op = b?.op;
  if (op?.tipo === "nome") {
    const nome = String(op.nome || "").trim();
    if (!nome || nome.length > 250) return { erro: "nome inválido" };
    const v = App.validarEdicao({ ...b, base: b.base ?? "x", op: { tipo: "status", nome: "x" } });
    return v.erro ? v : { ...v, op: { tipo: "nome", nome } };
  }
  if (op?.tipo === "excluir" || op?.tipo === "restaurar") {
    const v = App.validarEdicao({ ...b, base: b.base ?? "x", op: { tipo: "status", nome: "x" } });
    return v.erro ? v : { ...v, op: { tipo: op.tipo } };
  }
  return App.validarEdicao(b);
}

export async function aplicarEdicao(env, v, email, { cliente, db = env.DB } = {}) {
  const atual = await lista(env, v.lista, { cliente, db }), op = v.op;
  if (op.tipo === "restaurar") {
    await db.prepare("DELETE FROM rascunho_tarefas WHERE lista = ? AND id = ? AND nova = 0").bind(v.lista, v.tarefa).run();
    await log(db, v.lista, [{ tarefa: v.tarefa, nome: v.tarefa, campo: "restaurada do ClickUp" }], email);
    const l = await lista(env, v.lista, { cliente, db });
    return { status: 200, ok: true, tarefa: l.tarefas.find(t => t.id === v.tarefa) || null, lista: l };
  }
  const t0 = atual.tarefas.find(x => x.id === v.tarefa);
  if (!t0) return { status: 400, erro: "tarefa fora deste cronograma" };
  const t = structuredClone(t0), ehNova = !!t.nova || await nova(db, v.lista, t.id);
  let reg;
  if (op.tipo === "excluir") {
    const filhos = atual.tarefas.filter(x => x.pai === t.id);
    for (const f of [t, ...filhos, ...atual.tarefas.filter(x => filhos.some(f => f.id === x.pai))]) await salvar(db, v.lista, f, email, { nova: !!f.nova, apagada: true });
    await log(db, v.lista, [{ tarefa: t.id, nome: t.nome, campo: "excluída", antes: t.nome, depois: filhos.length ? `com ${filhos.length} subtarefa(s)` : null }], email);
    return { status: 200, ok: true, tarefa: null, lista: await lista(env, v.lista, { cliente, db }) };
  }
  if (op.tipo === "nome") { reg = { campo: "nome", antes: t.nome, depois: op.nome }; t.nome = op.nome; }
  else if (op.tipo === "status") {
    const s = atual.lista.statuses.find(x => x.nome.toLowerCase() === op.nome.toLowerCase());
    if (!s) return { status: 400, erro: `status "${op.nome}" não existe neste cronograma` };
    reg = { campo: "status", antes: t.status.nome, depois: s.nome }; t.status = { nome: s.nome, cor: s.cor, tipo: s.tipo };
  } else if (op.tipo === "etiqueta") {
    const tem = t.etiquetas.some(g => g.nome.toLowerCase() === op.nome.toLowerCase());
    if (op.acao === "add" && !tem) {
      const g = (await App.opcoesLista(env, v.lista, { cliente })).etiquetas.find(g => g.nome.toLowerCase() === op.nome.toLowerCase());
      if (!g) return { status: 400, erro: `a etiqueta "${op.nome}" não existe neste espaço do ClickUp` };
      t.etiquetas = [...t.etiquetas, g];
    } else if (op.acao === "rem") t.etiquetas = t.etiquetas.filter(g => g.nome.toLowerCase() !== op.nome.toLowerCase());
    reg = { campo: "etiqueta", antes: t0.etiquetas.map(g => g.nome).join(", "), depois: (op.acao === "add" ? "+ " : "− ") + op.nome };
  } else if (op.tipo === "responsavel") {
    if (op.acao === "add" && !t.responsaveis.some(a => a.id === op.id)) {
      const mb = (await App.opcoesLista(env, v.lista, { cliente })).membros.find(m => m.id === op.id);
      if (!mb) return { status: 400, erro: "esta pessoa não tem acesso a este cronograma no ClickUp" };
      t.responsaveis = [...t.responsaveis, { id: mb.id, nome: mb.nome, iniciais: mb.iniciais, cor: mb.cor, foto: mb.foto }];
    } else if (op.acao === "rem") t.responsaveis = t.responsaveis.filter(a => a.id !== op.id);
    reg = { campo: "responsavel", antes: t0.responsaveis.map(a => a.nome).join(", "), depois: t.responsaveis.map(a => a.nome).join(", ") };
  } else {
    const def = atual.campos.find(c => c.id === op.campo);
    if (!def) return { status: 400, erro: "campo inexistente neste cronograma" };
    if (!App.campoEditavel(def, env)) return { status: 403, erro: `o campo "${def.nome}" não pode ser alterado pelo aplicativo` };
    const novo = App.valorParaClickUp(def, op.valor);
    if (novo.erro) return { status: 400, erro: `${def.nome}: ${novo.erro}` };
    reg = { campo: "c:" + def.id, nome: def.nome, antes: App.textoDoCampo(def, t.campos[def.id]), depois: novo.texto };
    if (novo.valor === null) delete t.campos[def.id]; else t.campos[def.id] = def.tipo === "date" ? String(novo.valor) : novo.valor;
  }
  const salvo = await salvar(db, v.lista, t, email, { nova: ehNova });
  await log(db, v.lista, [{ ...reg, tarefa: t.id, nome: t0.nome }], email);
  return { status: 200, ok: true, tarefa: { ...salvo, ...(ehNova ? { nova: true } : { alterada: true }) }, registro: { ...reg, ok: true } };
}

/* ---------- criação de tarefas ---------- */

export function validarCriacao(b) {
  if (!b || typeof b !== "object") return { erro: "corpo inválido" };
  const lista = String(b.lista || ""), nome = String(b.nome || "").trim(), pai = b.pai ? String(b.pai) : null;
  if (!/^\d+$/.test(lista)) return { erro: "lista inválida" };
  if (!nome || nome.length > 250) return { erro: "informe o nome da tarefa" };
  if (pai && !ID.test(pai)) return { erro: "tarefa mãe inválida" };
  for (const c of ["ini", "fim"]) if (b[c] && !ehDia(b[c])) return { erro: "data inválida" };
  if (b.ini && b.fim && b.fim < b.ini) return { erro: "término antes do início" };
  const etiquetas = (Array.isArray(b.etiquetas) ? b.etiquetas : []).map(x => String(x).trim()).filter(Boolean).slice(0, 10);
  const pred = String(b.predecessoras || "").trim();
  if (pred && lerPredecessoras(pred).erros.length) return { erro: "predecessoras inválidas: " + lerPredecessoras(pred).erros[0].erro };
  const dur = String(b.duracao || "").trim();
  if (dur && !lerDuracao(dur)) return { erro: "duração inválida (use 15d ou 15du)" };
  return { lista, nome, pai, ini: b.ini || null, fim: b.fim || null, etiquetas, predecessoras: pred, duracao: dur };
}

export async function criar(env, v, email, { cliente, db = env.DB } = {}) {
  const atual = await lista(env, v.lista, { cliente, db });
  const pai = v.pai ? atual.tarefas.find(t => t.id === v.pai) : null;
  if (v.pai && !pai) return { status: 400, erro: "tarefa mãe fora deste cronograma" };
  const opc = v.etiquetas.length ? (await App.opcoesLista(env, v.lista, { cliente })).etiquetas : [];
  const falta = v.etiquetas.filter(n => !opc.some(g => g.nome.toLowerCase() === n.toLowerCase()));
  if (falta.length) return { status: 400, erro: `etiqueta inexistente no ClickUp: ${falta.join(", ")}` };
  const st = [...atual.lista.statuses].sort((a, b) => a.ordem - b.ordem)[0] || { nome: "em aberto", cor: "#87909e", tipo: "open" };
  const ini = v.ini || pai?.ini || null, fim = v.fim || ini;
  const campos = {};
  if (v.predecessoras) campos[CAMPOS.predecessoras] = v.predecessoras;
  if (v.duracao && env.CAMPO_DURACAO) campos[env.CAMPO_DURACAO] = v.duracao;
  const t = { id: novoId(), nome: v.nome, pai: pai?.id || null, tipo: pai ? null : 1004,
    status: { nome: st.nome, cor: st.cor, tipo: st.tipo }, ini, fim, responsaveis: [],
    etiquetas: v.etiquetas.map(n => opc.find(g => g.nome.toLowerCase() === n.toLowerCase())), campos,
    descricao: "", dependencias: [], criada: String(Date.now()), fechada: null, url: "" };
  await salvar(db, v.lista, t, email, { nova: true });
  await log(db, v.lista, [{ tarefa: t.id, nome: t.nome, campo: "criada", depois: pai ? "subtarefa de " + pai.nome : "Etapa" }], email);
  const l = await lista(env, v.lista, { cliente, db });
  return { status: 201, tarefa: l.tarefas.find(x => x.id === t.id), lista: l };
}

/** Descarta o rascunho inteiro do cronograma (volta a ser igual ao ClickUp). */
export async function descartar(env, lista, email, { db = env.DB } = {}) {
  const r = await db.prepare("DELETE FROM rascunho_tarefas WHERE lista = ?").bind(lista).run();
  await log(db, lista, [{ tarefa: "-", nome: "rascunho inteiro", campo: "rascunho descartado", depois: `${r.meta?.changes || 0} tarefa(s)` }], email);
  return { ok: true, removidas: r.meta?.changes || 0 };
}

/* ---------- exportação (CSV para levar ao ClickUp depois) ---------- */

export function csv(l, env = {}) {
  const por = new Map(l.tarefas.map(t => [t.id, t]));
  const q = s => `"${String(s ?? "").replace(/"/g, '""')}"`;
  const br = d => (d ? d.slice(8, 10) + "/" + d.slice(5, 7) + "/" + d.slice(0, 4) : "");
  const legivel = txt => lerPredecessoras(txt || "").vinculos.map(v => `${por.get(v.id)?.nome || v.id} ${formataVinculo(v).split(" ").slice(1).join(" ") || "TI"}`).join("; ");
  const ordem = [];
  const etapas = l.tarefas.filter(t => !t.pai || !por.has(t.pai)).sort((a, b) => (a.ini || "9").localeCompare(b.ini || "9"));
  const poe = (t, n) => { ordem.push([t, n]); l.tarefas.filter(f => f.pai === t.id).sort((a, b) => (a.ini || "9").localeCompare(b.ini || "9")).forEach(f => poe(f, n + 1)); };
  etapas.forEach(t => poe(t, 0));
  const cab = ["Situação no rascunho", "Nível", "Nome", "Tarefa mãe", "Início", "Término", "Duração", "Status", "Etiquetas", "Predecessoras", "Predecessoras (IDs)", "ID"];
  const linhas = ordem.map(([t, n]) => [t.nova ? "nova" : t.alterada ? "alterada" : "", n ? "subtarefa" : "Etapa", t.nome, t.pai ? por.get(t.pai)?.nome || "" : "", br(t.ini), br(t.fim),
    t.campos?.[env.CAMPO_DURACAO] || "", t.status?.nome || "", (t.etiquetas || []).map(g => g.nome).join(", "), legivel(t.campos?.[CAMPOS.predecessoras]), t.campos?.[CAMPOS.predecessoras] || "", t.id]);
  return "﻿" + [cab, ...linhas].map(r => r.map(q).join(";")).join("\r\n");
}
