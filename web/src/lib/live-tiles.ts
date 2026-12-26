/**
 * Live tiles from the oslo feeds (2026-12-04): Top artist and the Reading tile's sources, kind
 * marks and cover rule. Pure functions: the site (Astro components, the no-script first value),
 * the admin board look-alikes and the tests use them. Top artist's rows (playsText, topArtistRows)
 * live once, in public/js/tiles-runtime.js; the cover and Reading rules (hasCover, KIND_MARK, kindOf,
 * readingItems, coverViewFor) in public/js/tiles-covers.js. This file adds their types; the texts
 * (KIND_NAME, KIND_LABEL) come from the build catalog.
 *
 * Data: now.json sections `top_artists` and `reading` (py/htb/now.py).
 *
 * Reading (owner, 2026-12-04: "add all ABS, CWA and AniList in one Reading tile, a symbol to note
 * if it is read or listened"): one list of AniList manga, Calibre-Web books and Audiobookshelf
 * audiobooks, newest activity first. Each item has `source` ("anilist" | "book" | "audiobook"; an
 * item without one is AniList manga). Option `sources` (checkboxes) picks the kinds.
 *
 * Kind mark (owner correction, 2026-12-04: text symbols, no emoji, no icons): KIND_MARK, one
 * monochrome text character per kind before the title, in the tile's text colour,
 * aria-hidden; the item's accessible name starts with KIND_NAME ("Audiobook:"). ♪ and ¶ are in the
 * site's Atkinson Hyperlegible fonts; ▤ is not, so it comes from the system symbol font (Apple
 * Symbols, Segoe UI Symbol, Noto Sans Symbols 2, DejaVu Sans; the .cov-kind font stack). None of
 * the three has an emoji form, so none needs U+FE0E (KIND_MARK would add it if one had).
 *
 * Label with one item: a tile that shows one item (Single big, or a count of 1) names what the
 * item is with a verb, KIND_LABEL ("Listening to", "Reading", "Reading manga"), so the kind does
 * not hang on the symbol alone. An owner label (settings.label, or its i18n label on the Burmese home)
 * wins over it.
 *
 * Cover rule (owner, 2026-12-04: "Don't use a placeholder dummy image"): an item without a
 * public cover URL has no image element at all; it is a text row (title, details). A view that
 * shows covers only or covers first (Grid, Single big, Strip) switches the whole tile to the List
 * view when any item it shows has no cover (coverViewFor). One rule for every cover tile, so a
 * tile never mixes a cover grid with text cards and never shows an empty box.
 */
import { labelOf, liveDotOf, optionOf, ownLabel, type CoverView } from "./tile-options";
import { langIdOf, type LangArg } from "../i18n/languages";
import { tileText } from "./tile-i18n";
import { t, type Key } from "../i18n/catalog";
import OWNER from "./owner.json";
// @ts-ignore -- a plain browser module without its own types; the declarations below describe it
import * as rt from "../../public/js/tiles-runtime.js";
// @ts-ignore
import * as cov from "../../public/js/tiles-covers.js";

type Settings = Record<string, any> | null | undefined;

// ------------------------------------------------------------------ covers and Reading

/** True when the item has a cover URL to show. */
export const hasCover: (it: any) => boolean = cov.hasCover;

export type ReadingKind = "manga" | "book" | "audiobook";
/** The text symbol per kind (see the header: no emoji form, so no U+FE0E). */
export const KIND_MARK: Record<ReadingKind, string> = cov.KIND_MARK;
/** The screen-reader text before an item ("Audiobook: ..."). */
export const KIND_NAME: Record<ReadingKind, string> = kindTexts("en", "kind");
/** The label of a tile that shows one item of this kind (unless the owner set a label). */
export const KIND_LABEL: Record<ReadingKind, string> = kindTexts("en", "label");

/** KIND_NAME ("kind") or KIND_LABEL ("label") in a language (catalog `js.kind_<kind>`, `js.label_<kind>`). */
export function kindTexts(lang: LangArg, which: "kind" | "label"): Record<ReadingKind, string> {
  const k = (x: ReadingKind) => t(lang, `js.${which}_${x}` as Key);
  return { manga: k("manga"), book: k("book"), audiobook: k("audiobook") };
}

