/**
 * Tiles A (plan docs/plans/done/2026-12-05-tiles-a.md): Aurora verdict (Aurora), Blood donations (Blood),
 * Next h (NextH), Watch of the day (Watch), Dagens ord (Ord), Three places (Places) and the Quack
 * button (Quack). Day N is a Countdown option (lib/tile-options.ts countdownModel).
 *
 * Pure module, as lib/hugo-tiles.ts: a model function per tile (the numbers and words) and an HTML
 * function per tile (the markup, every outside text escaped). The .astro components and the admin
 * board look-alike (TileView.tsx) both call the HTML functions, so the board draws what the build
 * draws. The CSS lives in components/tiles/inline/<Type>.css (on a page only where the tile is drawn).
 * Texts that a browser script changes go out in data attributes, in the page's language, so the
 * scripts hold no English.
 */
import { t, type LangRef } from "../i18n/catalog";
import { esc, shortDate } from "./hugo-tiles";
import { basedIn, dayIn, placesOf, storedBasedIn } from "./based-in";
import { candidates } from "./about";
import type { Heading } from "./markdown-core";
import type { Tile, TilePick } from "./pb";
import ducksUsed from "./ducks-used.json";
import { MONTHS_SHORT } from "./dates";
import { daysUntil } from "./tile-options";

const num = (n: number) => n.toLocaleString("en-US");
const DAY_MS = 86_400_000;
const MONTHS = MONTHS_SHORT;
/** The label line: a whole-tile link when `href` is set, else plain (hugo-tiles labelHtml). */
function labelHtml(label: string, href = "", sr = ""): string {
  const inner = `${esc(label)}${sr ? `<span class="sr-only">${esc(sr)}</span>` : ""}`;
  return href ? `<a class="stretch k" href="${esc(href)}">${inner}</a>` : `<span class="k">${inner}</span>`;
}
/** Whole UTC days from 1970-01-01 to the UTC date of `d` (the day number the pick scripts use). */
export const utcDayNumber = (d: Date) => Math.floor(d.getTime() / DAY_MS);
/** Whole days from the UTC date of `now` to the date `ymd` (lib/tile-options.ts daysUntil = tiles-runtime.js daysTo). */
export const daysTo: (ymd: string, now: Date) => number = daysUntil;
const isYmd = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));

// ------------------------------------------------------------------ Aurora verdict (D2)

/** Zones where the aurora can be seen (the Name duck aurora rule, lib/name-rules.ts). */
export const NORWAY_ZONES = ["Europe/Oslo", "Arctic/Longyearbyen"];
/** Rough latitude of a base zone's usual city, for the deadpan "Latitude 13°." */
const LATITUDE: Record<string, number> = {
  "Asia/Bangkok": 13.8, "Asia/Yangon": 16.8, "Asia/Singapore": 1.3, "Asia/Tokyo": 35.7, "Asia/Seoul": 37.6,
  "Europe/London": 51.5, "Europe/Copenhagen": 55.7, "Europe/Stockholm": 59.3, "Europe/Helsinki": 60.2,
};
export const AURORA_FRESH_MS = 36e5; // tiles-runtime.js auroraOn: under 1 hour old

export type AuroraSection = { ok?: boolean; fetched_at?: string | null; data?: { likely?: boolean; kp?: number | null; dark?: boolean; cloud?: number } | null } | null | undefined;
export interface AuroraModel {
  word: string;
  line: string;
  yes: boolean;
  /** data-au: the Oslo date from which the browser redoes the verdict ("" = never; 1970-01-01 = already) */
  au: string;
  /** data-au-t: the texts the browser uses, "~" separated: yes, no, unknown, the line, daylight, no data */
  texts: string;
  /** data-au-f: when the built verdict's data was fetched ("" = none) */
  fetched: string;
}

// kp may be null (2026-12-11: a solar wind storm can give likely with no recent Kp): "–", as aurora.js
const kpText = (kp: unknown) => (kp == null || !Number.isFinite(Number(kp)) ? "–" : String(Math.round(Number(kp) * 10) / 10));

