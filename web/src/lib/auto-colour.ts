/**
 * Auto colour (plan docs/plans/done/2026-12-06-auto-colour.md; decisions "Auto colour"): colours one
 * layout's board by the Bands rules. Pure functions; the admin board uses them (no site page
 * imports this file, so it adds nothing to the site's pages).
 *
 *   autoColour(places, opts)   the colours of suggestion `seed` for the placed tiles of one layout
 *   successorColours(...)      a queued successor takes the colour of its predecessor
 *   ruleReport(...)            the hard rules a colouring breaks, and its numbers
 *
 * Model: the board splits into strips (horizontal slices that no tile crosses). A band is one
 * strip, or two strips on top of each other with the same block edges (a stacked pair). A band
 * takes one colour, or it is a split row (a strong part and a quiet part side by side). A dynamic
 * programme over the strip edges finds the best colouring: hard rules cost HARD each, then the
 * strong share, then the change from the current colours, then the style terms. The change term is
 * a distance between colourings, so a second run on the result keeps the result.
 */
import type { LayoutName, Tile, TilePick } from "./pb";
import { TILE_COLOURS, isTileColour, tileColour, type TileColour } from "./tiles";
import { isPhotoType, photoInstant } from "./photo-type";

export type AutoStyle = "bands" | "split" | "calm";
export const AUTO_STYLES: { id: AutoStyle; label: string; hint: string }[] = [
  { id: "bands", label: "Bands", hint: "Full rows in one colour, one split row" },
  { id: "split", label: "Split", hint: "More rows with a strong half and a quiet half" },
  { id: "calm", label: "Calm", hint: "Mostly quiet, a yellow Name band, about a third strong" },
];

/** A placed tile (tiles.ts Place): grid cells, desktop 12 columns, phone 2; a grid row is half a board row. */
export interface AutoPlace {
  tile: TilePick<"id" | "type" | "settings">;
  row: number;
  col: number;
  w: number;
  h: number;
}

export interface AutoOptions {
  which: LayoutName;
  style: AutoStyle;
  /** The suggestion to show: 0 = the best; wraps round the list. */
  seed?: number;
}

export interface AutoStats {
  bands: number;
  splits: number;
  /** strong (yellow + navy) area / board area, 0..1 */
  strong: number;
  yellow: number;
  navy: number;
  /** most navy bands that fit fully inside one viewport height */
  navyPerScreen: number;
}

export interface AutoResult {
  /** a colour for every tile that has a flat colour (free and fixed tiles); neutral tiles are left out */
  colours: Record<string, TileColour>;
  /** the ids whose colour differs from the current one */
  changed: string[];
  /** the bands, top to bottom, as tile ids */
  bands: string[][];
  stats: AutoStats;
  /** the hard rules the result breaks (empty: none) */
  breaks: string[];
  /** one line for the owner */
  line: string;
  /** the shown suggestion and the number of suggestions */
  index: number;
  count: number;
}

const HARD = 1000;
const SHARE_WEIGHT = 400;
const CHANGE_WEIGHT = 20;
const DIVERSE = 0.1;
const KEEP = 12;
const PER_KEY = 3;
/** Bands: the cost of a board with no split row (Bands prefers one). */
const NO_SPLIT = 10;
/** A band with two free colours that do not make a split row (yellow beside navy, grey beside white). */
const MIXED = 6;
/** Viewport height and grid row height in px at the board's reference width (desktop 1440, phone 390). */
export const VIEW_PX: Record<LayoutName, number> = { desktop: 900, phone: 844 };
export const ROW_PX: Record<LayoutName, number> = { desktop: 135, phone: 95 };
export const SHARE: Record<AutoStyle, [number, number]> = { bands: [0.4, 0.55], split: [0.4, 0.55], calm: [0.25, 0.35] };

// colours as small numbers: 0 yellow, 1 navy, 2 light, 3 white; -1 neutral (no flat colour)
const C: TileColour[] = TILE_COLOURS;
const Y = 0, N = 1, L = 2, W = 3;
const strong = (c: number) => c === Y || c === N;
const quiet = (c: number) => c === L || c === W;
const ci = (c: TileColour | "photo") => (c === "photo" ? -1 : C.indexOf(c));

/** Tile types that stay off navy: the red rule of Blood, and Works and Posts (their title line was red until
 *  2026-12-26; the rule stays so that no board changes colour by itself). */
const RED_TYPES = new Set(["Works", "Posts", "Blood"]);
/** A tile with a red mark that may not sit on navy: the types above. The live dot may: on navy it has a
 *  white ring (tiles.css; owner 2026-12-06), so live tiles can be navy. */
