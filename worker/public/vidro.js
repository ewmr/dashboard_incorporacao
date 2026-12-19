/* Vidro líquido: brilho que segue o ponteiro (--mx/--my) nos elementos .lgb e no trilho,
   sublinhado das abas que desliza com mola e esticando, e origem das animações dos menus no botão que os abriu. */
const reduzido = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

addEventListener("pointermove", ev => {
  const el = ev.target.closest?.(".lgb, .trilho");
  if (!el) return;
  const r = el.getBoundingClientRect();
  el.style.setProperty("--mx", ev.clientX - r.left + "px");
  el.style.setProperty("--my", ev.clientY - r.top + "px");
}, { passive: true });

/* sublinhado das abas: vai da aba anterior até a nova, esticando no caminho */
let ultAba = null;
export function moverAbas() {
  const nav = document.querySelector(".abas"), ind = nav?.querySelector(".aba-ind"), a = nav?.querySelector('.aba[aria-selected="true"]');
  if (!ind) return;
  if (!a) { ind.style.width = "0"; ultAba = null; return; }
  const x = a.offsetLeft - 4, w = a.offsetWidth + 8;
  ind.style.transition = "none";
  if (ultAba && !reduzido() && (ultAba.x !== x || ultAba.w !== w)) {
    const de = ultAba, l = Math.min(de.x, x), rr = Math.max(de.x + de.w, x + w);
    ind.style.transform = `translateX(${de.x}px)`; ind.style.width = de.w + "px";
    ind.animate([{ transform: `translateX(${de.x}px)`, width: de.w + "px" }, { transform: `translateX(${l}px)`, width: rr - l + "px", offset: .42 },
      { transform: `translateX(${x}px)`, width: w + "px" }], { duration: 480, easing: "cubic-bezier(.3,.7,.2,1)" });
  }
  ind.style.transform = `translateX(${x}px)`; ind.style.width = w + "px";
  ultAba = { x, w };
}
addEventListener("resize", () => { ultAba = null; moverAbas(); });

/* menus e janelas nascem do botão que os abriu */
new MutationObserver(ms => {
  for (const m of ms) for (const n of m.addedNodes) {
    if (!(n instanceof HTMLElement) || !n.matches(".menu, .cal-pop, .nt-pop")) continue;
    const a = document.activeElement, r = a && a !== document.body ? a.getBoundingClientRect() : null;
    requestAnimationFrame(() => {
      const b = n.getBoundingClientRect(); if (!r || !b.width) return;
      n.style.setProperty("--ox", Math.max(0, Math.min(b.width, r.left + r.width / 2 - b.left)) + "px");
      n.style.setProperty("--oy", r.top > b.top ? b.height + "px" : "0px");
    });
  }
}).observe(document.body, { childList: true });
