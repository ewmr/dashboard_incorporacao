/* Rotina — Fase 1: SEM NENHUMA ESCRITA NO CLICKUP.
   A cada execução, para cada lista permitida: lê as tarefas em lote, guarda uma fotografia das datas
   e calcula a prévia de correções com o motor. */

import { Calendario, calcular, lerDuracao, propostasNativas } from "./motor.js";
import { ClickUp, normalizar, dependenciasNativas } from "./clickup.js";
import { listasPermitidas, tiposEtapa } from "./config.js";

/** Datas que mudaram desde a última fotografia (na Fase 1 a rotina nunca escreve, então toda mudança é externa). */
export function mudancasExternas(anteriores, atuais) {
  if (!anteriores) return [];
  const antes = new Map(anteriores.map(t => [t.id, t])), out = [];
  for (const t of atuais) {
    const a = antes.get(t.id);
    if (!a) { out.push({ tarefa: t.id, nome: t.nome, tipo: "nova" }); continue; }
    for (const c of ["ini", "fim"]) if (a[c] !== t[c]) out.push({ tarefa: t.id, nome: t.nome, tipo: "data", campo: c, antes: a[c], depois: t[c] });
  }
  const ids = new Set(atuais.map(t => t.id));
  for (const a of anteriores) if (!ids.has(a.id)) out.push({ tarefa: a.id, nome: a.nome, tipo: "removida" });
  return out;
}

/** Prévia de uma lista a partir das tarefas cruas (sem I/O: usada pela rotina e pelos testes). */
export function previaDaLista({ cruas, feriados, empresa, anteriores, campoDuracao, tipos }) {
  const tarefas = normalizar(cruas, { lerDuracao, campoDuracao, tiposEtapa: tipos });
  const cal = new Calendario(feriados, empresa);
  const r = calcular(tarefas, { calendario: cal });
  const nativas = propostasNativas(tarefas, dependenciasNativas(cruas));
  const externas = mudancasExternas(anteriores, tarefas);
  const etapasDif = r.etapas.filter(e => e.motivo.some(m => m.startsWith("datas")));
  return {
    tarefas,
    resultado: {
      linhas: r.linhas, mudancas: r.mudancas, sinalizacoes: r.sinalizacoes, erros: r.erros,
      calculadas: Object.fromEntries(r.tarefas),
    },
    nativas, externas,
    resumo: {
      tarefas: tarefas.length,
      etapas: tarefas.filter(t => t.etapa).length,
      etapasDiferentesDasSubtarefas: etapasDif.length,
      deslocamentos: r.linhas.filter(l => l.acao === "mover").length,
      sinalizacoes: r.sinalizacoes.length,
      vinculosComErro: r.erros.length,
      nativasAConverter: nativas.length,
      mudancasExternas: externas.filter(x => x.tipo === "data").length,
      alteracoesPropostas: r.mudancas.length,
    },
  };
}

/** Executa a rotina. `deps` permite trocar o cliente do ClickUp nos testes. */
export async function rodarRotina(env, store, { origem = "cron", quem = null, cliente = null } = {}) {
  if (await store.execucaoRodando()) return { ignorada: true, motivo: "já existe uma execução em andamento" };
  const id = await store.iniciarExecucao(origem, quem);
  const cu = cliente || new ClickUp(env.CLICKUP_TOKEN);
  const resumo = {};
  try {
    const feriados = await store.feriados();
    for (const [lista, info] of Object.entries(listasPermitidas(env))) {
      const cruas = await cu.tarefasDaLista(lista);
      const anterior = await store.ultimaFoto(lista);
      const p = previaDaLista({ cruas, feriados, empresa: info.empresa, anteriores: anterior?.tarefas, campoDuracao: env.CAMPO_DURACAO || null, tipos: tiposEtapa(env) });
      await store.salvarFoto(id, lista, p.tarefas);
      await store.salvarPrevia(id, lista, { lista, nome: info.nome, empresa: info.empresa, fotoAnterior: anterior?.quando || null, ...p, tarefas: undefined });
      resumo[lista] = p.resumo;
    }
    await store.podarFotos();
    await store.terminarExecucao(id, { status: "ok", chamadas: cu.chamadas, resumo });
    return { id, status: "ok", resumo, chamadas: cu.chamadas };
  } catch (e) {
    await store.terminarExecucao(id, { status: "erro", chamadas: cu.chamadas, erro: String(e.message || e).slice(0, 500), resumo });
    return { id, status: "erro", erro: String(e.message || e) };
  }
}
