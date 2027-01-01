/* Lista: seleção de várias tarefas (caixa no extremo esquerdo da linha, Shift para intervalo) com barra de ações em lote,
   e arraste de linhas (alça à esquerda do nome) para reordenar ou tornar subtarefa de outra tarefa.
   A ordem manual é da visualização (fica no aplicativo); status e tarefa mãe são gravados no ClickUp, só nas listas liberadas. */
import { ic } from "./icones.js";
import { S, menu, fecharMenu, mudouConfig, toast } from "./aplicativo.js";
import { esc, norm, avatar, nomeLimpo, curto } from "./campos.js";
import { podeEditar, editarVarios, opcoes } from "./edicao.js";
import { rascunhoAtivo } from "./cronograma.js";

export const SEL = new Set();
let selLista = null, ancoraSel = null;
const $ = s => document.querySelector(s);
const nomeT = t => nomeLimpo(t.nome) || curto(t.nome);
const desc = (id, m) => (m.filhos.get(id) || []).flatMap(f => [f, ...desc(f, m)]);
const nivel = (t, m) => { let n = 0, x = t; while (x.pai && m.porId.has(x.pai)) { n++; x = m.porId.get(x.pai); } return n; };
const altura = (id, m) => 1 + Math.max(0, ...(m.filhos.get(id) || []).map(f => altura(f, m)));

/* chamado no começo de cada desenho da Lista */
export function prepararSelecao() {
  if (selLista !== S.lista.lista.id) { SEL.clear(); selLista = S.lista.lista.id; ancoraSel = null; }
  for (const id of [...SEL]) if (!S.lista.m.porId.has(id)) SEL.delete(id);
}
export const caixa = id => `<td class="pd sel-c"><label class="ck-l"><input type="checkbox" data-s="${id}" ${SEL.has(id) ? "checked" : ""} aria-label="Selecionar"></label></td>`;
export const alca = id => `<span class="alca" data-arr="${id}" data-tip="Arraste para mover" aria-hidden="true"><svg viewBox="0 0 8 14"><circle cx="2" cy="2" r="1.2"/><circle cx="6" cy="2" r="1.2"/><circle cx="2" cy="7" r="1.2"/><circle cx="6" cy="7" r="1.2"/><circle cx="2" cy="12" r="1.2"/><circle cx="6" cy="12" r="1.2"/></svg></span>`;

/* ---------- seleção ---------- */
addEventListener("keydown", ev => {
  if (ev.key === "Escape" && SEL.size && !$("#menu") && !S.tarefa && S.cfg?.tipo === "lista") { SEL.clear(); window.dispatchEvent(new Event("gpi-sel")); }
});
export function ligarSelecao(c, redesenhar) {
  const tabela = c.querySelector("table.fi"); if (!tabela) return;
  const linhas = () => [...c.querySelectorAll("tr.e")].map(x => x.dataset.id);
  const marca = () => {
    c.querySelectorAll("input[data-s]").forEach(i => { i.checked = SEL.has(i.dataset.s); i.closest("tr").classList.toggle("marc", i.checked); });
    c.querySelectorAll("input[data-sg]").forEach(i => { const ids = JSON.parse(i.dataset.sg); const n = ids.filter(x => SEL.has(x)).length; i.checked = n && n === ids.length; i.indeterminate = n > 0 && n < ids.length; });
    tabela.classList.toggle("com-sel", SEL.size > 0);
    barra(c, redesenhar);
  };
  c.querySelectorAll("input[data-s]").forEach(i => {
    i.onclick = ev => {
      ev.stopPropagation();
      const id = i.dataset.s, ord = linhas();
      if (ev.shiftKey && ancoraSel && ord.includes(ancoraSel)) {
        const [a, b] = [ord.indexOf(ancoraSel), ord.indexOf(id)].sort((x, y) => x - y);
        ord.slice(a, b + 1).forEach(x => (i.checked ? SEL.add(x) : SEL.delete(x)));
      } else i.checked ? SEL.add(id) : SEL.delete(id);
      ancoraSel = id; marca();
    };
    i.closest("td").onclick = ev => ev.stopPropagation();
  });
  c.querySelectorAll("input[data-sg]").forEach(i => {
    i.onclick = ev => { ev.stopPropagation(); JSON.parse(i.dataset.sg).forEach(x => (i.checked ? SEL.add(x) : SEL.delete(x))); marca(); };
    i.closest("td").onclick = ev => ev.stopPropagation();
  });
  marca();
}

