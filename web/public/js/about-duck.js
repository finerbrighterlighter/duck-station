/**
 * about-duck.js (duck pass, 2026-12-04): the About timeline panel's duck slot shows the duck of
 * the section in view (each body h2 has data-duck, lib/duck-map.ts), with a short crossfade
 * (none with reduced motion), and the matching timeline stop gets aria-current="true".
 * A variant loads only when first needed.
 * Desktop only (the panel is sticky); elsewhere the built duck (the place now) stays.
 * Section in view: the last h2 above the top third of the window (as post-toc.js);
 * an IntersectionObserver on the headings says when to look again; a light scroll check
 * catches the page end, where a short last section never crosses the line.
 */
const slot = document.querySelector(".tl-duck");
const heads = [...document.querySelectorAll(".prose h2[data-duck]")];
if (slot && heads.length) {
  const stops = [...document.querySelectorAll(".timeline a.place[href^='#']")];
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const first = slot.dataset.duck || "duck";
  let shown = first;
  let want = first;
  const src = (v) => (v === "duck" ? "/duck_mascot.svg" : `/ducks/${v}.svg`);
  const show = (v) => {
    want = v;
    if (v === shown || !slot.offsetParent) return;
    const img = new Image();
    img.onload = () => {
      if (want !== v) return;
      const swap = () => { slot.src = img.src; slot.classList.remove("out"); shown = v; };
      if (still.matches) return swap();
      slot.classList.add("out");
      setTimeout(swap, 150);
    };
    img.src = src(v);
  };
  if (getComputedStyle(slot.closest(".timeline")).position === "sticky") {
    // state from the observer itself (no second measurement, so no off-by-one at the line):
    // a heading is "above" while it is inside the root box (far above the page down to 34 %)
    const above = new Set();
    const atEnd = () => innerHeight + scrollY >= document.documentElement.scrollHeight - 2;
    const current = () => {
      let h = null;
      for (const x of heads) if (above.has(x)) h = x;
      // a short last section never reaches the line: at the page end it is the current one
      if (atEnd()) h = heads[heads.length - 1];
      for (const a of stops) {
        if (h && decodeURIComponent(a.hash.slice(1)) === h.id) a.setAttribute("aria-current", "true");
        else a.removeAttribute("aria-current");
      }
      show(h ? h.dataset.duck : first);
    };
    const io = new IntersectionObserver((es) => {
      for (const e of es) {
        if (e.isIntersecting) above.add(e.target); else above.delete(e.target);
      }
      current();
    }, { rootMargin: "999999px 0px -66% 0px" });
    for (const h of heads) io.observe(h);
    // the page end has no line crossing, so a light scroll check (one per frame) catches it
    let queued = false;
    addEventListener("scroll", () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; if (atEnd()) current(); });
    }, { passive: true });
    addEventListener("resize", current);
  }
}
