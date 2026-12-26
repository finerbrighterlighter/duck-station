/**
 * tiles-runtime.js (Task 9): live parts of the home tile board.
 *
 * Loaded as <script type="module" src="/js/tiles-runtime.js"> (CSP: no inline scripts).
 * Root: [data-tiles]. Every 60 s it:
 *   - hides tiles whose data-show-until has passed and shows their stand-in
 *     ([data-successor-of="<id>"], rendered hidden at build time), so no hole opens;
 *   - updates Clock tiles ([data-clock] with data-tz; data-h12, data-off-tz: step 3) from the local
 *     Intl clock: the time, the date line and the time difference line; and Next stop countdowns;
 *     step 5: the Three cities rows (each row is a [data-clock]; data-clock-utc: "UTC+6:30"), the
 *     Countdown days ([data-days]) and the Daylight tiles ([data-sun]: NOAA sunrise and sunset);
 *     the Working hours tiles ([data-work]: the state, the drum at its real width, the bar and the
 *     screen-reader line, drawn by work-plan.js from now.json `work`, else from the build's copy
 *     data-work-plan; and the visitor's time difference after the city);
 *   - reads now.json (the URL is data-now on [data-tiles]; build setting HTB_NOW_URL)
 *     and shows its last song on the Listening tiles;
 *   - shows or hides each red dot ([data-live-dot], decisions "Red dot"; updateLiveDots) by the
 *     rules of src/lib/live-dot.ts: a song playing, at work, activity in the last 24 hours, a song
 *     played today, the Countdown day.
 * now.json is written by a server job (py/htb/now.py: Koito, then ListenBrainz every
 * 5 minutes; Simkl, AniList and Unsplash hourly). The browser calls none of those
 * services and holds no key. A tile keeps its built value until data arrives.
 * Once at load it also fills the cover tiles (Watching, Reading, Photos) through
 * tiles-covers.js and picks the random Unsplash photos, from the same file.
 * 2026-12-04: each now.json read also redraws the Top artist tiles ([data-top-artists], section
 * top_artists), with the rules of src/lib/live-tiles.ts; rows that do not fit their list are
 * hidden (fitRows). (Audiobooks are in the Reading tile since 2026-12-04: tiles-covers.js.)
 *
 * Split-flap ([data-flap]): one cell per character. A changed cell flips with half-flap
 * leaves (2026-12-07: the old top falls, the new bottom lands; 60 ms between cells). Under prefers-reduced-motion the value swaps with no flip.
 * aria-label always holds the plain value. A value longer than data-flap-max
 * shows as plain mono text.
 *
 * Name tile ([data-name-tile]): the hidden duck shows itself after 20 s on the
 * page or 3 pointer moves over it. On a return visit (localStorage htb-visits)
 * the hint reads "Oh, you again."
 * data-duck-rules: the duck of the day (lib/name-rules.ts, Name.astro); a link only when its
 * rule has one, else a span (not focusable). pickDuck redoes the build's choice for the visit.
 *
 * Photo tiles with a random Unsplash photo (img[data-pick], Photo.astro): once at load,
 * each image takes one photo at random from now.json's photo list, of the orientation of the box
 * it fills (landscape, portrait or square: shapeOf), sized to that box at the device pixel
 * ratio. The alt text, the caption link ([data-pick-link]) and the date ([data-pick-date])
 * follow. A hidden copy (the other layout) keeps its built photo. No fade, no motion.
 * Portrait art (.ph-pt): pickPortraits, rules in Photo.astro.
 */

import { linkTab } from "./link-target.js";
import { aheadText, drumParts, workState } from "./work-plan.js";
import { LOC, fetchNow, fitAll, fitWords, loadCovers, nowUrlOf, pickUrl, readingItems, sourcesOf, tr } from "./tiles-covers.js";

export { pickUrl };

const REFRESH_MS = 60_000;
const FLIP_STEP_MS = 60; // stagger between cells
const DUCK_WAIT_MS = 20_000;
const DUCK_MOVES = 3;
const PLAYING_FRESH_MS = 10 * 60_000; // "Playing" only while now.json's song is this fresh

let timers = [];
/** Resolves when the first now.json read has filled the board (tests). */
export let ready = Promise.resolve();
let cleanups = [];

