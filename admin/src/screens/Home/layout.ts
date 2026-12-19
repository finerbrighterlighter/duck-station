/**
 * Board layout for the admin preview. Uses the site's own tile rules
 * (`resolve`, `placeTiles` from web/src/lib/tiles.ts), so the preview matches the site.
 *
 * The preview shows the board as it will be after the next publish: the
 * working copy of every tile, without tiles marked for removal (`unpublish`).
 *
 * Tile templates step 2 (2026-12-04): each tile record belongs to one layout (`layout_name`).
 * The board edits only the layout in view. "Copy to the other layout" makes or overwrites a
 * separate record there (copyFields, overwriteFields); nothing links the two afterwards.
 * `pair` is only a matching hint for the phone/desktop pair check (counterpart, pairWarnings).
 */
import { photoSource } from "@site/lib/tile-options";
import { unsplashLinkError } from "@site/lib/unsplash-pick";
import {
  GRID_COLS, LAYOUTS, REGISTRY, ROW_UNITS, arrange, bigCoverCounts, cutWords, dropMissingPapers, forLayout,
  layoutNameOf, layoutsOf, maxCountAny, onLayout, placeTiles, resolve, settleHolders, showCount, slotOf, tilesOn, validSpan,
  type LayoutName, type LayoutSlot, type Place, type TileLayouts, type TileSpan,
} from "@site/lib/tiles";
import type { Tile, TilePick } from "@site/lib/pb";
import { legacyToI18n, type TileI18n } from "@site/lib/tile-i18n";

/** i18n with its language ids and keys in a fixed order (a key order never counts as a difference). */
const sortedI18n = (v: unknown): Record<string, Record<string, string>> => {
  const x = (v ?? {}) as TileI18n;
  return Object.fromEntries(Object.keys(x).sort().map((id) => [id, Object.fromEntries(Object.entries(x[id] ?? {}).filter(([, s]) => s !== "" && s !== undefined).sort()) as Record<string, string>]).filter(([, e]) => Object.keys(e as object).length));
};
import { coverView } from "@site/lib/tile-options";
import { SETTINGS } from "./fields";
import { emptyListTile } from "@site/lib/tiles-a";
import { merged, settingsOf, type TileRec, type WorkRec } from "../../records";

/**
 * Tiles A (2026-12-05): the settings data for the empty-list rule (lib/tiles-a.ts emptyListTile). The site
 * leaves a Watch or Dagens ord tile with an empty list out before it packs the board; the board does the
 * same once the settings are loaded (Home.tsx calls setListData). Not loaded yet: nothing is left out.
 */
let listData: Record<string, unknown> | undefined;
let listRev = 0;
export function setListData(d: Record<string, unknown> | undefined): void {
  if (d !== listData) { listData = d; listRev += 1; }
}
export const emptyRule = (t: TilePick<"type">): boolean => listData !== undefined && emptyListTile(t, listData);

/**
 * How a cover tile (Watching, Reading, Photos) counts its covers, as Covers.astro (step 3 views):
 *   big     Strip, or Grid on Watching / Reading: bigCoverCounts (the width sets the number)
 *   single  one cover (no Show)
 *   countType  the type whose maxCount the list uses (Photos as a List counts as Watching)
 * Other types: big and single false, countType the type.
 */
export function coverMode(t: { type: string; settings?: Record<string, unknown> | null }): { big: boolean; single: boolean; countType: string } {
  if (t.type !== "Watching" && t.type !== "Reading" && t.type !== "Photos") return { big: false, single: false, countType: t.type };
  const v = coverView(t);
  const photos = t.type === "Photos";
  return { big: v === "strip" || (v === "grid" && !photos), single: v === "single", countType: photos && v === "list" ? "Watching" : t.type };
}

export type Cell = { row: number; col: number };
/** A rectangle of grid cells (v3: 12 grid columns on desktop, 2 on the phone; a grid row is half a board row). */
export type Rect = { row: number; col: number; w: number; h: number };
/** One empty area: connected empty grid cells, drawn as rectangles; `row`/`col` is its first cell. */
export type HoleArea = Rect & { cells: number; rects: Rect[] };

/** The layout a board width edits: 4 columns = desktop, 2 = phone. */
export const layoutOfColumns = (columns: 2 | 4): LayoutName => (columns === 4 ? "desktop" : "phone");
export const otherLayout = (w: LayoutName): LayoutName => (w === "desktop" ? "phone" : "desktop");

