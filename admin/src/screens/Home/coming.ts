/**
 * "Coming up" (owner requests 2026-12-04; decisions "Coming up", "When it ends"): what happens to
 * the board of one layout at each later date, by the site's own rules (lib/tiles.ts resolve,
 * untilOf, standIns, endHolder, placeTiles), and the edits that take a row out of the queue.
 *
 *   comingUp      the rows, in date order: a tile starts (show_from), a tile replaces another
 *                 (successor), or a tile ends with no successor ("When it ends": blank, duck, none)
 *   comingText    the sentence of a row: the tile by its own name, what it replaces or where it
 *                 appears, and what moves
 *   queueActions  "Remove from queue": the pending edits of each choice, their Undo, and a confirm
 *                 only when a tile goes
 *   matchSize     the edit that gives a successor its predecessor's size and span on the layout
 */
import {
  COLUMNS, GRID_COLS, REGISTRY, ROW_UNITS, arrange, dropMissingPapers, onEndOf, onLayout, placeTiles, resolve, slotOf, spanOf, standIns,
  tileColour, tilesOn, untilOf, type LayoutName, type OnEnd, type Place,
} from "@site/lib/tiles";
import type { Tile } from "@site/lib/pb";
import { boardTiles, emptyRule, layoutFields, siteWorks, withSlot } from "./layout";
import { day, previewLine, tileName } from "./Board";
import type { TileRec, WorkRec } from "../../records";

/** One row of "Coming up". */
export type Coming = {
  /** starts: show_from; replaces: a successor takes a place; ends: a tile ends with no successor */
  kind: "starts" | "replaces" | "ends";
  /** starts / replaces: the tile that comes (the working copy); ends: the tile that ends */
  tile: TileRec;
  /** when: an ISO time */
  from: string;
  /** replaces: the tile whose place it takes */
  replaces?: TileRec;
  /** replaces: a site built before `from` shows, at `from`, the successor in place ("same") or the duck
   *  until the next publish ("duck"; lib/tiles.ts standIns). null: no stand-in (the tile it replaces is not on the board now). */
  standIn: "same" | "duck" | null;
  /** replaces: the successor's size or span differs from the place it takes on this layout */
  differs?: boolean;
  /** ends: what takes the place (settings.on_end) */
  end?: OnEnd;
  /** starts: its place in the board order (1 = first), the tile before it, and the empty area it fills */
  place?: { n: number; after?: Tile; hole?: { row: number; col: number } };
  /** the number of other tiles that move at that date */
  moves: number;
};

const msOf = (v: unknown) => Date.parse(String(v ?? "").replace(" ", "T"));
const cols = (which: LayoutName) => COLUMNS[which];

/** The places of the board of layout `which` with these shown tiles (the site's placement). */
const placesOf = (shown: Tile[], which: LayoutName): Place[] => placeTiles(arrange(shown, which), cols(which)).places;

/** Tiles (in both boards) whose place changed. */
function moved(a: Place[], b: Place[], skip: Set<string>): number {
  const at = new Map(a.map((p) => [p.tile.id, p]));
  return b.filter((p) => !skip.has(p.tile.id) && at.has(p.tile.id) && (at.get(p.tile.id)!.row !== p.row || at.get(p.tile.id)!.col !== p.col)).length;
}

/**
 * The rows for layout `which` after `now`, in date order. The board is resolved at each later
 * time a tile ends (untilOf) or starts (show_from); a tile that is on the board then and was not
 * before comes ("starts" or "replaces"); a tile that was on the board and is gone, with no
 * successor in its place, "ends". So the queue is what a site build shows at those dates, chains
 * of successors included. Each tile comes once (its first time).
 */