/** The verdict at `now` from now.json's aurora section and where the owner is based (settings.data). */
export function auroraModel(sec: AuroraSection, settings: Record<string, any> | null | undefined, now: Date, lang: LangRef = "en"): AuroraModel {
  const zone = basedIn(settings, now).zone;
  const texts = [t(lang, "ar.yes"), t(lang, "ar.no"), t(lang, "ar.unknown"), t(lang, "ar.line"), t(lang, "ar.daylight"), t(lang, "ar.none")];
  const inNorway = NORWAY_ZONES.includes(zone);
  const later = inNorway ? undefined : placesOf(storedBasedIn(settings)).find((p) => p.from && p.from > dayIn(now, zone) && NORWAY_ZONES.includes(p.zone));
  const au = inNorway ? "1970-01-01" : later?.from ?? "";
  const fetched = String(sec?.fetched_at ?? "");
  if (!inNorway) {
    const lat = LATITUDE[zone];
    return { word: texts[1], line: lat === undefined ? t(lang, "ar.wrong_lat") : t(lang, "ar.lat", { n: Math.floor(Math.abs(lat)) }), yes: false, au, texts: texts.join("~"), fetched };
  }
  const d = sec?.data;
  const fresh = !!(sec?.ok && d && sec.fetched_at && Math.abs(now.getTime() - Date.parse(sec.fetched_at)) < AURORA_FRESH_MS);
  if (!fresh || !d) return { word: texts[2], line: texts[5], yes: false, au, texts: texts.join("~"), fetched };
  const yes = !!d.likely;
  const line = texts[3].replace("{k}", kpText(d.kp)).replace("{c}", String(Math.round(Number(d.cloud) || 0))) + (d.dark ? "" : texts[4]);
  return { word: yes ? texts[0] : texts[1], line, yes, au, texts: texts.join("~"), fetched };
}

export function auroraHtml(m: AuroraModel, o: { label: string }): string {
  const attrs = m.au ? ` data-au="${m.au}" data-au-f="${esc(m.fetched)}" data-au-t="${esc(m.texts)}"` : "";
  return `${labelHtml(o.label)}<p class="ar${m.yes ? " yes" : ""}"${attrs}><b>${esc(m.word)}</b><small class="status">${esc(m.line)}</small></p>`;
}

// ------------------------------------------------------------------ Blood donations (D3, D4)

export interface Donations { count: number | null; last: string; gap: number }
export const BLOOD_GAP_DAYS = 90;

/** data.blood.donations of the English /blood/ record (the only record that holds them). */
export function donationsOf(pages: { url?: string; data?: Record<string, any> }[] | null | undefined): Donations {
  const d = (pages ?? []).find((p) => p?.url === "/blood/")?.data?.blood?.donations ?? {};
  const n = Number(d.count);
  const gap = Number(d.gap_days);
  return {
    count: d.count !== undefined && d.count !== null && d.count !== "" && Number.isFinite(n) && n >= 0 ? Math.floor(n) : null,
    last: isYmd(d.last) ? d.last : "",
    gap: Number.isFinite(gap) && gap > 0 ? Math.floor(gap) : BLOOD_GAP_DAYS,
  };
}

/** The date eligibility returns ("" without a last donation). */
export function eligibleOn(d: Donations): string {
  return d.last ? new Date(Date.parse(`${d.last}T00:00:00Z`) + d.gap * DAY_MS).toISOString().slice(0, 10) : "";
}

/** "Eligible again in 23 days" / "… in 1 day" / "Eligible today." (day-tiles.js uses the same templates) */
export function eligibleText(days: number, lang: LangRef = "en"): string {
  return days > 0 ? t(lang, days === 1 ? "bd.in_one" : "bd.in_other", { n: days }) : t(lang, "bd.today");
}

