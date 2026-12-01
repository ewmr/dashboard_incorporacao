/* Rede de vínculos: grafo em camadas (cada coluna = distância desde as tarefas sem predecessora). */
import * as M from "./motor.js";
import { modelo, esc, brc, curto, corStatus, detalheTarefa } from "./gpi.js";

export function rede(card) {
  const m = modelo();
  const arestas = [];
  for (const t of m.tarefas) for (const v of M.lerPredecessoras(t.predecessoras).vinculos) if (m.porId.has(v.id)) arestas.push({ de: v.id, para: t.id, v, manda: m.linhas.get(t.id)?.manda === v.id });
  const ids = [...new Set(arestas.flatMap(a => [a.de, a.para]))];
  if (!ids.length) { card.innerHTML = `<div class="ch"><div><h3>Rede de vínculos</h3></div></div><p class="vazio">Nenhum vínculo no campo 🔗 Predecessoras desta lista ainda.</p>`; return; }

  /* camada = maior distância desde uma origem (ignora arestas em ciclo) */
  const nivel = new Map(ids.map(id => [id, 0]));
  for (let k = 0; k < ids.length; k++) for (const a of arestas) if (nivel.get(a.para) < nivel.get(a.de) + 1 && nivel.get(a.de) + 1 < ids.length) nivel.set(a.para, nivel.get(a.de) + 1);
  const colunas = [];
  for (const id of ids) (colunas[nivel.get(id)] ||= []).push(id);
  colunas.forEach(c => c.sort((a, b) => (m.porId.get(a).ini || "9").localeCompare(m.porId.get(b).ini || "9")));
  const NW = 200, NH = 46, GX = 70, GY = 18, P = 20;
  const pos = new Map();
  colunas.forEach((c, i) => c.forEach((id, j) => pos.set(id, { x: P + i * (NW + GX), y: P + j * (NH + GY) })));
  const W = P * 2 + colunas.length * (NW + GX) - GX, H = P * 2 + Math.max(...colunas.map(c => c.length)) * (NH + GY) - GY;

  let s = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Rede de vínculos">
    <defs><marker id="rp" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="var(--label-3)"/></marker>
    <marker id="rpm" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="var(--accent)"/></marker></defs>`;
  for (const a of arestas) {
    const p = pos.get(a.de), q = pos.get(a.para); if (!p || !q) continue;
    const x1 = p.x + NW, y1 = p.y + NH / 2, x2 = q.x, y2 = q.y + NH / 2, mx = (x1 + x2) / 2;
    const def = a.v.def.n ? ` ${a.v.def.n > 0 ? "+" : "−"}${Math.abs(a.v.def.n)}${a.v.def.unidade === "uteis" ? "du" : "d"}` : "";
    const c = a.manda ? "var(--accent)" : "var(--label-3)";
    s += `<path d="M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2 - 2},${y2}" fill="none" stroke="${c}" stroke-width="${a.manda ? 1.8 : 1.2}" marker-end="url(#${a.manda ? "rpm" : "rp"})"/>
      <text class="lbl" x="${mx}" y="${(y1 + y2) / 2 - 4}" text-anchor="middle" style="fill:${c}">${a.v.tipo}${def}</text>`;
  }
  for (const id of ids) {
    const t = m.porId.get(id), p = pos.get(id), nm = curto(t.nome);
    s += `<g class="no" data-id="${id}" style="cursor:pointer"><rect x="${p.x}" y="${p.y}" width="${NW}" height="${NH}" rx="11" fill="var(--card)" stroke="var(--sep)"/>
      <rect x="${p.x}" y="${p.y + 8}" width="4" height="${NH - 16}" rx="2" fill="${corStatus(t)}"/>
      <text x="${p.x + 12}" y="${p.y + 19}" font-weight="600">${esc(nm.length > 28 ? nm.slice(0, 27) + "…" : nm)}</text>
      <text class="lbl" x="${p.x + 12}" y="${p.y + 35}">${t.etapa ? "Etapa" : "Subtarefa"} · ${brc(t.ini)} → ${brc(t.fim)}</text><title>${esc(t.nome)}</title></g>`;
  }
  card.innerHTML = `<div class="ch"><div><h3>Rede de vínculos</h3><p class="cap">da esquerda para a direita, na ordem dos vínculos · em destaque, o vínculo que manda em cada tarefa · clique para o detalhe</p></div></div>
    <div class="rede">${s}</svg></div>`;
  card.querySelectorAll("g.no").forEach(g => g.onclick = () => detalheTarefa(g.dataset.id));
}
