/**
 * The Home board stage: the board drawn at a fixed reference width, as the site draws it.
 *
 * The site's row height grows with the viewport width (tiles.css):
 *   desktop  --row = clamp(15rem, width / 4 * 0.75, 420px), and 1rem = the root font size
 *            (base.css: html font-size = --step-0 = clamp(16px, 15.36px + 0.19vw, 18px))
 *   phone    --row = 190px
 * A grid row is half a board row. The admin draws the board at one reference width
 * (desktop 1440 or 1920 px, phone 390 px) and scales the whole picture to fit, so the
 * arrangement on the board is exactly what the site shows at that width.
 *
 *   stageOf(which, width)          the stage geometry in site px
 *   stageCss(css, stage)           the site CSS for the stage iframe (vh as px of the reference height)
 *   resizeSpan(start, dCols, dCells, which)  a span grown or shrunk by whole grid columns and grid rows
 *   spanStep(span, key, which)     the span after one Shift+Arrow key press
 *   spanLabel(span)                "7 × 1.5"
 */
import { GRID_COLS, MAX_SPAN_ROWS, ROW_UNITS, sizeSpan, slotOf, type LayoutName, type TileSpan } from "@site/lib/tiles";
import type { TilePick } from "@site/lib/pb";

export const PHONE_WIDTH = 390;
export const DESKTOP_WIDTHS = [1440, 1920] as const;
/** Viewport heights the screenshots and the publish layout check use (only `vh` units need them). */
const HEIGHT: Record<LayoutName, number> = { desktop: 900, phone: 844 };

export type Stage = {
  which: LayoutName;
  /** viewport width in site px */
  width: number;
  /** viewport height in site px (for vh units) */
  height: number;
  /** grid columns: 12 desktop, 2 phone */
  cols: number;
  /** one grid column in site px */
  colPx: number;
  /** one board row in site px (--row) */
  row: number;
  /** one grid row (half a board row) in site px */
  cell: number;
};

const clamp = (lo: number, v: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function stageOf(which: LayoutName, width: number): Stage {
  const cols = GRID_COLS[which];
  let row = 190;
  if (which === "desktop") {
    const rem = clamp(16, 15.36 + 0.0019 * width, 18);
    row = clamp(15 * rem, (width / 4) * 0.75, 420);
  }
  return { which, width, height: HEIGHT[which], cols, colPx: width / cols, row, cell: row / ROW_UNITS };
}

/**
 * The site CSS for the stage. The iframe is as wide as the reference width, so `vw` and
 * the width media queries already match the site; only `vh` would follow the iframe
 * height (the board height), so it becomes px of the reference viewport height.
 * Links do nothing on the stage (the board above it takes every click).
 */
export function stageCss(css: string, stage: Stage): string {
  const vh = css.replace(/(\d*\.?\d+)vh\b/g, (_, n: string) => `${+(Number(n) * stage.height / 100).toFixed(2)}px`);
  return `${vh}\nhtml, body { overflow: hidden; }\n.tiles a { pointer-events: none; }\n`;
}

/** The tile's span in one layout: its free span, else the shape of its size. */
export function spanNow(t: TilePick<"size" | "position" | "layout">, which: LayoutName): TileSpan {
  const s = slotOf(t, which);
  if (s.span) return s.span;
  const sz = sizeSpan(s.size, which);
  return { cols: sz.w, rows: sz.h / ROW_UNITS };
}

/** `start` plus `dCols` grid columns and `dCells` grid rows (half board rows), kept in range. */
export function resizeSpan(start: TileSpan, dCols: number, dCells: number, which: LayoutName): TileSpan {
  const cols = clamp(1, start.cols + dCols, GRID_COLS[which]);
  const cells = clamp(1, Math.round(start.rows * ROW_UNITS) + dCells, MAX_SPAN_ROWS * ROW_UNITS);
  return { cols, rows: cells / ROW_UNITS };
}

/** Shift+Arrow: Right / Left = one column wider / narrower, Down / Up = half a row taller / shorter. */
export function spanStep(span: TileSpan, key: string, which: LayoutName): TileSpan | undefined {
  const d: Record<string, [number, number]> = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] };
  const step = d[key];
  return step ? resizeSpan(span, step[0], step[1], which) : undefined;
}

export const spanLabel = (s: TileSpan) => `${s.cols} × ${s.rows.toLocaleString("en-US")}`;

export const sameSpan = (a?: TileSpan, b?: TileSpan) => a?.cols === b?.cols && a?.rows === b?.rows;

/** The smallest on-screen grid column (px) the fitted board may show: a touch target. */
export const MIN_COL_PX = 44;

export type Fit = {
  scale: number;
  /** "whole": the whole board is on screen; "width": it fits the width, scroll down for more;
   *  "floor": the usable minimum (columns MIN_COL_PX wide), scroll down for more */
  mode: "whole" | "width" | "floor";
};

/**
 * "Fit" (owner request 2026-12-03): the whole board, width and height, in the space it has,
 * but never so small that a grid column is under MIN_COL_PX on screen. Never above 100 %.
 * The phone layout (2 columns) never shrinks below the width: a phone board that is fitted
 * to the height would be a thumbnail, so it scrolls instead.
 * `availH` 0 means the height is unknown (no layout): fit the width only.
 */
export function fitScale(availW: number, availH: number, stage: Stage, boardH: number): Fit {
  const w = Math.min(1, availW / stage.width);
  if (!(availH > 0) || !(boardH > 0) || availH / boardH >= w) return { scale: w, mode: availH > 0 ? "whole" : "width" };
  const floor = stage.which === "phone" ? w : Math.min(w, MIN_COL_PX / stage.colPx);
  const h = availH / boardH;
  if (h >= floor) return { scale: h, mode: "whole" };
  return { scale: floor, mode: floor < w ? "floor" : "width" };
}

/** The hint next to the zoom button. */
export function fitHint(f: Fit, real: boolean): string {
  if (real) return "Actual size (100 %). Scroll sideways to see all.";
  const pct = Math.round(f.scale * 100);
  if (f.mode === "whole") return `Whole board fits (${pct} %).`;
  if (f.mode === "width") return `Fitted to width (${pct} %). Scroll for more.`;
  return `Fitted to ${pct} %, the smallest size. Scroll for more.`;
}