export const isRed = (t: TilePick<"type" | "settings">) => RED_TYPES.has(t.type);
/** A pinned colour: the owner set it by hand (Inspector colour buttons). */
export const isPinned = (t: TilePick<"settings">) => t.settings?.colour_pin === true && isTileColour(t.settings?.colour);

type Kind = { kind: "neutral" } | { kind: "fixed"; colour: number } | { kind: "free" };
/**
 * How auto colour treats a tile: neutral (no flat colour: an untinted full-bleed photo, a filler or
 * a "When it ends" block), fixed (a pinned tile keeps its colour; an instant photo is white; a
 * tinted full-bleed photo keeps its colour) or free. A portrait is free: its colour is the paper.
 */
export function kindOf(t: TilePick<"type" | "settings">): Kind {
  if (t.settings?.filler !== undefined) return { kind: "neutral" };
  const now = tileColour(t);
  if (now === "photo") return { kind: "neutral" };
  if (isPinned(t)) return { kind: "fixed", colour: ci(now) };
  if (isPhotoType(t.type)) {
    const portrait = t.type === "MyPhoto" && t.settings?.source === "portrait";
    if (!portrait) return { kind: "fixed", colour: photoInstant(t.type, t.settings) ? W : ci(now) };
  }
  return { kind: "free" };
}

interface Cell { i: number; row: number; col: number; w: number; h: number; area: number; now: number; kind: Kind; red: boolean; name: boolean }
interface Band { id: number; from: number; to: number; top: number; bottom: number; tiles: number[]; options: Option[] }
interface Option { colours: Map<number, number>; mixed: boolean; yellow: number; navy: number; change: number; hard: number; split: boolean; side: "L" | "R" | ""; navyBand: boolean; strongBand: boolean; yellowBand: boolean }

/** Strip edges: tile tops and bottoms that no tile crosses, top to bottom. */
function stripEdges(cells: Cell[]): number[] {
  const ys = [...new Set(cells.flatMap((c) => [c.row, c.row + c.h]))].sort((a, b) => a - b);
  return ys.filter((y) => !cells.some((c) => c.row < y && y < c.row + c.h));
}

/** The blocks of a region: groups of tiles between x edges that no tile of the region crosses. */
function blocksOf(cells: Cell[]): { x0: number; x1: number; tiles: number[] }[] {
  const xs = [...new Set(cells.flatMap((c) => [c.col, c.col + c.w]))].sort((a, b) => a - b);
  const edges = xs.filter((x) => !cells.some((c) => c.col < x && x < c.col + c.w));
  const out: { x0: number; x1: number; tiles: number[] }[] = [];
  for (let k = 0; k + 1 < edges.length; k++) {
    const tiles = cells.filter((c) => c.col >= edges[k] && c.col + c.w <= edges[k + 1]).map((c) => c.i);
    if (tiles.length) out.push({ x0: edges[k], x1: edges[k + 1], tiles });
  }
  return out;
}

const sameBlocks = (a: { x0: number; x1: number }[], b: { x0: number; x1: number }[]) =>
  a.length === b.length && a.every((x, k) => x.x0 === b[k].x0 && x.x1 === b[k].x1);

/** Strong colour on one side of a vertical line, quiet on the other (neutral tiles left out): "L" / "R" = the strong side, "" = not a split row. */
function splitSide(cells: Cell[], colours: Map<number, number>): "L" | "R" | "" {
  const coloured = cells.filter((c) => (colours.get(c.i) ?? -1) >= 0);
  const set = [...new Set(coloured.map((c) => colours.get(c.i)!))];
  if (set.length !== 2 || strong(set[0]) === strong(set[1])) return "";
  const s = set.find(strong)!;
  const sx = coloured.filter((c) => colours.get(c.i) === s);
  const qx = coloured.filter((c) => colours.get(c.i) !== s);
  const sR = Math.max(...sx.map((c) => c.col + c.w)), sL = Math.min(...sx.map((c) => c.col));
  const qR = Math.max(...qx.map((c) => c.col + c.w)), qL = Math.min(...qx.map((c) => c.col));
  if (sR <= qL) return "L";
  if (qR <= sL) return "R";
  return "";
}

