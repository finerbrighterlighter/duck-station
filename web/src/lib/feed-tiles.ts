/**
 * Tiles B (plan docs/plans/done/2026-12-05-tiles-b.md): eight live tiles from now.json sections that
 * py/htb/now.py builds on oslo from the feeds files: Two climates (Climates), Lights out
 * (LightsOut), MLB team (MlbTeam), Kroner and baht (Kroner), Air today (AirToday), Photo reach
 * (PhotoReach), New in my field (NewPaper), Bots turned away (Bots).
 *
 * Pure module: one HTML function per tile (escaped strings), used by the .astro components (the
 * no-script first value, from the mirrored var/now.json) and by the admin board look-alike
 * (TileView.tsx, from /api/now). The browser keeps the values current with public/js/tiles-feeds.js,
 * loaded only on a page that draws one of these tiles.
 *
 * Binding (the browser rules: fill and fresh live once, in public/js/tiles-feeds.js; f1Next and
 * f1In in public/js/tiles-f1.js; this file adds their types and the HTML):
 *   root   [data-fb=<hours>]   the section limit: a section counts only while ok and fetched_at is
 *                              younger than this (MAX_H); data-tz, data-moves, data-city: Based in
 *   value  data-b="<section>" or "<section>:<path>"   ({z} in the path: the Based in zone now)
 *          data-f   template: {key} a value (numbers as en-US); "many|one" picks "one" when the
 *                   first value is the number 1; a missing value makes the whole text empty. Day
 *                   counts and compact numbers come from now.py (spring_days, views_s).
 *          data-k + data-m   the value of key k picks the template from the JSON map m ("*": any other)
 *          data-a   key of a URL that becomes the element's href
 *   An empty text hides the element; so does a section that is missing, not ok or stale (the
 *   browser hides the old value). A file that did not load changes nothing. A tile with any value
 *   hides its [data-none] line and shows its [data-some] parts; a tile with none, the reverse.
 * Lights out has its own module (public/js/tiles-f1.js; f1Next, f1In here): the first session after
 * now, in the visitor's zone or the Based in zone.
 */
import { t, type Key, type LangRef } from "../i18n/catalog";
import { CONDS } from "./name-rules";
import OWNER from "./owner.json";
// @ts-ignore -- plain browser modules without their own types; the declarations below describe them
import * as fb from "../../public/js/tiles-feeds.js";
// @ts-ignore
import * as f1js from "../../public/js/tiles-f1.js";

export type NowDoc = Record<string, any> | null | undefined;
type Data = Record<string, any>;

/** Hours a section stays good after its fetched_at (py/htb/now.py FEEDS_MAX_H, photo_reach 3 days). */
export const MAX_H: Record<string, number> = { climate: 3, air: 3, fx: 48, f1: 48, mlb: 24, research: 48, bots: 48, photo_reach: 72 };

export const esc = (s: unknown) =>
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** A JSON value for a single-quoted attribute (no &quot; for each quote: fewer bytes). */
const jsonAttr = (v: unknown) => `'${JSON.stringify(v).replace(/&/g, "&amp;").replace(/'/g, "&#39;").replace(/</g, "&lt;")}'`;

/** The data of `name` while it is ok and fresh at `at`, else null. */
export function section(now: NowDoc, name: string, at: Date): Data | null {
  const d = fb.fresh(now?.[name], MAX_H[name], at.getTime()); // ok, and fetched at most MAX_H hours ago
  return d && typeof d === "object" ? d : null;
}

export const get = (o: any, p: string): any => p.split(".").reduce((a, k) => a?.[k], o);

/** A template with values from `d` (rules above); "" when a value is missing. */
export const fill: (f: string, d: Data) => string = fb.fill;

/** The template an element uses: its map entry for the value of `k`, else `f`. */
export function pick(b: { f?: string; k?: string; m?: Record<string, string> }, d: Data): string {
  if (!b.k) return b.f ?? "";
  const v = String(get(d, b.k));
  return b.m?.[v] ?? b.m?.["*"] ?? "";
}

type Bind = { b: string; f?: string; k?: string; m?: Record<string, string>; a?: string };