export function comingUp(tiles: TileRec[], which: LayoutName, now: Date, works?: WorkRec[]): Coming[] {
  const board = boardTiles(tiles);
  const mine = tilesOn(works ? dropMissingPapers(board, siteWorks(works), emptyRule) : board, which);
  const t0 = now.getTime();
  const times = [...new Set(mine.flatMap((t) => [msOf(untilOf(t)), msOf(t.show_from)]).filter((x) => Number.isFinite(x) && x > t0))]
    .sort((a, b) => a - b);
  const shownNow = resolve(mine, now);
  const stand = new Map(standIns(shownNow, mine).map((s) => [s.for, s.tile]));
  const byId = new Map(tiles.map((t) => [t.id, t]));
  const predOf = (id: string) => tiles.find((o) => o.successor === id && !o.unpublish && onLayout(o, which));
  const seen = new Set(shownNow.map((t) => t.id));
  let prev = shownNow;
  const out: Coming[] = [];
  for (const x of times) {
    const at = resolve(mine, new Date(x));
    const ids = new Set(at.map((t) => t.id));
    const before = placesOf(prev, which);
    const after = placesOf(at, which);
    const from = new Date(x).toISOString();
    const comes: Coming[] = [];
    const preds = new Set<string>();
    for (const t of at) {
      if (seen.has(t.id) || !byId.has(t.id)) continue;
      seen.add(t.id);
      const tile = byId.get(t.id)!;
      const pred = predOf(t.id);
      if (pred) {
        preds.add(pred.id);
        const s = stand.get(pred.id);
        const a = slotOf(pred, which);
        const b = slotOf(tile, which);
        const sa = spanOf(pred, which);
        const sb = spanOf(tile, which);
        comes.push({
          kind: "replaces", tile, from, replaces: pred, standIn: !s ? null : s.type === "Duck" ? "duck" : "same",
          differs: a.size !== b.size || sa.w !== sb.w || sa.h !== sb.h, moves: 0,
        });
        continue;
      }
      const order = arrange(at, which);
      const i = order.findIndex((o) => o.id === t.id);
      const pl = after.find((p) => p.tile.id === t.id)!;
      const grid = placeTiles(arrange(prev, which), cols(which)).grid;
      let empty = pl.row + pl.h <= grid.length;
      for (let r = pl.row; r < pl.row + pl.h && empty; r++) for (let c = pl.col; c < pl.col + pl.w && empty; c++) empty = !grid[r]?.[c];
      const unit = GRID_COLS[which] / cols(which);
      comes.push({
        kind: "starts", tile, from, standIn: null, moves: 0,
        place: { n: i + 1, ...(i > 0 ? { after: order[i - 1] } : {}), ...(empty ? { hole: { row: Math.floor(pl.row / ROW_UNITS) + 1, col: Math.floor(pl.col / unit) + 1 } } : {}) },
      });
    }
    // tiles on the board before and gone now, with no successor in their place: they end
    for (const t of prev) {
      if (ids.has(t.id) || preds.has(t.id) || !byId.has(t.id)) continue;
      const tile = byId.get(t.id)!;
      // a chain: the tile in a predecessor's place ends; its successor (if any) is a "replaces" row
      const next = tile.successor ? at.find((s) => s.id === tile.successor) : undefined;
      if (next) continue;
      comes.push({ kind: "ends", tile, from, standIn: null, end: onEndOf(tile), moves: 0 });
    }
    const n = moved(before, after, new Set(comes.map((c) => c.tile.id)));
    for (const c of comes) out.push({ ...c, moves: n });
    prev = at;
  }
  return out;
}

/** Settings keys that name a tile, per type (the first one set wins); others: the generic list. */
const IDENT: Record<string, string[]> = {
  Name: ["name"], NextStop: ["place", "status"], WorkingOn: ["status", "text"], Duck: ["line"], FeaturedPaper: ["headline"],
  MyPhoto: ["caption", "alt"], Unsplash: ["caption"],
};
const GENERIC = ["title", "label", "headline", "name", "place", "status", "text", "line", "city", "caption"];
const cut = (s: string, n = 40) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** A tile by its own name: "Working on: Arrived" (the type, then its title or label); the type alone when it has none. */
export function tileLabel(t: TileRec): string {
  const s = (t.settings ?? {}) as Record<string, unknown>;
  const own = t.type === "Text" ? previewLine(t) : [...(IDENT[t.type] ?? []), ...GENERIC].map((k) => s[k]).find((v) => typeof v === "string" && v.trim());
  const name = tileName(t);
  return own ? `${name}: ${cut(String(own).trim())}` : name;
}

/** "wide" */
const sizeOf = (t: TileRec, which: LayoutName) => slotOf(t, which).size;
const moves = (n: number, why = "") => (n === 0 ? "nothing else moves" : `${n} other ${n === 1 ? "tile moves" : "tiles move"}${why}`);

/** What takes the place of a tile that ends, in words ("a blank navy block takes its place"). */
export function endText(t: TileRec, how: OnEnd = onEndOf(t)): string {
  if (how === "duck") return "the duck takes its place (same size)";
  if (how === "none") return "nothing takes its place; the tiles after it move up";
  const c = tileColour(t);
  return `a blank ${c === "photo" ? "light" : c} tile takes its place (same size)`;
}

/** The sentence of a row, after the tile's name and size: what happens on that date. */
export function comingText(c: Coming, which: LayoutName): string {
  if (c.kind === "replaces") {
    const r = c.replaces!;
    return `replaces ${tileLabel(r)} (${sizeOf(r, which)})${c.differs ? "" : "; nothing else moves"}.`;
  }
  if (c.kind === "ends") return `ends: ${endText(c.tile, c.end)}${c.end === "none" ? ` (${moves(c.moves)})` : "; nothing else moves"}.`;
  const p = c.place!;
  const after = p.after ? `, after ${tileLabel(p.after)}` : " (first)";
  if (p.hole && c.moves === 0) return `starts: it fills the gap at row ${p.hole.row}, column ${p.hole.col}; nothing else moves.`;
  return `starts at place ${p.n}${after}; ${c.moves === 0 ? "nothing else moves" : moves(c.moves)}.`;
}

/** The one-line note of a successor of another size (with "Match the size"). */
export function sizeNote(c: Coming, which: LayoutName): string {
  const r = c.replaces!;
  return `The sizes differ (${sizeOf(c.tile, which)} for ${sizeOf(r, which)}). The duck stands in until you publish after that date.`;
}

