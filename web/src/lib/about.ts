/**
 * About page side column (polish 2026-12-03): a timeline built only from facts the
 * site already holds, never typed in by hand.
 *
 *   - the About body's section headings of the form "Place, 2012–2019" or
 *     "Place, since 2021" (one stop each, linked to its section);
 *   - the Next stop tile shown on the home board now (settings.place and
 *     settings.when, e.g. TRONDHEIM / JAN 2027), as the last stop.
 *
 * Headings without a year ("What I am working on") are not stops.
 *
 * Owner settings (2026-12-05): the About page record's `data.timeline` (admin Pages editor,
 * "Timeline") changes each stop over that automatic look: a row per h2 id
 * `{id, show, sup, label, sub, duck}`. Empty texts and a missing row mean "automatic", so an
 * empty config builds today's timeline. `id` is the heading id, or NEXT_ID for the Next stop
 * when no heading names its place. `duck` ("auto" or a kit duck) is the section's duck
 * (lib/duck-map.ts markSections), so the desktop panel and the phone duck follow it.
 */
import type { Heading } from "./markdown-core";
import type { Tile } from "./pb";
import { LAYOUTS, resolve, tilesOn } from "./tiles";
import { KIT_DUCKS } from "./tile-options";
import { PLACE_YEARS as HEADING } from "./duck-map";

export interface Stop { place: string; when: string; href?: string; next?: boolean; sub?: string }

/** One row of `pages.data.timeline` (the owner's settings for one stop). */
export interface TimelineRow { id: string; show?: boolean; sup?: string; label?: string; sub?: string; duck?: string }

/** The row id of a Next stop that no heading names (no heading id has "@"). */
export const NEXT_ID = "@next";

const MONTHS: Record<string, string> = {
  JAN: "January", FEB: "February", MAR: "March", APR: "April", MAY: "May", JUN: "June",
  JUL: "July", AUG: "August", SEP: "September", OCT: "October", NOV: "November", DEC: "December",
};

/** "TRONDHEIM" -> "Trondheim"; mixed-case text stays as typed. */
export function placeCase(s: string): string {
  const t = s.trim();
  if (t !== t.toUpperCase()) return t;
  return t.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase());
}

/** "JAN 2027" -> "from January 2027"; "2027" -> "from 2027"; other text unchanged. */
export function whenText(s: string): string {
  const t = s.trim();
  const m = /^([A-Za-z]{3})[a-z]*\.?\s+(\d{4})$/.exec(t);
  if (m && MONTHS[m[1].toUpperCase()]) return `from ${MONTHS[m[1].toUpperCase()]} ${m[2]}`;
  if (/^\d{4}$/.test(t)) return `from ${t}`;
  return t;
}

/** Stops from the About headings (h2 "Place, years" only), in page order. */
export function stopsFromHeadings(headings: Heading[]): Stop[] {
  return candidates(headings, [], new Date()).filter((c) => c.show).map((c) => c.stop);
}

/**
 * The Next stop shown on the board at `now`, as a stop (undefined when none). Each layout has
 * its own tiles (tile templates step 1): the desktop board first, then the phone board.
 */
export function nextStop(tiles: Tile[], now: Date): Stop | undefined {
  const stops = tiles.filter((x) => x.type === "NextStop");
  // the first tile shown may be a "When it ends" block (a Duck): no stop then
  const t = LAYOUTS.map((w) => resolve(tilesOn(stops, w), now)[0]).find(Boolean);
  const s = t?.type === "NextStop" ? t.settings : undefined;
  const place = String(s?.place ?? "").trim();
  if (!s || !place) return undefined;
  const when = String(s.when ?? "").trim();
  return { place: placeCase(place), when: when ? whenText(when) : "next", next: true };
}

/** One possible stop: every h2 heading (shown by default when it is "Place, years"), then the Next stop. */
export interface Candidate { id: string; heading?: string; show: boolean; stop: Stop }

/**
 * Every h2 heading as a possible stop, then the Next stop. When a "Place, years" heading already
 * names the Next stop's place ("Trondheim, from 2027"), that heading stop takes the tile's date
 * and Next stop tag, so the place shows once and links to its section; with two such headings,
 * the last one. Other headings are hidden by default; shown, their label is the heading text.
 *
 * With the owner's settings (`config`): the NEXT_ID row's sup and sub become the merged stop's
 * date and sub label (the heading row still wins). The Next stop stays its own stop (NEXT_ID)
 * when the owner hides the heading that would take it, or hides the NEXT_ID row (then the
 * heading shows as a plain stop, and the hidden Next stop stays hidden).
 */
export function candidates(headings: Heading[], tiles: Tile[], now: Date, config?: unknown): Candidate[] {
  const out: Candidate[] = headings.filter((h) => h.depth === 2).map((h) => {
    const m = HEADING.exec(h.text);
    const stop: Stop = m
      ? { place: m[1].trim(), when: m[2].replace(/\s*[–-]\s*/, "–"), href: `#${h.id}` }
      : { place: h.text.trim(), when: "", href: `#${h.id}` };
    return { id: h.id, heading: h.text, show: !!m, stop };
  });
  const next = nextStop(tiles, now);
  if (!next) return out;
  const rows = timelineConfig(config);
  const nextRow = rows.find((r) => r.id === NEXT_ID);
  const hidden = new Set(rows.filter((r) => r.show === false).map((r) => r.id));
  const c = [...out].reverse().find((x) => x.show && x.stop.place.toLowerCase() === next.place.toLowerCase());
  if (c && !hidden.has(c.id) && !hidden.has(NEXT_ID)) {
    c.stop = { ...c.stop, when: txt(nextRow?.sup) || next.when, next: true };
    if (txt(nextRow?.sub)) c.stop.sub = txt(nextRow?.sub);
  } else out.push({ id: NEXT_ID, show: true, stop: next });
  return out;
}