export function bloodHtml(d: Donations, now: Date, o: { label: string; href: string; lang?: LangRef }): string {
  const lang = o.lang ?? "en";
  if (d.count === null) return `${labelHtml(o.label, o.href)}<span class="bd-none">${esc(t(lang, "bd.none"))}</span>`;
  const word = t(lang, d.count === 1 ? "bd.donation_one" : "bd.donation_other");
  const lastMonth = d.last ? `${MONTHS[Number(d.last.slice(5, 7)) - 1]} ${d.last.slice(0, 4)}` : "";
  const on = eligibleOn(d);
  const elig = on ? eligibleText(daysTo(on, now), lang) : "";
  // the eligibility line is read as it is (the browser changes it), so it is not in the hidden sentence
  const sr = [`${d.count} ${word}`, lastMonth ? t(lang, "bd.last", { month: lastMonth }) : ""].filter(Boolean).join(". ");
  const tpl = on ? ` data-elig="${on}" data-elig-t="${esc([t(lang, "bd.in_one"), t(lang, "bd.in_other"), t(lang, "bd.today")].join("~"))}"` : "";
  return `${labelHtml(o.label, o.href, `. ${sr}.`)}<span class="bd" aria-hidden="true"><span class="bd-n">${num(d.count)}</span><span class="bd-w">${esc(word)}</span></span>` +
    `<span class="bd-rule" aria-hidden="true"></span>` +
    (lastMonth ? `<span class="status bd-last" aria-hidden="true">${esc(t(lang, "bd.last", { month: lastMonth }))}</span>` : "") +
    (elig ? `<span class="status bd-elig"${tpl}>${esc(elig)}</span>` : "");
}

// ------------------------------------------------------------------ Next h (D5)

export interface NextHModel {
  known: boolean;
  h: number;
  /** citations still needed for h+1 (0 when no paper h+1 exists) */
  need: number;
  /** papers among the top h+1 that are short */
  short: number;
  /** a paper h+1 exists */
  exists: boolean;
  /** count of paper h+1 (the bar), and the target h+1 */
  next: number;
}

/** The h-index of `counts` and what h+1 needs: the top h+1 papers each at h+1 or more. */
export function nextHModel(counts: number[] | null | undefined): NextHModel {
  if (!counts || !counts.length) return { known: false, h: 0, need: 0, short: 0, exists: false, next: 0 };
  const c = counts.map((n) => Math.max(0, Math.floor(Number(n) || 0))).sort((a, b) => b - a);
  let h = 0;
  while (h < c.length && c[h] >= h + 1) h += 1;
  const target = h + 1;
  const exists = c.length >= target;
  const top = c.slice(0, target);
  const need = exists ? top.reduce((s, n) => s + Math.max(0, target - n), 0) : 0;
  const short = exists ? top.filter((n) => n < target).length : 0;
  return { known: true, h, need, short, exists, next: exists ? c[h] : 0 };
}

/** The per-work cited counts of openalex.json, one per DOI (the larger count wins), as Cited by and the
 *  admin board (/api/citations) read them; a work without a DOI does not count. */
export function workCounts(feed: { per_work?: Record<string, { doi?: string; cited_by_count?: number }> } | null | undefined): number[] | null {
  const pw = feed?.per_work;
  if (!pw || typeof pw !== "object") return null;
  const by = new Map<string, number>();
  for (const w of Object.values(pw)) {
    const d = String(w?.doi ?? "").toLowerCase();
    if (d) by.set(d, Math.max(by.get(d) ?? 0, Number(w?.cited_by_count) || 0));
  }
  return [...by.values()];
}

export function nextHLine(m: NextHModel, lang: LangRef = "en"): string {
  const p = m.h + 1;
  if (!m.exists) return t(lang, "nh.no_paper", { p });
  if (m.short <= 1) return t(lang, m.need === 1 ? "nh.need_one" : "nh.need_other", { p, n: m.need });
  return t(lang, "nh.need_many", { n: m.need, k: m.short });
}

