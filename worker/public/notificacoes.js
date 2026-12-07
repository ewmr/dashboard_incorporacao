/* Notificações: sino na barra superior com o que mudou nos últimos 14 dias (términos de Etapas, alterações feitas
   pelo app por outras pessoas, anotações e atas, relatórios de IA). O contador mostra o que a pessoa ainda não viu;
   abrir a lista marca tudo como visto. */
import { S, api, nomeDe } from "./aplicativo.js";
import { esc, avatar } from "./campos.js";
import { LOGO } from "./estrutura.js";
import { nomeCampoHist } from "./edicao.js";

const $ = s => document.querySelector(s);
let N = null, vistoAntes = null;
const br = d => (d ? d.slice(8, 10) + "/" + d.slice(5, 7) : "—");
const nomeLista = id => S.est?.empresas.flatMap(e => e.pastas.flatMap(p => p.listas)).find(l => l.id === id)?.curto || "cronograma";
const pessoa = e => S.usuarios.find(u => u.email === e) || { nome: nomeDe(e), cor: "#8E8E93" };

export async function atualizarNotificacoes() {
  try { N = await api("/notificacoes"); } catch { return; }
  const b = $("#sino"); if (!b) return;
  b.querySelector(".badge")?.remove();
  if (N.novas) b.insertAdjacentHTML("beforeend", `<span class="badge">${N.novas > 99 ? "99+" : N.novas}</span>`);
  b.dataset.tip = N.novas ? `${N.novas} novidade(s)` : "Notificações";
}

function linha(i, nova) {
  const quando = new Date(i.em).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  let ico, txt, sub = "", href;
  if (i.tipo === "termino") {
    ico = `<img class="nt-logo" src="${LOGO[i.co] || ""}" alt="">`; href = `#/l/${i.lista}/v/gantt`;
    txt = `<b>${esc(i.listaNome)}</b>: ${i.itens.length === 1 ? "o término de uma Etapa mudou" : `${i.itens.length} Etapas mudaram de término`}`;
    sub = i.itens.slice(0, 3).map(x => `${esc(nomeCurto(x.nome))}: ${br(x.antes)} → ${br(x.depois)}`).join("<br>") + (i.itens.length > 3 ? `<br>e mais ${i.itens.length - 3}` : "");
  } else if (i.tipo === "app") {
    ico = avatar(pessoa(i.quem)); href = `#/l/${i.lista}`;
    const campos = [...new Set(i.campos.map(c => nomeCampoHist(c)))].join(", ");
    txt = `<b>${esc(pessoa(i.quem).nome)}</b> alterou ${i.n === 1 ? esc(nomeCurto(i.nome) || "uma tarefa") : i.n + " itens"} em <b>${esc(nomeLista(i.lista))}</b>`;
    sub = esc(campos) + (i.erro ? " · alguma alteração não conferiu" : "");
  } else if (i.tipo === "doc") {
    ico = avatar(pessoa(i.quem)); href = `#/docs/n/${i.doc}`;
    txt = `<b>${esc(pessoa(i.quem).nome)}</b> ${i.novo ? "criou" : "editou"} ${i.docTipo === "ata" ? "a ata" : "a anotação"} <b>${esc(i.titulo)}</b>`;
    sub = i.lista ? esc(nomeLista(i.lista)) : "";
  } else {
    ico = `<span class="nt-ia">✦</span>`; href = `#/docs/c/${i.doc}/${i.pagina}`;
    txt = `Novo relatório de IA: <b>${esc(i.titulo)}</b>`;
  }
  return `<a class="nt-i${nova ? " nova" : ""}" href="${href}">${ico}<span class="nt-t"><span>${txt}</span>${sub ? `<small>${sub}</small>` : ""}<small class="nt-q">${quando}</small></span></a>`;
}
const nomeCurto = n => String(n || "").split("|").pop().replace(/^📌\s*/, "").trim();

function pintar(pop) {
  if (!N) { pop.innerHTML = `<p class="cap" style="padding:14px">Carregando…</p>`; return; }
  const hoje = new Date().toDateString(), ontem = new Date(Date.now() - 864e5).toDateString();
  let h = `<div class="nt-h"><b>Notificações</b><span class="cap">últimos 14 dias</span></div><div class="nt-l">`, g = null;
  for (const i of N.itens) {
    const d = new Date(i.em), k = d.toDateString() === hoje ? "Hoje" : d.toDateString() === ontem ? "Ontem" : d.toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "2-digit" });
    if (k !== g) { g = k; h += `<div class="nt-g">${k}</div>`; }
    h += linha(i, i.em > vistoAntes);
  }
  pop.innerHTML = h + (N.itens.length ? "" : `<p class="cap" style="padding:14px">Nada novo nos últimos 14 dias.</p>`) + "</div>";
}

export function ligarNotificacoes() {
  const b = $("#sino");
  b.onclick = async ev => {
    if ($("#ntPop")) { $("#ntPop").remove(); return; }
    ev.stopPropagation();
    const pop = document.createElement("div"); pop.id = "ntPop"; pop.className = "nt-pop"; pop.setAttribute("role", "dialog"); pop.setAttribute("aria-label", "Notificações");
    document.body.append(pop);
    const r = b.getBoundingClientRect(); pop.style.top = r.bottom + 8 + "px"; pop.style.right = Math.max(8, innerWidth - r.right) + "px";
    vistoAntes = N?.vistoEm || ""; pintar(pop);
    if (!N) { await atualizarNotificacoes(); vistoAntes = N?.vistoEm || ""; pintar(pop); }
    if (N?.novas) { api("/notificacoes/vistas", { method: "POST" }).catch(() => {}); N.novas = 0; N.vistoEm = new Date().toISOString(); b.querySelector(".badge")?.remove(); }
    pop.addEventListener("click", e => { if (e.target.closest("a")) pop.remove(); });
    const fora = e => { if (!pop.contains(e.target) && !b.contains(e.target)) { pop.remove(); document.removeEventListener("mousedown", fora); } };
    setTimeout(() => document.addEventListener("mousedown", fora), 0);
  };
  atualizarNotificacoes();
  setInterval(atualizarNotificacoes, 5 * 60e3);
}
