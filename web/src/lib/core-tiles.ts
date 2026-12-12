/**
 * Core tiles on the shared renderer (streamline plan 2026-12-08, Phase 6 pilot; audit A-F1): Duck,
 * Next stop and Cited by, and the split-flap value (components/board/SplitFlap.astro draws flapHtml).
 *
 * Pure module, as lib/tiles-a.ts and lib/hugo-tiles.ts: a model function per tile and an HTML function
 * per tile. The .astro component and the admin board look-alike (TileView.tsx) both call the HTML
 * function, so the board draws what the build draws. These tiles were Astro templates before, so the
 * HTML functions write exactly what Astro wrote (the built site stays byte-identical, ops/compare_dist.py):
 *   - text is escaped as Astro escapes it (& < > ' "), attribute values as Astro does (& and " only);
 *   - an attribute with an empty value is written as its bare name, as Astro writes it;
 *   - the top-level parts of a template are joined by one space (Astro's whitespace between the
 *     template lines), and a part that is off leaves its space in place.
 * The tile CSS stays in the component's <style is:global> (moving it would change the CSS files).
 */
import { t, type LangRef } from "../i18n/catalog";
import { duckSrc, tileDuck } from "./ducks";
import { duckTileChoice } from "./tile-duck";
import { citedTotal, nextStopWhen, optionOf, type CitedLink } from "./tile-options";
import { FLAP_NUMBER_MAX, FLAP_TEXT_MAX } from "./tiles";
import type { Tile, TileOf, TilePick } from "./pb";