export function nextHHtml(m: NextHModel, o: { label: string; size: string; lang?: LangRef }): string {
  const lang = o.lang ?? "en";
  if (!m.known) return `${labelHtml(o.label)}<span class="nh-none">${esc(t(lang, "cited.none"))}</span>`;
  const line = nextHLine(m, lang);
  const wide = o.size !== "small";
  const sr = `${t(lang, "nh.sr", { h: m.h })} ${line}`;
  const pct = m.exists ? Math.round((100 * Math.min(m.next, m.h + 1)) / (m.h + 1)) : 0;
  const bar = wide && m.exists
    ? `<span class="nh-bar"><i style="width:${pct}%"></i></span><span class="nh-of">${esc(t(lang, "nh.of", { p: m.h + 1, n: m.next }))}</span>`
    : "";
  return `${labelHtml(o.label, "", `. ${sr}`)}<span class="nh" aria-hidden="true"><span class="nh-h">${m.h}</span>` +
    (wide ? `<span class="nh-to">→ ${m.h + 1}</span>${bar}` : "") + `</span>` +
    `<span class="status nh-line" aria-hidden="true">${esc(line)}${wide ? ` ${esc(t(lang, "nh.calm"))}` : ""}</span>`;
}

// ------------------------------------------------------------------ Day lists: Watch (D6-D8), Dagens ord (D9)

export interface WatchEntry { name: string; movement: string; photo: string }
export interface WordEntry { word: string; ipa: string; gloss: string }
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const sitePath = (v: unknown) => { const s = str(v); return /^\/[^/\s][^\s]*$/.test(s) || /^https:\/\/\S+$/.test(s) ? s : ""; };

/** settings.data.watches: the active watches with a name, in list order. */
export function watchesOf(data: Record<string, any> | null | undefined): WatchEntry[] {
  const list = Array.isArray(data?.watches) ? data!.watches : [];
  return list.filter((w: any) => w && typeof w === "object" && w.active !== false && str(w.name))
    .map((w: any) => ({ name: str(w.name), movement: str(w.movement), photo: sitePath(w.photo) }));
}

/** settings.data.words: the entries with a word, in list order. */
export function wordsOf(data: Record<string, any> | null | undefined): WordEntry[] {
  const list = Array.isArray(data?.words) ? data!.words : [];
  return list.filter((w: any) => w && typeof w === "object" && str(w.word)).map((w: any) => ({ word: str(w.word), ipa: str(w.ipa), gloss: str(w.gloss) }));
}

/** The entry of the day: whole UTC days since 1970 modulo the list length (day-tiles.js, the same rule). */
export function pickOfDay<T>(list: T[], now: Date): { item: T; index: number } | null {
  if (!list.length) return null;
  const index = ((utcDayNumber(now) % list.length) + list.length) % list.length;
  return { item: list[index], index };
}

/** A Watch or Dagens ord tile with nothing to show: the board leaves it out (tiles.dropMissingPapers). */
export function emptyListTile(tile: TilePick<"type">, data: Record<string, any> | null | undefined): boolean {
  if (tile.type === "Watch") return watchesOf(data).length === 0;
  if (tile.type === "Ord") return wordsOf(data).length === 0;
  return false;
}

/** The list as JSON for data-day-list: arrays of the shown fields, so the attribute stays small. */
const listAttr = (rows: string[][]) => esc(JSON.stringify(rows));

export function watchHtml(list: WatchEntry[], now: Date, o: { label: string; size: string; lang?: LangRef }): string {
  const lang = o.lang ?? "en";
  const p = pickOfDay(list, now);
  if (!p) return `${labelHtml(o.label)}<span class="wa-none">${esc(t(lang, "wa.none"))}</span>`;
  const wide = o.size !== "small";
  const w = p.item;
  const img = wide ? `<img class="wa-ph" src="${esc(w.photo)}" alt=""${w.photo ? "" : " hidden"} loading="lazy" decoding="async">` : "";
  const rows = list.map((x) => (wide ? [x.name, x.movement, x.photo] : [x.name, x.movement]));
  return `${labelHtml(o.label)}<p class="wa" data-day-list="${listAttr(rows)}">${img}<b>${esc(w.name)}</b><small class="status">${esc(w.movement)}</small></p>`;
}