function makeOptions(cells: Cell[], band: number[], total: number): Option[] {
  const mine = band.map((i) => cells[i]);
  const blocks = blocksOf(mine);
  const plans: number[][] = [];
  for (const c of [Y, N, L, W]) plans.push(blocks.map(() => c));
  // splits: every pair of two colours; a pair that is not strong + quiet costs MIXED (makeOptions callers add it)
  for (let k = 1; k < blocks.length; k++) {
    for (const a of [Y, N, L, W]) for (const b of [Y, N, L, W]) if (a !== b) plans.push(blocks.map((_, j) => (j < k ? a : b)));
  }
  const seen = new Set<string>();
  const out: Option[] = [];
  for (const plan of plans) {
    const colours = new Map<number, number>();
    blocks.forEach((b, j) => b.tiles.forEach((i) => {
      const k = cells[i].kind;
      colours.set(i, k.kind === "free" ? plan[j] : k.kind === "fixed" ? k.colour : -1);
    }));
    const sig = band.map((i) => colours.get(i)).join(",");
    if (seen.has(sig)) continue;
    seen.add(sig);
    let yellow = 0, navy = 0, change = 0, hard = 0;
    for (const c of mine) {
      const v = colours.get(c.i)!;
      if (v === Y) yellow += c.area;
      if (v === N) navy += c.area;
      if (v >= 0 && v !== c.now) change += c.area;
      if (c.kind.kind === "free" && c.red && v === N) hard++;
      if (c.kind.kind === "free" && c.name && v !== Y) hard++;
    }
    const vals = mine.map((c) => colours.get(c.i)!);
    // two colours side by side that do not make a split row (yellow beside navy, grey beside white): allowed in a band, not wanted
    const free = new Set(mine.filter((c) => c.kind.kind === "free").map((c) => colours.get(c.i)!));
    const mixed = free.size > 1 && !([...free].length === 2 && strong([...free][0]) !== strong([...free][1]));
    out.push({
      colours, yellow, navy, change: change / total, hard, mixed, split: false, side: splitSide(mine, colours),
      navyBand: vals.includes(N), strongBand: vals.some(strong), yellowBand: vals.includes(Y),
    });
    out[out.length - 1].split = out[out.length - 1].side !== "";
  }
  return out;
}

/** Hard cost of the edges between a band above and a band below (same colour, or grey beside white). */
function edgeCost(pairs: [number, number][], cells: Cell[], above: Map<number, number>, below: Map<number, number>): number {
  let n = 0;
  for (const [a, b] of pairs) {
    const x = above.get(a) ?? -1, y = below.get(b) ?? -1;
    if (x < 0 || y < 0) continue;
    if (cells[a].kind.kind === "fixed" && cells[b].kind.kind === "fixed") continue;
    if (x === y || (quiet(x) && quiet(y))) n++;
  }
  return n;
}

function cellsOf(places: AutoPlace[]): Cell[] {
  return places.map((p, i) => {
    const now = tileColour(p.tile);
    return {
      i, row: p.row, col: p.col, w: p.w, h: p.h, area: p.w * p.h, now: ci(now), kind: kindOf(p.tile),
      red: isRed(p.tile), name: p.tile.type === "Name",
    };
  });
}

interface Entry { cost: number; change: number; prev: Entry | null; band: Band | null; opt: number; splits: number; side: string; navyTop: number; yellow: number; navy: number }

/** The bands of the board and the edge pairs between strips. */
function structure(cells: Cell[]) {
  const edges = stripEdges(cells);
  const strip = (k: number) => cells.filter((c) => c.row >= edges[k] && c.row + c.h <= edges[k + 1]);
  const stripBlocks = edges.slice(0, -1).map((_, k) => blocksOf(strip(k)));
  // touching pairs at each strip edge: [tile above, tile below]
  const pairsAt = new Map<number, [number, number][]>();
  for (const y of edges) {
    const up = cells.filter((c) => c.row + c.h === y);
    const down = cells.filter((c) => c.row === y);
    const pairs: [number, number][] = [];
    for (const a of up) for (const b of down) if (Math.min(a.col + a.w, b.col + b.w) > Math.max(a.col, b.col)) pairs.push([a.i, b.i]);
    pairsAt.set(y, pairs);
  }
  return { edges, strip, stripBlocks, pairsAt };
}

interface Found { colours: Map<number, number>; cost: number; change: number; bands: Band[] }