export function prefersReduced() {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** "14:05", or "02:05 PM" with h12 (src/lib/tile-options.ts clockText draws the same at build time). */
export function clockText(tz, date = new Date(), h12 = false) {
  return h12
    ? new Intl.DateTimeFormat("en-US", { timeZone: tz || "Asia/Bangkok", hour: "2-digit", minute: "2-digit", hour12: true }).format(date)
    : new Intl.DateTimeFormat("en-GB", { timeZone: tz || "Asia/Bangkok", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(date);
}

/** "Fri 4 Dec" in `tz` (tile-options.ts clockDate). */
export function clockDate(tz, date = new Date()) {
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "short", day: "numeric", month: "short" }).formatToParts(date);
  const g = (t) => p.find((x) => x.type === t)?.value ?? "";
  return `${g("weekday")} ${g("day")} ${g("month")}`;
}

function zoneOffset(tz, date) {
  const p = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" }).formatToParts(date);
  const g = (t) => Number(p.find((x) => x.type === t)?.value ?? 0);
  const asUtc = Date.UTC(g("year"), g("month") - 1, g("day"), g("hour") % 24, g("minute"));
  return Math.round((asUtc - Math.floor(date.getTime() / 60000) * 60000) / 60000);
}

/** "+6 h from Trondheim", "Same time as Oslo" (tile-options.ts offsetText). */
export function offsetText(tz, fromTz, fromName, date = new Date()) {
  const d = zoneOffset(tz, date) - zoneOffset(fromTz, date);
  if (d === 0) return tr("same_time", "Same time as {0}", fromName);
  const a = Math.abs(d);
  const h = Math.floor(a / 60);
  const m = a % 60;
  const amount = [h ? `${h} h` : "", m ? `${m} min` : ""].filter(Boolean).join(" ");
  return tr("from", "{0} from {1}", `${d > 0 ? "+" : "\u2212"}${amount}`, fromName);
}

/** Next stop countdown: "IN 45 DAYS", "IN 1 DAY", "TODAY" (tile-options.ts countdownText). */
export function countdownText(date, now = new Date()) {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const n = Math.round((Date.parse(`${date}T00:00:00Z`) - today) / 86_400_000);
  return n <= 0 ? "TODAY" : n === 1 ? "IN 1 DAY" : `IN ${n} DAYS`;
}

/** "UTC+7", "UTC+6:30", "UTC" (tile-options.ts utcText). */
export function utcText(tz, date = new Date()) {
  const m = zoneOffset(tz, date);
  if (m === 0) return "UTC";
  const a = Math.abs(m);
  return `UTC${m > 0 ? "+" : "\u2212"}${Math.floor(a / 60)}${a % 60 ? `:${String(a % 60).padStart(2, "0")}` : ""}`;
}

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

/** Whole days from the UTC date of `now` to `date` (tile-options.ts daysUntil). */
export function daysTo(date, now = new Date()) {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.round((Date.parse(`${date}T00:00:00Z`) - today) / 86_400_000);
}

/** Countdown tile line: "45 days to 18 JAN 2027" without the number (tile-options.ts countdownSub). */
export function countdownSub(n, date) {
  const [y, m, d] = date.split("-").map(Number);
  return `${n === 1 ? "day" : "days"} to ${d} ${MONTHS[m - 1]} ${y}`;
}

// ---- Daylight: the NOAA solar formulas (tile-options.ts sunDay, the same code)

const RAD = Math.PI / 180;

export function sunDay(lat, lon, y, m, d) {
  const midnight = Date.UTC(y, m - 1, d);
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const doy = Math.round((midnight - Date.UTC(y, 0, 1)) / 86_400_000) + 1;
  const noonUtc = 12 - lon / 15;
  const g = ((2 * Math.PI) / (leap ? 366 : 365)) * (doy - 1 + (noonUtc - 12) / 24);
  const eqtime = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g)
    - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const cosHa = Math.cos(90.833 * RAD) / (Math.cos(lat * RAD) * Math.cos(decl)) - Math.tan(lat * RAD) * Math.tan(decl);
  if (cosHa > 1) return { kind: "night", minutes: 0 };
  if (cosHa < -1) return { kind: "day", minutes: 1440 };
  const ha = Math.acos(cosHa) / RAD;
  const rise = 720 - 4 * (lon + ha) - eqtime;
  const set = 720 - 4 * (lon - ha) - eqtime;
  return { kind: "normal", rise: new Date(midnight + rise * 60_000), set: new Date(midnight + set * 60_000), minutes: Math.round(8 * ha) };
}

export function localDate(tz, now = new Date()) {
  const p = new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(now);
  const g = (t) => Number(p.find((x) => x.type === t)?.value ?? 0);
  return [g("year"), g("month"), g("day")];
}

export const dayLength = (minutes) => `${Math.floor(minutes / 60)}H ${String(minutes % 60).padStart(2, "0")}M`;

function minuteOfDay(tz, at) {
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts(at);
  const g = (t) => Number(p.find((x) => x.type === t)?.value ?? 0);
  return (g("hour") % 24) * 60 + g("minute");
}

export function sunBar(day, tz) {
  if (day.kind === "night") return [];
  if (day.kind === "day") return [{ from: 0, to: 100 }];
  const pc = (min) => Math.round((min / 1440) * 10000) / 100;
  const r = minuteOfDay(tz, day.rise);
  const s = minuteOfDay(tz, day.set);
  return s > r ? [{ from: pc(r), to: pc(s) }] : [{ from: 0, to: pc(s) }, { from: pc(r), to: 100 }];
}

/** Draw one Daylight tile ([data-sun]) for `now`. */
export function updateSun(el, now = new Date()) {
  const tz = el.dataset.tz || "UTC";
  const [y, m, d] = localDate(tz, now);
  const day = sunDay(Number(el.dataset.lat), Number(el.dataset.lon), y, m, d);
  const polar = day.kind !== "normal";
  const len = el.querySelector(".dl-len");
  const times = el.querySelector(".dl-times");
  const text = el.querySelector("[data-sun-polar]");
  if (len) len.hidden = polar;
  if (times) times.hidden = polar;
  if (text) {
    text.hidden = !polar;
    text.textContent = day.kind === "night" ? tr("sun_night", "Sun: not today.") : day.kind === "day" ? tr("sun_day", "Sun: not setting.") : "";
  }
  if (!polar) {
    const flap = len?.querySelector("[data-flap]");
    const v = dayLength(day.minutes);
    if (flap && flap.getAttribute("aria-label") !== v) setFlap(flap, v);
    const rise = el.querySelector("[data-sun-rise]");
    if (rise) rise.textContent = clockText(tz, day.rise);
    const set = el.querySelector("[data-sun-set]");
    if (set) set.textContent = clockText(tz, day.set);
  }
  const bar = el.querySelector("[data-sun-bar]");
  if (bar) {
    bar.replaceChildren(...sunBar(day, tz).map((b) => {
      const s = document.createElement("span");
      s.className = "dl-seg";
      s.style.left = `${b.from}%`;
      s.style.width = `${Math.max(0, b.to - b.from)}%`;
      return s;
    }));
  }
}

