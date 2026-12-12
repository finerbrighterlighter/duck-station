// scroll-duck.js: see ScrollDuck.astro (Safari; also Safari 17-18, which has no scroll timelines:
// there the type comes from the class and the ranges are ScrollDuck's defaults)
const d = document.querySelector(".dk");
if (d && "GestureEvent" in window) {
  const sup = CSS.supports("animation-timeline: view()");
  const c = getComputedStyle(d), st = d.style;
  let q;
  const at = (v, h, vh, end) => {
    const [n, x = end * 100] = v.split(" ");
    return (parseFloat(x) / 100) * (n == "entry" ? Math.min(h, vh) : vh + h);
  };
  const update = () => {
    const t = sup ? c.animationTimeline[0] : d.matches(".dk-root") ? "s" : d.matches(".dk-view") ? "v" : "";
    const vh = innerHeight, r = d.getBoundingClientRect(), h = r.height;
    const s = at(sup ? c.animationRangeStart : "entry 100%", h, vh, 0);
    const f = t == "s" ? scrollY / (document.documentElement.scrollHeight - vh)
      : t == "v" ? (vh - r.top - s) / (at(sup ? c.animationRangeEnd : "cover 45%", h, vh, 1) - s) : NaN;
    const p = Math.min(1, Math.max(0, f || 0));
    q = 0;
    st.animationName = f == f ? "none" : "";
    st.setProperty("--p", f == f ? (d.matches(".dk-root") ? 1 - p : p) : "");
  };
  const queue = () => q ||= requestAnimationFrame(update);
  addEventListener("scroll", queue, { passive: true });
  addEventListener("resize", queue);
  update();
}
