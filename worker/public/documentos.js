/* Documentos: anotações e atas da equipe (guardadas no aplicativo, editadas com texto formatado e salvas sozinhas),
   Docs do ClickUp do espaço da GPI (só leitura) e os relatórios semanais de IA. Também desenha a aba Relatórios de
   cada cronograma: o relatório da IA mais recente e as anotações da equipe sobre aquele cronograma.
   Endereços: #/docs · #/docs/f/<nota|ata|ia|clickup> · #/docs/n/<id> · #/docs/c/<doc>[/<página>] */
import { S, api, toast, menu, fecharMenu, nomeDe } from "./aplicativo.js";
import { esc, avatar, norm } from "./campos.js";
import { md, paraMd, textoDe } from "./markdown.js";
import { metaDe } from "./estrutura.js";

const $ = s => document.querySelector(s);
const D = { app: null, cu: null, ia: null, paginas: {}, rel: {} }; // caches da sessão
export const NOME_DOC_IA = "Relatórios semanais da GPI (IA)";

/* ---------- utilidades ---------- */
const hojeBR = () => new Date().toLocaleDateString("pt-BR");
export function quando(x) {
  if (!x) return "";
  const t = typeof x === "number" ? x : Date.parse(x), s = (Date.now() - t) / 1000;
  if (s < 60) return "agora";
  if (s < 3600) return `há ${Math.floor(s / 60)} min`;
  if (s < 86400) return `há ${Math.floor(s / 3600)} h`;
  if (s < 7 * 86400) { const d = Math.floor(s / 86400); return d === 1 ? "ontem" : `há ${d} dias`; }
  return new Date(t).toLocaleDateString("pt-BR");
}
const pessoa = email => S.usuarios.find(u => u.email === email) || { nome: nomeDe(email), cor: "#8E8E93" };
const listas = () => S.est.empresas.flatMap(e => e.pastas.flatMap(p => p.listas.map(l => ({ ...l, empresa: e.empresa, grupo: e.nome, pasta: p.nome }))));
const nomeLista = id => { const l = listas().find(x => x.id === id); return l ? metaDe(l)?.nome || l.curto : null; };
const ICO = {
  nota: '<svg viewBox="0 0 16 16" class="di"><path d="M4 2.5h5.5L12.5 5.5V13a.5.5 0 0 1-.5.5H4a.5.5 0 0 1-.5-.5V3a.5.5 0 0 1 .5-.5z"/><path d="M6 8h4.5M6 10.5h3"/></svg>',
  ata: '<svg viewBox="0 0 16 16" class="di"><rect x="3" y="2.5" width="10" height="11" rx="1.2"/><path d="M5.5 6l1 1 2-2M5.5 10h5M9.5 6.5h1.5"/></svg>',
  ia: '<svg viewBox="0 0 16 16" class="di"><path d="M8 1.8l1.4 3.6 3.6 1.4-3.6 1.4L8 11.8 6.6 8.2 3 6.8l3.6-1.4z"/><path d="M12.5 10.5l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6z"/></svg>',
  clickup: '<svg viewBox="0 0 16 16" class="di"><path d="M3.5 10.2 6 8.3c1.3 1.7 3.1 1.7 4.4 0l2.4 1.9C10.5 13.1 5.8 13.1 3.5 10.2z"/><path d="M5 6.2 8.2 3.5l3.1 2.7"/></svg>',
};
const TIPO_NOME = { nota: "Anotação", ata: "Ata" };
function lembrar(h, nome) { try { const r = JSON.parse(localStorage.getItem("app-docs-recentes") || "[]").filter(x => x.h !== h); localStorage.setItem("app-docs-recentes", JSON.stringify([{ h, nome }, ...r].slice(0, 6))); } catch {} }

async function carregar({ fresco = false } = {}) {
  const [app, cu] = await Promise.all([
    !D.app || fresco ? api("/documentos") : D.app,
    !D.cu || fresco ? api("/clickup-docs" + (fresco ? "?fresco=1" : "")).then(r => r.docs).catch(e => ({ erro: e.message })) : D.cu,
  ]);
  D.app = app; D.cu = cu;
  D.ia = Array.isArray(cu) ? cu.find(d => d.ia) || null : null;
}
async function paginas(docId, fresco) {
  if (!D.paginas[docId] || fresco) D.paginas[docId] = await api(`/clickup-docs/${encodeURIComponent(docId)}${fresco ? "?fresco=1" : ""}`);
  return D.paginas[docId];
}
/** Para a busca geral: títulos das anotações, atas e Docs (carrega na primeira vez). */
export function docsParaBusca() {
  if (!D.app && !carregar.rodando) { carregar.rodando = carregar().catch(() => {}).finally(() => (carregar.rodando = null)); }
  const out = (D.app || []).map(d => ({ nome: d.titulo, sub: [TIPO_NOME[d.tipo], nomeLista(d.lista), d.trecho].filter(Boolean).join(" · "), href: `#/docs/n/${d.id}`, texto: d.titulo + " " + d.trecho }));
  if (Array.isArray(D.cu)) out.push(...D.cu.map(d => ({ nome: d.nome, sub: "Doc do ClickUp" + (d.pasta ? " · " + d.pasta : ""), href: `#/docs/c/${d.id}`, texto: d.nome })));
  return out;
}