// ---- Working hours (2026-12-04; since 2026-12-07 the tile draws now.json `work`: work-plan.js)

function span(cls, style) {
  const s = document.createElement("span");
  s.className = cls;
  s.setAttribute("style", style);
  return s;
}

const json = (v) => {
  try { return JSON.parse(v || "null"); } catch { return null; }
};

/** The plan the tile draws: now.json `work` of the last read, else the copy the build put on it (data-work-plan). */
function planOf(el) {
  if (el._plan === undefined) el._plan = json(el.dataset.workPlan);
  return lastNow?.work?.data ?? el._plan;
}

/** Draw one Working hours tile ([data-work]) for `now`. */
export function updateWork(el, now = new Date()) {
  const [tz, city] = follow(el, now);
  const clock = el.classList.contains("v-clock");
  const plan = planOf(el);
  const h12 = plan?.hours === "12";
  // the clock's hours follow the plan (updateClocks reads data-h12)
  if (h12) el.dataset.h12 = "1"; else delete el.dataset.h12;
  const w = workState(plan, now, {
    own: json(el.dataset.workTexts) ?? {}, def: json(el.dataset.workDef) ?? {}, next: el.dataset.next === "1",
    ticks: el.dataset.ticks === "1", city, words: { holiday: tr("holiday", "Holiday"), away: tr("away", "Away") },
  });
  el.classList.toggle("no-plan", !w);
  for (const s of ["work", "break", "before", "after", "off", "holiday", "away", "none"]) el.classList.toggle(`s-${s}`, s === (w?.state ?? "none"));
  // the red dot (decisions "Red dot"): at work only
  const live = el.querySelector('[data-live-dot="work"]');
  if (live) live.hidden = w?.state !== "work";
  const status = w?.status ?? "";
  const st = el.querySelector("[data-work-status]");
  // owner 2026-12-07: a status text with no end mark ("Coffee first") gets " ·" before the hint
  if (st) st.toggleAttribute("data-open", !/[.!?…]\s*$/.test(status));
  if (st && st.textContent !== status) {
    st.textContent = status;
    st.style.setProperty("--n", String(Math.max(status.length, 9)));
  }
  const time = el.querySelector("[data-work-time]");
  if (time) time.textContent = clockText(tz || "UTC", now, h12);
  const next = el.querySelector("[data-work-next]");
  if (next) {
    const v = (clock ? w?.hint : w?.next) ?? "";
    const [a, b] = v.split("tomorrow ");
    if (b === undefined) next.textContent = v;
    else {
      const t = span("wh-tmr", "");
      t.textContent = "tomorrow ";
      next.replaceChildren(a, t, b);
    }
    next.hidden = !v;
    // owner 2026-12-07: the hint shows whole or not at all (never "Back 0…"); a "Holiday tomorrow. " part goes
    // first, so "Back Friday 08:30." stays when it fits
    const side = next.parentElement;
    const over = () => !next.hidden && side && side.scrollWidth > side.clientWidth + 1;
    if (over() && /^Holiday [^.]*\. /.test(next.textContent)) next.textContent = next.textContent.replace(/^Holiday [^.]*\. /, "");
    if (over()) next.hidden = true;
  }
  const sr = el.querySelector("[data-work-sr]");
  const srText = w ? w.sr : `${city} time. Now ${clockText(tz || "UTC", now, h12)}.`;
  if (sr && sr.textContent !== srText) sr.textContent = srText;
  const off = el.querySelector("[data-work-off]");
  if (off) {
    off.textContent = city && el.querySelector(".k").textContent.includes(city)
      ? aheadText(tz, now, -now.getTimezoneOffset(), { same: tr("same_as_you", "same time as you"), ahead: tr("ahead", "{0} ahead of you", "{0}"), behind: tr("behind", "{0} behind you", "{0}") })
      : "";
    off.hidden = !off.textContent;
    // owner 2026-12-07: the time difference shows whole or not at all (never "6 h ahead o…")
    const k = off.parentElement;
    if (!off.hidden && k && k.scrollWidth > k.clientWidth + 1) off.hidden = true;
  }
  const drum = el.querySelector("[data-work-drum]");
  if (drum) {
    if (w?.label) drum.title = w.label; else drum.removeAttribute("title");
    const d = w ? drumParts(w.drum, drum.getBoundingClientRect().width || Number(drum.dataset.dw) || 200, h12) : { cells: [], labels: [] };
    const box = (c) => `left:${c.x}%;width:${c.w}%`;
    drum.replaceChildren(
      ...d.cells.map((c) => span(`dr-c${c.l ? ` l${c.l}` : ""}`, box(c))),
      ...d.cells.filter((c) => c.s > 0).map((c) => span("dr-w", `${box(c)};opacity:${c.s}`)),
      ...d.labels.filter((l) => l.tick !== null).map((l) => span(`dr-t ${l.row}`, `left:${l.tick}%`)),
      ...d.labels.map((l) => {
        const s = span(`dr-l ${l.row}${l.end ? " end" : ""}`, `left:${l.x}%`);
        s.textContent = l.text;
        return s;
      }),
      span("dr-n", ""),
    );
  }
  const track = el.querySelector("[data-work-bar] .wh-track");
  if (track) {
    const sp = (s) => `left:${s.from}%;width:${Math.max(0, s.to - s.from)}%`;
    track.replaceChildren(...(w ? [
      span("wh-pass", `width:${w.bar.now}%`),
      ...w.bar.win.map((s) => span("wh-win", sp(s))),
      ...w.bar.brk.map((s) => span("wh-brk", sp(s))),
      ...w.bar.ticks.map((t) => span("wh-tick", `left:${t}%`)),
      ...w.bar.marks.map((m) => span("wh-mark", `left:${m}%`)),
      span("wh-now", `left:${w.bar.now}%`),
    ] : []));
  }
  const labels = el.querySelector("[data-work-bar] .wh-labels");
  if (labels) {
    labels.replaceChildren(...(w?.bar.labels ?? []).map((l) => {
      const s = span(`wh-l${l.edge ? ` at-${l.edge}` : ""}`, `left:${l.at}%`);
      s.textContent = l.text;
      return s;
    }));
  }
}