function barra(c, redesenhar) {
  let b = c.querySelector("#selBar");
  if (!SEL.size) { if (b) { b.classList.add("sai"); setTimeout(() => b.remove(), 220); } return; }
  const nova = !b || b.classList.contains("sai");
  if (nova) { b?.remove(); b = document.createElement("div"); b.id = "selBar"; b.className = "sel-bar"; c.append(b); }
  const pode = podeEditar();
  const bt = (id, ico, txt, dica) => `<button class="cb lgb" id="${id}" ${pode ? "" : "disabled"} data-tip="${esc(pode ? dica : "Edição em lote só nos cronogramas liberados para gravação")}">${ico}<span class="cb-t">${txt}</span></button>`;
  b.innerHTML = `<span class="sel-n"><b>${SEL.size}</b> ${SEL.size === 1 ? "selecionada" : "selecionadas"}</span><i class="sel-sep"></i>
    ${bt("lStatus", '<i class="sel-dot"></i>', "Status", "Mudar o status")}
    ${bt("lResp", ic("pessoas"), "Responsáveis", "Colocar ou tirar responsáveis")}
    ${bt("lDep", '<svg viewBox="0 0 16 16" class="ic-l"><path d="M2.5 2.5h5l6 6-5 5-6-6z"/><circle cx="5.5" cy="5.5" r="1"/></svg>', "Departamento", "Colocar ou tirar etiquetas de departamento")}
    ${bt("lPai", ic("subSeta"), "Tornar subtarefa de…", "Colocar as selecionadas embaixo de outra tarefa")}
    <i class="sel-sep"></i><button class="ib lgb" id="lLimpa" data-tip="Desmarcar todas (Esc)"><svg viewBox="0 0 16 16" class="ic-l"><path d="m4.5 4.5 7 7m0-7-7 7"/></svg></button>`;
  const ids = () => [...SEL];
  const fim = async (r, rotulo) => {
    if (!r) return;
    if (r.falhas.length) toast(`${rotulo}: ${r.ok} gravada(s), ${r.falhas.length} com problema (${r.falhas[0].nome}: ${r.falhas[0].erro}).`);
    else toast(`${rotulo}: ${r.ok} tarefa(s) gravada(s) no ClickUp.`);
  };
  const andando = (i, n) => { const s = $("#selBar .sel-n"); if (s) s.innerHTML = `Gravando <b>${i}</b> de ${n}…`; };
  b.querySelector("#lLimpa").onclick = () => { SEL.clear(); redesenhar(); };
  if (!pode) return;
  const m = S.lista.m;
  b.querySelector("#lStatus").onclick = ev => {
    if (rascunhoAtivo()) { toast("Há alterações pendentes no Gantt: grave ou descarte antes de mudar o status."); return; }
    menu(ev.currentTarget, `<h5>Status de ${SEL.size} tarefa(s)</h5>${m.statuses.map(s => `<button class="mi" data-st="${esc(s.nome)}"><span class="dot" style="--c:${esc(s.cor)}"></span><span>${esc(s.nome)}</span></button>`).join("")}`,
      mn => mn.querySelectorAll("[data-st]").forEach(x => x.onclick = async () => {
        fecharMenu(); const nome = x.dataset.st;
        fim(await editarVarios(ids(), t => (t.status.nome === nome ? null : { tipo: "status", nome }), andando), `Status ${nome}`);
      }));
  };
  const multi = (ancora, titulo, carregar, item, op) => {
    let acao = "add";
    const mn = menu(ancora, `<h5>${esc(titulo)}</h5><p class="cap" style="padding:4px 8px">Carregando…</p>`);
    carregar().then(itens => {
      if (!document.body.contains(mn)) return;
      let filtro = "";
      const pinta = () => {
        const l = itens.filter(x => !filtro || norm(x.nome).includes(norm(filtro)));
        mn.querySelector(".ed-itens").innerHTML = l.map(x => `<button class="mi" data-k="${esc(x.chave)}">${item(x)}</button>`).join("") || '<p class="cap" style="padding:4px 8px">Nada encontrado.</p>';
        mn.querySelectorAll("[data-k]").forEach(bt => bt.onclick = async () => {
          const x = itens.find(i => i.chave === bt.dataset.k); fecharMenu();
          fim(await editarVarios(ids(), t => op(t, x, acao), andando), `${acao === "add" ? "+" : "−"} ${x.nome}`);
        });
      };
      mn.innerHTML = `<h5>${esc(titulo)}</h5><div class="vl-ed"><span class="seg"><button data-ac="add" aria-pressed="true">Colocar</button><button data-ac="rem" aria-pressed="false">Tirar</button></span></div>
        <input class="ed-busca" placeholder="Buscar" autocomplete="off"><div class="ed-itens"></div>`;
      mn.querySelectorAll("[data-ac]").forEach(x => x.onclick = () => { acao = x.dataset.ac; mn.querySelectorAll("[data-ac]").forEach(y => y.setAttribute("aria-pressed", y === x)); });
      const bu = mn.querySelector(".ed-busca"); bu.oninput = () => { filtro = bu.value; pinta(); }; bu.focus();
      pinta();
    }).catch(e => { if (document.body.contains(mn)) mn.innerHTML = `<p class="msg err" style="margin:6px">Não foi possível ler as opções: ${esc(e.message)}</p>`; });
  };
  b.querySelector("#lResp").onclick = ev => multi(ev.currentTarget, `Responsáveis de ${SEL.size} tarefa(s)`,
    async () => (await opcoes()).membros.map(p => ({ ...p, chave: String(p.id) })), p => `${avatar(p)}<span>${esc(p.nome)}</span>`,
    (t, p, acao) => (t.responsaveis.some(r => String(r.id) === p.chave) === (acao === "add") ? null : { tipo: "responsavel", acao, id: p.id }));
  b.querySelector("#lDep").onclick = ev => multi(ev.currentTarget, `Departamento de ${SEL.size} tarefa(s)`,
    async () => (await opcoes()).etiquetas.map(g => ({ ...g, chave: g.nome })), g => `<span class="tg" style="--c:${esc(g.bg || "#8E8E93")}">${esc(g.nome)}</span>`,
    (t, g, acao) => (t.etiquetas.some(e => e.nome.toLowerCase() === g.nome.toLowerCase()) === (acao === "add") ? null : { tipo: "etiqueta", acao, nome: g.nome }));
  b.querySelector("#lPai").onclick = ev => escolherMae(ev.currentTarget, ids(), async pai => {
    fim(await editarVarios(ids(), t => (t.pai === pai ? null : { tipo: "pai", pai }), andando), `Subtarefas de ${nomeT(m.porId.get(pai))}`);
  });
}