/** A bound element: the text now (from `d`, null: `empty`) and the attributes for tiles-feeds.js. */
function bound(tag: string, cls: string, bind: Bind, d: Data | null, at: Date, extra = "", empty = ""): string {
  const text = d ? fill(pick(bind, d), d) : empty;
  const href = bind.a && d ? String(get(d, bind.a) ?? "") : "";
  const attrs = [`class="${cls}"`, `data-b="${esc(bind.b)}"`,
    bind.f !== undefined ? `data-f="${esc(bind.f)}"` : "",
    bind.k ? `data-k="${esc(bind.k)}" data-m=${jsonAttr(bind.m ?? {})}` : "",
    bind.a ? `data-a="${esc(bind.a)}"` : "", tag === "a" ? `href="${esc(/^https:\/\//.test(href) ? href : "#")}" rel="noopener"` : "",
    text ? "" : "hidden", extra].filter(Boolean).join(" ");
  return `<${tag} ${attrs}>${esc(text)}</${tag}>`;
}

const k = (lang: LangRef, key: string, vars?: Record<string, string | number>) => t(lang, key as Key, vars);
const label = (s: string) => `<span class="k">${esc(s)}</span>`;
const none = (text: string, shown: boolean) => `<span class="status fb-none" data-none${shown ? "" : " hidden"}>${esc(text)}</span>`;
const root = (cls: string, name: string, attrs: string, body: string) =>
  `<div class="fb ${cls}" data-fb="${MAX_H[name]}"${attrs ? ` ${attrs}` : ""}>${body}</div>`;

export type Opts = { label: string; lang?: LangRef; at: Date; size?: string };
/** Based in at build time (lib/based-in.ts basedIn, packMoves): zone, city, the moves still to come. */
export type Base = { zone: string; city: string; moves?: string };
const baseAttrs = (b: Base) => `data-tz="${esc(b.zone)}" data-city="${esc(b.city)}"${b.moves ? ` data-moves="${esc(b.moves)}"` : ""}`;

// ------------------------------------------------------------------ Two climates

/** The now.json weather words (lib/name-rules.ts CONDS). */
const WORDS = CONDS;
const words = (lang: LangRef) => Object.fromEntries(WORDS.map((w) => [w, k(lang, `wx.${w}`)]));

export function climatesHtml(now: NowDoc, o: Opts): string {
  const lang = o.lang ?? "en";
  const d = section(now, "climate", o.at);
  const city = (key: "bangkok" | "trondheim") =>
    `<li class="cl-c"><span class="status cl-n">${esc(k(lang, `cl.${key}`))}</span>` +
    bound("span", "v cl-t", { b: `climate:${key}`, f: k(lang, "cl.temp") }, d?.[key] ?? null, o.at) +
    bound("span", "status cl-w", { b: `climate:${key}`, k: "cond", m: words(lang) }, d?.[key] ?? null, o.at) + "</li>";
  return root("cl", "climate", "", label(o.label) + `<ul class="cl-row">${city("bangkok")}${city("trondheim")}</ul>` +
    bound("span", "status cl-gap", { b: "climate", f: k(lang, "cl.gap") }, d, o.at) + none(k(lang, "cl.none"), !d));
}

// ------------------------------------------------------------------ Lights out

export const F1_KEYS = ["fp1", "fp2", "fp3", "sq", "sprint", "quali", "race"];
export const OFF_DAYS = 14;

/** The first session after `at` (now.py sorts them): {k, t, ms}, or undefined. */
export function f1Next(sessions: { k: string; t: string }[] | undefined, at: Date): { k: string; t: string; ms: number } | undefined {
  return f1js.f1Next(sessions, at.getTime());
}

/** The texts of Lights out, for the build and for the tile's data-tx (tiles-feeds.js). */
export function f1Texts(lang: LangRef): Record<string, string> {
  const out: Record<string, string> = {};
  for (const s of F1_KEYS) out[s] = k(lang, `f1.${s}`);
  for (const s of ["in_d", "in_h", "in_m", "now", "off", "none", "your_time"]) out[s] = k(lang, `f1.${s}`);
  out.base_time = k(lang, "f1.base_time");
  return out;
}

/** "in 2 days", "in 5 h", "in 40 min" (instants, not calendar days). */
export const f1In: (ms: number, tx: Record<string, string>) => string = f1js.f1In;

