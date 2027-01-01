/* Edição geral, como no ClickUp: status, responsáveis, etiquetas e campos personalizados, gravados na hora
   (uma alteração por vez), conferidos pelo servidor relendo a tarefa e registrados no histórico. Usada pela Lista
   e pelo Detalhe da tarefa. Só nos cronogramas liberados para gravação (hoje, só a lista de teste). */
import { S, api, menu, fecharMenu, toast, modelo, renderVisao } from "./aplicativo.js";
import { abrirDetalhe } from "./detalhe.js";
import { rascunhoAtivo } from "./cronograma.js";
import { esc, avatar, norm } from "./campos.js";
import { diaDeMs } from "./motor.js";

export const podeEditar = () => !!S.lista?.info?.gravavel;

/* colunas e propriedades editáveis: "status", "responsaveis", "etiquetas" e "c:<id>" de campos liberados */
export function editavel(col, m = S.lista?.m) {
  if (!podeEditar() || !m) return false;
  if (["status", "responsaveis", "etiquetas"].includes(col)) return true;
  return col.startsWith("c:") && !!m.defs.get(col.slice(2))?.editavel;
}

/* etiquetas do espaço e membros do cronograma (lidos uma vez por lista) */
const OPC = {};
export function opcoes() {
  const id = S.lista.lista.id;
  return (OPC[id] ||= api(`/lista/${id}/opcoes`).catch(e => { delete OPC[id]; throw e; }));
}

/* a tarefa relida do ClickUp substitui a da tela */
function trocarTarefa(nova) {
  const i = S.lista.tarefas.findIndex(t => t.id === nova.id);
  if (i < 0) return;
  S.lista.tarefas[i] = nova;
  S.lista.lidoEm = new Date().toISOString();
  S.lista.m = modelo(S.lista);
  renderVisao();
  if (S.tarefa) abrirDetalhe(S.tarefa, true);
}

let gravando = false;
/** Grava uma edição; devolve a tarefa atualizada ou null. */
export async function editar(t, op) {
  if (gravando) { toast("Aguarde a gravação anterior."); return null; }
  if (op.tipo === "status" && rascunhoAtivo()) { toast("Há alterações pendentes no Gantt: grave ou descarte antes de mudar o status por aqui."); return null; }
  gravando = true; document.documentElement.classList.add("gravando");
  try {
    const r = await api("/edicao", { method: "POST", body: JSON.stringify({ lista: S.lista.lista.id, tarefa: t.id, base: t.atualizada, op }) });
    trocarTarefa(r.tarefa);
    return r.tarefa;
  } catch (e) {
    if (e.dados?.tarefa) trocarTarefa(e.dados.tarefa);
    toast(e.status === 409 ? "Esta tarefa mudou no ClickUp. A tela foi atualizada; refaça a alteração." : "Não gravou: " + e.message);
    return null;
  } finally { gravando = false; document.documentElement.classList.remove("gravando"); }
}

const atual = id => S.lista.m.porId.get(id);

/** Edição em lote: a mesma alteração em várias tarefas, uma de cada vez (limite do ClickUp), redesenhando no fim.
    `opDe(t)` devolve a operação para a tarefa ou null para pular. Devolve {ok, falhas}. */
export async function editarVarios(ids, opDe, aoAndar) {
  if (gravando) { toast("Aguarde a gravação anterior."); return null; }
  gravando = true; document.documentElement.classList.add("gravando");
  let ok = 0; const falhas = [];
  try {
    for (const [i, id] of ids.entries()) {
      const t = atual(id), op = t && opDe(t);
      if (!op) continue;
      aoAndar?.(i + 1, ids.length);
      try {
        const r = await api("/edicao", { method: "POST", body: JSON.stringify({ lista: S.lista.lista.id, tarefa: t.id, base: t.atualizada, op }) });
        const k = S.lista.tarefas.findIndex(x => x.id === r.tarefa.id); if (k >= 0) S.lista.tarefas[k] = r.tarefa; ok++;
      } catch (e) {
        if (e.dados?.tarefa) { const k = S.lista.tarefas.findIndex(x => x.id === e.dados.tarefa.id); if (k >= 0) S.lista.tarefas[k] = e.dados.tarefa; }
        falhas.push({ nome: t.nome, erro: e.status === 409 ? "mudou no ClickUp depois da leitura" : e.message });
      }
      S.lista.m = modelo(S.lista); // as próximas operações enxergam o que já foi gravado
    }
  } finally {
    gravando = false; document.documentElement.classList.remove("gravando");
    S.lista.lidoEm = new Date().toISOString(); S.lista.m = modelo(S.lista); renderVisao();
    if (S.tarefa) abrirDetalhe(S.tarefa, true);
  }
  return { ok, falhas };
}

