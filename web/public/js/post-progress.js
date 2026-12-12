/**
 * post-progress.js: the red reading-progress line at the top of a post.
 * Fills from 0 to 100% as the reader moves through the article body.
 * It follows the scroll position only (no animation), so reduced motion keeps it.
 * Duck pass: where CSS has no scroll(root) timeline, it also sets --p on the TOC duck
 * (1 at the top, 0 at the end: the duck builds as the reader reads). Reduced motion: CSS
 * keeps the whole duck. Only the desktop margin duck (`.desk`, above 1080 px): the post end
 * duck on phones and tablets stays whole where view() is missing.
 */
const bar = document.querySelector(".progress i");
const body = document.querySelector(".post-body");
const duck = CSS.supports("animation-timeline: scroll()") ? null : document.querySelector(".toc-duck.desk .dk");
const wide = matchMedia("(min-width: 1081px)");
if (bar && body) {
  let queued = false;
  const update = () => {
    queued = false;
    const r = body.getBoundingClientRect();
    const total = r.height - window.innerHeight;
    const done = total <= 0 ? (r.bottom <= window.innerHeight ? 1 : 0) : -r.top / total;
    const p = Math.min(1, Math.max(0, done));
    bar.style.transform = `scaleX(${p})`;
    if (duck) {
      if (wide.matches) duck.style.setProperty("--p", String(1 - p));
      else duck.style.removeProperty("--p");
    }
  };
  const queue = () => {
    if (!queued) { queued = true; requestAnimationFrame(update); }
  };
  addEventListener("scroll", queue, { passive: true });
  addEventListener("resize", queue);
  update();
}