/* escolher a nova tarefa mãe: não pode ser uma das tarefas movidas nem estar embaixo delas; no máximo 3 níveis */
function escolherMae(ancora, ids, ok) {
  const m = S.lista.m, fora = new Set(ids.flatMap(id => [id, ...desc(id, m)]));
  const alt = Math.max(...ids.map(id => altura(id, m)));
  const cand = [...m.porId.values()].filter(x => !fora.has(x.id) && nivel(x, m) + 1 + alt <= 3);
  menu(ancora, `<h5>Tornar subtarefa de…</h5><input class="vb" placeholder="Buscar a tarefa mãe" autocomplete="off"><div class="vb-l"></div>
    <p class="cap" style="margin:6px 8px 2px">Grava no ClickUp. Pela integração do ClickUp não dá para desfazer (voltar a ser Etapa): só no ClickUp.</p>`, mn => {
    const l = mn.querySelector(".vb-l"), bu = mn.querySelector(".vb");
    const pinta = () => {
      const q = norm(bu.value);
      l.innerHTML = cand.filter(x => !q || norm(x.nome).includes(q)).slice(0, 40).map(x => `<button class="mi" data-p="${x.id}"><span class="vb-n">${x.pai ? "↳ " : ""}${esc(nomeT(x))}</span></button>`).join("") || `<p class="empty">Nada encontrado.</p>`;
      l.querySelectorAll("[data-p]").forEach(b => b.onclick = () => { fecharMenu(); ok(b.dataset.p); });
    };
    bu.oninput = pinta; pinta(); setTimeout(() => bu.focus(), 30);
  });
}

