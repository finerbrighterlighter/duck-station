/**
 * Home board: the tiles as the site draws them, placed by the site's own rules, and the
 * controls above them.
 *
 * Owner request 2026-12-03 ("deterministic board"): two layers.
 *   1. The stage (Stage.tsx): an iframe at the site's reference width (Desktop 1440 or
 *      1920 px, Phone 390 px) with the site's tile CSS and look-alike tiles (TileView.tsx),
 *      scaled to fit. Row heights, fonts, colours, photos, split-flaps and lists are the
 *      site's at that width. It updates on every render, so an inspector edit shows at once.
 *   2. The board (this file): one transparent block per tile on the same grid (12 grid
 *      columns on Desktop, 2 on Phone, a grid row = half a board row). A block names its
 *      tile (aria-label and a small chip: name, size, span, status), selects it on click,
 *      swaps it with another tile on drag, and resizes it:
 *        - drag the right edge, the bottom edge or the corner handle: the span snaps to
 *          whole grid columns and half rows; the chip shows "7 × 1.5" while dragging; the
 *          other tiles reflow as the site's grid would (placeTiles), empty areas show
 *          dashed; letting go saves the span as a pending change (onResize);
 *        - keyboard: focus a block, Shift+Right / Shift+Left = one column wider / narrower,
 *          Shift+Down / Shift+Up = half a row taller / shorter; it saves after a short pause
 *          or when the focus leaves.
 *      Room to grow (owner report 2026-12-04, "unable to increase the height of the last
 *      row"): the board always ends with one empty board row (ROOM grid rows, "Room to grow"),
 *      so a tile in the last row has space to be dragged taller. While a resize runs, the
 *      scale stays as it was at the start (the fitted board does not shrink under the
 *      pointer), the room moves down with the growing tile, and a drag near the bottom of
 *      the window scrolls the page.
 * Tile templates step 4 (2026-12-04): each Empty rectangle and the "Room to grow" row is a button
 * ("Fill this 3 × 1 hole") that opens the hole picker (onHole, Picker.tsx); a gallery card dragged
 * from the panel (incoming) drops into a hole it fits, onto a tile's edge or onto the end strip (onDropNew).
 * Empty areas show as red dashed blocks with one "Empty" label each; a tile with a warning
 * (tileWarnings) gets an amber outline and a note.
 *
 * UX redesign Q5 (2026-12-03):
 *   - the board opens fitted to the screen; "Real size" shows it at 100 % (scroll sideways);
 *     "Fit" (owner request, 2026-12-03) fits width AND height, but never below the usable
 *     floor of a 44 px grid column (stage.ts fitScale); under the floor it scrolls and the
 *     hint says so. It recomputes on window resize, browser zoom and panel width changes;
 *   - grid lines are on by default: 2 px lines above the tiles, column numbers on top, and
 *     a "Grid lines" button turns them off (kept in localStorage `htb-board-grid`). With the
 *     lines off, they still show while a tile resizes or a swap drag runs;
 *   - a "Labels" button (owner request 2026-12-04) hides the tile chips, so the board shows
 *     the tiles as the site does (kept in localStorage `htb-board-labels`, on by default). The
 *     live span ("7 × 1.5") and the aria-labels stay;
 *   - touch screens always show the resize handles, with 44 px hit areas (home.css).
 *
 * Insert (owner request 2026-12-03): a drag that ends on the outer edge of a tile (the outer
 * 20 %) puts the dragged tile before it (left or top edge) or after it (right or bottom
 * edge); a drag that ends on the middle of a tile swaps the two. The strip under the board
 * puts the tile last. A thick bar on the edge says "Insert at 4"; a swap outlines the whole
 * tile. Touch: press and hold a tile (0.35 s), then drag. Keyboard: Alt and an arrow key
 * moves the focused tile one place (Left or Up: earlier, Right or Down: later).
 */
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import siteCss from "virtual:site-tile-css";
import type { Feeds } from "./now";
import { boardColour, headToneOf, REGISTRY, ROW_UNITS, slotOf, spanOf, tilesOn, type LayoutName, type Place, type TileSpan } from "@site/lib/tiles";
import { plainMd, textParts } from "@site/lib/text-tile";
import { isPinned } from "@site/lib/auto-colour";
import { liveDotOf } from "@site/lib/tile-options";
import { StatusPill } from "../../ui";
import { fmtDay } from "../../ui/date";
import { statusOf } from "../../status";
import { insertPlace, layout, layoutFields, layoutOfColumns, withSlot, type InsertSide, type Rect } from "./layout";
import { fits, holeShape } from "./fit";
import { photoMode, type UnsplashPhoto } from "./photo";
import { isPhotoType } from "@site/lib/photo-type";
import type { NowData } from "./now";
import { Stage } from "./Stage";
import { measureTextFit, sameFit } from "./textFit";
import { useLanguagesLive } from "../../burmese";
import { TileView, type SiteData } from "./TileView";
import { PHONE_WIDTH, fitHint, fitScale, resizeSpan, sameSpan, spanLabel, spanNow, spanStep, stageCss, stageOf } from "./stage";
import { Help } from "../../ui/Help";
import OWNER from "@site/lib/owner.json";
import { merged, settingsOf, type FileRec, type PostRec, type TileRec, type WorkRec } from "../../records";