/** True when the tile's type has the size of each layout the tile is on. */
const sizesOk = (t: TileRec) => LAYOUTS.every((w) => !onLayout(t, w) || !!REGISTRY[t.type]?.sizes.includes(slotOf(t, w).size));

/** The layout a record belongs to: `layout_name`; an older record on several layouts counts as desktop. */
export const ownLayout = (t: TileRec): LayoutName => layoutNameOf(t) ?? "desktop";

/** The layout fields of a record: one slot (a record of that layout), or both slots (an older record). */
export type LayoutFields = { layout: Partial<TileLayouts>; size: string; position: number; layout_name?: LayoutName };

/**
 * The fields to save for a new layout: `layout`, plus `size` and `position`, which mirror the
 * record's slot (older readers and `sort=position` keep working). One slot: the record belongs
 * to that layout (`layout_name`). Both slots (an older record): they mirror layout.desktop.
 */
export function layoutFields(layout: Partial<TileLayouts>): LayoutFields {
  const keys = LAYOUTS.filter((w) => layout[w]);
  if (keys.length === 1) {
    const w = keys[0];
    const s = layout[w]!;
    return { layout_name: w, layout: { [w]: s }, size: s.size, position: s.position };
  }
  return { layout, size: layout.desktop!.size, position: layout.desktop!.position };
}

/**
 * The tile's slots with the slot of `which` changed: a record of one layout keeps its one slot;
 * an older record keeps both. Each slot keeps its free span (v3); `span: undefined` in `slot`
 * drops it (the size gives the shape again).
 */
export function withSlot(t: TileRec, which: LayoutName, slot: Partial<{ position: number; size: string; span: TileSpan | undefined }>): Partial<TileLayouts> {
  const own = layoutNameOf(t);
  const base = { ...slotOf(t, which) } as LayoutSlot;
  delete base.hidden;
  const next = { ...base, ...slot } as LayoutSlot;
  if ("span" in slot && !slot.span) delete next.span;
  if (own) return { [which]: next };
  return { ...layoutsOf(t), [which]: next } as TileLayouts;
}

/**
 * A free span moved to the other layout. Desktop to phone: 6 grid columns or more
 * (half the desktop board or more) become 2 (full phone width), fewer become 1.
 * Phone to desktop: each phone column is 3 desktop columns (1 -> 3, 2 -> 6), as the sizes.
 * Rows stay the same.
 */
export function spanFor(span: TileSpan | undefined, to: LayoutName): TileSpan | undefined {
  if (!span) return undefined;
  const cols = to === "phone" ? (span.cols >= 6 ? 2 : 1) : Math.min(GRID_COLS.desktop, span.cols * 3);
  return validSpan({ cols, rows: span.rows }, to);
}

/** A slot of layout `from` as it stands in layout `to` (position and size as they are, the span converted). */
export function slotFor(slot: LayoutSlot, to: LayoutName): LayoutSlot {
  const span = spanFor(slot.span, to);
  const out: LayoutSlot = { position: slot.position, size: slot.size };
  return span ? { ...out, span } : out;
}

const sameSlot = (a: LayoutSlot, b: LayoutSlot) =>
  a.position === b.position && a.size === b.size && a.span?.cols === b.span?.cols && a.span?.rows === b.span?.rows;

/** Settings keys that set the look or the layout of a tile, not its content (the pair check skips them). */
export const LOOK_KEYS = new Set([
  "colour", "count", "view", "show", "style", "tint", "tint_strength", "focus", "show_hint", "show_line", "show_role", "link_on", "filler", "blank", "on_end",
  "heading", "align", "valign",
  "colour_pin",
]);

/**
 * Looks each layout keeps for itself (2026-12-06): "Copy settings from the other layout" leaves
 * them as they are on this tile (the colour, and the Text title size, alignment, vertical position and style).
 */
export const LAYOUT_LOOKS = ["colour", "colour_pin", "heading", "align", "valign", "style"] as const;