/* ---------- arraste ---------- */
export function ligarArraste(c, redesenhar) {
  const tb = c.querySelector(".tabela");
  c.querySelectorAll(".alca[data-arr]").forEach(h => h.onpointerdown = ev => {
    if (ev.button !== 0) return;
    ev.preventDefault(); ev.stopPropagation();
    const m = S.lista.m, id = h.dataset.arr, t = m.porId.get(id), tr = h.closest("tr");
    const r0 = tr.getBoundingClientRect();
    const fant = document.createElement("div"); fant.className = "arr-fant";
    fant.innerHTML = `${ic("etapa")}<span>${esc(nomeT(t))}</span>${SEL.has(id) && SEL.size > 1 ? `<b>+${SEL.size - 1}</b>` : ""}`;
    document.body.append(fant);
    const lin = document.createElement("div"); lin.className = "arr-lin"; tb.append(lin);
    tr.classList.add("arrastando"); document.documentElement.classList.add("arrastando");
    const dx = ev.clientX - r0.left;
    let alvo = null, rolar = 0, ultimo = ev;
    const fora = new Set([id, ...desc(id, m)]);
    const decide = e => {
      fant.style.transform = `translate(${e.clientX - Math.min(dx, 40)}px,${e.clientY - 14}px)`;
      const sob = document.elementFromPoint(e.clientX, e.clientY)?.closest("tr.e");
      c.querySelectorAll("tr.alvo").forEach(x => x.classList.remove("alvo"));
      lin.style.opacity = 0; alvo = null;
      if (!sob || fora.has(sob.dataset.id)) return;
      const r = sob.getBoundingClientRect(), f = (e.clientY - r.top) / r.height, x = m.porId.get(sob.dataset.id);
      const ninho = f > .3 && f < .7;
      if (ninho) { alvo = { modo: "dentro", id: x.id }; sob.classList.add("alvo"); return; }
      alvo = { modo: f <= .3 ? "antes" : "depois", id: x.id };
      const rt = tb.getBoundingClientRect(), nm = sob.querySelector(".nmc")?.getBoundingClientRect();
      lin.style.cssText = `opacity:1;top:${(f <= .3 ? r.top : r.bottom) - rt.top + tb.scrollTop - 1}px;left:${(nm?.left ?? r.left) - rt.left + tb.scrollLeft}px;right:20px`;
    };
    const passo = () => { if (rolar) { tb.scrollTop += rolar; decide(ultimo); } raf = requestAnimationFrame(passo); };
    let raf = requestAnimationFrame(passo);
    const move = e => {
      ultimo = e; const rt = tb.getBoundingClientRect();
      rolar = e.clientY < rt.top + 50 ? -10 : e.clientY > rt.bottom - 50 ? 10 : 0;
      decide(e);
    };
    const solta = () => {
      removeEventListener("pointermove", move); removeEventListener("pointerup", solta); cancelAnimationFrame(raf);
      fant.remove(); lin.remove(); tr.classList.remove("arrastando"); document.documentElement.classList.remove("arrastando");
      c.querySelectorAll("tr.alvo").forEach(x => x.classList.remove("alvo"));
      if (alvo) soltar(t, alvo, redesenhar);
    };
    addEventListener("pointermove", move); addEventListener("pointerup", solta);
  });
}