export const tileName = (t: TileRec) =>
  t.settings?.filler === "end" ? `${t.settings.blank ? "Blank tile" : "Duck"} (in place of an ended tile)` // lib/tiles.ts endHolder
  : t.type === "Works" && settingsOf(t).work ? "Featured paper (old Works tile)" : REGISTRY[t.type]?.label ?? t.type ?? "Tile";

export const day = (iso: string) => fmtDay(iso);

/** What a Text tile is about, in words (a blank tile has nothing to read). */
export function previewLine(t: TileRec): string {
  if (t.type !== "Text") return "";
  const parts = textParts(t.settings);
  if (parts.empty) return "Blank tile";
  if (parts.title) return parts.title;
  if (parts.text) return plainMd(parts.text).slice(0, 60);
  return parts.feed === "posts" ? "Newest post" : "Works count";
}

/** "7 × 1.5": a free span in grid columns × board rows. */
const spanText = (t: TileRec, which: "desktop" | "phone") => {
  const s = slotOf(t, which).span;
  return s ? spanLabel(s) : "";
};

/** Wait after the last Shift+Arrow key press before the new shape is saved. */
const KEY_SAVE_MS = 900;
const FALLBACK_WIDTH = 960;
/** Space kept free under the fitted board (px). */
const BOTTOM_GAP = 16;
/** Empty grid rows under the last tile: one board row of room to grow a last-row tile into. */
export const ROOM = ROW_UNITS;
/** A handle drag this close to the bottom of the window scrolls the page (px). */
const EDGE_SCROLL = 48;

type Props = {
  tiles: TileRec[];
  works?: WorkRec[];
  /** posts records, for the Posts tile and the Text "posts" feed */
  posts?: PostRec[];
  /** files records, for Photo images and post covers */
  files?: FileRec[];
  /** the owner's Unsplash photos (the photos section of GET /api/now), for random Photos */
  unsplash?: UnsplashPhoto[];
  /** step 5: the OpenAlex counts of the last build (GET /api/citations), for Cited by */
  citations?: Record<string, number>;
  /** Hugo tiles (2026-12-05): build feeds and researchers (now.ts loadFeeds) */
  feeds?: Feeds;
  /** more ducks pass: settings.data, for the Name tile duck rules */
  settings?: SiteData["settings"];
  /** now.json (GET /api/now), for Listening, Watching and Reading */
  live?: NowData;
  /** ids of tiles with a warning (tileWarnings) */
  warned?: Set<string>;
  /** "Coming up" (layout.ts comingUp): per tile on the board, the tile that replaces it and when (the "then" badge) */
  then?: Map<string, { name: string; from: string }>;
  columns: 2 | 4;
  /** Desktop reference width (1440 or 1920); Phone is always 390 */
  width?: number;
  now: Date;
  selected?: string;
  onSelect: (id: string) => void;
  onSwap: (dragged: string, target: string) => void;
  /** the board order of the shown layout (movable): for the place an insert gives */
  order?: TileRec[];
  /** insert `dragged` before or after `target` (null: last) */
  onInsert?: (dragged: string, target: string | null, side: InsertSide) => void;
  /** Alt+Arrow on a focused tile: one place earlier (-1) or later (1) */
  onStep?: (id: string, dir: 1 | -1) => void;
  /** a new span for a tile in the shown layout (a drag or Shift+Arrow resize ended) */
  onResize?: (id: string, span: TileSpan) => Promise<unknown> | void;
  /** a resize in progress (null: none): the inspector's Show list follows the span at once */
  onLive?: (live: { id: string; span: TileSpan } | null) => void;
  /** a click or tap on an Empty area or on "Room to grow" (tile templates step 4: the hole picker) */
  onHole?: (rect: Rect, el: HTMLElement, room: boolean) => void;
  /** a gallery card dragged over the board (desktop): its template type; null: none */
  incoming?: { type: string; label: string } | null;
  /** that card was dropped: into a hole (rect), or before / after a tile (null: last) */
  onDropNew?: (to: { hole: Rect; room: boolean } | { target: string | null; side: InsertSide }) => void;
  /** Text tiles that do not fit on this board (textFit.ts), after each render: tile id -> sentence */
  onFit?: (fit: Map<string, string>) => void;
  /** Auto colour preview: the tiles whose colour changes (a dashed outline) */
  marked?: Set<string>;
  /** the lock on a pinned tile (settings.colour_pin): unpin it */
  onUnpin?: (id: string) => void;
};

const GRID_KEY = "htb-board-grid";
const readGrid = () => {
  try { return localStorage.getItem(GRID_KEY) !== "off"; } catch { return true; }
};
const writeGrid = (on: boolean) => {
  try { localStorage.setItem(GRID_KEY, on ? "on" : "off"); } catch { /* storage off */ }
};
/** The tile chips (name, size, span, status): on by default; off shows the tiles as the site. */
const LABELS_KEY = "htb-board-labels";
const readLabels = () => {
  try { return localStorage.getItem(LABELS_KEY) !== "off"; } catch { return true; }
};
const writeLabels = (on: boolean) => {
  try { localStorage.setItem(LABELS_KEY, on ? "on" : "off"); } catch { /* storage off */ }
};

