/* Registros de desvio gravados direto no ClickUp pelo Worker (substitui o "baixar arquivo e subir no GitHub").
   Cada registro feito na reunião entra numa fila no D1 na hora (nada se perde se a página fechar) e o Worker
   cria a tarefa na lista "Registro de Alteração de Prazos" da empresa em segundo plano, no ritmo da cota.
   Mesmas regras de scripts/envia_registros.py: nunca grava duas vezes o mesmo registro (rid), confere também o
   log do envio antigo pelo GitHub e deixa "[rd:<rid>]" na descrição. */

import { ClickUp } from "./clickup.js";
import { msDeDia } from "./motor.js";

export const REGS_VALIDAS = new Set(["901312786569", "1400450000011724"]); // Registro de Alteração de Prazos: Make It e Gadens
const LOG_GITHUB = "https://raw.githubusercontent.com/ewmr/dashboard_incorporacao/main/registros/enviados/log.json";
const agora = () => new Date().toISOString();

/** Valida um item da fila do navegador. Devolve {erro} ou o item limpo. */
export function validarItem(it) {
  if (!it || typeof it !== "object") return { erro: "item inválido" };
  const rid = String(it.rid || "");
  if (!/^[a-z0-9]{6,40}$/i.test(rid)) return { erro: "rid inválido" };
  if (!REGS_VALIDAS.has(String(it.reg || ""))) return { erro: "lista de registro desconhecida", rid };
  if (!it.campos || typeof it.campos !== "object") return { erro: "registro sem campos", rid };
  const json = JSON.stringify(it);
  if (json.length > 20000) return { erro: "registro grande demais", rid };
  return { rid, reg: String(it.reg), co: it.co === "gadens" ? "gadens" : "makeit", item: it };
}

/** Converte o valor de um campo para o formato da API (igual ao envia_registros.py). Datas ao meio-dia de Brasília. */
export function converte(tipo, v) {
  if (v === null || v === undefined || v === "") return null;
  if (tipo === "date") return { value: msDeDia(String(v).slice(0, 10)), value_options: { time: false } };
  if (tipo === "tasks") return { value: { add: Array.isArray(v) ? v : [v] } };
  if (tipo === "checkbox") return { value: typeof v === "string" ? v.toLowerCase() === "true" : !!v };
  if (tipo === "number" || tipo === "currency") return { value: Number(v) };
  if (tipo === "labels") return { value: Array.isArray(v) ? v : [v] };
  return { value: v };
}

export function corpoTarefa(item, tipos) {
  const custom_fields = [];
  for (const [fid, v] of Object.entries(item.campos || {})) {
    if (!(fid in tipos)) continue;
    const c = converte(tipos[fid], v);
    if (c) custom_fields.push({ id: fid, ...c });
  }
  return {
    name: item.nome || "Registro de desvio",
    markdown_description: item.descricao || `[rd:${item.rid}]`,
    tags: Array.isArray(item.tags) ? item.tags : [],
    custom_fields,
  };
}

/* ---------- fila no D1 ---------- */

export async function enfileirar(db, itens, quem) {
  const out = [];
  for (const it of itens) {
    const v = validarItem(it);
    if (v.erro) { out.push({ rid: v.rid || it?.rid || null, status: "recusado", erro: v.erro }); continue; }
    await db.prepare(`INSERT INTO registros_envio (rid, co, reg, item, status, tentativas, quem, criado_em, atualizado_em)
      VALUES (?, ?, ?, ?, 'na_fila', 0, ?, ?, ?) ON CONFLICT(rid) DO NOTHING`).bind(v.rid, v.co, v.reg, JSON.stringify(v.item), quem, agora(), agora()).run();
    out.push(await estado(db, v.rid));
  }
  return out;
}
export async function estado(db, rid) {
  const r = await db.prepare("SELECT rid, status, task_id, erro, tentativas, atualizado_em FROM registros_envio WHERE rid = ?").bind(rid).first();
  return r || { rid, status: "desconhecido" };
}
export async function estados(db, rids) {
  const out = [];
  for (const rid of rids.slice(0, 200)) out.push(await estado(db, rid));
  return out;
}
export async function reenviar(db, rid) {
  const r = await db.prepare("UPDATE registros_envio SET status = 'na_fila', erro = NULL, tentativas = 0, atualizado_em = ? WHERE rid = ? AND status = 'erro'").bind(agora(), rid).run();
  return r.meta?.changes > 0;
}

