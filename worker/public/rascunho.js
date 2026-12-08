/* Cronogramas padrão em modo rascunho: criar tarefas e subtarefas, renomear, excluir, etiquetas (departamentos),
   vínculos e datas. Tudo fica só no aplicativo (o servidor guarda no D1); nada é gravado no ClickUp.
   O Gantt, a Lista, o Quadro e os Vínculos usam o rascunho como se fosse o cronograma. */
import { S, api, toast, folha, fecharFolha, navegar, aplicarListaNova } from "./aplicativo.js";
import { opcoes } from "./edicao.js";
import { esc, curto, norm, hoje } from "./campos.js";
import * as M from "./motor.js";

export const emRascunho = () => !!S.lista?.info?.rascunho;

/* faixa no topo do cronograma */
export function faixaRascunho() {
  if (!emRascunho()) return "";
  const r = S.lista.rascunho || {}, n = (r.novas || 0) + (r.alteradas || 0) + (r.apagadas || 0);
  const resumo = n ? `${r.novas || 0} nova(s), ${r.alteradas || 0} alterada(s), ${r.apagadas || 0} excluída(s)` : "nenhuma alteração ainda";
  return `<div class="rasc-faixa"><b>Rascunho</b><span>As edições deste cronograma padrão ficam só no aplicativo e não vão para o ClickUp · ${resumo}</span><span class="sp"></span>
    <button class="btn primary" id="rNova">+ Nova tarefa</button>
    <a class="btn" href="/api/app/rascunho/${esc(S.lista.lista.id)}/exportar" download data-tip="Planilha com todas as tarefas, datas, etiquetas e predecessoras, para levar ao ClickUp depois">Exportar CSV</a>
    ${S.eu?.admin && n ? `<button class="btn" id="rDescarta" data-tip="Apaga todas as edições do rascunho e volta ao que está no ClickUp">Descartar rascunho</button>` : ""}</div>`;
}
export function ligarFaixa() {
  document.querySelector("#rNova")?.addEventListener("click", () => novaTarefa());
  document.querySelector("#rDescarta")?.addEventListener("click", async () => {
    if (!confirm("Descartar TODO o rascunho deste cronograma? As tarefas criadas e as alterações feitas no aplicativo serão apagadas. Não dá para desfazer.")) return;
    try { await api(`/rascunho/${S.lista.lista.id}/descartar`, { method: "POST" }); await reler(); toast("Rascunho descartado."); } catch (e) { toast(e.message); }
  });
}
async function reler() { const d = await api(`/lista/${S.lista.lista.id}?fresco=1`); aplicarListaNova(d); }

let FER = null;
const calendario = async () => new M.Calendario(FER ||= await fetch("/api/feriados").then(r => (r.ok ? r.json() : [])).catch(() => []), S.lista.info.empresa === "gadens" ? "gadens" : "makeit");