const isSep = (ch) => ch === " " || ch === "," || ch === ":" || ch === ".";

/** One half-flap leaf (SplitFlap.astro .leaf): lt = old top, lb = old bottom, nb = new bottom; the glyph comes from data-ch. */
function leaf(kind, ch) {
  const l = document.createElement("span");
  l.className = `leaf ${kind}`;
  l.setAttribute("aria-hidden", "true");
  l.dataset.ch = ch;
  return l;
}

function cell(ch) {
  const c = document.createElement("span");
  c.className = isSep(ch) ? "c sp" : "c";
  c.setAttribute("aria-hidden", "true");
  c.textContent = ch;
  return c;
}

/** Show `value` on a split-flap element. Returns the number of cells that flipped. */
export function setFlap(el, value, opts = {}) {
  const text = String(value);
  el.setAttribute("aria-label", text);
  const max = Number(el.dataset.flapMax || 0);
  if (max && text.length > max) {
    el.classList.add("flap--plain");
    const plain = document.createElement("span");
    plain.className = "c plain";
    plain.setAttribute("aria-hidden", "true");
    plain.textContent = text;
    el.replaceChildren(plain);
    el.style.setProperty("--n", "1");
    return 0;
  }
  const reduced = opts.reduced ?? prefersReduced();
  let cells = [...el.querySelectorAll(".c")];
  if (el.classList.contains("flap--plain") || cells.length !== text.length) {
    el.classList.remove("flap--plain");
    cells = [...text].map(() => cell(" "));
    el.replaceChildren(...cells);
    el.style.setProperty("--n", String(text.length));
    if (reduced) {
      [...text].forEach((ch, i) => { cells[i].textContent = ch; cells[i].classList.toggle("sp", isSep(ch)); });
      return 0;
    }
  }
  let k = 0;
  [...text].forEach((ch, i) => {
    const c = cells[i];
    const was = c.textContent;
    if (was === ch) return;
    // the new character goes in at once (this also drops leaves of a flip still running); the leaves cover it
    c.textContent = ch;
    c.classList.toggle("sp", isSep(ch));
    if (reduced || isSep(ch)) { c.classList.remove("flip"); return; }
    const delay = k * FLIP_STEP_MS;
    c.style.setProperty("--flip-delay", `${delay}ms`);
    const nb = leaf("nb", ch);
    c.append(leaf("lb", was), leaf("lt", was), nb);
    c.classList.add("flip");
    nb.addEventListener("animationend", () => {
      c.classList.remove("flip");
      for (const l of c.querySelectorAll(".leaf")) l.remove();
    }, { once: true });
    k += 1;
  });
  return k;
}

/** Hide tiles whose show_until has passed; show their stand-ins. Returns hidden ids. */
export function checkExpiry(root = document, now = Date.now()) {
  const gone = [];
  for (const t of root.querySelectorAll("[data-show-until]")) {
    if (t.hidden) continue;
    const until = Date.parse(t.dataset.showUntil);
    if (!(until <= now)) continue;
    t.hidden = true;
    gone.push(t.dataset.tileId);
    for (const s of root.querySelectorAll("[data-successor-of]")) {
      if (s.dataset.successorOf === t.dataset.tileId) s.hidden = false;
    }
  }
  return gone;
}

// lib/based-in.ts placeAt (data-moves)
export function placeOf(el, d) {
  let { tz: z, city: c, moves: m } = el.dataset;
  for (const [f, v, n] of m ? m.split("|").map((x) => x.split("~")) : []) if (dayIn(d, z) >= f) z = v, c = n;
  return [z, c];
}

// and the label (data-label-t)
function follow(el, d) {
  const p = placeOf(el, d), t = el.dataset.labelT, n = t && [...el.querySelector(".k").childNodes].findLast((x) => x.nodeType == 3);
  if (n) n.data = t.split("{city}").join(p[1]);
  return p;
}

function updateClocks(root) {
  const now = new Date();
  for (const t of root.querySelectorAll("[data-clock]")) {
    const [tz] = follow(t, now);
    const v = clockText(tz, now, t.dataset.h12 === "1");
    const flap = t.querySelector("[data-flap]");
    if (flap && flap.getAttribute("aria-label") !== v) setFlap(flap, v);
    const plain = t.querySelector("[data-clock-t]");
    if (plain && plain.textContent !== v) plain.textContent = v;
    const date = t.querySelector("[data-clock-date]");
    if (date) date.textContent = clockDate(tz, now);
    const off = t.querySelector("[data-clock-off]");
    if (off && t.dataset.offTz) off.textContent = offsetText(tz, t.dataset.offTz, t.dataset.offName || t.dataset.offTz, now);
    const utc = t.querySelector("[data-clock-utc]");
    if (utc) utc.textContent = utcText(tz, now);
  }
  // Countdown tiles (step 5): the day count, then the text on the day, then the text after it
  for (const flap of root.querySelectorAll("[data-days]")) {
    const n = daysTo(flap.dataset.days, now);
    const v = n > 0 ? n.toLocaleString("en-US") : n === 0 ? (flap.dataset.today ?? "") : (flap.dataset.after ?? "").replace("{n}", 1 - n);
    if (v && flap.getAttribute("aria-label") !== v) setFlap(flap, v);
    const sub = flap.closest(".tile")?.querySelector("[data-days-sub]");
    if (sub) {
      sub.hidden = n <= 0;
      if (n > 0) sub.textContent = countdownSub(n, flap.dataset.days);
    }
  }
  // Daylight tiles (step 5)
  for (const el of root.querySelectorAll("[data-sun]")) updateSun(el, now);
  // Working hours tiles (2026-12-04): the state, the bar and the screen-reader line
  for (const el of root.querySelectorAll("[data-work]")) updateWork(el, now);
  // the red dots that follow the clock and the last now.json read
  updateLiveDots(root, lastNow, now.getTime());
  // Next stop countdowns (data-countdown = the date): the day count turns over without a rebuild
  for (const el of root.querySelectorAll("[data-countdown]")) {
    const flap = el.matches("[data-flap]") ? el : el.querySelector("[data-flap]");
    const v = countdownText(el.dataset.countdown, now);
    if (flap) { if (flap.getAttribute("aria-label") !== v) setFlap(flap, v); }
    else if (el.textContent !== v) el.textContent = v;
  }
}