/** The kind of a Reading item: its `source`; an item without one is AniList manga. */
export const kindOf: (it: any) => ReadingKind = cov.kindOf;

/** The `sources` of a Reading tile as a list (default all three; an older text value is mapped). */
export function readingSources(settings: Settings): string[] {
  return optionOf("Reading", settings, "sources") as string[];
}

/** The Reading items of `sources` (a list of "manga", "books", "audiobooks"; default all; a text
 *  value is read by tiles-covers.js sourcesOf: "both", "manga", "books", or a comma list). Order is kept. */
export const readingItems = cov.readingItems as (items: unknown, sources?: string[] | string) => any[];

/** "Manga, books and audiobooks" for the list's accessible name and the fallback line. */
export function sourcesName(sources: string[], lang: LangArg = "en"): string {
  const words = ["manga", "books", "audiobooks"].filter((s) => sources.includes(s)).map((s) => t(lang, `covers.sources.${s}` as Key));
  const out = words.length > 1 ? t(lang, "covers.and", { list: words.slice(0, -1).join(", "), last: words[words.length - 1] }) : words[0] ?? "";
  return out.charAt(0).toUpperCase() + out.slice(1);
}

/** True when the Reading tile's label follows the item's kind: no owner label (English
 *  settings.label; on another language's home also its i18n label). */
export function kindLabelOn(tile: { settings?: Settings; i18n?: unknown }, lang: LangArg = "en"): boolean {
  if (String(tile.settings?.label ?? "").trim()) return false;
  const id = langIdOf(lang);
  return !(id && String(tileText(tile, id).label ?? "").trim());
}

/** The Reading tile's label when it shows `shown` items: KIND_LABEL with one item and no owner label. */
export function readingLabel(tile: { type?: string; settings?: Settings; i18n?: unknown }, shown: any[], lang: LangArg = "en"): string {
  if (shown.length === 1 && kindLabelOn(tile, lang)) return kindTexts(lang, "label")[kindOf(shown[0])];
  return labelOf({ type: "Reading", settings: tile.settings, i18n: tile.i18n }, lang);
}

/** The view a cover tile draws for `items` (the ones it shows): its own view, or "list" when a
 *  cover view would have to show an item without a cover. */
export const coverViewFor: (view: CoverView, items: any[]) => CoverView = cov.coverViewFor;

// ------------------------------------------------------------------ Top artist

export type Period = "week" | "month" | "year";
export interface TopArtistRow { name: string; count: number; plays: string; href: string; image: string }
export interface TopArtistModel {
  label: string;
  dot: boolean;
  view: "single" | "list";
  period: Period;
  length: number;
  count: boolean;
  flap: boolean;
  image: boolean;
  href: string;
  rows: TopArtistRow[];
}

/** "1 play", "40 plays", "1,204 plays". */
export const playsText: (n: number) => string = rt.playsText;

/** The rows of one period from a now.json document (top_artists.data[period]), at most `length`.
 *  A row without its own https link takes the section's `href`, else the Koito page (OWNER.koito). */
export const topArtistRows: (doc: any, period: string, length?: number) => TopArtistRow[] = rt.topArtistRows;

export function topArtistModel(settings: Settings, doc: any, lang: LangArg = "en", labelMm = ""): TopArtistModel {
  const t = ownLabel("TopArtist", settings ?? {}, lang, labelMm);
  let view = optionOf("TopArtist", settings, "view") as "single" | "list";
  const length = view === "list" ? Number(optionOf("TopArtist", settings, "length")) : 1;
  if (length === 1) view = "single"; // a list of one is the big name
  const period = optionOf("TopArtist", settings, "period") as Period;
  return {
    label: labelOf(t, lang, { period }), dot: liveDotOf(t), view, period, length,
    count: optionOf("TopArtist", settings, "count") !== false,
    flap: view === "single" && optionOf("TopArtist", settings, "flap") === true,
    image: view === "single" && optionOf("TopArtist", settings, "image") !== false,
    href: doc?.top_artists?.data?.href || OWNER.koito,
    rows: topArtistRows(doc, period, length),
  };
}