function search(cells: Cell[], which: LayoutName, style: AutoStyle): Found[] {
  const total = cells.reduce((s, c) => s + c.area, 0) || 1;
  const { edges, strip, stripBlocks, pairsAt } = structure(cells);
  const last = edges.length - 1;
  const px = ROW_PX[which], view = VIEW_PX[which];
  const nameCell = cells.find((c) => c.name && c.kind.kind !== "neutral");
  // candidate bands from each edge: one strip, or a stacked pair
  let bandId = 0;
  const from: Band[][] = edges.map(() => []);
  for (let k = 0; k < last; k++) {
    const one = strip(k).map((c) => c.i);
    if (one.length) from[k].push({ id: bandId++, from: k, to: k + 1, top: edges[k], bottom: edges[k + 1], tiles: one, options: makeOptions(cells, one, total) });
    if (k + 2 <= last && stripBlocks[k].length && sameBlocks(stripBlocks[k], stripBlocks[k + 1])) {
      const two = [...one, ...strip(k + 1).map((c) => c.i)];
      from[k].push({ id: bandId++, from: k, to: k + 2, top: edges[k], bottom: edges[k + 2], tiles: two, options: makeOptions(cells, two, total) });
    }
  }
  const footerTiles = cells.filter((c) => c.row + c.h === edges[last] && c.kind.kind === "free").map((c) => c.i);
  const states: Map<string, Entry[]>[] = edges.map(() => new Map());
  states[0].set("start", [{ cost: 0, change: 0, prev: null, band: null, opt: -1, splits: 0, side: "", navyTop: -1, yellow: 0, navy: 0 }]);
  const better = (a: Entry, b: Entry) => a.cost - b.cost || a.change - b.change;
  for (let k = 0; k < last; k++) {
    // an empty full-width row (no tile in the strip): every result goes on past it unchanged
    if (!stripBlocks[k].length) {
      for (const [key, list] of states[k]) states[k + 1].set(key, [...(states[k + 1].get(key) ?? []), ...list].sort(better).slice(0, PER_KEY));
      states[k] = new Map();
      continue;
    }
    // a partial result that already breaks a hard rule more than the best one does is dropped: hard
    // costs never go down, so it can only win on a board where every result breaks a rule
    let floor = Infinity;
    for (const list of states[k].values()) for (const e of list) floor = Math.min(floor, e.cost);
    for (const list of states[k].values()) {
      for (const e of list) {
        if (e.cost > floor + HARD / 2) continue;
        const prevOpt = e.band ? e.band.options[e.opt] : null;
        for (const band of from[k]) {
          const pairs = pairsAt.get(band.top) ?? [];
          band.options.forEach((o, oi) => {
            let cost = e.cost + o.hard * HARD + o.change * CHANGE_WEIGHT + (o.mixed ? MIXED : 0);
            if (prevOpt) cost += edgeCost(pairs, cells, prevOpt.colours, o.colours) * HARD;
            if (k === 0 && !o.yellowBand && band.tiles.some((i) => cells[i].kind.kind === "free")) cost += HARD;
            let navyTop = e.navyTop;
            if (o.navyBand) {
              if (navyTop >= 0 && (band.bottom - navyTop) * px <= view) cost += HARD;
              navyTop = band.top;
            }
            let splits = e.splits, side = e.side;
            if (o.split) {
              if (style === "bands" && splits >= 1) cost += 2;
              if (style === "split") { if (splits < 3) cost -= 3; if (side === o.side) cost += 2; }
              splits = Math.min(splits + 1, 3);
              side = o.side;
            }
            if (style === "calm" && o.strongBand && !(nameCell && band.tiles.includes(nameCell.i))) cost += 2;
            const next: Entry = { cost, change: e.change + o.change, prev: e, band, opt: oi, splits, side, navyTop, yellow: e.yellow + o.yellow, navy: e.navy + o.navy };
            const key = `${band.id}|${oi}|${navyTop}|${next.yellow}|${next.navy}|${splits}|${side}`;
            const at = states[band.to];
            const have = at.get(key);
            if (!have) { at.set(key, [next]); return; }
            if (have.length >= PER_KEY && better(next, have[have.length - 1]) >= 0) return;
            have.push(next);
            have.sort(better);
            if (have.length > PER_KEY) have.pop();
          });
        }
      }
    }
    states[k] = new Map(); // free the memory of a finished edge
  }
  const [lo, hi] = SHARE[style];
  const out: Found[] = [];
  for (const list of states[last].values()) {
    for (const e of list) {
      const o = e.band!.options[e.opt];
      let cost = e.cost;
      for (const i of footerTiles) if (o.colours.get(i) === N) cost += HARD;
      const s = (e.yellow + e.navy) / total;
      cost += SHARE_WEIGHT * Math.max(0, lo - s, s - hi);
      if (e.navy >= e.yellow && e.navy > 0) cost += HARD;
      if (style === "bands" && e.splits === 0) cost += NO_SPLIT;
      if (style === "split" && e.splits === 0) cost += HARD;
      const colours = new Map<number, number>();
      const bands: Band[] = [];
      for (let x: Entry | null = e; x && x.band; x = x.prev) {
        bands.unshift(x.band);
        for (const [i, c] of x.band.options[x.opt].colours) colours.set(i, c);
      }
      out.push({ colours, cost, change: e.change, bands });
    }
  }
  const sig = (f: Found) => cells.map((c) => f.colours.get(c.i) ?? -1).join("");
  out.sort((a, b) => a.cost - b.cost || a.change - b.change || (sig(a) < sig(b) ? -1 : sig(a) > sig(b) ? 1 : 0));
  return out;
}

