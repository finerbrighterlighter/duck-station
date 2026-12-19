// Lights out (tiles B); rules and tests: src/lib/feed-tiles.ts
import { fill, fresh, show } from "./tiles-feeds.js";
import { lastNow } from "./tiles-runtime.js";
import { LOC } from "./tiles-covers.js";

export function f1Next(list, at) {
  const n = (list || []).find((s) => Date.parse(s.t) > at);
  return n && { ...n, ms: Date.parse(n.t) - at };
}

export function f1In(ms, x) {
  const m = (ms / 6e4) | 0;
  return m < 1 ? x.now : fill(m < 60 ? x.in_m : m < 2880 ? x.in_h : x.in_d, { n: m < 60 ? m : (m / (m < 2880 ? 60 : 1440)) | 0 });
}

export function f1(root = document, now = lastNow, at = Date.now()) {
  for (const t of root.querySelectorAll("[data-f1]")) {
    const d = fresh(now?.f1, t.dataset.fb, at), x = JSON.parse(t.dataset.tx), n = d && f1Next(d.sessions, at), on = n?.ms <= 12096e5;
    const q = (s, v) => show(t.querySelector(`[data-f1-${s}]`), on ? v : "");
    q("n", x[n?.k]);
    q("w", on && new Date(n.t).toLocaleString(LOC || "en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }));
    q("in", on && f1In(n.ms, x));
    q("z", x.your_time);
  }
}

if (typeof document != "undefined") {
  document.addEventListener("htb-now", (e) => f1(document, e.detail));
  f1();
}