type Live = { id: string; span: TileSpan; start: TileSpan };
/** Where a drag would drop: a tile's middle (swap), one of its edges (insert), or the end strip. */
type Target = { id: string | null; side: InsertSide | "swap"; edge?: "l" | "r" | "t" | "b" };
/** The outer part of a tile that inserts in place of swapping. */
const EDGE = 0.2;
/** Touch: hold this long before a drag starts (a shorter touch scrolls or taps). */
const HOLD_MS = 350;

/**
 * The drop target under the point (x, y) in the tile block `el`. `edgeOnly` (a new tile from the
 * gallery): no swap, the nearest edge wins.
 */
export function zoneOf(el: Element, id: string, x: number, y: number, edgeOnly = false): Target {
  const r = el.getBoundingClientRect();
  if (!(r.width > 0) || !(r.height > 0) || !Number.isFinite(x) || !Number.isFinite(y)) return edgeOnly ? { id, side: "before", edge: "l" } : { id, side: "swap" };
  const fx = (x - r.left) / r.width;
  const fy = (y - r.top) / r.height;
  const d = { l: fx, r: 1 - fx, t: fy, b: 1 - fy };
  const edge = (Object.keys(d) as (keyof typeof d)[]).reduce((a, b) => (d[b] < d[a] ? b : a));
  if (d[edge] > EDGE && !edgeOnly) return { id, side: "swap" };
  return { id, side: edge === "l" || edge === "t" ? "before" : "after", edge };
}
/** A handle drag; y0 is a page coordinate (clientY + scrollY), so a page scroll during the drag counts. */
type Drag = { id: string; dx: boolean; dy: boolean; x0: number; y0: number; start: TileSpan };