/** One pending write: new fields for a tile, its removal, or (Undo) taking a removal back. */
export type Edit = { id: string; fields?: Record<string, unknown>; remove?: true };

/** A "Remove from queue" choice. */
export type QueueAction = {
  label: string;
  /** what it does, in one sentence (shown under the button and in the toast) */
  done: string;
  edits: Edit[];
  /** the edits that put it back; undefined when it cannot (a New tile is deleted) */
  undo?: Edit[];
  /** asked first (only when a tile goes) */
  confirm?: string;
};

const isNew = (t: TileRec) => t.published == null;
const removeTile = (t: TileRec): { edit: Edit; undo?: Edit } =>
  ({ edit: { id: t.id, remove: true }, ...(isNew(t) ? {} : { undo: { id: t.id, fields: { unpublish: false } } }) });

/** The end of a tile: its show_until, or a Countdown that hides after its day. */
function endEdit(t: TileRec): { fields: Record<string, unknown>; back: Record<string, unknown> } {
  if (t.show_until) return { fields: { show_until: "" }, back: { show_until: t.show_until } };
  // a Countdown that hides after its day: show the text after the day (the default) instead
  return { fields: { settings: { ...(t.settings ?? {}), after: "text" } }, back: { settings: structuredClone(t.settings ?? {}) } };
}

/** The confirm text before a tile goes: a New tile is deleted now, a live one leaves when you publish. */
const goneAsk = (t: TileRec, name: string) =>
  isNew(t) ? `Delete ${name}? You cannot undo this.` : `Remove ${name}? It leaves the site when you publish.`;

/** The "Remove from queue" choices of a row, as pending edits with their Undo. */
export function queueActions(c: Coming): QueueAction[] {
  const t = c.tile;
  const name = tileLabel(t);
  if (c.kind === "replaces") {
    const r = c.replaces!;
    const unlink: Edit = { id: r.id, fields: { successor: "" } };
    const relink: Edit = { id: r.id, fields: { successor: t.id } };
    const gone = removeTile(t);
    return [
      {
        label: "Cancel replacement",
        done: `${name} no longer replaces ${tileLabel(r)}.`,
        edits: [unlink], undo: [relink],
      },
      {
        label: `Cancel and remove ${name}`,
        done: gone.undo ? `${name} removed. It leaves the site when you publish.` : `${name} deleted.`,
        edits: [unlink, gone.edit], undo: gone.undo ? [relink, gone.undo] : undefined,
        confirm: goneAsk(t, name),
      },
    ];
  }
  if (c.kind === "starts") {
    const gone = removeTile(t);
    return [
      { label: "Cancel start date", done: `Start date cancelled. ${name} shows when you publish.`,
        edits: [{ id: t.id, fields: { show_from: "" } }], undo: [{ id: t.id, fields: { show_from: t.show_from } }] },
      { label: "Remove tile", done: gone.undo ? `${name} removed. It leaves the site when you publish.` : `${name} deleted.`, edits: [gone.edit], undo: gone.undo ? [gone.undo] : undefined,
        confirm: goneAsk(t, name) },
    ];
  }
  const e = endEdit(t);
  return [{ label: "Cancel end date", done: `End date cancelled for ${name}.`, edits: [{ id: t.id, fields: e.fields }], undo: [{ id: t.id, fields: e.back }] }];
}

/**
 * "Match the size of <predecessor>": the successor gets the predecessor's size and span on this
 * layout (its position stays), so it stands in place at once in the browser and nothing moves.
 * null when the successor's type has no such size.
 */
export function matchSize(c: Coming, which: LayoutName): { edit: Edit; undo: Edit } | null {
  const r = c.replaces;
  if (!r) return null;
  const { size, span } = slotOf(r, which);
  if (!REGISTRY[c.tile.type]?.sizes.includes(size)) return null;
  return {
    edit: { id: c.tile.id, fields: layoutFields(withSlot(c.tile, which, { size, span })) },
    undo: { id: c.tile.id, fields: layoutFields(withSlot(c.tile, which, {})) },
  };
}

/**
 * "Not on the board now": why a tile is off the board, in the same words as "Coming up" (its row
 * there, when it has one), with the same choices.
 */
export function offText(t: TileRec, tiles: TileRec[], now: Date, row?: Coming, which: LayoutName = "desktop"): string {
  if (t.unpublish) return "leaves the site when you publish";
  if (row) return `${day(row.from)}: ${comingText(row, which)}`;
  const pred = tiles.find((o) => o.successor === t.id && !o.unpublish);
  if (pred) return `replaces ${tileLabel(pred)}, which has no end date`;
  if (t.show_from && msOf(t.show_from) > now.getTime()) return `starts ${day(t.show_from)}`;
  const u = untilOf(t);
  if (u && msOf(u) <= now.getTime()) return `ended ${day(u)}: ${endText(t)}`;
  return "hidden";
}
