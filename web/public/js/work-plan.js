/**
 * work-plan.js: the Working hours tile draws a day plan (2026-12-07, docs/plans/done/2026-12-07-work-dayplan.md).
 *
 * The rules (schedule, public holidays, Away dates, the return day) live only in the producer, py/htb/now.py
 * on oslo, which writes now.json `work` = {texts, hours, days: [yesterday, today, tomorrow]}. This plain ES
 * module turns that plan, the current minute and the visitor's offset into what the tile shows: the state
 * and its texts, the drum (geometry and labels), the bar, and the visitor's time difference. The build
 * (WorkHours.astro, lib/live-dot.ts, through lib/work-plan.ts for the types), the admin board look-alike and
 * the browser (tiles-runtime.js) import this same file. No imports: it runs in Node and in the browser.
 */

const DAY = 1440;
const CH = 7.0; // Atkinson Hyperlegible Mono at 11 px: 6.95 px a letter (measured 2026-12-07)
/** Owner 2026-12-07: a drum narrower than this shows the short word ("Holiday", "Away"), not the name. */
export const NAME_MIN = 340;
/** The English status texts (catalog `work.text.<state>`); a page language passes its own. */
export const TEXTS = { work: "At work.", break: "On a break.", before: "Not yet at work.", after: "Done for the day.", off: "Day off.", holiday: "Public holiday.", away: "Away." };
const WEEKDAY = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const MONTH = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "09:00" (24 h) or "9:00 AM" (12 h) for minutes after midnight. */
export function minuteText(min, h12) {
  const m = ((min % DAY) + DAY) % DAY;
  const h = Math.floor(m / 60);
  const mm = String(m % 60).padStart(2, "0");
  return h12 ? `${h % 12 || 12}:${mm} ${h < 12 ? "AM" : "PM"}` : `${String(h).padStart(2, "0")}:${mm}`;
}
/** A bar or drum label: "09:00", or "9 AM" / "5:30 PM" in 12 h. */
const barText = (min, h12) => (h12 && min % 60 === 0 ? minuteText(min, true).replace(":00", "") : minuteText(min, h12));
/** 140 → "2 h 20 min"; 60 → "1 h"; 45 → "45 min". */
export const spanText = (min) => [Math.floor(min / 60) ? `${Math.floor(min / 60)} h` : "", min % 60 ? `${min % 60} min` : ""].filter(Boolean).join(" ");

/** "14:05", or "02:05 PM" with h12 (the split-flap clock). */
export function clockText(tz, date, h12 = false) {
  return h12
    ? new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: true }).format(date)
    : new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(date);
}