export function Board(p: Props) {
  const which = layoutOfColumns(p.columns);
  const stage = stageOf(which, which === "phone" ? PHONE_WIDTH : p.width ?? 1440);

  // the space the board may take: the stage scales down to it (never up). Width: the board
  // column. Height: from the top of the board to the bottom of the window (stage.ts fitScale).
  const wrap = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [avail, setAvail] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const measure = () => {
      const sc = scroller.current;
      const r = sc?.getBoundingClientRect();
      // no layout (tests) gives a 0-wide box: the height is then unknown
      const nums = (sc?.querySelector(".board-colnums")?.getBoundingClientRect().height ?? 0)
        + (sc?.querySelector(".board-headbar")?.getBoundingClientRect().height ?? 0);
      const h = r && r.width > 0 ? Math.max(0, innerHeight - (r.top + scrollY) - nums - BOTTOM_GAP) : 0;
      setAvail((a) => (a.w === el.clientWidth && a.h === h ? a : { w: el.clientWidth, h }));
    };
    measure();
    // the cleanup uses this window: a late cleanup (tests: after the page is gone) must not throw
    const win = window;
    win.addEventListener("resize", measure); // window size and browser zoom
    if (typeof ResizeObserver !== "function") return () => win.removeEventListener("resize", measure);
    const ro = new ResizeObserver(measure); // the panel beside the board opens or closes
    ro.observe(el);
    return () => { ro.disconnect(); win.removeEventListener("resize", measure); };
  }, []);
  const [real, setReal] = useState(false);
  const [grid, setGrid] = useState(readGrid);
  const toggleGrid = () => setGrid((g) => { writeGrid(!g); return !g; });
  const [labels, setLabels] = useState(readLabels);
  // Burmese preview (2026-12-06): Text tiles in Burmese, only while the Burmese site is on
  const langs = useLanguagesLive();
  const mmOn = !!langs?.some((l) => l.id === "mm" && l.enabled);
  const [mmView, setMmView] = useState(false);
  const mm = mmOn && mmView;
  // Text tiles that do not fit (measured in the stage after each render)
  const [textFit, setTextFit] = useState<Map<string, string>>(() => new Map());
  const fitRef = useRef(textFit);
  const onRendered = (doc: Document) => {
    const next = measureTextFit(doc);
    if (sameFit(next, fitRef.current)) return;
    fitRef.current = next;
    setTextFit(next);
    p.onFit?.(next);
  };
  const toggleLabels = () => setLabels((l) => { writeLabels(!l); return !l; });
  const [dragging, setDragging] = useState(false);

  // a resize in progress: the board shows it at once, the save comes at the end
  const [live, setLive] = useState<Live | null>(null);
  const liveRef = useRef<Live | null>(null);
  liveRef.current = live;
  const drag = useRef<Drag | null>(null);
  const keyTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [said, setSaid] = useState("");
  useEffect(() => () => clearTimeout(keyTimer.current), []);
  useEffect(() => { setLive(null); drag.current = null; }, [which]);
  useEffect(() => { p.onLive?.(live ? { id: live.id, span: live.span } : null); }, [live?.id, live?.span.cols, live?.span.rows]);

  const tiles = live
    ? p.tiles.map((t) => (t.id === live.id ? merged(t, layoutFields(withSlot(t, which, { span: live.span }))) : t))
    : p.tiles;
  // one placement per change (layout.ts keeps it)
  const { places, holes, rows, cols } = layout(tiles, p.columns, p.now, p.works);
  // each tile as a record of this layout (an older record on both layouts: its copy for this one)
  const byId = useMemo(() => new Map(tilesOn(tiles, which).map((t) => [t.id, t])), [tiles, which]);
  // the site's top bar takes the colour of the row 1, column 1 tile (lib/tiles.ts headTone)
  const firstPl = places.find((pl) => pl.row === 0 && pl.col === 0);
  // live dot rings, as the site (templates/index.astro): a navy tile that may show the live dot rings every dot
  const rings = places.some((pl) => { const t = byId.get(pl.tile.id) ?? pl.tile; return liveDotOf(t) && boardColour(t) === "navy"; });
  const headTone = headToneOf(firstPl ? (byId.get(firstPl.tile.id) ?? firstPl.tile) : undefined, which);
  // a tile drag in progress (mouse: HTML drag and drop; touch: hold, then drag)
  const [dragId, setDragId] = useState<string | null>(null);
  const [target, setTarget] = useState<Target | null>(null);
  const hold = useRef<{ id: string; x: number; y: number; on: boolean; timer?: ReturnType<typeof setTimeout> } | null>(null);
  const skipClick = useRef(false);
  const [seed] = useState(() => Math.floor(Math.random() * 1e6)); // a new pick per page load, as the site
  // the same object while the inputs stay the same, so memo(TileView) skips unchanged tiles
  const data = useMemo<SiteData>(
    () => ({ works: p.works ?? [], posts: p.posts ?? [], files: p.files ?? [], unsplash: p.unsplash ?? [], live: p.live ?? {}, now: p.now, seed, citations: p.citations, feeds: p.feeds, settings: p.settings, lang: mm ? "my" as const : "en" as const }),
    [p.works, p.posts, p.files, p.unsplash, p.live, p.now, seed, p.citations, p.feeds, p.settings, mm],
  );
  const incoming = p.incoming ?? null;
  const guides = grid || !!live || dragging || !!incoming;
  // a gallery card over a hole: the hole it would fill (only when the template fits there)
  const [overHole, setOverHole] = useState<string | null>(null);
  useEffect(() => { if (!incoming) { setOverHole(null); setTarget((x) => (x && !dragId ? null : x)); } }, [!!incoming]);
  const order = p.order ?? [];
  /** The tile that owns the place of `id` in the order (a shown successor stands for its predecessor). */
  const ownerOf = (id: string) => (order.find((t) => t.id === id) ?? order.find((t) => t.successor === id))?.id ?? id;
  const placeFor = (from: string, tg: Target) =>
    tg.side === "swap" ? 0 : insertPlace(order, ownerOf(from), tg.id ? ownerOf(tg.id) : null, tg.side);
  /** The 1-based place a new tile from the gallery gets at `tg`. */
  const newPlace = (tg: Target) => {
    if (!tg.id) return order.length + 1;
    const i = order.findIndex((t) => t.id === ownerOf(tg.id!));
    return i < 0 ? order.length + 1 : i + (tg.side === "after" ? 2 : 1);
  };
  const placeText = (tg: Target) => (incoming ? newPlace(tg) : dragId ? placeFor(dragId, tg) : 0);
  const dropNew = (tg: Target | null) => {
    setTarget(null);
    if (!tg || tg.side === "swap") return;
    p.onDropNew?.({ target: tg.id, side: tg.side });
  };
  const endDrag = () => { setDragging(false); setDragId(null); setTarget(null); };
  /** The drag ended on `tg`: swap, or insert. */
  const dropOn = (from: string, tg: Target | null) => {
    endDrag();
    if (!tg) return;
    if (tg.side === "swap") { if (tg.id && tg.id !== from) p.onSwap(from, tg.id); return; }
    if (tg.id === from) return;
    p.onInsert?.(from, tg.id, tg.side);
  };
  const targetAt = (x: number, y: number): Target | null => {
    const el = typeof document.elementFromPoint === "function" ? document.elementFromPoint(x, y) : null;
    const end = el?.closest?.(".insert-end");
    if (end) return { id: null, side: "after" };
    const block = el?.closest?.(".tile-block");
    const id = block?.getAttribute("data-tile-id");
    return block && id ? zoneOf(block, id, x, y) : null;
  };
  // touch: once a hold starts a drag, the page must not scroll under the finger
  useEffect(() => {
    const stop = (e: TouchEvent) => { if (hold.current?.on) e.preventDefault(); };
    const doc = document; // as above: a late cleanup must not throw
    doc.addEventListener("touchmove", stop, { passive: false });
    return () => { doc.removeEventListener("touchmove", stop); clearTimeout(hold.current?.timer); };
  }, []);
  const onTileDown = (e: PointerEvent, t: TileRec) => {
    if (e.pointerType === "mouse" || liveRef.current || drag.current) return; // mouse: HTML drag and drop
    clearTimeout(hold.current?.timer);
    const h = { id: t.id, x: e.clientX, y: e.clientY, on: false } as NonNullable<typeof hold.current>;
    h.timer = setTimeout(() => {
      if (hold.current !== h) return;
      h.on = true;
      setDragging(true);
      setDragId(t.id);
      try { navigator.vibrate?.(10); } catch { /* not offered */ }
    }, HOLD_MS);
    hold.current = h;
  };
  const onTileMove = (e: PointerEvent) => {
    const h = hold.current;
    if (!h) return;
    if (!h.on) {
      if (Math.hypot(e.clientX - h.x, e.clientY - h.y) > 10) { clearTimeout(h.timer); hold.current = null; } // a scroll
      return;
    }
    e.preventDefault();
    setTarget(targetAt(e.clientX, e.clientY));
  };
  const onTileUp = (e: PointerEvent) => {
    const h = hold.current;
    hold.current = null;
    if (!h) return;
    clearTimeout(h.timer);
    if (!h.on) return;
    skipClick.current = true;
    dropOn(h.id, targetAt(e.clientX, e.clientY));
  };
  const onTileCancel = () => {
    const h = hold.current;
    clearTimeout(h?.timer);
    hold.current = null;
    if (h?.on) endDrag(); // a browser drag (touch drag and drop) may take over: then its own events run
  };
  const tilesH = Math.max(rows, 1) * stage.cell;
  const boardRows = Math.max(rows, 1) + ROOM;
  const height = boardRows * stage.cell;
  // the fit counts half the room: a strip of it shows under the last row, the board stays large
  const fit = fitScale(avail.w > 0 ? avail.w : FALLBACK_WIDTH, avail.h, stage, tilesH + (ROOM / 2) * stage.cell);
  // a resize keeps the scale it started with: a refit would move the tile under the pointer
  const fitted = real ? 1 : fit.scale;
  const lastScale = useRef(fitted);
  const scale = live ? lastScale.current : fitted;
  if (!live) lastScale.current = fitted;

  const commit = async () => {
    clearTimeout(keyTimer.current);
    const l = liveRef.current;
    if (!l) return;
    if (sameSpan(l.span, l.start) || !p.onResize) { setLive(null); return; }
    try { await p.onResize(l.id, l.span); } finally { setLive((x) => (x === l ? null : x)); }
  };
  const show = (id: string, span: TileSpan, start: TileSpan) => {
    if (liveRef.current?.id === id && sameSpan(liveRef.current.span, span)) return;
    const t = byId.get(id);
    setSaid(`${t ? tileName(t) : "Tile"}: ${span.cols} ${span.cols === 1 ? "column" : "columns"} × ${span.rows.toLocaleString("en-US")} ${span.rows === 1 ? "row" : "rows"}`);
    setLive({ id, span, start });
  };

  const onHandleDown = (e: PointerEvent, t: TileRec, dir: "e" | "s" | "se") => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const start = spanNow(t, which);
    drag.current = { id: t.id, dx: dir !== "s", dy: dir !== "e", x0: e.clientX, y0: e.clientY + scrollY, start };
    try { (e.currentTarget as Element).setPointerCapture?.(e.pointerId); } catch { /* jsdom */ }
    show(t.id, start, start);
  };
  const onHandleMove = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    // near the bottom of the window: scroll, so the room under the board comes into view
    if (d.dy && e.clientY > innerHeight - EDGE_SCROLL) { try { scrollBy(0, EDGE_SCROLL / 2); } catch { /* jsdom */ } }
    const dCols = d.dx ? Math.round((e.clientX - d.x0) / scale / stage.colPx) : 0;
    const dCells = d.dy ? Math.round((e.clientY + scrollY - d.y0) / scale / stage.cell) : 0;
    show(d.id, resizeSpan(d.start, dCols, dCells, which), d.start);
  };
  const onHandleUp = () => {
    if (!drag.current) return;
    drag.current = null;
    void commit();
  };
  const onHandleCancel = () => {
    drag.current = null;
    setLive(null);
  };

  const onKey = (e: KeyboardEvent, t: TileRec) => {
    if (e.key === "Escape" && liveRef.current) {
      clearTimeout(keyTimer.current);
      drag.current = null;
      setLive(null);
      return;
    }
    if (e.altKey && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
      const dir = e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : 0;
      if (!dir || !p.onStep) return;
      e.preventDefault();
      p.onStep(t.id, dir);
      setSaid(`${tileName(t)}: 1 place ${dir < 0 ? "earlier" : "later"}.`);
      return;
    }
    if (!e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return;
    const l = liveRef.current;
    const cur = l?.id === t.id ? l.span : spanNow(t, which);
    const next = spanStep(cur, e.key, which);
    if (!next) return;
    e.preventDefault();
    show(t.id, next, l?.id === t.id ? l.start : cur);
    clearTimeout(keyTimer.current);
    keyTimer.current = setTimeout(() => void commit(), KEY_SAVE_MS);
  };

  const px = (n: number) => `${n * scale}px`;
  return (
    <div class="board-wrap" ref={wrap}>
      <div class="row board-tools" role="group" aria-label="Board view">
        <button type="button" class="btn btn-quiet board-zoom" aria-pressed={real ? "true" : "false"} onClick={() => setReal((r) => !r)}>
          {real ? "Fit to screen" : "Actual size"}
        </button>
        <button type="button" class="btn btn-quiet board-grid-toggle" aria-pressed={grid ? "true" : "false"} onClick={toggleGrid}>
          Grid lines: {grid ? "on" : "off"}
        </button>
        {mmOn && (
          <button type="button" class="btn btn-quiet board-mm-toggle" aria-pressed={mm ? "true" : "false"} onClick={() => setMmView((v) => !v)}
            title="Show Burmese text, as on the Burmese home page">
            Text in: {mm ? "Burmese" : "English"}
          </button>
        )}
        <button type="button" class="btn btn-quiet board-labels-toggle" aria-pressed={labels ? "true" : "false"} onClick={toggleLabels}>
          Labels: {labels ? "on" : "off"}
        </button>
        <span class="muted board-scale">{fitHint(fit, real)}</span>
      </div>
      <div class={`board-scroll${real ? " real" : ""}`} ref={scroller}>
      {guides && (
        <ol class="board-colnums" style={{ width: px(stage.width), gridTemplateColumns: `repeat(${cols}, 1fr)` }} aria-label="Column numbers">
          {Array.from({ length: cols }, (_, i) => <li>{i + 1}</li>)}
        </ol>
      )}
      <HeadBar tone={headTone} width={px(stage.width)} which={which} />
      <div class="board-frame" style={{ width: px(stage.width), height: px(height) }}>
        <Stage width={stage.width} height={tilesH} scale={scale} css={stageCss(siteCss, stage)} onRendered={onRendered}>
          <div class={`tiles${rings ? " rings" : ""}`} style={`grid-template-rows: repeat(${Math.max(rows, 1)}, ${stage.cell}px)`}>
            {places.map((pl) => {
              const t: TileRec = byId.get(pl.tile.id) ?? pl.tile;
              return <TileView key={t.id} t={t} pl={pl} which={which} rows={rows} cols={cols} data={data} />;
            })}
          </div>
        </Stage>
        <div
          class={`board board-${p.columns}${live ? " resizing" : ""}${dragging ? " swapping" : ""}`}
          style={{
            gridTemplateColumns: `repeat(${cols}, 1fr)`,
            gridTemplateRows: `repeat(${boardRows}, ${px(stage.cell)})`,
            "--cols": String(cols), "--cell": px(stage.cell),
          }}
          data-cols={cols}
          data-width={stage.width}
        >
          {places.map((pl) => {
            const t: TileRec = byId.get(pl.tile.id) ?? pl.tile;
            const status = statusOf(t);
            const ends = t.show_until ? `ends ${day(t.show_until)}` : "";
            const meta = [slotOf(t, which).size, spanText(t, which), ends].filter(Boolean).join(" · ");
            const next = p.then?.get(t.id);
            const thenText = next ? `then: ${next.name} (from ${day(next.from)})` : "";
            const warn = !!p.warned?.has(t.id);
            const cut = textFit.get(t.id);
            const colour = boardColour(t);
            const photo = isPhotoType(t.type);
            const instant = photo && photoMode(t.settings, t.type).instant;
            const resizing = live?.id === t.id;
            const cls = [
              "tile-block", `c-${colour}`, instant && "instant", resizing && "live",
              (warn || cut) && "warn", p.selected === t.id && "on", p.marked?.has(t.id) && "auto-mark",
              target?.id === t.id && target.side === "swap" && dragId !== t.id && "over", dragId === t.id && "dragged",
            ].filter(Boolean).join(" ");
            const handle = (dir: "e" | "s" | "se", label: string) => (
              <span
                class={`rs rs-${dir}`}
                title={label}
                onPointerDown={(e) => onHandleDown(e as unknown as PointerEvent, t, dir)}
                onPointerMove={(e) => onHandleMove(e as unknown as PointerEvent)}
                onPointerUp={onHandleUp}
                onPointerCancel={onHandleCancel}
                onClick={(e) => e.stopPropagation()}
              />
            );
            return [
              <button
                type="button"
                key={t.id}
                class={cls}
                data-tile-id={t.id}
                style={{ gridRow: `${pl.row + 1} / span ${pl.h}`, gridColumn: `${pl.col + 1} / span ${pl.w}` }}
                aria-label={`${tileName(t)}, ${meta}, ${status}${thenText ? `, ${thenText}` : ""}${warn ? ", has a warning" : ""}${cut ? ", text does not fit" : ""}`}
                aria-describedby="board-keys"
                aria-pressed={p.selected === t.id ? "true" : "false"}
                draggable={!live}
                onClick={() => { if (skipClick.current) { skipClick.current = false; return; } p.onSelect(t.id); }}
                onPointerDown={(e) => onTileDown(e as unknown as PointerEvent, t)}
                onPointerMove={(e) => onTileMove(e as unknown as PointerEvent)}
                onPointerUp={(e) => onTileUp(e as unknown as PointerEvent)}
                onPointerCancel={onTileCancel}
                onContextMenu={(e) => { if (hold.current) e.preventDefault(); }}
                onKeyDown={(e) => onKey(e as unknown as KeyboardEvent, t)}
                onBlur={() => { if (liveRef.current?.id === t.id && !drag.current) void commit(); }}
                onDragStart={(e) => {
                  if (drag.current || liveRef.current) { e.preventDefault(); return; }
                  clearTimeout(hold.current?.timer);
                  hold.current = null; // the browser's own drag runs (also on touch screens that offer it)
                  e.dataTransfer?.setData("text/plain", t.id);
                  if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
                  setDragging(true);
                  setDragId(t.id);
                }}
                onDragEnd={endDrag}
                onDragOver={(e) => {
                  e.preventDefault();
                  const next = zoneOf(e.currentTarget as Element, t.id, (e as DragEvent).clientX, (e as DragEvent).clientY, !!incoming);
                  setTarget((x) => (x && x.id === next.id && x.side === next.side && x.edge === next.edge ? x : next));
                }}
                onDragLeave={() => setTarget((x) => (x?.id === t.id ? null : x))}
                onDrop={(e) => {
                  e.preventDefault();
                  if (incoming) { dropNew(zoneOf(e.currentTarget as Element, t.id, (e as DragEvent).clientX, (e as DragEvent).clientY, true)); return; }
                  const from = e.dataTransfer?.getData("text/plain") || dragId;
                  const tg = zoneOf(e.currentTarget as Element, t.id, (e as DragEvent).clientX, (e as DragEvent).clientY);
                  if (from) dropOn(from, tg); else endDrag();
                }}
              >
                {labels && (
                  <span class="tile-chip">
                    <strong>{tileName(t)}</strong>
                    <span class="tile-meta">{meta}</span>
                    <StatusPill status={status} />
                    {next && <span class="tile-then" aria-hidden="true">⇢ {thenText}</span>}
                  </span>
                )}
                {(warn || cut) && (
                  <span class="tile-notes">
                    {warn && <span class="tile-note">See warning</span>}
                    {cut && <span class="tile-note">{cut.startsWith("The text is cut") ? "Text is cut" : "Too big for the tile"}</span>}
                  </span>
                )}
                {resizing && <span class="resize-live" aria-hidden="true">{spanLabel(live!.span)}</span>}
                {(dragId || incoming) && target?.id === t.id && target.side !== "swap" && (
                  <span class={`insert-bar insert-${target.edge ?? "l"}`} role="status">
                    <span class="insert-label">{incoming ? `${incoming.label} at ${placeText(target)}` : `Insert at ${placeText(target)}`}</span>
                  </span>
                )}
                {dragId && target?.id === t.id && target.side === "swap" && dragId !== t.id && (
                  <span class="swap-label" role="status">Swap</span>
                )}
                {handle("e", "Drag to change the width")}
                {handle("s", "Drag to change the height")}
                {handle("se", "Drag to change the width and height")}
              </button>,
              // Auto colour pin (decisions "Auto colour"): a lock beside the tile block, in the same cell (no nested control)
              isPinned(t) && p.onUnpin && (
                <button type="button" key={`pin-${t.id}`} class="pin-lock" title="Pinned colour. Select to unpin."
                  aria-label={`Unpin the colour of ${tileName(t)}`}
                  style={{ gridRow: `${pl.row + 1} / span ${pl.h}`, gridColumn: `${pl.col + 1} / span ${pl.w}` }}
                  onClick={() => p.onUnpin!(t.id)}>
                  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M4 7V5a4 4 0 0 1 8 0v2h1v8H3V7h1Zm2 0h4V5a2 2 0 0 0-4 0v2Z" fill="currentColor" /></svg>
                </button>
              ),
            ];
          })}
          <div class="board-room" style={{ gridRow: `${Math.max(rows, 1) + 1} / span ${ROOM}`, gridColumn: "1 / -1" }}>
            {(() => {
              const r: Rect = { row: Math.max(rows, 1), col: 0, w: cols, h: ROOM };
              const key = `room`;
              const ok = !!incoming && fits(incoming.type, holeShape(r), which);
              return (
                <button type="button" class={`room-fill${overHole === key ? " over" : ""}`} disabled={!!live}
                  aria-label={`Add tile in free space (${spanLabel(holeShape(r))})`}
                  onClick={(e) => p.onHole?.(r, e.currentTarget as HTMLElement, true)}
                  onDragOver={(e) => { if (!incoming) return; if (ok) { e.preventDefault(); setOverHole(key); } }}
                  onDragLeave={() => setOverHole((x) => (x === key ? null : x))}
                  onDrop={(e) => { e.preventDefault(); setOverHole(null); if (ok) p.onDropNew?.({ hole: r, room: true }); }}
                >
                  <span>Free space: drag a tile edge here, or select to add a tile</span>
                </button>
              );
            })()}
          </div>
          {holes.flatMap((a) =>
            a.rects.map((r, i) => {
              const key = `${r.row}:${r.col}`;
              const shape = holeShape(r);
              const ok = !!incoming && fits(incoming.type, shape, which);
              return (
                <button
                  type="button"
                  class={`hole${i === 0 ? " hole-first" : ""}${overHole === key ? " over" : ""}${incoming && !ok ? " no-fit" : ""}`}
                  style={{ gridRow: `${r.row + 1} / span ${r.h}`, gridColumn: `${r.col + 1} / span ${r.w}` }}
                  aria-label={`Fill this gap (${spanLabel(shape)})`}
                  title={incoming && !ok ? `${incoming.label} does not fit this gap (${spanLabel(shape)})` : `Fill this gap (${spanLabel(shape)})`}
                  data-hole={key}
                  disabled={!!live}
                  onClick={(e) => p.onHole?.(r, e.currentTarget as HTMLElement, false)}
                  onDragOver={(e) => { if (!incoming) return; if (ok) { e.preventDefault(); setOverHole(key); } }}
                  onDragLeave={() => setOverHole((x) => (x === key ? null : x))}
                  onDrop={(e) => { e.preventDefault(); setOverHole(null); if (ok) p.onDropNew?.({ hole: r, room: false }); }}
                >
                  {i === 0 ? "Gap" : ""}
                </button>
              );
            }),
          )}
        </div>
        {guides && (
          <div
            class="board-grid"
            aria-hidden="true"
            data-testid="board-grid"
            style={{ "--cols": String(cols), "--cell": px(stage.cell), "--brow": px(stage.row) }}
          />
        )}
      </div>
      {((dragging && dragId) || incoming) && (
        <div
          class={`insert-end${target && target.id === null ? " on" : ""}`}
          style={{ width: px(stage.width) }}
          onDragOver={(e) => { e.preventDefault(); setTarget((x) => (x && x.id === null ? x : { id: null, side: "after" })); }}
          onDragLeave={() => setTarget((x) => (x?.id === null ? null : x))}
          onDrop={(e) => {
            e.preventDefault();
            if (incoming) { dropNew({ id: null, side: "after" }); return; }
            dropOn(e.dataTransfer?.getData("text/plain") || dragId!, { id: null, side: "after" });
          }}
        >
          {target && target.id === null ? `Insert at ${placeText(target)} (last)` : incoming ? "Drop here to add the tile last" : "Drop here to put the tile last"}
        </div>
      )}
      </div>
      <Help id="board-drag" label="Dragging tiles" class="board-drag-hint">
        Drop on the centre of a tile to swap the 2 tiles. Drop on an edge to insert the tile there.
      </Help>
      <p id="board-keys" class="sr-only">Shift + arrow keys: change the shape by 1 column or half a row. Alt + arrow keys: move the tile 1 place earlier or later.</p>
      <p class="sr-only" role="status" aria-live="polite">{said}</p>
    </div>
  );
}