/** "Copy settings from the other layout": the other tile's settings, with this tile's LAYOUT_LOOKS. */
export function settingsFromTwin(mine: Record<string, unknown>, theirs: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...theirs };
  for (const k of LAYOUT_LOOKS) {
    if (mine[k] !== undefined) out[k] = mine[k];
    else delete out[k];
  }
  return out;
}
const live = (t: TileRec) => !t.unpublish && t.settings?.filler === undefined;
const keyed = (a: TileRec, b: TileRec) => a.pair === b.id || b.pair === a.id || (!!a.pair && a.pair === b.pair);

/**
 * The tile's counterpart on the other layout (not linked, only matched): a tile of the same type
 * there whose `pair` names this one (or that this one's `pair` names, or with the same `pair`);
 * else, among the tiles of that type without such a key, the one at the same place in its
 * layout's order. Undefined when there is none (or for an older record on several layouts).
 */
export function counterpart(t: TileRec, tiles: TileRec[]): TileRec | undefined {
  const own = layoutNameOf(t);
  if (!own) return undefined;
  const to = otherLayout(own);
  const ofType = (w: LayoutName) => tiles.filter((x) => live(x) && x.type === t.type && layoutNameOf(x) === w);
  const mine = ofType(own);
  const theirs = ofType(to);
  const byKey = theirs.find((o) => o.id !== t.id && keyed(t, o));
  if (byKey) return byKey;
  const free = (list: TileRec[], against: TileRec[], w: LayoutName) =>
    list.filter((a) => !against.some((b) => keyed(a, b))).sort((a, b) => Number(slotOf(a, w).position) - Number(slotOf(b, w).position));
  const i = free(mine, theirs, own).findIndex((x) => x.id === t.id);
  return i < 0 ? undefined : free(theirs, mine, to)[i];
}

/**
 * The content keys on which two tiles differ: settings (not LOOK_KEYS), the text per language
 * (`i18n`, with a record from before migration 1700000026 read through legacyToI18n) and the dates.
 */
export function contentDiff(a0: TileRec, b0: TileRec): string[] {
  const a = legacyToI18n(a0);
  const b = legacyToI18n(b0);
  const sa = settingsOf(a);
  const sb = settingsOf(b);
  const keys = [...new Set([...Object.keys(sa), ...Object.keys(sb)])].filter((k) => !LOOK_KEYS.has(k)).sort();
  // trailing white space is no content (a stray new line at the end of a text, 2026-12-06)
  const norm = (x: unknown) => (typeof x === "string" ? x.trimEnd() : x ?? "");
  const same = (x: unknown, y: unknown) => JSON.stringify(norm(x)) === JSON.stringify(norm(y));
  const out = keys.filter((k) => !same(sa[k], sb[k]));
  if (!same(sortedI18n(a.i18n), sortedI18n(b.i18n))) out.push("i18n");
  for (const k of ["show_from", "show_until"] as const) if (!same(a[k], b[k])) out.push(k);
  return out;
}

/** Plain names for settings keys that no form label covers (Phase 0 bug 10: never a raw key). */
const KEY_NAMES: Record<string, string> = {
  title_href: "title link", text_href: "text link", href: "whole-tile link", caption_href: "caption link",
  tz: "time zone", zone: "time zone", label_mm: "Burmese label", i18n: "Burmese label or text", show_from: "start date", show_until: "end date",
  src: "image", alt: "alt text", work: "work", feed: "data line", headline: "headline", title: "title", text: "text",
};

/** The readable name of a settings key of a tile type: its form label (lower case), else a plain name. */
export function keyName(type: string, key: string): string {
  const f = (SETTINGS[type] ?? []).find((x) => x.key === key);
  const label = f?.label?.trim();
  if (label) return label.charAt(0).toLowerCase() + label.slice(1);
  return KEY_NAMES[key] ?? key.replace(/_/g, " ");
}

/**
 * Phone/desktop pairs (the same type, matched by counterpart) that disagree on content keys:
 * one warning per pair, for both tiles. A warning only: each layout may show its own content.
 */
export function pairWarnings(tiles: TileRec[], name: (t: TileRec) => string): { ids: string[]; keys: string[]; text: string }[] {
  const out: { ids: string[]; keys: string[]; text: string }[] = [];
  for (const d of tiles.filter((t) => live(t) && layoutNameOf(t) === "desktop")) {
    const p = counterpart(d, tiles);
    if (!p) continue;
    const keys = contentDiff(d, p);
    if (!keys.length) continue;
    out.push({
      ids: [d.id, p.id], keys,
      text: `${name(d)}: the desktop and phone tiles differ in ${keys.map((k) => keyName(d.type, k)).join(", ")}. To make them the same, use “Match desktop board” in the phone tile settings.`,
    });
  }
  return out;
}

