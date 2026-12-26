// Day tiles (plan tiles-a D4, D7, D11): pick of the UTC day (data-day-list), Blood days (data-elig), Day N.
const days = (ymd, at) => Math.round((Date.parse(ymd + "T00:00:00Z") - Math.floor(at / 864e5) * 864e5) / 864e5);

export function run(root = document, at = Date.now()) {
  for (const el of root.querySelectorAll("[data-day-list]")) {
    let l;
    try { l = JSON.parse(el.dataset.dayList); } catch { continue; }
    const e = l[Math.floor(at / 864e5) % l.length], img = el.querySelector("img"), t = [...el.children].filter((c) => c != img);
    if (!e) continue;
    t.forEach((c, i) => { c.textContent = e[i] ?? ""; });
    if (img) { img.hidden = !e[t.length]; if (e[t.length]) img.src = e[t.length]; }
  }
  for (const el of root.querySelectorAll("[data-elig]")) {
    const n = days(el.dataset.elig, at), t = el.dataset.eligT.split("~");
    el.textContent = n > 0 ? t[n == 1 ? 0 : 1].replace("{n}", n) : t[2];
  }
  for (const f of root.querySelectorAll(".t-Countdown [data-days]")) {
    const tile = f.closest(".tile"), k = tile.querySelector("[data-up-label]"), s = tile.querySelector("[data-up]");
    if (days(f.dataset.days, at) >= 0) continue;
    if (k) k.lastChild.textContent = k.dataset.upLabel;
    if (s) s.hidden = false;
  }
}

if (typeof document != "undefined") { run(); setInterval(run, 6e4); }
