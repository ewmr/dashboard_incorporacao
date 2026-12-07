/* Markdown do aplicativo: as anotações e atas são guardadas em Markdown e os Docs do ClickUp chegam em Markdown.
   md() gera HTML seguro (tudo escapado; só os elementos conhecidos e links http(s)/mailto) e paraMd() faz o caminho
   de volta, do editor (contenteditable) para Markdown. Subconjunto: títulos, negrito, itálico, riscado, código,
   links, listas (com níveis), caixas de seleção, citações, linha horizontal, tabelas e blocos de código. */

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const URL_OK = /^(https?:\/\/|mailto:)/i;

/* ---------- Markdown -> HTML ---------- */
function inline(s) {
  const guard = [];
  const poe = h => `\u0000${guard.push(h) - 1}\u0000`;
  s = String(s)
    .replace(/\\([\\`*_~[\]()#>|.+-])/g, (_, c) => poe(esc(c)))
    .replace(/`([^`]+)`/g, (_, c) => poe(`<code>${esc(c)}</code>`))
    .replace(/\[([^\]]*)\]\(([^)\s]+)\)/g, (_, t, u) => poe(URL_OK.test(u) ? `<a href="${esc(u)}" target="_blank" rel="noopener">${inlineSemLink(t)}</a>` : esc(t)))
    .replace(/\bhttps?:\/\/[^\s<>()]*[^\s<>().,;:!?'"]/g, u => poe(`<a href="${esc(u)}" target="_blank" rel="noopener">${esc(u)}</a>`));
  s = enfatiza(esc(s));
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => guard[+i]);
}
const inlineSemLink = t => enfatiza(esc(t));
const enfatiza = s => s
  .replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, "<b>$1</b>")
  .replace(/__(?=\S)([\s\S]*?\S)__/g, "<b>$1</b>")
  .replace(/~~(?=\S)([\s\S]*?\S)~~/g, "<s>$1</s>")
  .replace(/(^|[^*\w])\*(?=\S)([^*]*?\S)\*(?!\w)/g, "$1<i>$2</i>")
  .replace(/(^|[^_\w])_(?=\S)([^_]*?\S)_(?!\w)/g, "$1<i>$2</i>");

const RE_ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const RE_TAB_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
const celulas = l => l.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map(c => c.trim());

function lista(itens) {
  let i = 0;
  const nivel = base => {
    const ord = itens[i].ord, chk = itens[i].chk != null;
    let h = `<${ord ? "ol" : "ul"}${chk && !ord ? ' class="chk"' : ""}>`, aberto = false;
    while (i < itens.length && itens[i].ind >= base) {
      if (itens[i].ind === base && itens[i].ord !== ord) break;
      if (itens[i].ind > base && aberto) { h = h.slice(0, -5) + nivel(itens[i].ind) + "</li>"; continue; }
      const it = itens[i++];
      h += `<li${it.chk != null ? ` data-ck="${it.chk ? 1 : 0}"` : ""}>${inline(it.txt) || "<br>"}</li>`; aberto = true;
    }
    return h + `</${ord ? "ol" : "ul"}>`;
  };
  let h = "";
  while (i < itens.length) h += nivel(itens[i].ind);
  return h;
}

export function md(texto) {
  const ls = String(texto || "").replace(/\r\n?/g, "\n").split("\n");
  let h = "", par = [];
  const fechaPar = () => { if (par.length) { h += `<p>${par.map(inline).join("<br>")}</p>`; par = []; } };
  for (let i = 0; i < ls.length; i++) {
    const l = ls[i];
    if (!l.trim()) { fechaPar(); continue; }
    if (/^\s*```/.test(l)) {
      fechaPar(); const cod = [];
      for (i++; i < ls.length && !/^\s*```/.test(ls[i]); i++) cod.push(ls[i]);
      h += `<pre><code>${esc(cod.join("\n"))}</code></pre>`; continue;
    }
    let m;
    if ((m = l.match(/^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/))) { fechaPar(); const n = Math.min(m[1].length, 3); h += `<h${n}>${inline(m[2])}</h${n}>`; continue; }
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(l)) { fechaPar(); h += "<hr>"; continue; }
    if (/^\s*>/.test(l)) {
      fechaPar(); const q = [];
      for (; i < ls.length && /^\s*>/.test(ls[i]); i++) q.push(ls[i].replace(/^\s*>\s?/, ""));
      i--; h += `<blockquote>${md(q.join("\n"))}</blockquote>`; continue;
    }
    if (/^\s*\|/.test(l) && RE_TAB_SEP.test(ls[i + 1] || "")) {
      fechaPar(); const cab = celulas(l); i += 2; const linhas = [];
      for (; i < ls.length && /^\s*\|/.test(ls[i]); i++) linhas.push(celulas(ls[i]));
      i--;
      h += `<div class="md-tab"><table><thead><tr>${cab.map(c => `<th>${inline(c)}</th>`).join("")}</tr></thead><tbody>${linhas.map(r => `<tr>${cab.map((_, k) => `<td>${inline(r[k] || "")}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
      continue;
    }
    if (RE_ITEM.test(l)) {
      fechaPar(); const itens = [];
      for (; i < ls.length; i++) {
        const x = ls[i].match(RE_ITEM);
        if (x) {
          const ck = x[2].length === 1 && x[3].match(/^\[( |x|X)\]\s*(.*)$/);
          itens.push({ ind: x[1].replace(/\t/g, "    ").length, ord: /\d/.test(x[2]), chk: ck ? ck[1] !== " " : null, txt: ck ? ck[2] : x[3] });
        } else if (ls[i].trim() && /^\s{2,}/.test(ls[i]) && itens.length) itens[itens.length - 1].txt += " " + ls[i].trim();
        else break;
      }
      i--; h += lista(itens); continue;
    }
    par.push(l.trim());
  }
  fechaPar();
  return h;
}

/* ---------- HTML do editor -> Markdown ---------- */
const escMd = s => s.replace(/([\\`*_~[\]])/g, "\\$1");
const BLOCOS = new Set(["P", "DIV", "H1", "H2", "H3", "H4", "H5", "H6", "UL", "OL", "BLOCKQUOTE", "PRE", "HR", "TABLE"]);

function inlineMd(no, emLista = false) {
  let s = "";
  for (const c of no.childNodes) {
    if (c.nodeType === 3) { s += escMd(c.nodeValue.replace(/ /g, " ")); continue; }
    if (c.nodeType !== 1) continue;
    const t = c.tagName;
    if (t === "BR") { s += emLista ? " " : "\n"; continue; }
    if (t === "UL" || t === "OL") continue;
    const dentro = inlineMd(c, emLista);
    const envolve = marca => { const m = dentro.match(/^(\s*)([\s\S]*?)(\s*)$/); return m[2] ? m[1] + marca + m[2] + marca + m[3] : dentro; };
    if (t === "B" || t === "STRONG") s += envolve("**");
    else if (t === "I" || t === "EM") s += envolve("*");
    else if (t === "S" || t === "STRIKE" || t === "DEL") s += envolve("~~");
    else if (t === "CODE") s += "`" + c.textContent.replace(/`/g, "") + "`";
    else if (t === "A") { const u = c.getAttribute("href") || ""; s += URL_OK.test(u) && dentro.trim() ? `[${dentro}](${u.replace(/[()\s]/g, encodeURIComponent)})` : dentro; }
    else if (c.style?.fontWeight >= 600 || c.style?.fontWeight === "bold") s += envolve("**");
    else if (c.style?.fontStyle === "italic") s += envolve("*");
    else s += dentro;
  }
  return s;
}
function listaMd(el, nivel) {
  const ord = el.tagName === "OL", chk = el.classList.contains("chk"), out = [];
  let n = 1;
  for (const c of el.children) {
    if (c.tagName === "UL" || c.tagName === "OL") { out.push(listaMd(c, nivel + 1)); continue; }
    if (c.tagName !== "LI") continue;
    const marca = ord ? `${n++}. ` : chk ? `- [${c.dataset.ck === "1" ? "x" : " "}] ` : "- ";
    out.push("  ".repeat(nivel) + marca + inlineMd(c, true).replace(/\n/g, " ").trim());
    for (const sub of c.children) if (sub.tagName === "UL" || sub.tagName === "OL") out.push(listaMd(sub, nivel + 1));
  }
  return out.filter(Boolean).join("\n");
}
/* texto de parágrafo que, no começo da linha, seria lido como título, lista, citação ou linha */
const protegeInicio = s => s.split("\n").map(l => l.replace(/^(\s*)(#{1,6}\s|[-+]\s|>|-{3,}\s*$)/, "$1\\$2").replace(/^(\s*\d+)([.)]\s)/, "$1\\$2")).join("\n");
export function paraMd(raiz) {
  const blocos = [];
  let solto = null; // texto e elementos inline fora de bloco viram parágrafo
  const fecha = () => { if (solto) { const t = protegeInicio(inlineMd(solto).trim()); if (t) blocos.push(t); solto = null; } };
  for (const c of [...raiz.childNodes]) {
    if (c.nodeType === 1 && BLOCOS.has(c.tagName)) {
      fecha();
      const t = c.tagName;
      if (/^H[1-6]$/.test(t)) { const x = inlineMd(c, true).trim(); if (x) blocos.push("#".repeat(Math.min(+t[1], 3)) + " " + x); }
      else if (t === "UL" || t === "OL") blocos.push(listaMd(c, 0));
      else if (t === "BLOCKQUOTE") { const x = paraMd(c); if (x) blocos.push(x.split("\n").map(l => "> " + l).join("\n")); }
      else if (t === "HR") blocos.push("---");
      else if (t === "PRE") blocos.push("```\n" + c.textContent.replace(/\n$/, "") + "\n```");
      else if (t === "TABLE") {
        const rs = [...c.querySelectorAll("tr")].map(r => [...r.children].map(x => inlineMd(x, true).replace(/\|/g, "\\|").trim()));
        if (rs.length) blocos.push([rs[0], rs[0].map(() => "---"), ...rs.slice(1)].map(r => "| " + r.join(" | ") + " |").join("\n"));
      }
      else if ([...c.children].some(x => BLOCOS.has(x.tagName))) { const x = paraMd(c); if (x) blocos.push(x); }
      else { const x = protegeInicio(inlineMd(c).replace(/\n+$/, "")); if (x.trim()) blocos.push(x); }
    } else {
      if (!solto) solto = document.createElement("p");
      solto.append(c.cloneNode(true));
    }
  }
  fecha();
  return blocos.join("\n\n");
}

/* texto simples a partir do Markdown (trechos e busca) */
export const textoDe = s => String(s || "").replace(/```[\s\S]*?```/g, " ").replace(/^\s*(#+|>|[-*+]|\d+[.)])\s+(\[[ xX]\]\s*)?/gm, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_~`|\\]/g, "").replace(/\s+/g, " ").trim();