/**
 * The fields of a new record on layout `to` copied from `t` (tile templates R1-Q1, "Copy to the
 * other layout"): the type, the settings, the text per language (i18n) and the dates; the slot of t's
 * layout as it stands on `to` (spanFor converts a free span; the same layout keeps it) at `position`; no successor (a
 * successor belongs to one layout); `pair` = t's pair or t's id (a matching hint, not a link).
 */
export function copyFields(t: TileRec, to: LayoutName, position: number): Record<string, unknown> {
  const from = ownLayout(t);
  const src = forLayout(t, from);
  const moved = legacyToI18n({ settings: src.settings ?? {}, label_mm: t.label_mm, i18n: t.i18n });
  const { hidden: _h, ...here } = slotOf(t, from);
  const slot = to === from ? here : slotFor(here, to);
  return {
    type: t.type, settings: structuredClone(moved.settings ?? {}), i18n: structuredClone(moved.i18n), show_from: t.show_from ?? "",
    show_until: t.show_until ?? "", successor: "", pair: t.pair || t.id,
    ...layoutFields({ [to]: { ...slot, position } }),
  };
}

/** The fields that make `target` (a tile on the other layout) a copy of `t`, in target's place: content and shape, not its position or successor. */
export function overwriteFields(t: TileRec, target: TileRec): Record<string, unknown> {
  const to = ownLayout(target);
  const { successor: _s, pair: _p, ...f } = copyFields(t, to, Number(slotOf(target, to).position) || 0);
  return f;
}

/** The position after the last tile of layout `which` (+ 10 per earlier new tile, so a list keeps its order). */
export function lastPosition(tiles: TileRec[], which: LayoutName, n = 0): number {
  const last = tiles.filter((x) => !x.unpublish && onLayout(x, which)).reduce((m, x) => Math.max(m, Number(slotOf(x, which).position) || 0), 0);
  return last + 10 * (n + 1);
}

/**
 * "Copy this arrangement to the other layout": every tile of layout `from` goes to the other
 * layout at its place and shape there (spanFor converts a free span). A tile with a counterpart
 * there moves that record (its content stays); a tile without one gets a new record (copyFields).
 * The other layout's own tiles stay as they are.
 */
export function copyArrangement(tiles: TileRec[], from: LayoutName): { updates: { id: string; fields: LayoutFields }[]; creates: Record<string, unknown>[] } {
  const to = otherLayout(from);
  const updates: { id: string; fields: LayoutFields }[] = [];
  const creates: Record<string, unknown>[] = [];
  for (const t of tiles.filter((x) => live(x) && layoutNameOf(x) === from)) {
    const slot = slotFor(slotOf(t, from), to);
    const c = counterpart(t, tiles);
    if (!c) { creates.push(copyFields(t, to, slot.position)); continue; }
    if (!sameSlot(slot, slotOf(c, to))) updates.push({ id: c.id, fields: layoutFields({ [to]: slot }) });
  }
  return { updates, creates };
}

/** Tiles that take part in the board: not marked for removal, no Duck fillers, a valid type and size. */
export function boardTiles(tiles: TileRec[]): Tile[] {
  return tiles.filter(
    (t) => !t.unpublish && t.settings?.filler === undefined && sizesOk(t),
  );
}

/** Tiles with a type or size the site cannot draw (the site build would fail on them). */
export function badTiles(tiles: TileRec[]): TileRec[] {
  return tiles.filter((t) => !t.unpublish && !sizesOk(t));
}

/** Works as the site will have them after the next publish: not marked for removal (every work has a page). */
export function siteWorks(works: WorkRec[]): { id: string }[] {
  return works.filter((w) => !w.unpublish).map((w) => ({ id: w.id }));
}

/**
 * Empty areas of a grid: connected empty cells (sharing an edge), each covered by
 * rectangles (row by row: as wide, then as tall as the empty cells allow).
 */