/** Envia os registros pendentes. Chamado logo após receber registros e pelo Cron Trigger a cada 5 minutos. */
export async function processarFila(env, { cliente = null, fetchFn = fetch, limite = 12 } = {}) {
  /* no ambiente de testes nada é enviado ao ClickUp: os registros ficam só na fila do banco de testes */
  if (env.AMBIENTE === "teste") return { enviados: 0, erros: 0, teste: true };
  const db = env.DB;
  // pega o que está na fila, erros antigos (até 5 tentativas) e envios interrompidos há mais de 10 minutos
  const corte = new Date(Date.now() - 10 * 60e3).toISOString();
  const { results } = await db.prepare(`SELECT rid, reg, item, tentativas, quem FROM registros_envio
      WHERE status = 'na_fila' OR (status = 'erro' AND (tentativas < 5 OR erro LIKE '%ITEM_246%') AND atualizado_em < ?) OR (status = 'enviando' AND atualizado_em < ?)
      ORDER BY criado_em LIMIT ?`).bind(corte, corte, limite).all();
  if (!results.length) return { enviados: 0, erros: 0 };
  let cu;
  try { cu = cliente || new ClickUp(env.CLICKUP_TOKEN); }
  catch (e) {
    for (const r of results) await db.prepare("UPDATE registros_envio SET status = 'erro', erro = ?, tentativas = tentativas + 1, atualizado_em = ? WHERE rid = ?").bind(String(e.message), agora(), r.rid).run();
    return { enviados: 0, erros: results.length };
  }
  // trava simples: marca como "enviando" para outra execução não pegar os mesmos
  for (const r of results) await db.prepare("UPDATE registros_envio SET status = 'enviando', atualizado_em = ? WHERE rid = ?").bind(agora(), r.rid).run();
  let logGit = {};
  try { const g = await fetchFn(LOG_GITHUB, { cf: { cacheTtl: 30 } }); if (g.ok) logGit = await g.json(); } catch {}
  const tipos = {};
  let enviados = 0, erros = 0;
  for (const r of results) {
    const item = JSON.parse(r.item);
    try {
      let taskId = logGit[r.rid] || null, obs = taskId ? "já enviado pelo GitHub" : null;
      if (!taskId) {
        if (!tipos[r.reg]) {
          const f = await cu.get(`/list/${r.reg}/field`);
          tipos[r.reg] = Object.fromEntries((f.fields || []).map(c => [c.id, c.type]));
        }
        const corpo = corpoTarefa(item, tipos[r.reg]);
        let t;
        try { t = await cu.post(`/list/${r.reg}/task`, corpo); }
        catch (e) {
          // plano do ClickUp sem cota de tipos de tarefa personalizados (ITEM_246): cria como tarefa comum
          if (!/ITEM_246|custom task types/i.test(String(e.message))) throw e;
          try { t = await cu.post(`/list/${r.reg}/task`, { ...corpo, custom_item_id: null }); }
          catch (e2) { if (!/ITEM_246|custom task types/i.test(String(e2.message))) throw e2; t = await cu.post(`/list/${r.reg}/task`, { ...corpo, custom_item_id: 0 }); }
        }
        taskId = t.id;
        await db.prepare("INSERT INTO auditoria (quando, quem, tarefa, campo, antes, depois, origem) VALUES (?, ?, ?, ?, ?, ?, ?)")
          .bind(agora(), r.quem || "registro", taskId, "criação (registro de desvio)", null, JSON.stringify({ lista: r.reg, etapa: item.etapa, rid: r.rid }), "registro_desvio").run();
      }
      await db.prepare("UPDATE registros_envio SET status = 'enviado', task_id = ?, erro = ?, atualizado_em = ? WHERE rid = ?").bind(taskId, obs, agora(), r.rid).run();
      enviados++;
    } catch (e) {
      await db.prepare("UPDATE registros_envio SET status = 'erro', erro = ?, tentativas = tentativas + 1, atualizado_em = ? WHERE rid = ?")
        .bind(String(e.message || e).slice(0, 300), agora(), r.rid).run();
      erros++;
    }
  }
  return { enviados, erros, chamadas: cu.chamadas };
}