/** Formulário de nova tarefa; com `pai`, cria uma subtarefa dela. */
export async function novaTarefa(pai = null) {
  const m = S.lista.m, p = pai && m.porId.get(pai);
  const todas = [...m.porId.values()].sort((a, b) => curto(a.nome).localeCompare(curto(b.nome), "pt"));
  const etapas = m.etapas.slice().sort((a, b) => (a.ini || "9").localeCompare(b.ini || "9"));
  folha(`<h2>${p ? "Nova subtarefa" : "Nova tarefa"}</h2>
    <p class="cap" style="margin:0">Fica no rascunho deste cronograma padrão (não vai para o ClickUp).</p>
    <div class="rasc-form">
      <label class="wide">Nome<input id="nNome" placeholder="Ex.: EMP-CRE-Análise de crédito do empreendimento" autocomplete="off"></label>
      <label class="wide">Dentro de<select id="nPai"><option value="">Nenhuma (nova Etapa)</option>${etapas.map(e => `<option value="${e.id}"${(p && (p.pai ? p.pai : p.id)) === e.id ? " selected" : ""}>${esc(curto(e.nome))}</option>`).join("")}
        ${p && p.pai ? `<option value="${p.id}" selected>${esc(curto(p.nome))} (subtarefa)</option>` : ""}</select></label>
      <label>Início<input id="nIni" type="date" value="${esc(p?.ini || hoje())}"></label>
      <label>Duração<input id="nDur" placeholder="15d ou 10du" autocomplete="off"></label>
      <label>Término<input id="nFim" type="date"></label>
      <div class="wide"><span class="lbl-t">Depois de (vínculo)</span>
        <div class="rasc-vinc"><select id="nPred"><option value="">Sem vínculo</option>${todas.map(t => `<option value="${t.id}">${esc(curto(t.nome))}${t.pai ? "" : " (Etapa)"}</option>`).join("")}</select>
        <select id="nTipo"><option value="TI">TI · término → início</option><option value="II">II · início → início</option><option value="TT">TT · término → término</option><option value="IT">IT · início → término</option></select>
        <input id="nDef" placeholder="defasagem: 0, 5d, -2du" autocomplete="off"></div></div>
      <div class="wide"><span class="lbl-t">Etiquetas (departamento)</span><input id="nEtqB" placeholder="Filtrar etiquetas" autocomplete="off"><div class="rasc-etq" id="nEtq"><p class="cap">Lendo as etiquetas do ClickUp…</p></div></div>
    </div>
    <p class="msg err" id="nErro" hidden></p>
    <div class="acts"><button class="btn" id="nFecha">Cancelar</button><button class="btn" id="nMais">Criar e criar outra</button><button class="btn primary" id="nCria">Criar</button></div>`, async f => {
    f.style.width = "min(720px, calc(100% - 32px))";
    const q = s => f.querySelector(s);
    q("#nNome").focus();
    q("#nFecha").onclick = fecharFolha;
    const marcadas = new Set();
    let etq = [];
    const pintaEtq = () => {
      const b = norm(q("#nEtqB").value);
      q("#nEtq").innerHTML = etq.filter(g => !b || norm(g.nome).includes(b)).map(g => `<label class="tg-op"><input type="checkbox" value="${esc(g.nome)}"${marcadas.has(g.nome) ? " checked" : ""}><span class="tg" style="--c:${esc(g.bg || "#8E8E93")}">${esc(g.nome)}</span></label>`).join("") || `<p class="cap">Nenhuma etiqueta.</p>`;
      q("#nEtq").querySelectorAll("input").forEach(i => i.onchange = () => (i.checked ? marcadas.add(i.value) : marcadas.delete(i.value)));
    };
    q("#nEtqB").oninput = pintaEtq;
    opcoes().then(o => { etq = o.etiquetas; if (p) p.etiquetas.forEach(g => marcadas.add(g.nome)); pintaEtq(); }).catch(e => (q("#nEtq").innerHTML = `<p class="msg err">${esc(e.message)}</p>`));
    // duração + início -> término (dias corridos ou úteis, pelo calendário de dias não úteis)
    const recalc = async () => { const d = M.lerDuracao(q("#nDur").value), i = q("#nIni").value; if (d && i) q("#nFim").value = M.fimPorDuracao(i, d, await calendario()); };
    q("#nDur").oninput = recalc; q("#nIni").onchange = recalc;
    const criar = async outra => {
      const err = q("#nErro"); err.hidden = true;
      const pred = q("#nPred").value, def = q("#nDef").value.trim().replace(/^\+/, "");
      let predecessoras = "";
      if (pred) {
        predecessoras = `${pred}${q("#nTipo").value !== "TI" || (def && def !== "0") ? " " + q("#nTipo").value : ""}${def && def !== "0" ? " " + (/^-/.test(def) ? def : "+" + def) + (/d|du$/.test(def) ? "" : "d") : ""}`;
        const l = M.lerPredecessoras(predecessoras);
        if (l.erros.length) { err.textContent = "Vínculo: " + l.erros[0].erro; err.hidden = false; return; }
      }
      const corpo = { lista: S.lista.lista.id, nome: q("#nNome").value, pai: q("#nPai").value || null, ini: q("#nIni").value || null, fim: q("#nFim").value || null,
        duracao: q("#nDur").value.trim(), etiquetas: [...marcadas], predecessoras };
      f.querySelectorAll(".acts .btn").forEach(b => (b.disabled = true));
      try {
        const r = await api("/rascunho/tarefa", { method: "POST", body: JSON.stringify(corpo) });
        aplicarListaNova(r.lista);
        toast(`"${curto(r.tarefa.nome)}" criada no rascunho.`);
        if (outra) { q("#nNome").value = ""; q("#nNome").focus(); q("#nPred").value = r.tarefa.id; f.querySelectorAll(".acts .btn").forEach(b => (b.disabled = false));
          q("#nPred").insertAdjacentHTML("beforeend", `<option value="${r.tarefa.id}">${esc(curto(r.tarefa.nome))}</option>`); q("#nPred").value = r.tarefa.id;
          if (r.tarefa.fim) { q("#nIni").value = r.tarefa.fim; recalc(); } }
        else { fecharFolha(); navegar({ tarefa: r.tarefa.id }); }
      } catch (e) { err.textContent = e.message; err.hidden = false; f.querySelectorAll(".acts .btn").forEach(b => (b.disabled = false)); }
    };
    q("#nCria").onclick = () => criar(false);
    q("#nMais").onclick = () => criar(true);
    q("#nNome").onkeydown = ev => { if (ev.key === "Enter") criar(false); };
  });
}

