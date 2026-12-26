// Quack tile (plan tiles-a D13, D14)
export function arm(el, f = fetch) {
  const line = el.querySelector(".qk-n");
  let asked, busy;
  const ask = (m) => (asked = el.dataset.qk ? f(el.dataset.qk, { method: m }).then((r) => r.json()).then((j) => {
    if (j.count > -1) line.textContent = el.dataset.qkT.replace("{n}", j.count.toLocaleString("en-US"));
  }).catch(() => {}) : Promise.resolve());
  el.querySelector("button").addEventListener("click", () => {
    line.ariaLive = "polite";
    if (!busy && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      busy = el.classList.add("quacking") || 1;
      setTimeout(() => el.classList.remove("quacking"), 200);
      setTimeout(() => busy = 0, 280);
    }
    ask("POST");
  });
  return (m) => m ? ask(m) : asked || ask("GET");
}

if (typeof document != "undefined") for (const el of document.querySelectorAll("[data-qk]")) {
  const go = arm(el), io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && (io.disconnect(), go()));
  io.observe(el);
}
