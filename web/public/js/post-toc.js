/**
 * post-toc.js: marks the section in view in the post TOC (red underline,
 * aria-current="true"). The TOC links themselves are plain HTML from the build.
 */
const links = [...document.querySelectorAll("nav.toc a[href^='#']")];
if (links.length) {
  const byId = new Map(links.map((a) => [decodeURIComponent(a.hash.slice(1)), a]));
  const heads = [...byId.keys()].map((id) => document.getElementById(id)).filter(Boolean);
  const mark = (id) => {
    for (const [k, a] of byId) {
      const on = k === id;
      a.classList.toggle("on", on);
      if (on) a.setAttribute("aria-current", "true");
      else a.removeAttribute("aria-current");
    }
  };
  const current = () => {
    // the last heading above the top third of the window
    const line = window.innerHeight / 3;
    let id = heads[0]?.id;
    for (const h of heads) if (h.getBoundingClientRect().top <= line) id = h.id;
    mark(id);
  };
  let queued = false;
  addEventListener("scroll", () => {
    if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; current(); }); }
  }, { passive: true });
  current();
}