export function holeAreas(grid: boolean[][]): HoleArea[] {
  const rows = grid.length;
  const cols = grid[0]?.length ?? 0;
  const empty = (r: number, c: number) => r >= 0 && r < rows && c >= 0 && c < cols && !grid[r][c];
  const area = grid.map((row) => row.map(() => -1));
  const out: HoleArea[] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    if (!empty(r, c) || area[r][c] >= 0) continue;
    const id = out.length;
    const stack: Cell[] = [{ row: r, col: c }];
    area[r][c] = id;
    let cells = 0;
    let r1 = r, c0 = c, c1 = c;
    while (stack.length) {
      const x = stack.pop()!;
      cells++;
      r1 = Math.max(r1, x.row); c0 = Math.min(c0, x.col); c1 = Math.max(c1, x.col);
      for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const y = { row: x.row + dr, col: x.col + dc };
        if (empty(y.row, y.col) && area[y.row][y.col] < 0) { area[y.row][y.col] = id; stack.push(y); }
      }
    }
    out.push({ row: r, col: c, w: c1 - c0 + 1, h: r1 - r + 1, cells, rects: [] });
  }
  // cover each area with rectangles
  const done = grid.map((row) => row.map(() => false));
  const free = (r: number, c: number, id: number) => empty(r, c) && area[r][c] === id && !done[r][c];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const id = area[r][c];
    if (id < 0 || done[r][c]) continue;
    let w = 1;
    while (free(r, c + w, id)) w++;
    let h = 1;
    while (Array.from({ length: w }, (_, i) => free(r + h, c + i, id)).every(Boolean)) h++;
    for (let dr = 0; dr < h; dr++) for (let dc = 0; dc < w; dc++) done[r + dr][c + dc] = true;
    out[id].rects.push({ row: r, col: c, w, h });
  }
  return out;
}

/**
 * Places of the tiles shown at `now` in grid cells (v3: desktop 12 grid columns, phone 2;
 * a grid row is half a board row), the empty areas and the grid size. With `works`, a
 * FeaturedPaper whose work is not on the site is left out, as the site does.
 */
export function layout(tiles: TileRec[], columns: 2 | 4, now: Date, works?: WorkRec[]): Layout {
  // UX redesign Q1: one computation per change. The same tiles array, works array, width
  // and time give the same result, so holes and the board share one placement.
  let byWorks = memo.get(tiles);
  if (!byWorks) memo.set(tiles, (byWorks = new WeakMap()));
  const wk = works ?? NO_WORKS;
  let byKey = byWorks.get(wk);
  if (!byKey) byWorks.set(wk, (byKey = new Map()));
  const key = `${columns}|${now.getTime()}|${works ? 1 : 0}|${listRev}`;
  const hit = byKey.get(key);
  if (hit) return hit;
  const out = layoutNow(tiles, columns, now, works);
  if (byKey.size > 8) byKey.clear();
  byKey.set(key, out);
  return out;
}

type Layout = { places: Place[]; holes: HoleArea[]; rows: number; cols: number };
const NO_WORKS: WorkRec[] = [];
const memo = new WeakMap<TileRec[], WeakMap<WorkRec[], Map<string, Layout>>>();

function layoutNow(tiles: TileRec[], columns: 2 | 4, now: Date, works?: WorkRec[]): Layout {
  const board = boardTiles(tiles);
  const shown = works ? dropMissingPapers(board, siteWorks(works), emptyRule) : board;
  // each layout has its own tiles, order, sizes and spans (tile templates step 1)
  const which = layoutOfColumns(columns);
  // "When it ends" blocks take a colour that differs from their neighbours, as on the site (settleHolders)
  const { places, grid, cols } = placeTiles(settleHolders(arrange(resolve(tilesOn(shown, which), now), which), columns), columns);
  return { places, holes: holeAreas(grid), rows: grid.length, cols };
}

/** "Coming up" (comingUp, the Coming type): coming.ts. */

/** Empty areas at `columns` (2 = phone, 4 = desktop), in reading order. The site fills them with Duck blocks. */
export function holes(tiles: TileRec[], columns: 2 | 4, now: Date, works?: WorkRec[]): HoleArea[] {
  return layout(tiles, columns, now, works).holes;
}

/** "1 gap" / "3 gaps" */
export const areas = (n: number) => `${n.toLocaleString("en-US")} ${n === 1 ? "gap" : "gaps"}`;

/** A grid height in board rows: 3 grid rows -> "1.5 rows". */
export const boardRows = (gridRows: number) => {
  const r = gridRows / ROW_UNITS;
  return `${r.toLocaleString("en-US")} ${r === 1 ? "row" : "rows"}`;
};