// ---- listening: now.json's `listening` section

/** The song to show from a now.json document: {track, artist, nowPlaying} or null. */
export function songOf(now, at = Date.now()) {
  const sec = now?.listening;
  const d = sec?.data;
  if (!d?.track) return null;
  const fresh = at - Date.parse(sec.fetched_at || "") < PLAYING_FRESH_MS;
  return { track: d.track, artist: d.artist || "", nowPlaying: Boolean(d.now_playing && fresh) };
}

export function updateListening(root, now, at = Date.now()) {
  const play = songOf(now, at);
  for (const t of root.querySelectorAll("[data-listening]")) {
    const v = t.querySelector("[data-song]");
    if (v) v.removeAttribute("aria-busy");
    if (!play) {
      // no data: keep a song already shown, else the quiet line (no platform named)
      if (v && !v.textContent) { v.textContent = tr("quiet", "Quiet for now."); v.classList.add("quiet"); }
      continue;
    }
    if (v) v.classList.remove("quiet");
    const s = t.querySelector("[data-song-status]");
    if (v) {
      // step 3: data-artist="0" shows the song title only
      v.dataset.full = play.artist && t.dataset.artist !== "0" ? `${play.track}, ${play.artist}` : play.track;
      fitWords(v);
    }
    if (s) s.textContent = play.nowPlaying ? tr("playing", "Playing") : tr("last_played", "Last played");
  }
}

// ---- the red dot (decisions "Red dot", 2026-12-04; src/lib/live-dot.ts: the same rules)
// [data-live-dot=<rule>] wraps the dot and its screen-reader text "Live now: "; hidden while the
// rule says no. "work" is updateWork's; the now.json rules keep the built value until a read.

const RECENT_MS = 24 * 3_600_000; // Watching and Reading: activity this recent
const timeOf = (v) => (typeof v === "string" ? Date.parse(v) : NaN);
const utcDay = (t) => Math.floor(t / 86_400_000);
/** The last now.json document read (the minute tick re-checks the dots with it). */
export let lastNow = null;

/** A song plays now (songOf: now_playing and a section fetched in the last 10 minutes). */
export const playingNow = (now, at = Date.now()) => Boolean(songOf(now, at)?.nowPlaying);

/** One of `items` has a valid `at` in the last 24 hours (or later). */
export function recentActivity(items, at = Date.now()) {
  return (Array.isArray(items) ? items : []).some((it) => {
    const t = timeOf(it?.at);
    return Number.isFinite(t) && at - t < RECENT_MS;
  });
}

/** A song was played on the UTC date of `at`: one plays now, or the last song's `at` is that day. */
export function playedToday(now, at = Date.now()) {
  if (playingNow(now, at)) return true;
  const t = timeOf(now?.listening?.data?.at);
  return Number.isFinite(t) && t <= at && utcDay(t) === utcDay(at);
}

/** Whether the dot `el` shows: true / false, or null to keep what it shows ("work", or no now.json). */
export function liveOn(el, now, at = Date.now()) {
  const rule = el.dataset.liveDot;
  if (rule === "day") return Boolean(el.dataset.liveDate) && daysTo(el.dataset.liveDate, new Date(at)) === 0;
  if (rule === "work" || !now) return null;
  if (rule === "listening") return playingNow(now, at);
  if (rule === "watching") return recentActivity(now.watching?.data?.items, at);
  if (rule === "reading") {
    const root = el.closest("[data-covers]");
    return recentActivity(readingItems(now.reading?.data?.items, sourcesOf(root?.dataset.sources)), at);
  }
  if (rule === "played-today") {
    const t = el.closest("[data-top-artists]");
    return playedToday(now, at) && topArtistRows(now, t?.dataset.period || "week", 1).length > 0;
  }
  return null;
}

export function updateLiveDots(root, now, at = Date.now()) {
  for (const el of root.querySelectorAll("[data-live-dot]")) {
    const on = liveOn(el, now, at);
    if (on !== null && el.hidden === on) el.hidden = !on;
  }
}

// ---- Top artist: now.json's `top_artists` section
// (src/lib/live-tiles.ts topArtistRows: the same rules at build time)

/** "1 play", "40 plays", "1,204 plays". */
export function playsText(n) {
  const v = Math.max(0, Math.round(Number(n) || 0));
  return `${String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ",")} ${v === 1 ? "play" : "plays"}`;
}