/** "Sun 17:00" in `tz` (undefined: the visitor's own zone). */
export function f1When(iso: string, tz: string | undefined, locale = "en-GB"): string {
  try {
    return new Intl.DateTimeFormat(locale, { weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: tz }).format(new Date(iso));
  } catch {
    return new Intl.DateTimeFormat(locale, { weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC" }).format(new Date(iso));
  }
}

/**
 * Lights out. Base time (option time "base"): the next session as now.py worked it out at its last
 * run (f1.state, next.at[<zone>].w, next.in_n and in_u; at most 10 minutes old), drawn by the
 * generic binding: no script of its own. Visitor time (the default): /js/tiles-f1.js (data-f1)
 * picks the session again each minute and writes the day and time in the visitor's own zone.
 */
export function lightsOutHtml(now: NowDoc, o: Opts & { base: Base; local: boolean }): string {
  const lang = o.lang ?? "en";
  const d = section(now, "f1", o.at);
  const tx = f1Texts(lang);
  const next = d?.next ?? null;
  const n = (f: string) => f.replace(/\{n\}/g, "{in_n}");
  const live = o.local ? ` data-f1 data-local="1" data-tx=${jsonAttr(Object.fromEntries([...F1_KEYS, "in_d", "in_h", "in_m", "now", "your_time"].map((x) => [x, tx[x]])))}` : "";
  return root("f1", "f1", baseAttrs(o.base) + live, label(o.label) +
    bound("span", "status f1-r", { b: "f1", f: "{race}" }, d, o.at) +
    bound("span", "f1-n", { b: "f1:next", k: "k", m: Object.fromEntries(F1_KEYS.map((x) => [x, tx[x]])) }, next, o.at, "data-f1-n") +
    bound("span", "f1-n f1-o", { b: "f1", k: "state", m: { off: tx.off.replace(/\{n\}/g, "{gap_days}"), none: tx.none } }, d, o.at) +
    bound("span", "v f1-w", { b: "f1:next.at.{z}", f: "{w}" }, next?.at?.[o.base.zone] ?? null, o.at, "data-f1-w") +
    bound("span", "status f1-in", { b: "f1:next", k: "in_u", m: { now: tx.now, m: n(tx.in_m), h: n(tx.in_h), d: n(tx.in_d) } }, next, o.at, "data-f1-in") +
    bound("span", "status f1-z", { b: "f1:next", k: "k", m: { "*": k(lang, "f1.base_time", { city: o.base.city }) } }, next, o.at, "data-f1-z") +
    none(tx.none, !d));
}

// ------------------------------------------------------------------ MLB team

/** statsapi abbreviations (GET /api/v1/teams?sportId=1) and team names; registry.json `team` options. */
export const MLB_TEAMS: Record<string, string> = {
  ATH: "Athletics", ATL: "Braves", AZ: "D-backs", BAL: "Orioles", BOS: "Red Sox", CHC: "Cubs", CIN: "Reds", CLE: "Guardians",
  COL: "Rockies", CWS: "White Sox", DET: "Tigers", HOU: "Astros", KC: "Royals", LAA: "Angels", LAD: "Dodgers", MIA: "Marlins",
  MIL: "Brewers", MIN: "Twins", NYM: "Mets", NYY: "Yankees", PHI: "Phillies", PIT: "Pirates", SD: "Padres", SEA: "Mariners",
  SF: "Giants", STL: "Cardinals", TB: "Rays", TEX: "Rangers", TOR: "Blue Jays", WSH: "Nationals",
};

export function mlbHtml(now: NowDoc, o: Opts & { team: string }): string {
  const lang = o.lang ?? "en";
  const d = section(now, "mlb", o.at);
  const team = MLB_TEAMS[o.team] ? o.team : "LAD";
  const row = d?.teams?.[team] ?? null;
  const last = row?.last ?? null;
  const ranks = Object.fromEntries([1, 2, 3, 4, 5].map((n) => [String(n), k(lang, `mlb.rank${n}`)]));
  return root("mlb", "mlb", `data-team="${esc(team)}"`, label(o.label) +
    bound("span", "v mlb-rec", { b: `mlb:teams.${team}`, f: k(lang, "mlb.rec") }, row, o.at) +
    bound("span", "status mlb-div", { b: `mlb:teams.${team}`, k: "rank", m: ranks }, row, o.at) +
    bound("span", "status mlb-last", { b: `mlb:teams.${team}.last`, k: "res", m: { W: k(lang, "mlb.won"), L: k(lang, "mlb.lost"), T: k(lang, "mlb.tied") } }, last, o.at) +
    bound("span", "status mlb-off", { b: "mlb", k: "phase", m: { off: k(lang, "mlb.spring"), spring: k(lang, "mlb.opening") } }, d, o.at) +
    none(k(lang, "mlb.none"), !row));
}

// ------------------------------------------------------------------ Kroner and baht

export const FX_SOURCE = "https://www.exchangerate-api.com";

export function kronerHtml(now: NowDoc, o: Opts): string {
  const lang = o.lang ?? "en";
  const d = section(now, "fx", o.at);
  return root("fx", "fx", "", label(o.label) +
    bound("span", "v fx-r", { b: "fx", f: k(lang, "fx.rate") }, d, o.at) +
    bound("span", "status fx-d", { b: "fx", k: "dir", m: { down: k(lang, "fx.down"), up: k(lang, "fx.up"), flat: k(lang, "fx.flat") } }, d, o.at) +
    none(k(lang, "fx.none"), !d) +
    `<a class="fx-src" href="${FX_SOURCE}" rel="noopener">${esc(k(lang, "fx.src"))}</a>`);
}

// ------------------------------------------------------------------ Air today

const BANDS = ["good", "moderate", "sensitive", "unhealthy", "very", "hazardous"];

export function airHtml(now: NowDoc, o: Opts & { base: Base }): string {
  const lang = o.lang ?? "en";
  const d = section(now, "air", o.at)?.[o.base.zone] ?? null;
  const p = "air:{z}";
  return root("aq", "air", baseAttrs(o.base), label(o.label) +
    bound("span", "v aq-n", { b: p, f: k(lang, "aq.aqi") }, d, o.at) +
    bound("span", "aq-b", { b: p, k: "band", m: Object.fromEntries(BANDS.map((b) => [b, k(lang, `aq.${b}`)])) }, d, o.at) +
    `<span class="status aq-p">${bound("span", "aq-pol", { b: p, f: "{pol} · " }, d, o.at)}<span data-city-t>${esc(o.base.city)}</span></span>` +
    `<span class="status fb-none" data-none${d ? " hidden" : ""}>${k(lang, "aq.none", { city: "\u0000" }).split("\u0000").map(esc).join(`<span data-city-t>${esc(o.base.city)}</span>`)}</span>`);
}

// ------------------------------------------------------------------ Photo reach

export function photoReachHtml(now: NowDoc, o: Opts): string {
  const lang = o.lang ?? "en";
  const d = section(now, "photo_reach", o.at);
  const href = d && /^https:\/\//.test(String(d.href)) ? d.href : `https://unsplash.com/@${OWNER.unsplash}`;
  return root("pr", "photo_reach", "", `<a class="stretch k" href="${esc(href)}" rel="noopener">${esc(o.label)}</a>` +
    `<span class="pr-v">${bound("span", "v pr-n", { b: "photo_reach", f: "{views_s}" }, d, o.at)}` +
    `<span class="pr-l" data-some${d ? "" : " hidden"}> ${esc(k(lang, "pr.views"))}</span></span>` +
    bound("span", "status pr-d", { b: "photo_reach", f: k(lang, "pr.downloads") }, d, o.at) +
    none(k(lang, "pr.none"), !d));
}

// ------------------------------------------------------------------ New in my field

export function newPaperHtml(now: NowDoc, o: Opts): string {
  const lang = o.lang ?? "en";
  const d = section(now, "research", o.at);
  return root("np", "research", "", label(o.label) +
    bound("a", "stretch np-t", { b: "research", f: "{title}", a: "url" }, d, o.at) +
    bound("span", "status np-m", { b: "research", f: "{source} · {date}" }, d, o.at) +
    `<span class="np-q" data-some${d ? "" : " hidden"}>${esc(k(lang, "np.quip"))}</span>` +
    none(k(lang, "np.none"), !d));
}

// ------------------------------------------------------------------ Bots turned away

export function botsHtml(now: NowDoc, o: Opts): string {
  const lang = o.lang ?? "en";
  const d = section(now, "bots", o.at);
  return root("bt", "bots", "", label(o.label) +
    bound("span", "v bt-n", { b: "bots", k: "more", m: { true: "{week}+", "*": "{week}" } }, d, o.at) +
    bound("span", "bt-l", { b: "bots", k: "days", m: { 7: k(lang, "bt.week"), 1: k(lang, "bt.today"), "*": k(lang, "bt.days") } }, d, o.at) +
    `<span class="status bt-q" data-some${d ? "" : " hidden"}>${esc(k(lang, "bt.quip"))}</span>` +
    none(k(lang, "bt.none"), !d));
}