export function ordHtml(list: WordEntry[], now: Date, o: { label: string; size: string; lang?: LangRef }): string {
  const lang = o.lang ?? "en";
  const p = pickOfDay(list, now);
  if (!p) return `${labelHtml(o.label)}<span class="od-none">${esc(t(lang, "ord.none"))}</span>`;
  const w = p.item;
  const rows = list.map((x) => [x.word, x.ipa, x.gloss]);
  return `${labelHtml(o.label)}<p class="od" data-day-list="${listAttr(rows)}"><b lang="nb">${esc(w.word)}</b><span class="od-ipa">${esc(w.ipa)}</span><small class="status">${esc(w.gloss)}</small></p>`;
}

// ------------------------------------------------------------------ Three places (D12)

const MM_DIGITS = "၀၁၂၃၄၅၆၇၈၉";
const latinDigits = (s: string) => s.replace(/[၀-၉]/g, (d) => String(MM_DIGITS.indexOf(d)));
export interface PlaceSpan { place: string; from: number; to: number | null; years: number; next: boolean }
export interface PlacesModel { places: PlaceSpan[]; since: number | null; total: number }

/** Years per place from the About stops ("Yangon, 2012–2019", "Trondheim, from 2027"), at `now`. */
export function placesModel(headings: Heading[], timeline: unknown, now: Date): PlacesModel {
  const stops = candidates(headings, [], now, timeline).filter((c) => c.show && c.id !== "@next").map((c) => {
    const rows = Array.isArray(timeline) ? timeline : [];
    const row = rows.find((r: any) => r && r.id === c.id) as any;
    if (row && row.show === false) return null;
    const when = latinDigits(c.stop.when);
    const m = /^(\d{4})\s*[–-]\s*(\d{4})$/.exec(when) ?? /^(?:since|from)\s+(\d{4})$/i.exec(when);
    if (!m) return null;
    return { place: str(row?.label) || c.stop.place, from: Number(m[1]), to: m[2] ? Number(m[2]) : null };
  }).filter((x): x is { place: string; from: number; to: number | null } => !!x);
  stops.sort((a, b) => a.from - b.from);
  const nowY = now.getUTCFullYear() + (now.getTime() - Date.UTC(now.getUTCFullYear(), 0, 1)) / (365.2425 * DAY_MS);
  const places: PlaceSpan[] = stops.map((s, i) => {
    const nextFrom = stops[i + 1]?.from ?? Infinity;
    const end = Math.min(s.to ?? Infinity, nextFrom, nowY);
    const next = s.from > nowY;
    return { ...s, years: next ? 0 : Math.max(0, end - s.from), next };
  });
  const total = places.reduce((n, p) => n + p.years, 0);
  return { places, since: places.find((p) => !p.next)?.from ?? null, total };
}

const yearsText = (y: number) => (y >= 10 ? String(Math.round(y)) : String(Math.round(y * 10) / 10));

export function placesHtml(m: PlacesModel, o: { label: string; lang?: LangRef }): string {
  const lang = o.lang ?? "en";
  const shown = m.places.filter((p) => p.years > 0);
  if (!shown.length) return `${labelHtml(o.label)}<span class="pl-none">${esc(t(lang, "pl.none"))}</span>`;
  const next = m.places.filter((p) => p.next);
  const item = (p: PlaceSpan) => t(lang, "pl.years", { place: p.place, n: yearsText(p.years) });
  const sr = [...shown.map(item), ...next.map((p) => t(lang, "pl.next", { place: p.place, year: p.from }))].join(", ");
  const segs = shown.map((p, i) => `<i class="pl-${i % 3}" style="flex-grow:${Math.round(p.years * 100)}"></i>`).join("") +
    (next.length ? `<i class="pl-x"></i>` : "");
  const names = shown.map((p, i) => `<li><b>${esc(p.place)}</b> ${esc(yearsText(p.years))}</li>`).join("") +
    next.map((p) => `<li class="pl-x"><b>${esc(p.place)}</b> ${esc(t(lang, "pl.next_short"))}</li>`).join("");
  return `${labelHtml(o.label, "", `. ${sr}.`)}<span class="pl-bar" aria-hidden="true">${segs}</span><ul class="pl" aria-hidden="true">${names}</ul>` +
    (m.since ? `<span class="status pl-since" aria-hidden="true">${esc(t(lang, "pl.since", { year: m.since }))}</span>` : "");
}