export function topArtistRows(now, period, length = 5) {
  const d = now?.top_artists?.data;
  const list = Array.isArray(d?.[period]) ? d[period] : [];
  return list.filter((a) => a && typeof a.name === "string" && a.name.trim()).slice(0, Math.max(1, length)).map((a) => ({
    name: a.name.trim(), count: Number(a.count) || 0, plays: playsText(a.count),
    href: typeof a.href === "string" && /^https:\/\//.test(a.href) ? a.href : (d?.href || "https://music.htunteza.com"),
    image: typeof a.image === "string" && /^https:\/\//.test(a.image) ? a.image : "",
  }));
}

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

/** Hide the rows of `list` that do not fit inside it (no row is cut in half); the first always shows. */
export function fitRows(list) {
  if (!list || !list.getClientRects().length) return;
  const rows = [...list.children];
  rows.forEach((r) => { r.hidden = false; });
  const bottom = list.getBoundingClientRect().bottom + 1;
  rows.forEach((r, i) => { if (i > 0 && r.getBoundingClientRect().bottom > bottom) r.hidden = true; });
}

export function updateTopArtists(root, now) {
  if (!now) return; // no file: keep the built names
  for (const t of root.querySelectorAll("[data-top-artists]")) {
    const len = Number(t.dataset.len) || 1;
    const rows = topArtistRows(now, t.dataset.period || "week", len);
    const count = t.dataset.count !== "0";
    t.classList.toggle("is-empty", !rows.length);
    const quiet = t.querySelector("[data-ta-quiet]");
    if (quiet) quiet.hidden = rows.length > 0;
    const one = t.querySelector(".ta-one");
    if (one) one.hidden = !rows.length; // no empty link (a11y: a link needs a name)
    if (!rows.length) continue;
    const list = t.querySelector("[data-ta-list]");
    if (list) {
      list.replaceChildren(...rows.map((r) => {
        const li = el("li");
        const a = el("a");
        a.href = r.href;
        const n = el("span", "ta-name", r.name);
        n.dataset.fit = "1";
        a.append(n);
        if (count) { // "5 plays": the unit hides on a narrow tile (TopArtist.astro)
          const [num, unit] = r.plays.split(" ");
          const pl = el("span", "ta-plays", num);
          pl.append(el("span", "ta-unit", ` ${unit}`));
          a.append(pl);
        }
        li.append(linkTab(a));
        return li;
      }));
      fitAll(list);
      fitRows(list);
      continue;
    }
    const top = rows[0];
    let link = t.querySelector("[data-ta-link]");
    if (link && link.tagName !== "A") { // built without data: a span, now the link
      const a = el("a", link.className);
      a.dataset.taLink = "";
      a.append(...link.childNodes);
      link.replaceWith(a);
      link = a;
    }
    if (link) linkTab(Object.assign(link, { href: top.href }));
    const flap = t.querySelector("[data-ta-flap]");
    if (flap && flap.getAttribute("aria-label") !== top.name) setFlap(flap, top.name);
    const name = t.querySelector("[data-ta-name]");
    if (name && name.dataset.full !== top.name) { name.dataset.full = top.name; fitWords(name); }
    const plays = t.querySelector("[data-ta-plays]");
    if (plays) plays.textContent = top.plays;
    // the photo: only a real one (no placeholder); none: no image element
    let img = t.querySelector("[data-ta-img]");
    if (t.dataset.photo === "1" && top.image) {
      if (!img) {
        img = el("img", "ta-img");
        img.dataset.taImg = "";
        img.alt = "";
        img.width = 300;
        img.height = 300;
        img.decoding = "async";
        t.querySelector(".ta-one")?.prepend(img);
      }
      if (img.getAttribute("src") !== top.image) img.src = top.image;
    } else img?.remove();
  }
}

// ---- hidden duck on the Name tile

function armDuck(root) {
  // one Name tile, or two copies when its phone and desktop sizes differ (one shows per width)
  const tiles = [...root.querySelectorAll("[data-name-tile]")];
  if (!tiles.length) return;
  let visits = 0;
  try {
    visits = Number(localStorage.getItem("htb-visits") || 0) + 1;
    localStorage.setItem("htb-visits", String(visits));
  } catch {
    /* storage blocked: treat as first visit */
  }
  roll = Math.random(); // one roll: the phone and desktop copies show the same duck
  for (const tile of tiles) armOne(tile, visits, roll);
}
let roll = 1;

export const auroraOn = (now) => !!(now?.aurora?.ok && now.aurora.data?.likely && Math.abs(Date.now() - Date.parse(now.aurora.fetched_at)) < 36e5);

const WIKI = "https://en.wikipedia.org/wiki/";

/** The Name duck `el` as a link to `h` (name `n`), or as a span when `h` is "" */
export function duckLink(el, h, n) {
  let x = el;
  if (el.tagName != (h ? "A" : "SPAN")) {
    x = document.createElement(h ? "a" : "span");
    for (const a of el.attributes) x.setAttribute(a.name, a.value);
    x.append(...el.childNodes);
    el.replaceWith(x);
  }
  const at = { href: h, target: "_blank", rel: "noopener", "aria-label": n };
  for (const k in at) h ? x.setAttribute(k, at[k]) : x.removeAttribute(k);
  const img = x.querySelector("img");
  if (img) img.alt = h ? n : ""; // H30.2: an image that is a link's only content names the link
  return h ? linkTab(x) : x; // the hidden words in the aria-label
}