/** Abre o editor certo para a coluna/propriedade, ancorado no elemento clicado. */
export function abrirEditor(ancora, id, col) {
  const t = atual(id);
  if (!t || !editavel(col)) return;
  if (col === "status") return menuStatus(ancora, t);
  if (col === "responsaveis") return menuResponsaveis(ancora, t);
  if (col === "etiquetas") return menuEtiquetas(ancora, t);
  const def = S.lista.m.defs.get(col.slice(2));
  if (def.tipo === "checkbox") { const v = t.campos[def.id]; return editar(t, { tipo: "campo", campo: def.id, valor: !(v === true || v === "true") }); }
  return editorCampo(ancora, t, def);
}

/* ---------- status ---------- */
function menuStatus(ancora, t) {
  if (rascunhoAtivo()) { toast("Há alterações pendentes no Gantt: grave ou descarte antes de mudar o status por aqui."); return; }
  menu(ancora, `<h5>Status</h5>${S.lista.m.statuses.map(s => `<button class="mi" data-s="${esc(s.nome)}" aria-checked="${s.nome === t.status.nome}"><span class="dot" style="--c:${esc(s.cor)}"></span><span>${esc(s.nome)}</span><span class="ck">✓</span></button>`).join("")}`,
    mn => mn.querySelectorAll("[data-s]").forEach(b => b.onclick = async () => {
      fecharMenu();
      if (b.dataset.s === t.status.nome) return;
      if (await editar(t, { tipo: "status", nome: b.dataset.s })) toast(`Status: ${b.dataset.s}.`);
    }));
}

/* ---------- listas de escolha múltipla (responsáveis, etiquetas) ---------- */
export function menuMultiplo(ancora, titulo, carregar, desenharItem, marcado, alternar) {
  const mn = menu(ancora, `<h5>${esc(titulo)}</h5><p class="cap" style="padding:4px 8px">Carregando…</p>`);
  mn.classList.add("ed-multi");
  carregar().then(itens => {
    if (!document.body.contains(mn)) return;
    let filtro = "";
    /* marcados primeiro, na ordem de quando o menu abriu (não pula enquanto se clica) */
    const t0 = atual(mn.dataset.t);
    itens = [...itens.filter(x => marcado(t0, x)), ...itens.filter(x => !marcado(t0, x))];
    const desenha = () => {
      const t = atual(mn.dataset.t), lista = itens.filter(x => !filtro || norm(x.nome).includes(norm(filtro)));
      mn.querySelector(".ed-itens").innerHTML = lista.map(x => `<button class="mi" data-k="${esc(x.chave)}" aria-checked="${marcado(t, x)}">${desenharItem(x)}<span class="ck">✓</span></button>`).join("")
        || '<p class="cap" style="padding:4px 8px">Nada encontrado.</p>';
      mn.querySelectorAll("[data-k]").forEach(b => b.onclick = async () => {
        const x = itens.find(i => i.chave === b.dataset.k);
        mn.classList.add("ocupado");
        await alternar(atual(mn.dataset.t), x, !marcado(atual(mn.dataset.t), x));
        mn.classList.remove("ocupado");
        if (document.body.contains(mn)) desenha();
      });
    };
    mn.innerHTML = `<h5>${esc(titulo)}</h5><input class="ed-busca" placeholder="Buscar" autocomplete="off"><div class="ed-itens"></div>`;
    const b = mn.querySelector(".ed-busca"); b.oninput = () => { filtro = b.value; desenha(); }; b.focus();
    desenha();
    /* com as opções carregadas o menu cresce: se passar do fim da tela, sobe para caber (ou abre acima do item) */
    const r = ancora.getBoundingClientRect(), h = mn.offsetHeight;
    if (r.bottom + 6 + h > innerHeight - 12) mn.style.top = Math.max(8, r.top - 6 - h >= 8 ? r.top - 6 - h : innerHeight - h - 12) + "px";
  }).catch(e => { if (document.body.contains(mn)) mn.innerHTML = `<p class="msg err" style="margin:6px">Não foi possível ler as opções: ${esc(e.message)}</p>`; });
  return mn;
}

function menuResponsaveis(ancora, t) {
  const mn = menuMultiplo(ancora, "Responsáveis",
    async () => (await opcoes()).membros.map(p => ({ ...p, chave: String(p.id) })),
    p => `${avatar(p)}<span>${esc(p.nome)}</span>`,
    (t, p) => t.responsaveis.some(r => String(r.id) === p.chave),
    async (t, p, por) => { if (await editar(t, { tipo: "responsavel", acao: por ? "add" : "rem", id: p.id })) toast(`${p.nome} ${por ? "agora é responsável" : "saiu dos responsáveis"}.`); });
  mn.dataset.t = t.id;
}

function menuEtiquetas(ancora, t) {
  const mn = menuMultiplo(ancora, "Etiquetas",
    async () => (await opcoes()).etiquetas.map(g => ({ ...g, chave: g.nome })),
    g => `<span class="tg" style="--c:${esc(g.bg || "#8E8E93")}">${esc(g.nome)}</span>`,
    (t, g) => t.etiquetas.some(e => e.nome.toLowerCase() === g.nome.toLowerCase()),
    async (t, g, por) => { if (await editar(t, { tipo: "etiqueta", acao: por ? "add" : "rem", nome: g.nome })) toast(`Etiqueta ${g.nome} ${por ? "colocada" : "retirada"}.`); });
  mn.dataset.t = t.id;
}