/* ---------- editor de texto formatado ---------- */
const BARRA = [
  ["p", "Texto", "Texto normal"], ["h1", "T1", "Título 1  (# + espaço)"], ["h2", "T2", "Título 2  (## + espaço)"], ["h3", "T3", "Título 3  (### + espaço)"], ["|"],
  ["bold", "<b>N</b>", "Negrito  (⌘B)"], ["italic", "<i>I</i>", "Itálico  (⌘I)"], ["strikeThrough", "<s>S</s>", "Riscado"], ["|"],
  ["ul", '<svg viewBox="0 0 16 16"><circle cx="3" cy="4.5" r=".9"/><circle cx="3" cy="11.5" r=".9"/><path d="M6 4.5h7M6 11.5h7"/></svg>', "Lista  (- + espaço)"],
  ["ol", '<svg viewBox="0 0 16 16"><path d="M6 4.5h7M6 11.5h7"/><text x="1.2" y="6.4" font-size="5" stroke="none" fill="currentColor">1</text><text x="1.2" y="13.4" font-size="5" stroke="none" fill="currentColor">2</text></svg>', "Lista numerada  (1. + espaço)"],
  ["chk", '<svg viewBox="0 0 16 16"><rect x="1.8" y="2.8" width="4" height="4" rx="1"/><path d="m2.6 11.4 1 1 1.8-2M8 4.8h6M8 11.5h6"/></svg>', "Caixas de seleção  ([] + espaço)"], ["|"],
  ["quote", '<svg viewBox="0 0 16 16"><path d="M3 4v8M6 5.5h7M6 8h7M6 10.5h5"/></svg>', "Citação  (> + espaço)"],
  ["link", '<svg viewBox="0 0 16 16"><path d="M6.8 9.2a2.6 2.6 0 0 0 3.7 0l2-2a2.6 2.6 0 0 0-3.7-3.7l-.6.6"/><path d="M9.2 6.8a2.6 2.6 0 0 0-3.7 0l-2 2a2.6 2.6 0 0 0 3.7 3.7l.6-.6"/></svg>', "Link  (⌘K)"],
  ["hr", '<svg viewBox="0 0 16 16"><path d="M2 8h12"/></svg>', "Linha divisória"],
];
const ATALHOS = [[/^#$/, "h1"], [/^##$/, "h2"], [/^###$/, "h3"], [/^[-*]$/, "ul"], [/^1[.)]$/, "ol"], [/^\[ ?\]$/, "chk"], [/^>$/, "quote"]];

function blocoDe(ed, no) { while (no && no.parentNode !== ed) no = no.parentNode; return no; }
const liDe = no => (no?.nodeType === 1 ? no : no?.parentElement)?.closest("li");

/** Editor sobre um elemento: barra de ferramentas + área editável. `mudou()` é chamado a cada alteração. */
export function editor(caixa, conteudo, mudou) {
  caixa.innerHTML = `<div class="ed-barra" role="toolbar">${BARRA.map(([c, r, t]) => c === "|" ? '<span class="eb-sep"></span>' : `<button type="button" class="eb" data-c="${c}" data-tip="${esc(t)}" aria-label="${esc(t)}">${r}</button>`).join("")}</div>
    <div class="md md-ed" contenteditable="true" spellcheck="true"></div>`;
  const ed = caixa.querySelector(".md-ed");
  document.execCommand("defaultParagraphSeparator", false, "p");
  ed.innerHTML = md(conteudo) || "<p><br></p>";
  const avisa = () => { ed.querySelectorAll("ul.chk > li:not([data-ck])").forEach(li => (li.dataset.ck = "0")); mudou(); };
  const cmd = c => {
    ed.focus();
    if (["p", "h1", "h2", "h3"].includes(c)) document.execCommand("formatBlock", false, c);
    else if (c === "quote") document.execCommand("formatBlock", false, "blockquote");
    else if (c === "ul" || c === "ol") {
      const li = liDe(getSelection().anchorNode), ul = li?.parentElement;
      if (c === "ul" && ul?.classList.contains("chk")) { ul.classList.remove("chk"); ul.querySelectorAll(":scope > li").forEach(x => delete x.dataset.ck); }
      else document.execCommand(c === "ul" ? "insertUnorderedList" : "insertOrderedList");
    } else if (c === "chk") {
      let li = liDe(getSelection().anchorNode);
      if (!li || li.parentElement.tagName !== "UL") { document.execCommand("insertUnorderedList"); li = liDe(getSelection().anchorNode); }
      const ul = li?.parentElement; if (!ul) return;
      if (ul.classList.contains("chk")) { ul.classList.remove("chk"); ul.querySelectorAll(":scope > li").forEach(x => delete x.dataset.ck); }
      else { ul.classList.add("chk"); ul.querySelectorAll(":scope > li").forEach(x => (x.dataset.ck ||= "0")); }
    } else if (c === "link") {
      const sel = getSelection(), txt = sel.toString();
      const u = prompt("Endereço do link (https://…):", /^https?:\/\//.test(txt) ? txt : "https://");
      if (!u || !/^(https?:\/\/|mailto:)\S+$/i.test(u.trim())) { if (u) toast("Use um endereço que comece com https://"); return; }
      if (txt) document.execCommand("createLink", false, u.trim()); else document.execCommand("insertHTML", false, `<a href="${esc(u.trim())}">${esc(u.trim())}</a>&nbsp;`);
    } else if (c === "hr") document.execCommand("insertHorizontalRule");
    else document.execCommand(c);
    avisa(); estado();
  };
  caixa.querySelectorAll(".eb").forEach(b => { b.onmousedown = ev => ev.preventDefault(); b.onclick = () => cmd(b.dataset.c); });
  /* botões acesos conforme o cursor */
  const estado = () => {
    const sel = getSelection(); if (!sel.rangeCount || !ed.contains(sel.anchorNode)) return;
    const bl = blocoDe(ed, sel.anchorNode)?.tagName?.toLowerCase(), li = liDe(sel.anchorNode);
    caixa.querySelectorAll(".eb").forEach(b => {
      const c = b.dataset.c;
      const on = ["bold", "italic", "strikeThrough"].includes(c) ? document.queryCommandState(c)
        : c === bl || (c === "quote" && bl === "blockquote") || (c === "chk" && li?.parentElement.classList.contains("chk"))
        || (c === "ul" && li?.parentElement.tagName === "UL" && !li.parentElement.classList.contains("chk")) || (c === "ol" && li?.parentElement.tagName === "OL");
      b.classList.toggle("on", !!on);
    });
  };
  document.addEventListener("selectionchange", estado);
  ed.addEventListener("input", avisa);
  /* atalhos de Markdown no começo da linha e ⌘K para link */
  ed.addEventListener("keydown", ev => {
    if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === "k") { ev.preventDefault(); ev.stopPropagation(); cmd("link"); return; }
    if (ev.key === "Enter") { setTimeout(() => { const li = liDe(getSelection().anchorNode); if (li?.parentElement.classList.contains("chk") && !li.textContent.trim()) li.dataset.ck = "0"; }, 0); return; }
    if (ev.key !== " ") return;
    const sel = getSelection(); if (!sel.isCollapsed) return;
    const bl = blocoDe(ed, sel.anchorNode); if (!bl || !["P", "DIV"].includes(bl.tagName) || liDe(sel.anchorNode)) return;
    const r = sel.getRangeAt(0).cloneRange(); r.selectNodeContents(bl); r.setEnd(sel.anchorNode, sel.anchorOffset);
    const antes = r.toString(), at = ATALHOS.find(([re]) => re.test(antes));
    if (!at || antes.length !== bl.textContent.length) return;
    ev.preventDefault(); bl.innerHTML = "<br>";
    const rr = document.createRange(); rr.setStart(bl, 0); rr.collapse(true); sel.removeAllRanges(); sel.addRange(rr);
    cmd(at[1]);
  });
  /* caixa de seleção: clique na caixinha marca/desmarca */
  ed.addEventListener("mousedown", ev => {
    const li = ev.target.closest?.("li[data-ck]"); if (!li || ev.clientX > li.getBoundingClientRect().left) return;
    ev.preventDefault(); li.dataset.ck = li.dataset.ck === "1" ? "0" : "1"; mudou();
  });
  /* colar: só o que o Markdown representa (tira estilos de Word, ClickUp, e-mail) */
  ed.addEventListener("paste", ev => {
    const html = ev.clipboardData.getData("text/html"), txt = ev.clipboardData.getData("text/plain");
    ev.preventDefault();
    let mdx = txt;
    if (html) { const t = document.createElement("div"); t.innerHTML = html.replace(/<(script|style|meta|link)[\s\S]*?(<\/\1>|>)/gi, ""); mdx = paraMd(t); }
    const h = md(mdx);
    document.execCommand("insertHTML", false, /^<p>[\s\S]*<\/p>$/.test(h) && !h.includes("</p><") ? h.slice(3, -4) : h);
  });
  return {
    ler: () => paraMd(ed),
    trocar: c => { ed.innerHTML = md(c) || "<p><br></p>"; },
    foco: () => ed.focus(),
    fim: () => document.removeEventListener("selectionchange", estado),
  };
}

/* ---------- documento do aplicativo aberto: salva sozinho ---------- */
let aberto = null; // { id, versao, ultimo, titulo, ed, t, gravando, conflito }
export async function salvarPendente() { if (aberto?.t) { clearTimeout(aberto.t); await gravar(); } }
addEventListener("beforeunload", ev => { if (aberto?.t || aberto?.gravando) { ev.preventDefault(); ev.returnValue = ""; } });

function pintaEstado(txt, cls = "") { const el = $("#dEstado"); if (el) { el.textContent = txt; el.className = "d-est " + cls; } }
function agenda() {
  if (!aberto || aberto.conflito) return;
  clearTimeout(aberto.t); pintaEstado("Editando…");
  aberto.t = setTimeout(gravar, 1200);
}
async function gravar() {
  const a = aberto; if (!a) return;
  a.t = null;
  if (a.gravando) { a.t = setTimeout(gravar, 600); return; }
  const conteudo = a.ed.ler(), titulo = ($("#dTitulo")?.value ?? a.titulo).trim() || "Sem título";
  const corpo = {};
  if (conteudo !== a.ultimo) corpo.conteudo = conteudo;
  if (titulo !== a.titulo) corpo.titulo = titulo;
  if (!Object.keys(corpo).length) { pintaEstado(a.salvoEm ? "Salvo " + quando(a.salvoEm) : ""); return; }
  a.gravando = true; pintaEstado("Salvando…");
  try {
    const { documento: d } = await api("/documentos/" + a.id, { method: "PUT", body: JSON.stringify({ ...corpo, versao: a.versao }) });
    Object.assign(a, { versao: d.versao, ultimo: d.conteudo, titulo: d.titulo, salvoEm: d.atualizado_em });
    atualizaNaLista(d);
    if (aberto === a) pintaEstado("Salvo", "ok");
  } catch (e) {
    if (e.status === 409 && e.dados?.documento) { a.conflito = e.dados.documento; if (aberto === a) mostraConflito(a); }
    else { pintaEstado("Não salvou: " + e.message, "err"); if (aberto === a) a.t = setTimeout(gravar, 8000); }
  } finally { a.gravando = false; }
}
function mostraConflito(a) {
  const d = a.conflito;
  pintaEstado("Não salvo", "err");
  const el = $("#dConflito"); if (!el) return;
  el.hidden = false;
  el.innerHTML = `<b>${esc(pessoa(d.atualizado_por).nome)} gravou este documento ${esc(quando(d.atualizado_em))}, enquanto você editava.</b>
    <span>Escolha qual versão fica. A outra é copiada para a área de transferência, para você não perder nada.</span>
    <span class="acts"><button class="btn" data-k="deles">Ficar com a versão de ${esc(pessoa(d.atualizado_por).nome.split(" ")[0])}</button><button class="btn primary" data-k="minha">Gravar a minha por cima</button></span>`;
  el.querySelector('[data-k="deles"]').onclick = async () => {
    try { await navigator.clipboard.writeText(a.ed.ler()); } catch {}
    a.ed.trocar(d.conteudo); if ($("#dTitulo")) $("#dTitulo").value = d.titulo;
    Object.assign(a, { versao: d.versao, ultimo: d.conteudo, titulo: d.titulo, conflito: null }); el.hidden = true; atualizaNaLista(d);
    pintaEstado("Versão atual carregada; a sua foi copiada", "ok");
  };
  el.querySelector('[data-k="minha"]').onclick = async () => {
    try { await navigator.clipboard.writeText(d.conteudo); } catch {}
    Object.assign(a, { versao: d.versao, ultimo: d.conteudo, titulo: d.titulo, conflito: null }); el.hidden = true; await gravar();
  };
}
function atualizaNaLista(d) {
  if (!D.app) return;
  const i = D.app.findIndex(x => x.id === d.id), m = { ...d, trecho: textoDe(d.conteudo).slice(0, 180) }; delete m.conteudo;
  if (i >= 0) D.app[i] = m; else D.app.unshift(m);
  D.app.sort((a, b) => b.atualizado_em.localeCompare(a.atualizado_em));
  const it = document.querySelector(`.dl-it[data-h="#/docs/n/${d.id}"]`);
  if (it) { it.querySelector("b").textContent = d.titulo; const s = it.querySelector(".dl-s"); if (s) s.textContent = linhaMeta(m); }
  delete D.rel[d.lista];
}
const linhaMeta = d => [nomeLista(d.lista), `${pessoa(d.atualizado_por).nome.split(" ")[0]} · ${quando(d.atualizado_em)}`].filter(Boolean).join(" · ");

/** Cria uma anotação ou ata e abre. */
export async function novoDocumento(tipo, lista = null, conteudo = null) {
  const nomeL = lista ? nomeLista(lista) : null;
  const titulo = tipo === "ata" ? `Ata${nomeL ? " – " + nomeL : ""} – ${hojeBR()}` : "Sem título";
  const modelo = tipo === "ata" ? `Data: ${hojeBR()}\nParticipantes: \n\n## Pauta\n- \n\n## Decisões\n- \n\n## Encaminhamentos\n- [ ] Responsável · prazo: ` : "";
  try {
    const d = await api("/documentos", { method: "POST", body: JSON.stringify({ tipo, titulo, lista, conteudo: conteudo ?? modelo }) });
    D.app = [d, ...(D.app || [])]; delete D.rel[lista];
    location.hash = `#/docs/n/${d.id}`;
    return d;
  } catch (e) { toast("Não foi possível criar: " + e.message); }
}

/* ---------- página Documentos ---------- */
const FILTROS = [["", "Todos"], ["nota", "Anotações"], ["ata", "Atas"], ["ia", "Relatórios de IA"], ["clickup", "Docs do ClickUp"]];
let busca = "";

export async function paginaDocs(resto, { fresco = false } = {}) {
  await salvarPendente();
  aberto?.ed.fim(); aberto = null;
  const [modo, a, b] = resto;
  const filtro = modo === "f" ? a : modo === "c" && D.ia && a === D.ia.id ? "ia" : "";
  $("#topo").innerHTML = `<div class="tb-2 pg"><h1>Documentos</h1><span class="emp-meta">Anotações e atas da equipe, Docs do ClickUp e relatórios de IA</span><span class="sp"></span>
    <button class="btn primary" id="dNovo">+ Novo</button></div>`;
  $("#dNovo").onclick = ev => menu(ev.currentTarget, `<h5>Novo documento</h5><button class="mi" data-t="nota">${ICO.nota}<span>Anotação</span></button><button class="mi" data-t="ata">${ICO.ata}<span>Ata de reunião</span></button>
      <hr><p class="cap" style="margin:4px 8px 6px;max-width:260px">Fica guardado no aplicativo, visível para toda a equipe. Pode ser ligado a um cronograma e aparece na aba Relatórios dele.</p>`,
    m => m.querySelectorAll("[data-t]").forEach(x => x.onclick = () => { fecharMenu(); novoDocumento(x.dataset.t); }));
  const c = $("#conteudo");
  if (!D.app || fresco) c.innerHTML = `<p class="empty" style="padding:22px">Carregando os documentos…</p>`;
  try { await carregar({ fresco }); } catch (e) { c.innerHTML = `<p class="msg err" style="margin:22px">Não foi possível ler os documentos: ${esc(e.message)}</p>`; return; }
  c.innerHTML = `<div class="docs"><aside class="docs-l">
      <label class="busca dl-busca"><svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="7" cy="7" r="4.5"/><path d="m10.5 10.5 3 3"/></svg><input id="dBusca" placeholder="Buscar documentos" value="${esc(busca)}" autocomplete="off"></label>
      <nav class="dl-f">${FILTROS.map(([k, n]) => `<a href="#/docs${k ? "/f/" + k : ""}" aria-current="${filtro === k}">${n}</a>`).join("")}</nav>
      <div class="dl" id="dLista"></div></aside>
    <section class="docs-r" id="docsR"></section></div>`;
  const pintaLista = async () => { $("#dLista").innerHTML = await listaHtml(filtro); marcar(); };
  await pintaLista();
  const bi = $("#dBusca"); bi.oninput = () => { busca = bi.value; clearTimeout(bi.t); bi.t = setTimeout(pintaLista, 150); };
  if (modo === "n" && a) return abrirApp(+a);
  if (modo === "c" && a) return abrirClickUp(a, b, fresco);
  $("#docsR").innerHTML = inicioHtml(filtro);
  ligarInicio();
}
function marcar() { document.querySelectorAll(".dl-it").forEach(x => x.classList.toggle("on", x.dataset.h === location.hash || (location.hash.startsWith(x.dataset.h + "/") && x.dataset.h.startsWith("#/docs/c/")))); }

async function listaHtml(filtro) {
  const q = norm(busca), passa = s => !q || norm(s).includes(q);
  let h = "";
  const item = (href, ico, nome, sub) => `<a class="dl-it" href="${href}" data-h="${href}">${ico}<span><b>${esc(nome)}</b>${sub ? `<small class="dl-s">${esc(sub)}</small>` : ""}</span></a>`;
  if (["", "nota", "ata"].includes(filtro)) {
    const its = D.app.filter(d => (!filtro || d.tipo === filtro) && passa(d.titulo + " " + d.trecho + " " + (nomeLista(d.lista) || "")));
    h += `<div class="dl-g">No aplicativo<span class="n">${its.length}</span></div>` + (its.map(d => item(`#/docs/n/${d.id}`, ICO[d.tipo], d.titulo, linhaMeta(d))).join("") || `<p class="dl-v">${q ? "Nada encontrado." : "Nenhum documento ainda. Use + Novo."}</p>`);
  }
  if (filtro === "ia" || (filtro === "" && D.ia)) {
    if (!D.ia) h += `<div class="dl-g">Relatórios de IA</div><p class="dl-v">O Doc "${esc(NOME_DOC_IA)}" ainda não existe no ClickUp.</p>`;
    else {
      let ps = [];
      try { ps = (await paginas(D.ia.id)).paginas; } catch (e) { h += `<p class="dl-v">Não foi possível ler: ${esc(e.message)}</p>`; }
      const its = ps.filter(p => passa(p.nome));
      h += `<div class="dl-g">Relatórios de IA<span class="n">${its.length}</span></div>` + its.map(p => item(`#/docs/c/${D.ia.id}/${p.id}`, ICO.ia, p.nome, p.paginas[0] ? "Última: " + p.paginas.map(x => x.nome).sort((a, b) => dataBR(b).localeCompare(dataBR(a)))[0] : "")).join("");
    }
  }
  if (filtro === "" || filtro === "clickup") {
    if (!Array.isArray(D.cu)) h += `<div class="dl-g">No ClickUp</div><p class="dl-v">Não foi possível ler os Docs do ClickUp${D.cu?.erro ? ": " + esc(D.cu.erro) : ""}.</p>`;
    else {
      const its = D.cu.filter(d => !d.ia && passa(d.nome + " " + (d.pasta || "")));
      h += `<div class="dl-g">No ClickUp · só leitura<span class="n">${its.length}</span></div>` + its.map(d => item(`#/docs/c/${d.id}`, ICO.clickup, d.nome, [d.pasta, quando(d.atualizado)].filter(Boolean).join(" · "))).join("");
    }
  }
  return h;
}
const dataBR = n => { const m = String(n).match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/); return m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : ""; };

function inicioHtml(filtro) {
  const rec = (() => { try { return JSON.parse(localStorage.getItem("app-docs-recentes") || "[]"); } catch { return []; } })();
  return `<div class="d-ini">
    <div class="vazio-card"><span class="vz-i">${ICO[filtro] || ICO.nota}</span><h2>${filtro === "ia" ? "Relatórios semanais de IA" : filtro === "clickup" ? "Docs do ClickUp" : "Documentos da GPI"}</h2>
      <p>${filtro === "ia" ? `Toda segunda às 7h, uma rotina do Claude lê os cronogramas e escreve, no Doc "${esc(NOME_DOC_IA)}" do ClickUp, uma página por semana para cada empreendimento. O mais recente aparece também na aba Relatórios do cronograma.`
        : filtro === "clickup" ? "Docs do espaço INC | Gestão de Projetos Inc., lidos do ClickUp. Para editar, use o botão Abrir no ClickUp."
        : "Escolha um documento à esquerda ou crie uma anotação ou ata. Elas ficam guardadas no aplicativo, salvam sozinhas e podem ser ligadas a um cronograma."}</p>
      ${filtro === "" || filtro === "nota" || filtro === "ata" ? `<div class="acts"><button class="btn" data-novo="nota">${ICO.nota}Nova anotação</button><button class="btn primary" data-novo="ata">${ICO.ata}Nova ata</button></div>` : ""}
    </div>
    ${rec.length && !filtro ? `<div class="d-rec"><h3 class="pg-t">Abertos recentemente</h3>${rec.map(r => `<a class="dl-it" href="${esc(r.h)}">${ICO[r.h.includes("/c/") ? "clickup" : "nota"]}<span><b>${esc(r.nome)}</b></span></a>`).join("")}</div>` : ""}</div>`;
}
function ligarInicio() { document.querySelectorAll("[data-novo]").forEach(b => b.onclick = () => novoDocumento(b.dataset.novo)); }

/* documento do aplicativo */
async function abrirApp(id) {
  const r = $("#docsR"); r.innerHTML = `<p class="empty" style="padding:22px">Abrindo…</p>`;
  let d;
  try { d = await api("/documentos/" + id); } catch (e) { r.innerHTML = `<div class="vazio-card"><h2>Documento não encontrado</h2><p>${esc(e.message)}. Ele pode ter sido apagado.</p></div>`; return; }
  lembrar(`#/docs/n/${d.id}`, d.titulo);
  const opLista = listas();
  const grupos = [...new Set(opLista.map(l => l.grupo + " · " + l.pasta))];
  r.innerHTML = `<article class="d-doc">
    <header class="d-h">
      <span class="pill d-tipo">${ICO[d.tipo]}${TIPO_NOME[d.tipo]}</span>
      <select id="dLista" class="d-sel" aria-label="Cronograma ligado" data-tip="Cronograma ligado: o documento aparece na aba Relatórios dele">
        <option value="">Sem cronograma</option>${grupos.map(g => `<optgroup label="${esc(g)}">${opLista.filter(l => l.grupo + " · " + l.pasta === g).map(l => `<option value="${l.id}"${l.id === d.lista ? " selected" : ""}>${esc(metaDe(l)?.nome || l.curto)}</option>`).join("")}</optgroup>`).join("")}
      </select>
      <span class="sp"></span><span id="dEstado" class="d-est"></span>
      <button class="btn icon" id="dMais" aria-label="Mais ações" data-tip="Mais ações">⋯</button>
    </header>
    <div class="d-conf" id="dConflito" hidden></div>
    <input class="d-titulo" id="dTitulo" value="${esc(d.titulo)}" maxlength="200" placeholder="Sem título" aria-label="Título">
    <p class="d-autor">${avatar(pessoa(d.criado_por))} Criado por ${esc(pessoa(d.criado_por).nome)} em ${new Date(d.criado_em).toLocaleDateString("pt-BR")}${d.atualizado_por && d.atualizado_em !== d.criado_em ? ` · alterado por ${esc(pessoa(d.atualizado_por).nome)} ${esc(quando(d.atualizado_em))}` : ""}</p>
    <div class="d-ed" id="dEd"></div></article>`;
  aberto = { id: d.id, versao: d.versao, ultimo: d.conteudo, titulo: d.titulo, salvoEm: d.atualizado_em };
  aberto.ed = editor($("#dEd"), d.conteudo, agenda);
  /* o que o editor devolve pode diferir do texto guardado só na forma: vale como base */
  aberto.ultimo = aberto.ed.ler();
  const t = $("#dTitulo");
  t.oninput = agenda;
  t.onkeydown = ev => { if (ev.key === "Enter") { ev.preventDefault(); aberto.ed.foco(); } };
  if (d.titulo === "Sem título" && !d.conteudo) { t.select(); t.focus(); }
  $("#dLista").onchange = async ev => {
    await salvarPendente();
    try { const { documento: n } = await api("/documentos/" + d.id, { method: "PUT", body: JSON.stringify({ lista: ev.target.value || null, versao: aberto.versao }) });
      delete D.rel[aberto.lista]; aberto.versao = n.versao; aberto.lista = n.lista; atualizaNaLista(n); toast(n.lista ? `Ligado a ${nomeLista(n.lista)}.` : "Desligado do cronograma."); }
    catch (e) { toast(e.status === 409 ? "Outra pessoa alterou o documento. Abra de novo." : "Não gravou: " + e.message); }
  };
  aberto.lista = d.lista;
  $("#dMais").onclick = ev => menu(ev.currentTarget, `<button class="mi" data-a="md">Copiar como Markdown</button>${d.lista ? `<button class="mi" data-a="cron">Abrir o cronograma</button>` : ""}<hr><button class="mi perigo" data-a="apaga">Apagar documento</button>`,
    m => m.querySelectorAll("[data-a]").forEach(x => x.onclick = async () => {
      fecharMenu();
      if (x.dataset.a === "md") { try { await navigator.clipboard.writeText(aberto.ed.ler()); toast("Copiado."); } catch { toast("Não foi possível copiar."); } }
      if (x.dataset.a === "cron") location.hash = `#/l/${aberto.lista}/v/relatorios`;
      if (x.dataset.a === "apaga") {
        if (!confirm(`Apagar "${$("#dTitulo").value}" para toda a equipe?`)) return;
        try { clearTimeout(aberto.t); await api("/documentos/" + d.id, { method: "DELETE" }); D.app = D.app.filter(x => x.id !== d.id); delete D.rel[aberto.lista]; aberto = null; toast("Documento apagado."); location.hash = "#/docs"; }
        catch (e) { toast(e.message); }
      }
    }));
  pintaEstado(d.atualizado_em ? "Salvo" : "", "ok");
}

/* Doc do ClickUp (só leitura) */
async function abrirClickUp(docId, pagId, fresco) {
  const r = $("#docsR"); r.innerHTML = `<p class="empty" style="padding:22px">Lendo o Doc no ClickUp…</p>`;
  let dados;
  try { dados = await paginas(docId, fresco); } catch (e) { r.innerHTML = `<div class="vazio-card"><h2>Não foi possível abrir</h2><p>${esc(e.message)}</p></div>`; return; }
  const { doc } = dados, todas = [];
  const anda = (ps, n) => ps.forEach(p => { todas.push({ ...p, n }); anda(p.paginas, n + 1); });
  anda(dados.paginas, 0);
  const ehIA = doc.ia;
  /* no relatório de IA, a página do empreendimento abre na semana mais recente */
  let p = todas.find(x => x.id === pagId) || todas[0];
  if (ehIA && p && p.n === 0 && p.paginas.length) p = [...p.paginas].sort((a, b) => dataBR(b.nome).localeCompare(dataBR(a.nome)))[0];
  lembrar(`#/docs/c/${docId}`, doc.nome);
  const arvore = todas.length > 1 ? `<nav class="d-arv">${todas.map(x => `<a href="#/docs/c/${docId}/${x.id}" style="padding-left:${10 + x.n * 14}px" aria-current="${x.id === p?.id}">${esc(x.nome)}</a>`).join("")}</nav>` : "";
  r.innerHTML = `<article class="d-doc ro">
    <header class="d-h"><span class="pill d-tipo">${ehIA ? ICO.ia + "Relatório de IA" : ICO.clickup + "Doc do ClickUp"}</span><span class="cap">${esc(doc.pasta || "")} · só leitura · lido ${esc(quando(Date.parse(dados.lidoEm)))}</span>
      <span class="sp"></span><a class="btn" href="${esc(doc.url)}${p ? "/" + esc(p.id) : ""}" target="_blank" rel="noopener">Abrir no ClickUp ↗</a></header>
    <div class="d-cu${arvore ? " com-arv" : ""}">${arvore}<div class="d-pag">
      <p class="d-doc-n">${esc(doc.nome)}</p><h1 class="d-titulo ro">${esc(p?.nome || doc.nome)}</h1>
      ${p?.atualizado ? `<p class="d-autor">Atualizado ${esc(quando(p.atualizado))}</p>` : ""}
      <div class="md">${p ? md(ehIA ? semLinkCron(p.conteudo) : p.conteudo) || '<p class="muted">Página sem texto.</p>' : '<p class="muted">Doc sem páginas.</p>'}</div></div></div></article>`;
}

/* ---------- aba Relatórios do cronograma ---------- */
export function esquecerRelatorios() { for (const k of Object.keys(D.rel)) delete D.rel[k]; D.paginas = {}; D.app = null; D.cu = null; }
export async function renderRelatorios() {
  const lista = S.lista.lista.id, c = $("#conteudo");
  c.innerHTML = `<div class="rel"><section class="rel-ia" id="relIA"><p class="empty">Lendo o relatório de IA no ClickUp…</p></section>
    <aside class="rel-n"><div class="rel-nh"><h3>Anotações da equipe</h3><span class="sp"></span><button class="btn" id="rAta">${ICO.ata}Nova ata</button></div>
      <div class="rel-comp"><textarea id="rNota" rows="3" placeholder="Escreva uma anotação rápida sobre este cronograma… (⌘↩ para salvar)"></textarea>
        <div class="rel-ca"><span class="cap">Fica no aplicativo, visível para toda a equipe.</span><span class="sp"></span><button class="btn primary" id="rSalva" disabled>Salvar anotação</button></div></div>
      <div id="relNotas"><p class="empty">Carregando…</p></div></aside></div>`;
  const ta = $("#rNota"), bs = $("#rSalva");
  ta.oninput = () => (bs.disabled = !ta.value.trim());
  ta.onkeydown = ev => { if (ev.key === "Enter" && (ev.metaKey || ev.ctrlKey)) { ev.preventDefault(); bs.click(); } };
  bs.onclick = async () => {
    const txt = ta.value.trim(); if (!txt) return;
    bs.disabled = true;
    const primeira = textoDe(txt.split("\n")[0]).slice(0, 80) || "Anotação";
    try {
      const d = await api("/documentos", { method: "POST", body: JSON.stringify({ tipo: "nota", titulo: primeira, lista, conteudo: txt }) });
      ta.value = ""; D.app?.unshift(d); delete D.rel[lista]; toast("Anotação salva."); pintaNotas(lista);
    } catch (e) { toast("Não salvou: " + e.message); bs.disabled = false; }
  };
  $("#rAta").onclick = () => novoDocumento("ata", lista);
  pintaNotas(lista);
  pintaIA(lista);
}
/* o trecho sem o título repetido (nas anotações rápidas o título é a primeira linha) */
const resto = d => { const t = d.trecho || ""; return t.startsWith(d.titulo) ? t.slice(d.titulo.length).trim() : t; };
/* a linha "Cronograma: <link>" serve para a rotina e o app acharem a página; não precisa aparecer */
const semLinkCron = c => String(c || "").replace(/^\s*Cronograma:\s*\S*\/li\/\d+\S*\s*$/m, "").trim();
async function pintaNotas(lista) {
  const el = $("#relNotas"); if (!el) return;
  let ds;
  try { ds = D.rel[lista] ||= await api(`/documentos?lista=${lista}`); } catch (e) { el.innerHTML = `<p class="msg err">Não foi possível ler as anotações: ${esc(e.message)}</p>`; return; }
  if (S.lista?.lista.id !== lista) return;
  el.innerHTML = ds.length ? ds.map(d => `<a class="rel-nc" href="#/docs/n/${d.id}">
      <span class="rel-nt">${ICO[d.tipo]}<b>${esc(d.titulo)}</b></span>${resto(d) ? `<span class="rel-tr">${esc(resto(d))}</span>` : ""}
      <span class="rel-na">${avatar(pessoa(d.atualizado_por || d.criado_por))}${esc(pessoa(d.atualizado_por || d.criado_por).nome)} · ${esc(quando(d.atualizado_em))}</span></a>`).join("")
    : `<p class="empty">Nenhuma anotação sobre este cronograma ainda.</p>`;
}
let semanaSel = {};
async function pintaIA(lista, fresco = false) {
  const el = $("#relIA"); if (!el) return;
  let r;
  try { r = await api(`/lista/${lista}/relatorios${fresco ? "?fresco=1" : ""}`); }
  catch (e) { el.innerHTML = `<p class="msg err">Não foi possível ler o relatório de IA: ${esc(e.message)}</p>`; return; }
  if (S.lista?.lista.id !== lista) return;
  const nome = metaDe(S.lista.lista)?.nome || S.lista.lista.curto;
  if (!r.semanas?.length) {
    el.innerHTML = `<div class="vazio-card"><span class="vz-i">${ICO.ia}</span><h2>Ainda não há relatório de IA para ${esc(nome)}</h2>
      <p>${r.doc ? `O Doc "${esc(NOME_DOC_IA)}" existe, mas não tem uma página para este cronograma.` : `O Doc "${esc(NOME_DOC_IA)}" ainda não foi criado no ClickUp.`}
      Toda segunda às 7h, a rotina do Claude escreve uma página por semana para cada empreendimento, e a mais recente aparece aqui.</p>
      ${r.doc ? `<a class="btn" href="${esc(r.doc.url)}" target="_blank" rel="noopener">Abrir o Doc no ClickUp ↗</a>` : ""}</div>`;
    return;
  }
  const sel = r.semanas.find(s => s.id === semanaSel[lista]) || r.semanas[0];
  el.innerHTML = `<header class="rel-h"><span class="pill d-tipo">${ICO.ia}Relatório semanal da IA</span>
      <div class="rel-sem">${r.semanas.slice(0, 6).map((s, i) => `<button class="rel-s${s.id === sel.id ? " on" : ""}" data-s="${s.id}">${i === 0 ? "Mais recente · " : ""}${esc(s.nome)}</button>`).join("")}
        ${r.semanas.length > 6 ? `<button class="rel-s" id="rMais">Anteriores (${r.semanas.length - 6}) ▾</button>` : ""}</div>
      <span class="sp"></span><a class="btn" href="${esc(sel.url)}" target="_blank" rel="noopener" data-tip="Abrir esta semana no ClickUp">ClickUp ↗</a></header>
    <div class="md rel-md">${md(semLinkCron(sel.conteudo)) || '<p class="muted">Página sem texto.</p>'}</div>
    <p class="cap rel-pe">Escrito pela IA a partir dos cronogramas e do Registro de Desvios. Confira os números antes de decidir. Atualizado ${esc(quando(sel.atualizado))} · <a href="#/docs/c/${esc(r.doc.id)}/${esc(r.pagina.id)}">ver todas as semanas</a></p>`;
  el.querySelectorAll("[data-s]").forEach(b => b.onclick = () => { semanaSel[lista] = b.dataset.s; pintaIA(lista); });
  $("#rMais")?.addEventListener("click", ev => menu(ev.currentTarget, `<h5>Semanas anteriores</h5>${r.semanas.slice(6).map(s => `<button class="mi" data-s="${s.id}">${esc(s.nome)}</button>`).join("")}`,
    m => m.querySelectorAll("[data-s]").forEach(b => b.onclick = () => { fecharMenu(); semanaSel[lista] = b.dataset.s; pintaIA(lista); })));
}