/**
 * A small live picture of one tile at phone width (UX redesign Q6): the phone tile screen
 * keeps it at the top while the owner edits, so each change shows at once.
 */
/** A thin strip in the colour of the site's top bar on this layout (no seam with the first tile). */
function HeadBar({ tone, width, which }: { tone: string; width: string; which: LayoutName }) {
  return (
    <div class="board-headbar" data-tone={tone} style={{ width }} role="img"
      aria-label={`Top bar on the ${which === "phone" ? "phone" : "desktop"} site: ${tone}, the colour of the first tile`}>
      <span class="bh-name">{OWNER.name}</span>
      <span class="bh-nav" aria-hidden="true">Works · Posts · CV</span>
    </div>
  );
}

/** The on-screen box of a tile preview: the tile's span at the reference width, scaled into maxWidth × maxHeight (never above 100 %). */
export function previewBox(t: TileRec, which: LayoutName, maxWidth = 220, maxHeight = 160) {
  const stage = stageOf(which, which === "phone" ? PHONE_WIDTH : 1440);
  const sp = spanOf(t, which);
  const w = (sp.w / stage.cols) * stage.width;
  const h = sp.h * stage.cell;
  const scale = Math.min(1, maxWidth / w, maxHeight / h);
  return { stage, sp, w, h, scale, width: w * scale, height: h * scale };
}

export function TilePreview({ t, data, which = "phone", maxWidth = 220, maxHeight = 160, label }: {
  t: TileRec; data: SiteData; which?: LayoutName; maxWidth?: number; maxHeight?: number; label?: string;
}) {
  const { stage, sp, w, h, scale, width, height } = previewBox(t, which, maxWidth, maxHeight);
  const pl: Place = { tile: t, row: 0, col: 0, w: sp.w, h: sp.h };
  return (
    <div class="tile-preview" style={{ width: `${width}px`, height: `${height}px` }} aria-label={label ?? `Preview: ${tileName(t)}`} role="img">
      {/* the iframe is as wide as the site (vw and the media queries resolve as there); the box shows the tile's part */}
      <Stage width={stage.width} height={h} scale={scale} css={stageCss(siteCss, stage)}>
        <div class="tiles" style={`grid-template-rows: repeat(${sp.h}, ${stage.cell}px); grid-template-columns: repeat(${stage.cols}, 1fr)`}>
          <TileView t={t} pl={pl} which={which} rows={sp.h} cols={sp.w} data={data} />
        </div>
      </Stage>
    </div>
  );
}