function parts(tz, date) {
  const p = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" }).formatToParts(date);
  const g = (t) => Number(p.find((x) => x.type === t)?.value ?? 0);
  return { y: g("year"), mo: g("month"), d: g("day"), min: (g("hour") % 24) * 60 + g("minute") };
}
/** Minutes east of UTC of `tz` at `date`. */
export function zoneOffset(tz, date) {
  const p = parts(tz, date);
  return Math.round((Date.UTC(p.y, p.mo - 1, p.d, 0, p.min) - Math.floor(date.getTime() / 60000) * 60000) / 60000);
}
const ymdOf = (p) => `${p.y}-${String(p.mo).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
const dayNum = (ymd) => Math.round(Date.parse(`${ymd}T00:00:00Z`) / 86_400_000);
const weekdayOf = (ymd) => WEEKDAY[(dayNum(ymd) + 3) % 7]; // 1970-01-01 was a Thursday
const dateText = (ymd) => `${Number(ymd.slice(8, 10))} ${MONTH[Number(ymd.slice(5, 7)) - 1]}`;
const hmMin = (v) => (/^\d\d:\d\d$/.test(v ?? "") ? Number(v.slice(0, 2)) * 60 + Number(v.slice(3)) : null);
const pc = (min) => Math.round((Math.min(Math.max(min, 0), DAY) / DAY) * 10000) / 100;
/** "At work." → "at work" (a text in capitals stays as it is). */
const phrase = (t) => {
  const s = t.trim().replace(/[.!]+$/, "");
  return s.length > 1 && s[1] === s[1].toLowerCase() ? s[0].toLowerCase() + s.slice(1) : s;
};
const filled = (v) => typeof v === "string" && v.trim() !== "";

/** Light in 3 steps against the day's brightest hour (0 none, 1 = 28 %, 2 = 60 %, 3 = full); 24 zeros without data. */
export function lightSteps(light) {
  if (!Array.isArray(light) || light.length !== 24) return Array(24).fill(0);
  const v = light.map((x) => Math.max(0, Number(x) || 0));
  const peak = Math.max(...v);
  return v.map((x) => (peak > 0 ? (x / peak >= 0.66 ? 3 : x / peak >= 0.33 ? 2 : x > 0 ? 1 : 0) : 0));
}

/** The plan in force at `now`: the producer adds `soon` {at, days} when a Based in move is within 24 h;
 *  from `at` on its days replace the current ones (owner 2026-12-07: no gap and no publish on a move day). */
export function activePlan(plan, now) {
  const s = plan?.soon;
  return s && Array.isArray(s.days) && Date.parse(s.at) <= now.getTime() ? { ...plan, days: s.days } : plan;
}

/** The index of today in the plan: the day whose date is the date in its own zone at `now`; -1 when none. */
export function todayIndex(plan, now) {
  const days = Array.isArray(plan?.days) ? plan.days : [];
  // (the caller passes the active plan: see activePlan)
  for (const i of [1, 0, 2]) {
    const d = days[i];
    if (d && typeof d.zone === "string" && d.date === ymdOf(parts(d.zone, now))) return i;
  }
  return -1;
}

/**
 * What a Working hours tile shows at `now` from the plan (now.json work.data), or null when the plan has
 * no today (the tile then shows only the clock, the city and the time difference). o: { own: the tile's
 * text overrides, def: the page language's default texts, next: false hides the hint, ticks: the bar's
 * quarter-day ticks, words: { holiday: "Holiday", away: "Away" } (the drum's short words) }.
 */
export function workState(plan0, now, o = {}) {
  const plan = activePlan(plan0, now);
  const i = todayIndex(plan, now);
  if (i < 0) return null;
  const days = plan.days;
  const D = days[i];
  const tz = D.zone;
  const h12 = plan.hours === "12";
  const minute = parts(tz, now).min;
  const span = (key) => {
    const out = [];
    for (let k = -1; k <= 1; k++) for (const x of days[i + k]?.[key] ?? []) out.push([x[0] + k * DAY, x[1] + k * DAY, x[2]]);
    return out.sort((a, b) => a[0] - b[0]);
  };
  const work = span("work");
  const brk = span("brk");
  const away = span("away");
  const at = (list) => list.find(([a, b]) => minute >= a && minute < b);
  const inWork = at(work);
  const inAway = !inWork && at(away);
  const inBrk = !inWork && !inAway && at(brk);
  const first = (D.work ?? [])[0];
  const state = inWork ? "work" : inAway ? "away" : inBrk ? "break" : D.holiday ? "holiday"
    : !first ? "off" : minute < first[0] ? "before" : "after";
  // the next work start: later today (or in tomorrow's part of the plan), else the day's `next`
  const later = work.find(([a]) => a > minute && a < DAY);
  const nx = D.next && typeof D.next.date === "string" ? D.next : null;
  const nextAt = later ? later[0] : nx ? (dayNum(nx.date) - dayNum(D.date)) * DAY + nx.start : null;
  let next = "";
  let ahead = "";
  if (o.next !== false && nextAt !== null) {
    const k = later ? 0 : dayNum(nx.date) - dayNum(D.date);
    const when = k === 0 ? "" : k === 1 ? "tomorrow" : k < 7 ? (nx.weekday || weekdayOf(nx.date)) : dateText(nx.date);
    if (!later && nx.ahead) ahead = nx.ahead;
    next = `${ahead ? `Holiday ${ahead}. ` : ""}Back ${when ? `${when} ` : ""}${minuteText(nextAt, h12)}.`;
  }
  let end = inWork ? inWork[1] : 0;
  for (let go = !!inWork; go;) {
    go = false;
    const b = brk.find(([a]) => a === end);
    const w = b && work.find(([a]) => a === b[1]);
    if (w) { end = w[1]; go = true; }
  }
  const hint = o.next === false ? ""
    : state === "work" ? `${spanText(end - minute)} to go.`
    : state === "break" ? `Back ${minuteText(inBrk[1], h12)}.`
    : next;
  const text = (k) => [o.own?.[k], plan.texts?.[k], o.def?.[k], TEXTS[k]].find(filled).trim();
  const status = text(state);
  // the windows: work and break spans joined, for the bar and the screen-reader line
  const wins = [];
  for (const [a, b] of [...work, ...brk].sort((x, y) => x[0] - y[0])) {
    const w = wins[wins.length - 1];
    if (w && a <= w[1]) w[1] = Math.max(w[1], b); else wins.push([a, b]);
  }
  const today = wins.filter(([a, b]) => b > 0 && a < DAY);
  const win24 = today.map(([a, b]) => ({ from: pc(a), to: pc(b) }));
  const brk24 = brk.filter(([a, b]) => b > 0 && a < DAY).map(([a, b]) => ({ from: pc(a), to: pc(b) }));
  const marks = [];
  const edges = [];
  for (const [a, b] of today) for (const m of [a, b]) if (m > 0 && m < DAY) { marks.push(pc(m)); edges.push({ at: pc(m), min: m }); }
  edges.sort((a, b) => a.at - b.at);
  const labels = [];
  for (let j = 0; j < edges.length; j++) {
    const a = edges[j];
    const b = edges[j + 1];
    if (b && b.at - a.at < 15) { // two marks close together: one label "12:00–13:00" between them
      labels.push({ at: Math.round(((a.at + b.at) / 2) * 100) / 100, text: `${barText(a.min, h12)}–${barText(b.min, h12)}` });
      j++;
    } else labels.push({ at: a.at, text: barText(a.min, h12) });
  }
  const ticks = o.ticks ? [0, 25, 50, 75] : [];
  for (const t of ticks) {
    if (labels.some((l) => Math.abs(l.at - t) < 9)) continue;
    labels.push({ at: t, text: h12 ? ["12 AM", "6 AM", "12 PM", "6 PM"][t / 25] : String(t * 0.24).padStart(2, "0") });
  }
  labels.sort((a, b) => a.at - b.at);
  for (const l of labels) if (l.at < 12) l.edge = "start"; else if (l.at > 88) l.edge = "end";
  // the drum: work, events, the light of each day (72 hour cells from yesterday 00:00) and the centre label
  const events = [];
  for (const [a, b] of work) events.push({ at: a, kind: "w" }, { at: b, kind: "w" });
  const light = [];
  for (let k = -1; k <= 1; k++) {
    const d = days[i + k];
    light.push(...lightSteps(d?.light));
    for (const [key, kind] of [["rise", "rise"], ["set", "set"]]) {
      const m = hmMin(d?.[key]);
      if (m !== null) events.push({ at: k * DAY + m, kind });
    }
  }
  const words = o.words ?? {};
  const label = state === "holiday" ? D.holiday : state === "away" ? (inAway[2] || words.away || "Away") : "";
  const short = state === "away" ? (words.away || "Away") : (words.holiday || "Holiday");
  const desc = wins.find(([a, b]) => minute >= a && minute < b) ?? today.find(([a]) => a >= 0);
  const db = desc && brk.find(([a, b]) => a >= desc[0] && b <= desc[1]);
  const range = desc
    ? `Working hours ${minuteText(desc[0], h12)} to ${minuteText(desc[1], h12)}${db ? `, break ${minuteText(db[0], h12)} to ${minuteText(db[1], h12)}` : ""}`
    : "No working hours today";
  const time = clockText(tz, now, h12);
  const shownNext = ["after", "off", "holiday", "away"].includes(state) ? next : "";
  const sr = `${range}, ${o.city || D.city || tz} time. Now ${time}: ${phrase(status)}${label ? ` (${label})` : ""}.${shownNext ? ` ${shownNext}` : ""}`;
  return {
    state, status, time, next: shownNext, hint, holiday: state === "holiday" ? D.holiday : "", label, sr, tz, city: D.city, h12,
    bar: { now: pc(minute), win: win24, brk: brk24, marks, labels, ticks },
    drum: { now: minute, work: work.map(([a, b]) => [a, b]), events, light, next: nextAt, label, short, ahead: ["after", "off"].includes(state) ? ahead : "" },
  };
}

/** Hours either side of now on a drum `width` px wide: the centre cell is about 40 px. */
export const drumHours = (width) => Math.min(12, Math.max(3, Math.round(width / 51)));

/** The name that fits `room` px (owner 2026-12-07: names can be long): the full name, then without a
 *  bracketed part ("(1814)"), then without "observed", then cut at a word with "…"; `short` only when
 *  not even one word fits. */
export function holidayFit(name, room, short = "Holiday") {
  const fits = (s) => s.length * CH <= room;
  const a = name.trim(), b = a.replace(/\s*\([^)]*\)/g, "").trim(), c = b.replace(/[,\s]+observed$/i, "").trim();
  for (const s of [a, b, c]) if (fits(s)) return s;
  const words = c.split(/\s+/);
  for (let i = words.length - 1; i >= 1; i--) { const s = `${words.slice(0, i).join(" ")}…`; if (fits(s)) return s; }
  return short;
}

/**
 * The drum at `width` px. The front half of a wheel of hour cells shows now ± n hours; a cell at d hours
 * from now sits at 50 + 50 sin(d / n · 90°) %, so now is always the centre. Gaps (the tile colour) are
 * 3 cos(angle) px, at least 1.5 px. Labels show events within 0.92 n of now; on one row, a label within
 * 36 px of a shown one is left out (work before sun, the earlier event first); a label that does not fit at
 * its place is moved inside and loses its tick. With no work event in view, "08:30 →" names the next start
 * at the right end; a holiday or Away label (the short word when it does not fit) replaces the work labels.
 */
export function drumParts(d, width, h12 = false) {
  const W = Math.max(1, width);
  const n = drumHours(W);
  const P = (dh) => 50 + 50 * Math.sin((Math.max(-1, Math.min(1, dh / n)) * Math.PI) / 2);
  const r2 = (v) => Math.round(v * 100) / 100;
  const nowH = d.now / 60;
  const cells = [];
  for (let hh = Math.floor(nowH - n); hh < nowH + n; hh++) {
    const d0 = Math.max(hh - nowH, -n);
    const d1 = Math.min(hh + 1 - nowH, n);
    if (d1 <= d0) continue;
    const gap = Math.max(1.5, 3 * Math.cos(((d0 + d1) / 2 / n) * Math.PI / 2));
    const x = (P(d0) * W) / 100 + gap / 2;
    const cw = ((P(d1) - P(d0)) * W) / 100 - gap;
    if (cw < 2) continue;
    let s = 0;
    for (const [a, b] of d.work) s += Math.max(0, Math.min(b, hh * 60 + 60) - Math.max(a, hh * 60));
    cells.push({ x: r2((x / W) * 100), w: r2((cw / W) * 100), l: cw > 4 ? d.light[hh + 24] ?? 0 : 0, s: r2(Math.min(1, s / 60)) });
  }
  // labels (tile design pass 2026-12-14): the work day's start and end win; a break (a gap of 3 h or less
  // between two work spans) shows as one label "12–13" between its edges, only when it fits; a label never
  // leaves its tick by more than half its width, and labels on a row keep 8 px apart
  const inWin = (at) => Math.abs(at - d.now) < 55.2 * n;
  const items = [];
  const add = (p, at, text) => items.push({ p, row: p > 1 ? "s" : "w", dh: (at - d.now) / 60, text });
  const brk = new Set();
  for (const [, b] of d.label ? [] : d.work) {
    const a = Math.min(...d.work.map(([s]) => (s > b ? s : 1e9)));
    if (a - b > 180) continue;
    brk.add(b).add(a);
    if (!inWin(b) || !inWin(a)) continue;
    const t = [b, a].map((x) => barText(x, h12));
    add(1, (b + a) / 2, (!h12 && t.every((x) => x.endsWith(":00")) ? t.map((x) => x.slice(0, -3)) : t).join("–"));
  }
  for (const e of d.events) {
    const w = e.kind === "w";
    if (inWin(e.at) && !(w && (d.label || brk.has(e.at)))) add(w ? 0 : 2, e.at, (w ? "" : e.kind === "rise" ? "↑" : "↓") + barText(e.at, h12));
  }
  const taken = [];
  const labels = [];
  for (const it of items) {
    const x = (P(it.dh) * W) / 100;
    const half = (it.text.length * CH) / 2;
    const cx = Math.min(W - half, Math.max(half, x));
    if (it.p > 0 && Math.abs(cx - x) > half) continue;
    if (taken.some((o) => o.row === it.row && Math.abs(o.cx - cx) < o.half + half + 8)) continue;
    taken.push({ row: it.row, cx, half });
    labels.push({ x: r2((cx / W) * 100), text: it.text, row: it.row, tick: it.p !== 1 && cx === x ? r2((x / W) * 100) : null });
  }
  if (d.label) labels.push({ x: 50, text: W < NAME_MIN ? d.short : holidayFit(d.label, W - 8, d.short), row: "w", tick: null });
  else if (d.ahead) {
    // owner 2026-12-07: "Holiday tomorrow →" at the right end of the work row, when it does not touch a work label
    const text = `Holiday ${d.ahead} →`, pct = ((text.length * CH) / W) * 100;
    if (!labels.some((l) => l.row === "w" && l.x > 100 - pct - 6)) labels.push({ x: 100, text, row: "w", tick: null, end: true });
  }
  else if (d.next !== null && !items.some((e) => e.row === "w")) labels.push({ x: 100, text: `${barText(d.next, h12)} →`, row: "w", tick: null, end: true });
  return { n, cells, labels };
}

/**
 * The visitor's time difference to `tz` (`visitor`: the browser's minutes east of UTC): "6 h ahead of you",
 * "5 h 30 min behind you", "same time as you" (owner 2026-12-07). `words`: the page language's templates.
 */
export function aheadText(tz, now, visitor, words = {}) {
  const d = zoneOffset(tz, now) - visitor;
  const fill = (t, v) => t.replace("{0}", v);
  return d === 0 ? (words.same ?? "same time as you") : fill(d > 0 ? (words.ahead ?? "{0} ahead of you") : (words.behind ?? "{0} behind you"), spanText(Math.abs(d)));
}