async function soltar(t, alvo, redesenhar) {
  const m = S.lista.m, x = m.porId.get(alvo.id), cfg = S.cfg;
  const mover = SEL.has(t.id) && SEL.size > 1 ? [...SEL].filter(id => !SEL.has(m.porId.get(id)?.pai)) : [t.id];
  const novoPai = alvo.modo === "dentro" ? x.id : x.pai || null;
  const mudaPai = mover.filter(id => (m.porId.get(id).pai || null) !== novoPai);
  if (mudaPai.length) {
    if (!novoPai) { toast("Pela integração do ClickUp uma subtarefa não volta a ser Etapa. Faça isso no ClickUp."); return; }
    if (!podeEditar()) { toast("Mudar a tarefa mãe só nos cronogramas liberados para gravação."); return; }
    if (mudaPai.some(id => nivel(m.porId.get(novoPai), m) + 1 + altura(id, m) > 3)) { toast("Ficaria com mais de 3 níveis (Etapa › subtarefa › subtarefa)."); return; }
    if (!confirm(`Tornar ${mudaPai.length === 1 ? `"${nomeT(m.porId.get(mudaPai[0]))}"` : `${mudaPai.length} tarefas`} subtarefa de "${nomeT(m.porId.get(novoPai))}"? Grava no ClickUp.`)) return;
  }
  // status do grupo de destino (agrupado por status, entre Etapas)
  const mudaSt = cfg.agrupar === "status" && alvo.modo !== "dentro" && !x.pai ? mover.filter(id => m.porId.get(id).status.nome !== x.status.nome) : [];
  if (mudaSt.length) {
    if (!podeEditar()) { toast("Mudar o status só nos cronogramas liberados para gravação."); return; }
    if (rascunhoAtivo()) { toast("Há alterações pendentes no Gantt: grave ou descarte antes de mudar o status."); return; }
    if (!confirm(`Mudar o status de ${mudaSt.length} tarefa(s) para "${x.status.nome}"? Grava no ClickUp.`)) return;
  }
  // ordem manual da visualização
  if (alvo.modo !== "dentro") {
    const irmas = (x.pai ? m.filhos.get(x.pai) || [] : m.etapas.map(e => e.id)).filter(id => !mover.includes(id));
    const tela = [...document.querySelectorAll("#conteudo tr.e")].map(r => r.dataset.id);
    const atual = ordemAtual(irmas, cfg, m, tela), k = atual.indexOf(x.id) + (alvo.modo === "depois" ? 1 : 0);
    atual.splice(k, 0, ...mover);
    const resto = (cfg.ordem || []).filter(id => !atual.includes(id));
    cfg.ordem = [...resto, ...atual]; cfg.ordenar = { col: "manual", dir: 1 };
  }
  if (mudaPai.length) { const r = await editarVarios(mudaPai, () => ({ tipo: "pai", pai: novoPai })); if (r?.falhas.length) toast(`Não gravou: ${r.falhas[0].erro}.`); else if (r) toast(`${r.ok} tarefa(s) agora são subtarefas de ${nomeT(m.porId.get(novoPai))}.`); }
  if (mudaSt.length) { const r = await editarVarios(mudaSt, () => ({ tipo: "status", nome: x.status.nome })); if (r?.falhas.length) toast(`Status não gravado: ${r.falhas[0].erro}.`); }
  mudouConfig(); redesenhar?.();
}
/* ordem que está na tela para um conjunto de irmãs (manual se houver; senão, por início) */
export function ordemAtual(ids, cfg, m, tela = []) {
  const pt = new Map(tela.map((id, i) => [id, i])), pos = new Map((cfg.ordem || []).map((id, i) => [id, i]));
  const ini = id => m.porId.get(id)?.ini || "9", nome = id => nomeLimpo(m.porId.get(id)?.nome || "");
  return [...ids].sort((a, b) => (pt.get(a) ?? 1e9) - (pt.get(b) ?? 1e9) || (pos.get(a) ?? 1e9) - (pos.get(b) ?? 1e9)
    || (ini(a) < ini(b) ? -1 : ini(a) > ini(b) ? 1 : 0) || nome(a).localeCompare(nome(b), "pt"));
}
