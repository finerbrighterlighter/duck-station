// Tiles B live values; rules and tests: src/lib/feed-tiles.ts
import { lastNow, placeOf } from "./tiles-runtime.js";
import { linkTab } from "./link-target.js";

const get = (o, p) => p.split(".").reduce((a, k) => a?.[k], o);
export const fresh = (s, h, at) => (s?.ok && at - Date.parse(s.fetched_at) <= h * 36e5 && s.data) || null;

export function fill(f, d) {
  let miss, one;
  const v = f.split("|").map((p) => p.replace(/\{([\w.]+)\}/g, (_, k) => {
    const x = get(d, k);
    miss ||= x == null || x === "";
    one ??= x === 1;
    return x?.toLocaleString("en-US") ?? "";
  }));
  return miss ? "" : v[one && v[1] ? 1 : 0];
}

export const show = (e, v) => {
  if (e) e.hidden = !v, e.textContent != v && (e.textContent = v);
};

export function draw(root = document, now = lastNow, at = Date.now()) {
  for (const t of now ? root.querySelectorAll("[data-fb]") : []) {
    const [z, city] = placeOf(t, new Date(at));
    let some;
    for (const e of t.querySelectorAll("[data-b]")) {
      const [s, p] = e.dataset.b.split(":"), { k, m, f, a } = e.dataset, map = k && JSON.parse(m);
      const sec = fresh(now[s], t.dataset.fb, at), d = p ? get(sec, p.replace("{z}", z)) : sec;
      const v = d ? fill((k ? map[get(d, k)] ?? map["*"] : f) || "", d) : "";
      some ||= v;
      if (a) e.href = /^https:\/\//.test(d?.[a]) ? d[a] : "#";
      show(e, v);
      if (a) linkTab(e); // decisions.md "Link targets" (after show: it sets the text)
    }
    for (const c of t.querySelectorAll("[data-city-t]")) c.textContent = city;
    for (const e of t.querySelectorAll("[data-none],[data-some]")) e.hidden = "none" in e.dataset == !!some;
  }
}

if (typeof document != "undefined") {
  document.addEventListener("htb-now", (e) => draw(document, e.detail));
  draw();
}