/** Headline length that fits 3 lines of the smallest FeaturedPaper (small, phone width). */
export const HEADLINE_FITS = 45;

const workName = (w: WorkRec) => `“${cutWords(String(w.title ?? w.id), 60)}”`;

/**
 * Warnings for one tile before publish (never a failure here; the publish
 * layout check measures the real tiles at 390 and 1440 px and fails on overflow).
 *   - a list tile whose Show count is above what its size or free span holds
 *   - a FeaturedPaper with no work, or a work that is removed or not published
 *   - a FeaturedPaper headline longer than the small tile shows
 */
/** Tile warnings with a kind each (the dismiss key is tiles:<id>:<kind>). */
export function tileWarningItems(t: TileRec, works: WorkRec[], name: string): { kind: string; text: string }[] {
  if (t.unpublish) return [];
  const out: { kind: string; text: string }[] = [];
  if (!LAYOUTS.some((w) => onLayout(t, w))) {
    out.push({ kind: "off-layout", text: `${name} is on no board. Add it to a board, or remove it.` });
  }
  // Show means "up to N": the tile's layout shows min(Show, its maximum). Warn when Show is above it.
  const on = LAYOUTS.filter((w) => onLayout(t, w));
  const where = (w: LayoutName) => (w === "desktop" ? "desktop" : "phone");
  const { big, single, countType } = coverMode(t);
  const sizes = Object.fromEntries(on.map((w) => [w, slotOf(t, w).size]));
  const spans = Object.fromEntries(on.map((w) => [w, slotOf(t, w).span]));
  const max = big || single ? undefined : maxCountAny(countType, sizes, spans);
  const s = settingsOf(t);
  const n = Number(s.count);
  if (max !== undefined && s.count !== undefined && s.count !== "" && (!Number.isInteger(n) || n < 1 || n > max)) {
    const shows = on.map((w) => `${showCount(merged(t, { type: countType }), w)} on ${where(w)}`).join(" and ");
    out.push({ kind: "show-too-high", text: `${name}: Items is ${s.count}, but the tile holds ${max}. The site shows ${shows}. Lower Items.` });
  }
  if (big) {
    const c = bigCoverCounts(t);
    const cap = Math.max(...on.map((w) => (w === "desktop" ? c.d : c.p)), 0);
    if (s.count !== undefined && s.count !== "" && Number(s.count) > cap) {
      out.push({ kind: "big-covers", text: `${name}: covers are big at this width (${on.map((w) => `${w === "desktop" ? c.d : c.p} on ${where(w)}`).join(" and ")}). Make the tile wider to show ${s.count}.` });
    }
  }
  // My photo with an image (portrait art: the site picks the picture and its alt text)
  const ownImage = t.type === "MyPhoto" && photoSource(t.settings, "MyPhoto") === "";
  if (t.type === "Unsplash" && photoSource(t.settings, "Unsplash") === "" && unsplashLinkError("", t.settings?.photo_url)) {
    out.push({ kind: "no-unsplash", text: `${name}: no photo link. Paste an Unsplash link.` });
  }
  if (ownImage && !String(t.settings?.src ?? "").trim()) {
    out.push({ kind: "no-image", text: `${name}: no image. Pick an image.` });
  }
  if (ownImage && t.settings?.src && t.settings?.alt === undefined) {
    out.push({ kind: "no-alt", text: `${name}: no alt text. Type alt text, or tick “Decorative”.` });
  }
  if (t.type === "Text" && t.settings?.feed === "works" && t.settings?.work) {
    const w = works.find((x) => x.id === t.settings.work);
    if (!w || w.unpublish) out.push({ kind: "feature-gone", text: `${name}: the work is ${w ? "leaving" : "deleted"}. The tile shows the newest paper.` });
  }
  if (t.type === "FeaturedPaper") {
    const id = t.settings?.work;
    const w = id ? works.find((x) => x.id === id) : undefined;
    if (!id) out.push({ kind: "no-work", text: `${name}: no work. Pick a work.` });
    else if (!w) out.push({ kind: "work-missing", text: `${name}: the work was deleted. Pick another work.` });
    else if (w.unpublish) out.push({ kind: "work-removed", text: `${name}: ${workName(w)} is leaving. Pick another work.` });
    else if (w.published == null) out.push({ kind: "work-unpublished", text: `${name}: ${workName(w)} is not live. The tile shows when you publish the work.` });
    const h = String(t.settings?.headline ?? "");
    if (h.length > HEADLINE_FITS) out.push({ kind: "long-headline", text: `${name}: the headline has ${h.length} characters. A small tile shows ${HEADLINE_FITS}.` });
  }
  return out;
}
export function tileWarnings(t: TileRec, works: WorkRec[], name: string): string[] {
  return tileWarningItems(t, works, name).map((x) => x.text);
}