/** The area where two colourings differ, as a share of the board. */
function distance(cells: Cell[], a: Map<number, number>, b: Map<number, number>, total: number): number {
  return cells.reduce((s, c) => s + ((a.get(c.i) ?? -1) !== (b.get(c.i) ?? -1) ? c.area : 0), 0) / total;
}

/**
 * The hard rules that a colouring breaks, and its numbers. `bands` is the band partition (tile ids
 * per band, top to bottom). Edges between two fixed tiles do not count (auto colour cannot change them).
 */
export function ruleReport(places: AutoPlace[], colours: Record<string, TileColour>, bands: string[][], which: LayoutName, style: AutoStyle): { breaks: string[]; stats: AutoStats } {
  const cells = cellsOf(places);
  const total = cells.reduce((s, c) => s + c.area, 0) || 1;
  const idx = new Map(places.map((p, i) => [p.tile.id, i]));
  const col = new Map<number, number>();
  for (const c of cells) col.set(c.i, c.kind.kind === "neutral" ? -1 : ci(colours[places[c.i].tile.id] ?? C[c.now] ?? "light"));
  const bandOf = new Map<number, number>();
  bands.forEach((b, k) => b.forEach((id) => bandOf.set(idx.get(id)!, k)));
  const breaks: string[] = [];
  const name = (i: number) => places[i].tile.type;
  const fixed = (i: number) => cells[i].kind.kind === "fixed";
  for (const c of cells) {
    const v = col.get(c.i)!;
    if (c.kind.kind === "free" && c.red && v === N) breaks.push(`red mark on navy (${name(c.i)})`);
    if (c.kind.kind === "free" && c.name && v !== Y) breaks.push("Name is not yellow");
  }
  for (const a of cells) for (const b of cells) {
    if (a.i >= b.i || bandOf.get(a.i) === bandOf.get(b.i)) continue;
    const x = col.get(a.i)!, y = col.get(b.i)!;
    if (x < 0 || y < 0 || (fixed(a.i) && fixed(b.i))) continue;
    const v = a.row + a.h === b.row || b.row + b.h === a.row ? Math.min(a.col + a.w, b.col + b.w) > Math.max(a.col, b.col) : false;
    const h = a.col + a.w === b.col || b.col + b.w === a.col ? Math.min(a.row + a.h, b.row + b.h) > Math.max(a.row, b.row) : false;
    if (!v && !h) continue;
    if (x === y) breaks.push(`same colour across bands (${name(a.i)}, ${name(b.i)})`);
    else if (quiet(x) && quiet(y)) breaks.push(`grey beside white across bands (${name(a.i)}, ${name(b.i)})`);
  }
  const bottom = Math.max(0, ...cells.map((c) => c.row + c.h));
  for (const c of cells) if (c.row + c.h === bottom && c.kind.kind === "free" && col.get(c.i) === N) breaks.push(`navy beside the navy footer (${name(c.i)})`);
  let yellow = 0, navy = 0;
  for (const c of cells) { if (col.get(c.i) === Y) yellow += c.area; if (col.get(c.i) === N) navy += c.area; }
  if (navy > 0 && navy >= yellow) breaks.push("navy area is not less than yellow area");
  const geo = bands.map((b) => {
    const cs = b.map((id) => cells[idx.get(id)!]);
    return { top: Math.min(...cs.map((c) => c.row)), bottom: Math.max(...cs.map((c) => c.row + c.h)), cs };
  });
  if (geo[0] && geo[0].cs.some((c) => c.kind.kind === "free") && !geo[0].cs.some((c) => col.get(c.i) === Y)) breaks.push("the first band has no yellow");
  const navyBands = geo.filter((g) => g.cs.some((c) => col.get(c.i) === N));
  let navyPerScreen = 0;
  for (const a of navyBands) {
    const n = navyBands.filter((b) => b.top >= a.top && (b.bottom - a.top) * ROW_PX[which] <= VIEW_PX[which]).length;
    navyPerScreen = Math.max(navyPerScreen, n);
  }
  if (navyPerScreen > 1) breaks.push(`${navyPerScreen} navy bands in one screen`);
  const splits = geo.filter((g) => splitSide(g.cs, col) !== "").length;
  if (style === "split" && splits === 0) breaks.push("no split row");
  return { breaks, stats: { bands: bands.length, splits, strong: (yellow + navy) / total, yellow: yellow / total, navy: navy / total, navyPerScreen } };
}