/* ---------- campos personalizados ---------- */
function editorCampo(ancora, t, def) {
  const v = t.campos[def.id];
  if (def.tipo === "drop_down") {
    const sel = def.opcoes.find(o => o.id === v || String(o.ordem) === String(v));
    return menu(ancora, `<h5>${esc(def.nome)}</h5>${def.opcoes.map(o => `<button class="mi" data-o="${esc(o.id)}" aria-checked="${sel?.id === o.id}"><span class="op" style="--c:${esc(o.cor || "#8E8E93")}">${esc(o.nome)}</span><span class="ck">✓</span></button>`).join("")}
      ${sel ? `<hr><button class="mi" data-o="">Limpar</button>` : ""}`,
      mn => mn.querySelectorAll("[data-o]").forEach(b => b.onclick = async () => {
        fecharMenu();
        if ((sel?.id || "") === b.dataset.o) return;
        if (await editar(t, { tipo: "campo", campo: def.id, valor: b.dataset.o || null })) toast(`${def.nome}: gravado.`);
      }));
  }
  if (def.tipo === "labels") {
    const mn = menuMultiplo(ancora, def.nome, async () => def.opcoes.map(o => ({ ...o, chave: o.id })),
      o => `<span class="tg" style="--c:${esc(o.cor || "#8E8E93")}">${esc(o.nome)}</span>`,
      (t, o) => (Array.isArray(t.campos[def.id]) ? t.campos[def.id] : []).includes(o.id),
      async (t, o, por) => {
        const agora = Array.isArray(t.campos[def.id]) ? t.campos[def.id] : [];
        await editar(t, { tipo: "campo", campo: def.id, valor: por ? [...agora, o.id] : agora.filter(x => x !== o.id) });
      });
    mn.dataset.t = t.id;
    return mn;
  }
  const tipoInput = { number: "text", currency: "text", date: "date", url: "url", email: "email" }[def.tipo] || "text";
  const inicial = v == null ? "" : def.tipo === "date" ? diaDeMs(v) || "" : ["number", "currency"].includes(def.tipo) ? String(v).replace(".", ",") : String(v);
  const area = def.tipo === "text";
  menu(ancora, `<div class="ed-pop"><div class="ed-h"><b>${esc(def.nome)}</b><span class="cap">${esc({ text: "Texto", short_text: "Texto curto", number: "Número", currency: "Valor (R$)", date: "Data", url: "Endereço da web", email: "E-mail" }[def.tipo] || def.tipo)}</span></div>
      ${area ? `<textarea class="ed-in" rows="4">${esc(inicial)}</textarea>` : `<input class="ed-in" type="${tipoInput}" value="${esc(inicial)}" ${["number", "currency"].includes(def.tipo) ? 'inputmode="decimal"' : ""} autocomplete="off">`}
      <div class="ed-acts">${v != null && v !== "" ? '<button class="btn" data-a="limpa">Limpar</button>' : ""}<span class="sp"></span><button class="btn" data-a="cancela">Cancelar</button><button class="btn primary" data-a="grava">Gravar</button></div></div>`,
    mn => {
      mn.classList.add("ed-menu");
      const inp = mn.querySelector(".ed-in");
      inp.focus(); if (inp.select && !area) inp.select();
      const grava = async valor => {
        if (valor === inicial) { fecharMenu(); return; }
        mn.classList.add("ocupado");
        const ok = await editar(t, { tipo: "campo", campo: def.id, valor: valor === "" ? null : valor });
        if (ok) { fecharMenu(); toast(`${def.nome}: gravado.`); } else if (document.body.contains(mn)) { mn.classList.remove("ocupado"); }
      };
      inp.onkeydown = ev => {
        if (ev.key === "Enter" && (!area || ev.metaKey || ev.ctrlKey)) { ev.preventDefault(); grava(inp.value.trim()); }
      };
      mn.querySelector('[data-a="grava"]').onclick = () => grava(inp.value.trim());
      mn.querySelector('[data-a="cancela"]').onclick = fecharMenu;
      mn.querySelector('[data-a="limpa"]')?.addEventListener("click", () => grava(""));
    });
}

/* rótulo legível do campo de uma alteração do histórico */
export function nomeCampoHist(campo) {
  const fixos = { pai: "Tarefa mãe", ini: "Início", fim: "Término", predecessoras: "Predecessoras", status: "Status", duracao: "Duração", etiqueta: "Etiquetas", responsavel: "Responsáveis", comentario: "Comentário" };
  if (fixos[campo]) return fixos[campo];
  if (campo.startsWith("c:")) return S.lista?.m.defs.get(campo.slice(2))?.nome || "Campo personalizado";
  return campo;
}