/** Text as Astro escapes it (`{text}` in a template). */
export const astroText = (s: unknown) =>
  String(s ?? "").replace(/[&<>'"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[c]!);
/** One attribute as Astro writes it: none for null/undefined, the bare name for "", else name="value". */
export const astroAttr = (key: string, v: unknown) =>
  v === undefined || v === null ? "" : v === "" ? ` ${key}` : ` ${key}="${String(v).replace(/&/g, "&amp;").replace(/"/g, "&quot;")}"`;

/** Thousands commas for 4+ digit integers (lib/pb.ts commas; pb.ts reads files, so the admin cannot import it). */
export const commas = (n: number | string) => String(n).replace(/\b\d{4,}\b/g, (d) => Number(d).toLocaleString("en-US"));

/**
 * Search snippets (owner, 2026-12-09; decisions.md "Search snippet and metadata"): every board tile
 * except the Name tile carries Google's `data-nosnippet`, so a search result never quotes tile text
 * (labels glued to values, all three address lengths). The Name tile holds the name and the line.
 */
export const noSnippet = (type: string): boolean => type !== "Name";

// ------------------------------------------------------------------ Split-flap value

export type FlapSize = "s" | "m" | "l" | "xl";

/**
 * A split-flap value (components/board/SplitFlap.astro has the rules and the CSS): one cell per
 * character, or plain mono text when the value is longer than `max` (12 for text, 9 for numbers).
 * Numbers get thousands commas. `attrs` are extra attributes (Next stop countdown: data-countdown).
 */
export function flapHtml(value: string | number, o: { size?: FlapSize; max?: number; attrs?: Record<string, string> } = {}): string {
  const isNum = typeof value === "number";
  const text = isNum ? commas(value) : String(value);
  const max = o.max ?? (isNum ? FLAP_NUMBER_MAX : FLAP_TEXT_MAX);
  const plain = text.length > max;
  const sep = (ch: string) => ch === " " || ch === "," || ch === ":" || ch === ".";
  const extra = Object.entries(o.attrs ?? {}).map(([k, v]) => astroAttr(k, v)).join("");
  const cells = plain ? `<span class="c plain" aria-hidden="true">${astroText(text)}</span>`
    : [...text].map((ch) => `<span class="${sep(ch) ? "c sp" : "c"}" aria-hidden="true">${astroText(ch)}</span>`).join("");
  return `<span class="flap flap--${o.size ?? "m"}${plain ? " flap--plain" : ""}" role="img"${astroAttr("aria-label", text)} data-flap` +
    `${astroAttr("data-flap-max", max)}${astroAttr("style", `--n:${plain ? 1 : text.length}`)}${extra}>${cells}</span>`;
}

// ------------------------------------------------------------------ Duck

export interface DuckModel {
  /** the duck image address ("" for a blank filler) */
  art: string;
  filler: boolean;
  /** a plain block: the board already has a duck */
  blank: boolean;
  /** the station master's line (never on a filler) */
  line?: string;
}

/** The Duck tile's state: the owner's duck (lib/tile-duck.ts), else the rules (lib/ducks.ts tileDuck). */
export function duckModel(tile: Pick<TileOf<"Duck">, "type" | "settings">, colour: string, size: string, base = "/"): DuckModel {
  const s = tile.settings ?? {};
  const filler = s.filler !== undefined;
  const blank = filler && s.blank === true;
  return {
    art: blank ? "" : duckTileChoice(tile as any, colour, base) ?? duckSrc(tileDuck(colour, size, s.filler), base),
    filler, blank, line: filler ? undefined : s.line,
  };
}

/**
 * The Duck tile's markup in two parts, around the place where Duck.astro puts the quack script
 * (Quack.astro, once per page, beside a filler duck). duckHtml joins them for the admin board.
 *   about  the About page link and its name (the station master's whole tile is the link)
 *   srLang the hreflang of a non-default page language, on the hidden name
 */
export function duckParts(m: DuckModel, o: { about: { href: string; label: string }; srLang?: string; lang?: LangRef }): [string, string] {
  const lang = o.lang ?? "en";
  const img = m.blank ? "" :
    `<img class="duck"${astroAttr("src", m.art)}${astroAttr("alt", m.filler ? "" : t(lang, "duck.alt"))} width="300" height="300" loading="lazy"${astroAttr("data-quack", m.filler ? "" : undefined)}>`;
  const sr = (lead: string) => `<span class="sr-only"${astroAttr("lang", o.srLang)}>${lead}${astroText(o.about.label)}</span>`;
  const href = astroAttr("href", o.about.href);
  const link = m.filler ? "" : m.line
    ? `<p class="line" lang="en"><a class="stretch"${href}>${astroText(m.line)}${sr(" ")}</a></p>`
    : `<a class="stretch"${href}>${sr("")}</a>`;
  return [`${img} `, ` ${link}`];
}

export const duckHtml = (m: DuckModel, o: Parameters<typeof duckParts>[1]) => duckParts(m, o).join("");

// ------------------------------------------------------------------ Next stop

export interface NextStopModel { place: string; when: { text: string; countdown?: string }; status: string }

/** Next stop: the place, the date or `when` text (lib/tile-options.ts nextStopWhen at `now`), the status. */
export function nextStopModel(settings: Record<string, any> | null | undefined, now: Date): NextStopModel {
  const s = settings ?? {};
  return { place: s.place ? String(s.place) : "", when: nextStopWhen(s, now), status: s.status ? String(s.status) : "" };
}

/** The label, the place ("l" cells, "xl" on a wide tile), the date ("s", "m" on a wide tile) and the status. */
export function nextStopHtml(m: NextStopModel, o: { label: string; size: string }): string {
  const wide = o.size === "wide";
  return [
    `<span class="k">${astroText(o.label)}</span>`,
    m.place ? flapHtml(m.place, { size: wide ? "xl" : "l" }) : "",
    m.when.text ? flapHtml(m.when.text, { size: wide ? "m" : "s", attrs: m.when.countdown ? { "data-countdown": m.when.countdown } : {} }) : "",
    m.status ? `<span class="status">${astroText(m.status)}</span>` : "",
  ].join(" ");
}

// ------------------------------------------------------------------ Cited by

export interface CitedByModel { scope: string; total: number; works: number; known: boolean }

/** Cited by: the total of the counts of the site's works (lib/tile-options.ts citedTotal), each DOI once. */
export function citedByModel(works: Parameters<typeof citedTotal>[0], counts: Record<string, number>, settings: Record<string, any> | null | undefined): CitedByModel {
  const scope = String(optionOf("CitedBy", settings, "scope"));
  return { scope, ...citedTotal(works, counts, scope) };
}

/** The label is the whole-tile link (its name ends with where it goes), the number ("l" cells, "xl"
 *  when not small) and the works line; no counts at all: "No count yet.". */
export function citedByHtml(m: CitedByModel, o: { label: string; link: CitedLink; size: string; lang?: LangRef }): string {
  const lang = o.lang ?? "en";
  const works = t(lang, `cited.${m.scope === "first" ? "first" : "works"}_${m.works === 1 ? "one" : "other"}`, { n: m.works });
  const said = m.known ? t(lang, "cited.sr", { total: m.total.toLocaleString("en-US"), works }) : t(lang, "cited.sr_none");
  return [
    `<a class="stretch k"${astroAttr("href", o.link.href)}${astroAttr("rel", o.link.external ? "noopener" : undefined)}>${astroText(o.label)}` +
      `<span class="sr-only">${astroText(said)}. ${astroText(t(lang, "cited.open", { dest: o.link.dest }))}</span></a>`,
    m.known ? flapHtml(m.total, { size: o.size === "small" ? "l" : "xl" }) : `<span class="cb-none">${astroText(t(lang, "cited.none"))}</span>`,
    m.known ? `<span class="status cb-sub" aria-hidden="true">${astroText(t(lang, "cited.sub", { works }))}</span>` : "",
  ].join(" ");
}
