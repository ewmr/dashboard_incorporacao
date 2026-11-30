/* Acesso ao D1. Toda a persistência da área da GPI passa por aqui. */

import { diaDeMs } from "./motor.js";

const agoraIso = () => new Date().toISOString();

export class Store {
  constructor(db) { this.db = db; }

  async iniciarExecucao(origem, quem = null) {
    const r = await this.db.prepare("INSERT INTO execucoes (inicio, origem, quem, status) VALUES (?, ?, ?, 'rodando') RETURNING id")
      .bind(agoraIso(), origem, quem).first();
    return r.id;
  }
  async terminarExecucao(id, { status, chamadas = 0, erro = null, resumo = null }) {
    await this.db.prepare("UPDATE execucoes SET fim = ?, status = ?, chamadas = ?, erro = ?, resumo = ? WHERE id = ?")
      .bind(agoraIso(), status, chamadas, erro, resumo ? JSON.stringify(resumo) : null, id).run();
  }
  async execucaoRodando() {
    // uma execução "rodando" há mais de 15 minutos é considerada interrompida
    return this.db.prepare("SELECT * FROM execucoes WHERE status = 'rodando' AND inicio > ? ORDER BY id DESC LIMIT 1")
      .bind(new Date(Date.now() - 15 * 60e3).toISOString()).first();
  }
  async execucoes(limite = 30) {
    const { results } = await this.db.prepare("SELECT id, inicio, fim, origem, quem, status, chamadas, erro, resumo FROM execucoes ORDER BY id DESC LIMIT ?").bind(limite).all();
    return results.map(r => ({ ...r, resumo: r.resumo ? JSON.parse(r.resumo) : null }));
  }

  async ultimaFoto(lista, antesDe = null) {
    const r = antesDe
      ? await this.db.prepare("SELECT execucao, quando, tarefas FROM fotos WHERE lista = ? AND quando < ? ORDER BY quando DESC LIMIT 1").bind(lista, antesDe).first()
      : await this.db.prepare("SELECT execucao, quando, tarefas FROM fotos WHERE lista = ? ORDER BY quando DESC LIMIT 1").bind(lista).first();
    return r ? { execucao: r.execucao, quando: r.quando, tarefas: JSON.parse(r.tarefas) } : null;
  }
  async salvarFoto(execucao, lista, tarefas) {
    const quando = agoraIso();
    await this.db.prepare("INSERT INTO fotos (execucao, lista, quando, dia, tarefas) VALUES (?, ?, ?, ?, ?)")
      .bind(execucao, lista, quando, diaDeMs(Date.now()), JSON.stringify(tarefas)).run();
  }
  /** Mantém todas as fotos dos últimos 14 dias e, antes disso, só a primeira de cada dia. */
  async podarFotos() {
    const corte = new Date(Date.now() - 14 * 864e5).toISOString();
    await this.db.prepare(`DELETE FROM fotos WHERE quando < ? AND id NOT IN (
      SELECT MIN(id) FROM fotos WHERE quando < ? GROUP BY lista, dia)`).bind(corte, corte).run();
  }

  async salvarPrevia(execucao, lista, previa) {
    await this.db.prepare("INSERT OR REPLACE INTO previas (execucao, lista, quando, previa) VALUES (?, ?, ?, ?)")
      .bind(execucao, lista, agoraIso(), JSON.stringify(previa)).run();
  }
  async ultimaPrevia(lista) {
    const r = await this.db.prepare("SELECT execucao, quando, previa FROM previas WHERE lista = ? ORDER BY quando DESC LIMIT 1").bind(lista).first();
    return r ? { execucao: r.execucao, quando: r.quando, ...JSON.parse(r.previa) } : null;
  }

  async feriados() {
    const { results } = await this.db.prepare("SELECT id, ini, fim, nome, abrangencia, criado_por, criado_em, origem, ref FROM feriados ORDER BY ini").all();
    return results;
  }
  async criarFeriado(f, quem) {
    const r = await this.db.prepare("INSERT INTO feriados (ini, fim, nome, abrangencia, criado_por, criado_em, origem, ref) VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING *")
      .bind(f.ini, f.fim || null, f.nome, f.abrangencia, quem, agoraIso(), f.origem || "manual", f.ref || null).first();
    await this.logFeriado(quem, "criar", null, r);
    return r;
  }
  async alterarFeriado(id, f, quem) {
    const antes = await this.db.prepare("SELECT * FROM feriados WHERE id = ?").bind(id).first();
    if (!antes) return null;
    const r = await this.db.prepare("UPDATE feriados SET ini = ?, fim = ?, nome = ?, abrangencia = ? WHERE id = ? RETURNING *")
      .bind(f.ini, f.fim || null, f.nome, f.abrangencia, id).first();
    await this.logFeriado(quem, "alterar", antes, r);
    return r;
  }
  async excluirFeriado(id, quem) {
    const antes = await this.db.prepare("SELECT * FROM feriados WHERE id = ?").bind(id).first();
    if (!antes) return false;
    await this.db.prepare("DELETE FROM feriados WHERE id = ?").bind(id).run();
    await this.logFeriado(quem, "excluir", antes, null);
    return true;
  }
  async logFeriado(quem, acao, antes, depois) {
    await this.db.prepare("INSERT INTO feriados_log (quando, quem, acao, antes, depois) VALUES (?, ?, ?, ?, ?)")
      .bind(agoraIso(), quem, acao, antes ? JSON.stringify(antes) : null, depois ? JSON.stringify(depois) : null).run();
  }
  async logFeriados(limite = 100) {
    const { results } = await this.db.prepare("SELECT * FROM feriados_log ORDER BY id DESC LIMIT ?").bind(limite).all();
    return results;
  }
}