// ------------------------------------------------------------------ Quack button (D13, D14)

/** The kit renders the Quack tile uses (lib/ducks-used.json `quack`, which ops/sync_ducks.py copies; pages/ducks/quack-tile/[variant].svg.ts). */
export const QUACK_VARIANTS = ducksUsed.quack as readonly ("quack" | "quack-blueprint" | "quack-blueprint-white")[];

/** The kit variant for a tile colour: navy lines on yellow, white lines on navy, the yellow duck elsewhere. */
export function quackVariant(colour: string): "quack-blueprint" | "quack-blueprint-white" | "quack" {
  return colour === "yellow" ? "quack-blueprint" : colour === "navy" || colour === "photo" ? "quack-blueprint-white" : "quack";
}

/**
 * A kit quack SVG as a <symbol id="qk-<variant>">: the comment and the kit ids go; the moving groups
 * read inherited custom properties in inline styles (page CSS does not reach into a <use> tree):
 * --qk-r (the lower beak's turn, degrees) and --qk-o (the mouth and the sound lines). The kit's
 * transform-origin attribute on the lower beak stays. `ms`: the kit's open time (timing.openMs).
 */
export function quackSymbol(svg: string, variant: string, ms = 80): string {
  const vb = /viewBox="([^"]+)"/.exec(svg)?.[1] ?? "0 0 100 100";
  // the root's paint attributes (fill, stroke, widths, joins) move to the symbol, which its children inherit
  const root = /<svg([^>]*)>/.exec(svg)?.[1] ?? "";
  const paint = [...root.matchAll(/\s((?:fill|stroke)[\w-]*)="([^"]*)"/g)].map((m) => ` ${m[1]}="${m[2]}"`).join("");
  const tr = `${ms / 1000}s linear`; // kit timing.openMs (quack.json)
  const inner = svg.replace(/^[\s\S]*?<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "").replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<g id="beak-lower"/, `<g style="transform:rotate(calc(var(--qk-r,0)*1deg));transition:transform ${tr}"`)
    .replace(/<g id="(beak-mouth|sound)" opacity="0"/g, `<g style="opacity:var(--qk-o,0);transition:opacity ${tr}"`)
    .replace(/\sid="[^"]*"/g, "");
  return `<symbol id="qk-${variant}" viewBox="${vb}"${paint}>${inner}</symbol>`;
}

/**
 * The tile: `href` is where the duck symbol is (the site: /ducks/quack-tile/<variant>.svg#qk; the admin
 * board: "#qk-<variant>" with `symbol` inline, because its iframe has another base).
 */
/** `valign` (tile option, 2026-12-08): "bottom" (default, no class), "top" or "centre" for the duck and button. */
export function quackHtml(o: { label: string; href: string; symbol?: string; url: string; lang?: LangRef; valign?: string }): string {
  const lang = o.lang ?? "en";
  const many = t(lang, "qk.count", { n: t(lang, "qk.many") });
  const svg = `<svg class="qk-d" aria-hidden="true" focusable="false">${o.symbol ? `<defs>${o.symbol}</defs>` : ""}<use href="${esc(o.href)}"/></svg>`;
  return `${labelHtml(o.label)}<div class="qk${o.valign === "top" || o.valign === "centre" ? ` qk-v-${o.valign}` : ""}" data-qk="${esc(o.url)}" data-qk-t="${esc(t(lang, "qk.count", { n: "{n}" }))}">` +
    `<button type="button" class="qk-b" data-quack>${svg}<span>${esc(t(lang, "qk.button"))}</span></button>` +
    `<span class="status qk-n">${esc(many)}</span></div>`;
}