/* ---------- ações no Detalhe da tarefa ---------- */
export function acoesDetalhe(t, m) {
  if (!emRascunho()) return "";
  const nivel = t.pai ? (m.porId.get(t.pai)?.pai ? 2 : 1) : 0;
  return `<div class="rasc-acts">${t.nova ? '<span class="pill rasc">nova no rascunho</span>' : t.alterada ? '<span class="pill rasc">alterada no rascunho</span>' : ""}
    <button class="btn mini" data-r="nome">Renomear</button>${nivel < 2 ? `<button class="btn mini" data-r="sub">+ Subtarefa</button>` : ""}
    ${t.alterada ? `<button class="btn mini" data-r="restaura" data-tip="Desfaz as alterações do rascunho nesta tarefa e volta ao que está no ClickUp">Voltar ao ClickUp</button>` : ""}
    <button class="btn mini perigo" data-r="exclui">Excluir</button></div>`;
}
export function ligarDetalhe(el, t) {
  const edita = async op => {
    const r = await api("/edicao", { method: "POST", body: JSON.stringify({ lista: S.lista.lista.id, tarefa: t.id, base: t.atualizada, op }) });
    if (r.lista) aplicarListaNova(r.lista); else await reler();
    return r;
  };
  el.querySelectorAll("[data-r]").forEach(b => b.onclick = async () => {
    try {
      if (b.dataset.r === "sub") return novaTarefa(t.id);
      if (b.dataset.r === "nome") { const n = prompt("Nome da tarefa:", t.nome); if (n && n.trim() !== t.nome) { await edita({ tipo: "nome", nome: n.trim() }); toast("Nome alterado no rascunho."); } }
      if (b.dataset.r === "restaura" && confirm("Voltar esta tarefa ao que está no ClickUp?")) { await edita({ tipo: "restaurar" }); toast("Tarefa igual ao ClickUp de novo."); }
      if (b.dataset.r === "exclui") {
        const n = (S.lista.m.filhos.get(t.id) || []).length;
        if (!confirm(`Excluir "${curto(t.nome)}"${n ? ` e as ${n} subtarefa(s)` : ""} do rascunho? No ClickUp nada muda.`)) return;
        navegar({ tarefa: null }); await edita({ tipo: "excluir" }); toast("Excluída do rascunho.");
      }
    } catch (e) { toast("Não salvou: " + e.message); }
  });
}