// lib/name-rules.ts dayIn
export function dayIn(d, z) {
  try {
    const p = {};
    for (const x of new Intl.DateTimeFormat("en", { timeZone: z, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d)) p[x.type] = x.value;
    return `${p.year}-${p.month}-${p.day}`;
  } catch {
    return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
  }
}

/**
 * lib/name-rules.ts rulePick, zoneAt, cityAt, weatherNow, weatherMatch, weatherLabel (tests hold
 * them together): [duck, label, href]. n: now.json (weather ducks, 2026-12-06: a "w" entry's tests
 * "cond/cond:tmin:tmax:day:wind:aqi:aurora" ("_" unset) match its weather while ok, under 2 h old and in the current
 * base city; aqi reads air[zone].aqi).
 */
export function nameRuleDuck(t, d, roll, au, n) {
  const all = t.split("|").map((e) => e.split("~"));
  let z = "Asia/Bangkok", c = "Bangkok", g = "13.775,100.524";
  for (const [a, , v, f, k, G = ""] of all) if (a == "z" && (!f || dayIn(d, z) >= f)) z = v, c = k, g = G;
  const ymd = dayIn(d, z), md = ymd.slice(5), w = n?.weather, W = w?.ok && Math.abs(d - Date.parse(w.fetched_at)) < 72e5 && w.data;
  au &&= z == "Europe/Oslo" || z == "Arctic/Longyearbyen";
  for (const [a, b, v, l = "", h = "", L = ""] of all) {
    const k = a.length > 5 ? ymd : md;
    if (a == "z") continue;
    if (a == "w") {
      // an unset place is "_" or missing: every comparison with it is false; a test on a value the feed lacks: no match
      const [C, lo, hi, dy, wi, aq, ar] = h.split(":"), q = n?.air?.ok && n.air.data?.[z]?.aqi, V = { city: c, t: W && W.t?.toString().replace("-", "\u2212"), aqi: q || void 0 };
      if (W && W.city == c && (!C || C.split("/").includes(W.cond)) && !(W.t < lo || W.t > hi || W.t == null && /\d/.test(lo + hi) || dy == +!W.day || W.day == null && dy >= 0
        || (W.wind ?? -1) < wi || aq > (q || -1) || ar > au))
      {
        // the link (lib/name-rules.ts linkPlace, fillLink): now.json place in this city, else the packed coordinates; a missing value: no link
        const P = n.place?.ok && n.place.data, [la, ln] = P && P.city == c && typeof P.lat == "number" && typeof P.lon == "number" ? [P.lat, P.lon] : g.split(","),
          U = { lat: la, lon: ln, city: c && encodeURIComponent(c.trim().toLowerCase().replace(/\s+/g, "-")) },
          u = (L.startsWith("w:") ? WIKI + L.slice(2) : L).replace(/{(\w*)}/g, (m, k) => (Object.hasOwn(U, k) ? U[k] ?? "" : "") + "" || "\0");
        // a label sentence with a missing value is left out
        return [v, (l.match(/[^.]+\.?/g) || []).map((x) => x.replace(/{(\w+)}/g, (m, k) => V[k] ?? "\0")).filter((x) => !x.includes("\0")).join("").trim(),
          /^https:\/\/[^\0]*$/.test(u) ? u : ""];
      }
      continue;
    }
    if (a == "x" ? roll * b < 1 : a == "a" ? au : a <= b ? k >= a && k <= b : k >= a || k <= b) {
      const u = h.startsWith("w:") ? WIKI + h.slice(2) : h;
      return [v, l, /^https:\/\//.test(u) ? u : ""];
    }
  }
  return ["", "", ""];
}

// data-art: the blueprint file; n: now.json (null before the first read)
function pickDuck(tile, roll, n) {
  const duck = tile.querySelector(".hide-duck"), img = duck?.querySelector("img"), t = tile.dataset.duckRules;
  if (!img) return;
  const [v, l, h] = t ? nameRuleDuck(t, new Date(), roll, auroraOn(n), n) : ["", "", ""];
  const d = tile.dataset;
  d.art ||= img.getAttribute("src");
  const src = v ? d.art.replace(/(blueprint[^/]*\/)?[^/]+\.svg$/, `${v}.svg`) : d.art;
  if (img.getAttribute("src") !== src) img.setAttribute("src", src);
  tile.classList.toggle("duck-rule", !!v);
  const x = duckLink(duck, h, `${l || v.replace(/-/g, " ")} \u2014 ${tr("day", "about this day")}`);
  if (l) x.dataset.duckLabel = l;
  else delete x.dataset.duckLabel;
  const hint = tile.querySelector(".hint");
  if (hint && d.hint0 !== undefined) hint.textContent = l || d.hint0;
}

function armOne(tile, visits, roll) {
  const hint = tile.querySelector(".hint");
  if (hint) hint.textContent = tile.dataset.hint0 = visits > 1 ? tr("again", "Oh, you again.") : (tile.dataset.hint1 ??= hint.textContent);
  pickDuck(tile, roll, null);

  const reveal = () => tile.classList.add("duck-seen");
  timers.push(setTimeout(reveal, DUCK_WAIT_MS));
  if (!tile.querySelector(".hide-duck")) return;
  let moves = 0;
  let last = 0;
  const onMove = (e) => {
    const r = tile.querySelector(".hide-duck").getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
    if (e.timeStamp - last < 200) return; // one "move" per 200 ms, not per pixel
    last = e.timeStamp;
    if (++moves >= DUCK_MOVES) reveal();
  };
  tile.addEventListener("pointermove", onMove);
  cleanups.push(() => tile.removeEventListener("pointermove", onMove));
}

// ---- lifecycle

/** "l" (wider than 1.15 : 1), "p" (narrower than 0.87 : 1) or "s"; lib/unsplash.ts shapeOf. */
export function shapeOf(w, h) {
  if (!(w > 0) || !(h > 0)) return "l";
  const r = w / h;
  return r > 1.15 ? "l" : r < 0.87 ? "p" : "s";
}

/** The photos that suit a box of `shape` (a square box takes any); none: all. */
export function matching(picks, shape) {
  if (shape === "s") return picks;
  const same = picks.filter((p) => p.o === shape);
  return same.length ? same : picks;
}

/**
 * Instant prints (lib/unsplash-pick.ts printPool): an image with data-pick="l" or "p" takes
 * only photos of that orientation (width > height, or height > width); a photo within 5 % of
 * square is in neither pool. Empty pool: the photo whose ratio comes closest.
 */
export function printPool(picks, want) {
  const ok = picks.filter((p) => (want === "l" ? p.r > 1.05 : p.r < 1 / 1.05));
  if (ok.length || !picks.length) return ok;
  return [picks.reduce((a, b) => (want === "l" ? (b.r > a.r ? b : a) : b.r < a.r ? b : a))];
}

/** now.json photos -> the picker's list (lib/unsplash-pick.ts toPicks). */
export function picksOf(now) {
  const items = now?.photos?.data?.items;
  return (Array.isArray(items) ? items : []).filter((p) => p && p.raw).map((p) => {
    const d = new Date(`${p.date}T00:00:00Z`);
    const month = Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(LOC || "en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
    return { raw: p.raw, alt: p.alt || "", href: p.href, month, o: shapeOf(p.width, p.height),
      r: p.width > 0 && p.height > 0 ? p.width / p.height : 1 };
  });
}

/** Give every visible random-photo image one random pick that suits its box. */
export function pickPhotos(root = document, now = null, rand = Math.random) {
  const fromNow = picksOf(now);
  for (const img of root.querySelectorAll("img[data-pick]")) {
    let picks = fromNow;
    try { if (img.dataset.picks) picks = JSON.parse(img.dataset.picks); } catch {}
    if (!picks.length) continue; // no list: the built photo stays
    const box = img.getBoundingClientRect();
    if (!box.width || !box.height) continue; // the other layout's copy
    const want = img.dataset.pick;
    const list = want === "l" || want === "p" ? printPool(picks, want) : matching(picks, shapeOf(box.width, box.height));
    if (!list.length) continue;
    const p = list[Math.min(list.length - 1, Math.floor(rand() * list.length))];
    const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    img.src = pickUrl(p.raw, box.width * dpr, box.height * dpr);
    img.alt = p.alt || "";
    const scope = img.closest(".lay") || img.parentElement;
    // the visible caption: an instant tile may hold one per layout (ph-only-d, ph-only-p)
    const shown = (sel) => [...(scope?.querySelectorAll(sel) ?? [])].find((e) => e.getClientRects().length) ?? scope?.querySelector(sel);
    const link = shown("[data-pick-link]");
    if (link && p.href) link.setAttribute("href", p.href), linkTab(link);
    const date = shown("[data-pick-date]");
    if (date) date.textContent = p.month || "";
  }
}

/** Portrait art: a random data-pt name (none: the built --pt0) into --pt. */
export function pickPortraits(root = document, rand = Math.random) {
  for (const el of root.querySelectorAll(".ph-pt")) {
    const u = el.style.getPropertyValue("--pt0");
    const l = el.dataset.pt ? el.dataset.pt.split(" ") : [];
    const v = l.length ? u.replace(/[\w-]+(?=\.svg)/, l[Math.floor(rand() * l.length)]) : u;
    el.style.setProperty("--pt", v);
    // the inverted master for dark mode (Photo.astro): /portraits/<style>/ -> /portraits/<style>-dark/
    el.style.setProperty("--ptd", v.replace(/(portraits\/\w+)\//, "$1-dark/"));
  }
}

async function refresh(root) {
  checkExpiry(root);
  updateClocks(root);
  const now = await fetchNow(nowUrlOf(root));
  if (now) lastNow = now;
  // Working hours: the holidays and the light of this read
  for (const el of root.querySelectorAll("[data-work]")) updateWork(el);
  updateListening(root, now);
  updateTopArtists(root, now);
  updateLiveDots(root, lastNow);
  document.dispatchEvent(new CustomEvent("htb-now", { detail: lastNow }));
  return now;
}

export function init(root = document) {
  stop();
  armDuck(root);
  if (!root.querySelector("[data-tiles]")) return;
  pickPortraits(root);
  // one now.json read at load feeds the song, the cover tiles and the random photos
  ready = refresh(root).then((now) => {
    // the aurora and the weather ducks need now.json: pick again after the first read
    if (now) for (const t of root.querySelectorAll("[data-name-tile]")) pickDuck(t, roll, now);
    loadCovers(root, now);
    pickPhotos(root, now);
  });
  timers.push(setInterval(() => refresh(root), REFRESH_MS));
  // word cuts depend on the box width: measure again after a resize
  let resizeTimer = 0;
  const onResize = () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      fitAll(root);
      for (const l of root.querySelectorAll("[data-ta-list]")) fitRows(l);
      for (const el of root.querySelectorAll("[data-work-drum]")) updateWork(el.closest("[data-work]"));
    }, 150);
  };
  addEventListener("resize", onResize);
  cleanups.push(() => { removeEventListener("resize", onResize); clearTimeout(resizeTimer); });
  // the clock should turn over on the minute, not up to 60 s late
  const toMinute = REFRESH_MS - (Date.now() % REFRESH_MS);
  timers.push(setTimeout(() => {
    updateClocks(root);
    timers.push(setInterval(() => updateClocks(root), REFRESH_MS));
  }, toMinute));
}

export function stop() {
  for (const t of timers) { clearTimeout(t); clearInterval(t); }
  timers = [];
  for (const c of cleanups) c();
  cleanups = [];
  lastNow = null;
}

if (typeof document !== "undefined" && document.querySelector("[data-tiles], [data-name-tile]")) {
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => init(document));
  else init(document);
}