/**
 * The id of the place now: the last "Place, years" heading that is not the Next stop, from the
 * automatic timeline (owner's settings do not move it: hiding a stop hides only its line).
 * Its section duck is the phone duck and the panel's first duck. "" when none.
 */
export function placeNowId(headings: Heading[], tiles: Tile[], now: Date): string {
  return candidates(headings, tiles, now).filter((c) => c.show && !c.stop.next && c.id !== NEXT_ID).at(-1)?.id ?? "";
}

const txt = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** `data.timeline` as rows (anything else in the field is skipped). */
export function timelineConfig(raw: unknown): TimelineRow[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((r) => r && typeof r === "object" && typeof r.id === "string" && r.id) as TimelineRow[];
}

/** A kit duck name the site carries (`duck` is the master). */
export const knownDuck = (v: string) => v === "duck" || KIT_DUCKS.has(v);

/** The configured section ducks: heading id → kit duck; "auto", empty and unknown names are left out. */
export function chosenDucks(raw: unknown): Map<string, string> {
  const out = new Map<string, string>();
  for (const r of timelineConfig(raw)) {
    const d = txt(r.duck);
    if (d && d !== "auto" && knownDuck(d) && r.id !== NEXT_ID) out.set(r.id, d);
  }
  return out;
}

/** Build warnings for the config: a duck that is not a kit duck (the section uses Automatic). */
export function timelineWarnings(raw: unknown, page = "/about/"): string[] {
  return timelineConfig(raw)
    .filter((r) => { const d = txt(r.duck); return d && d !== "auto" && !knownDuck(d); })
    .map((r) => `page ${page}: timeline duck “${txt(r.duck)}” of “${r.id}” is not a kit duck; using Automatic`);
}

/** The stops of candidate `c` with config row `r` over it, or null when hidden. */
function applyRow(c: Candidate, r: TimelineRow | undefined): Stop | null {
  if (!(typeof r?.show === "boolean" ? r.show : c.show)) return null;
  const s = { ...c.stop };
  if (txt(r?.sup)) s.when = txt(r?.sup);
  if (txt(r?.label)) s.place = txt(r?.label);
  if (txt(r?.sub)) s.sub = txt(r?.sub);
  return s;
}

/**
 * The timeline: the candidates in page order, with the owner's settings (`data.timeline`) over
 * them. No settings: the "Place, years" heading stops, then the Next stop.
 */
export function timeline(headings: Heading[], tiles: Tile[], now: Date, config?: unknown): Stop[] {
  const rows = new Map(timelineConfig(config).map((r) => [r.id, r]));
  return candidates(headings, tiles, now, config).map((c) => applyRow(c, rows.get(c.id))).filter((s): s is Stop => !!s);
}

/** One row of the admin settings table: the candidate, its saved row, or a saved row whose heading is gone. */
export interface TableRow { id: string; candidate?: Candidate; row?: TimelineRow }

/** Table rows: one per candidate in page order, then saved rows whose heading no longer exists. */
export function timelineTable(cands: Candidate[], config: unknown): TableRow[] {
  const rows = timelineConfig(config);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const ids = new Set(cands.map((c) => c.id));
  return [
    ...cands.map((c) => ({ id: c.id, candidate: c, row: byId.get(c.id) })),
    ...rows.filter((r) => !ids.has(r.id)).map((r) => ({ id: r.id, row: r })),
  ];
}

/**
 * The config with row `id` changed by `patch`. A row that says nothing new (show as the
 * automatic value, empty texts, duck "auto") is dropped, so the config stays empty until the
 * owner changes something. `autoShow`: the candidate's automatic show value.
 */
export function patchTimeline(config: unknown, id: string, patch: Partial<TimelineRow>, autoShow: boolean): TimelineRow[] {
  const rows = timelineConfig(config);
  const old = rows.find((r) => r.id === id) ?? { id };
  const r: TimelineRow = { ...old, ...patch, id };
  const clean: TimelineRow = { id };
  if (typeof r.show === "boolean" && r.show !== autoShow) clean.show = r.show;
  for (const k of ["sup", "label", "sub"] as const) if (txt(r[k])) clean[k] = txt(r[k]);
  if (txt(r.duck) && txt(r.duck) !== "auto") clean.duck = txt(r.duck);
  const keep = Object.keys(clean).length > 1;
  const i = rows.findIndex((x) => x.id === id);
  if (i < 0) return keep ? [...rows, clean] : rows;
  return keep ? rows.map((x, j) => (j === i ? clean : x)) : rows.filter((_, j) => j !== i);
}

/**
 * The config with the settings of row `from` moved to heading `to` (a renamed heading: its id
 * changed). A row that `to` already has is replaced.
 */
export function moveTimelineRow(config: unknown, from: string, to: string): TimelineRow[] {
  const rows = timelineConfig(config).filter((r) => r.id !== to);
  return rows.map((r) => (r.id === from ? { ...r, id: to } : r));
}

/** The config without row `id` (the Remove button of a missing heading). */
export function removeTimelineRow(config: unknown, id: string): TimelineRow[] {
  return timelineConfig(config).filter((r) => r.id !== id);
}