/** One search per placed board and style: Next only picks another kept result (the admin's layout() keeps one places array per board). */
const memo = new WeakMap<AutoPlace[], Map<string, Found[]>>();

const pct = (x: number) => `${Math.round(x * 100)} %`;

/**
 * Suggestion `seed` (0 = the best) for the placed tiles of one layout (the board as it shows now:
 * layout.ts layout(), so a queued successor is not an input). Pinned tiles keep their colour.
 */
export function autoColour(places: AutoPlace[], opts: AutoOptions): AutoResult {
  const { which, style } = opts;
  const cells = cellsOf(places);
  const total = cells.reduce((s, c) => s + c.area, 0) || 1;
  let byStyle = memo.get(places);
  if (!byStyle) memo.set(places, (byStyle = new Map()));
  const memoKey = `${which}|${style}`;
  let kept = byStyle.get(memoKey);
  if (!kept) {
    const found = search(cells, which, style);
    kept = [];
    // only results that break no more hard rules than the best one
    const best = found[0]?.cost ?? 0;
    for (const f of found) {
      if (kept.length >= KEEP || f.cost > best + HARD / 2) break;
      if (kept.every((k) => distance(cells, k.colours, f.colours, total) >= DIVERSE)) kept.push(f);
    }
    byStyle.set(memoKey, kept);
  }
  const count = kept.length;
  const index = count ? (((opts.seed ?? 0) % count) + count) % count : 0;
  const pick = kept[index];
  const colours: Record<string, TileColour> = {};
  const changed: string[] = [];
  const bands = pick ? pick.bands.map((b) => b.tiles.map((i) => places[i].tile.id)) : [];
  if (pick) for (const c of cells) {
    const v = pick.colours.get(c.i) ?? -1;
    if (v < 0) continue;
    const id = places[c.i].tile.id;
    colours[id] = C[v];
    if (v !== c.now) changed.push(id);
  }
  const { breaks, stats } = ruleReport(places, colours, bands, which, style);
  const label = AUTO_STYLES.find((s) => s.id === style)!.label;
  const [lo, hi] = SHARE[style];
  // outside the target: no result that keeps the other rules scores better (pins, photos, red marks)
  const share = `strong ${pct(stats.strong)}${stats.strong > hi + 1e-9 || stats.strong < lo - 1e-9 ? ` (target ${Math.round(lo * 100)}-${pct(hi)})` : ""}`;
  const parts = [
    `${label}: ${stats.bands} bands (${stats.splits} split)`, share, `navy ${stats.navyPerScreen} per screen`,
    changed.length ? `${changed.length} tile${changed.length === 1 ? "" : "s"} change` : "no change",
  ];
  const line = parts.join(", ") + (breaks.length ? `. Breaks: ${breaks.join("; ")}.` : ".");
  return { colours, changed, bands, stats, breaks, line, index, count };
}

/**
 * Colours for queued successors: a successor (`successor` of a record in `colours`, on the same
 * layout) takes its predecessor's colour, along a chain, unless it is pinned. Returns only the
 * successors whose colour this sets.
 */
export function successorColours(records: TilePick<"id" | "type" | "settings" | "successor">[], colours: Record<string, TileColour>): Record<string, TileColour> {
  const byId = new Map(records.map((r) => [r.id, r]));
  const out: Record<string, TileColour> = {};
  for (const [id, c] of Object.entries(colours)) {
    const seen = new Set([id]);
    for (let r = byId.get(id); r?.successor && byId.has(r.successor) && !seen.has(r.successor); r = byId.get(r.successor)) {
      seen.add(r.successor);
      const s = byId.get(r.successor)!;
      if (isPinned(s) || r.successor in colours) break;
      out[s.id] = c;
    }
  }
  return out;
}