/**
 * Tiles in board order that own a place: not removed, not the successor of
 * another tile (a successor takes its predecessor's place when that one ends).
 */
export function movable(tiles: TileRec[], which: LayoutName = "desktop"): TileRec[] {
  const ids = new Set(tiles.map((t) => t.id));
  const successors = new Set(tiles.filter((t) => t.successor && ids.has(t.successor)).map((t) => t.successor));
  const pos = (t: TileRec) => slotOf(t, which).position;
  return tiles
    .map((t, i) => ({ t, i }))
    .filter(({ t }) => !t.unpublish && !successors.has(t.id) && onLayout(t, which))
    .sort((a, b) => pos(a.t) - pos(b.t) || a.i - b.i)
    .map(({ t }) => t);
}

/**
 * New positions (in layout `which`) to swap tile `a` with tile `b`. When both share
 * a position, `a` moves one step past `b` in the given direction.
 */
export function swapPositions(a: TileRec, b: TileRec, dir: 1 | -1, which: LayoutName = "desktop"): [number, number] {
  const pa = slotOf(a, which).position;
  const pb = slotOf(b, which).position;
  if (pa !== pb) return [pb, pa];
  return [pb + dir, pb];
}

/**
 * "Add tiles from Desktop / Phone" on the `which` board: the other layout's tiles that have no
 * counterpart on `which` (not marked for removal, no Duck fillers). Add makes a copy (copyFields).
 */
export function addableFrom(tiles: TileRec[], which: LayoutName): TileRec[] {
  const from = otherLayout(which);
  return movable(tiles, from).filter((t) => t.settings?.filler === undefined && !onLayout(t, which) && !counterpart(t, tiles));
}

/** Where a dragged tile goes: before or after a target tile, or last (target null). */
export type InsertSide = "before" | "after";

/**
 * Board order after an insert (owner request 2026-12-03): `dragged` leaves its place and goes
 * before or after `target` (null: last). Every tile after the new place moves one place on.
 */
export function insertOrder(order: TileRec[], dragged: string, target: string | null, side: InsertSide): TileRec[] {
  const moving = order.find((t) => t.id === dragged);
  if (!moving) return order;
  const rest = order.filter((t) => t.id !== dragged);
  let at = rest.length;
  if (target) {
    const i = rest.findIndex((t) => t.id === target);
    if (i < 0) return order;
    at = side === "before" ? i : i + 1;
  }
  return [...rest.slice(0, at), moving, ...rest.slice(at)];
}

/** The 1-based place `dragged` gets in the new order (for "Insert at 4"). */
export function insertPlace(order: TileRec[], dragged: string, target: string | null, side: InsertSide): number {
  return insertOrder(order, dragged, target, side).findIndex((t) => t.id === dragged) + 1;
}

/**
 * New positions in layout `which` for a new board order: the old positions, in order, go to
 * the tiles of the new order (only the tiles between the old and the new place change). When
 * two tiles share a position, the order is renumbered 10, 20, 30… Returns only the tiles whose
 * position changes, with their new layout fields. The other layout stays as it is.
 */
export function reorderFields(oldOrder: TileRec[], newOrder: TileRec[], which: LayoutName): { tile: TileRec; fields: ReturnType<typeof layoutFields> }[] {
  const pos = (t: TileRec) => Number(slotOf(t, which).position) || 0;
  const sorted = oldOrder.map(pos).sort((a, b) => a - b);
  const distinct = new Set(sorted).size === sorted.length;
  return newOrder.flatMap((t, i) => {
    const next = distinct ? sorted[i] : (i + 1) * 10;
    return next === pos(t) ? [] : [{ tile: t, fields: layoutFields(withSlot(t, which, { position: next })) }];
  });
}
