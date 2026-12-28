// Aurora tile (tiles-a.ts auroraModel). data-au: Oslo start date; data-au-t: texts
import { dayIn, lastNow, ready } from "./tiles-runtime.js";

export function update(root = document, now = lastNow, at = Date.now()) {
  const a = now?.aurora, d = a?.ok && Math.abs(at - Date.parse(a.fetched_at)) < 36e5 && a.data;
  // no read: the built verdict stays while data-au-f is < 1 h old
  for (const el of root.querySelectorAll("[data-au]")) if (dayIn(new Date(at), "Europe/Oslo") >= el.dataset.au && (now || !(at - Date.parse(el.dataset.auF) < 36e5))) {
    const t = el.dataset.auT.split("~");
    el.firstChild.textContent = t[d ? (d.likely ? 0 : 1) : 2];
    el.lastChild.textContent = d ? t[3].replace("{k}", d.kp == null ? "–" : Math.round(d.kp * 10) / 10).replace("{c}", Math.round(d.cloud) || 0) + (d.dark ? "" : t[4]) : t[5];
    el.classList.toggle("yes", !!d?.likely);
  }
}

if (typeof document != "undefined") {
  ready.then(() => update());
  setInterval(() => update(), 6e4);
}
