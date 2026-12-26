/**
 * Text tile fit on the board (plan 2026-12-06-text-tile.md D14): after each board render, the admin
 * measures every Text tile in the board iframe, as the site draws it (TileView uses the site's
 * markup and CSS):
 *   cut     the text is longer than the box: the site shows the lines that fit and "…"
 *           (the ghost copy is taller than the visible text); also when a Markdown link is in the
 *           cut part (it stays in the tab order but cannot be seen)
 *   taller  the content leaves the tile's content box (a title too big for the tile): the publish
 *           layout check (ops/check_layout.js) fails on it
 * The board shows one width per layout (1440 or 1920 px, 390 px); the publish check measures more
 * widths, so a tile near the limit can still differ there.
 */

const TOL = 2;

/** One sentence per Text tile that does not fit, by tile id. */
export function measureTextFit(doc: Document): Map<string, string> {
  const out = new Map<string, string>();
  for (const tile of doc.querySelectorAll<HTMLElement>(".tile.t-Text[data-tile-id]")) {
    const id = tile.dataset.tileId!;
    const win = doc.defaultView;
    const cs = win?.getComputedStyle(tile);
    if (!cs || cs.display === "none") continue;
    const r = tile.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const top = r.top + parseFloat(cs.paddingTop) - TOL;
    const bottom = r.bottom - parseFloat(cs.paddingBottom) + TOL;
    const left = r.left + parseFloat(cs.paddingLeft) - TOL;
    const right = r.right - parseFloat(cs.paddingRight) + TOL;
    // the visible parts (the ghost is hidden; it only says how tall the text is)
    const shown = [...tile.querySelectorAll<HTMLElement>(".tx > :not(.tx-g)")];
    const tall = shown.some((e) => { const b = e.getBoundingClientRect(); return b.height > 0 && (b.top < top || b.bottom > bottom); });
    const wide = [...tile.querySelectorAll<HTMLElement>(".tx-title, .tx-fig, .tx-g, .tx-more")].some((e) => {
      const b = e.getBoundingClientRect();
      return b.width > 0 && (b.left < left || b.right > right || e.scrollWidth > e.clientWidth + TOL);
    });
    if (tall || wide) {
      out.set(id, `The content is ${tall ? "taller" : "wider"} than the tile. Publish stops until it fits. Make the tile bigger or the text shorter.`);
      continue;
    }
    const ghost = tile.querySelector<HTMLElement>(".tx-g");
    const text = tile.querySelector<HTMLElement>(".tx-f .tx-text");
    const g = ghost?.getBoundingClientRect();
    const t = text?.getBoundingClientRect();
    if (g && t && g.height > t.height + 1) {
      const hidden = [...(text?.querySelectorAll("a") ?? [])].some((a) => a.getBoundingClientRect().top >= t.bottom - 1);
      out.set(id, `The text is cut to fit the tile; the site ends it with “…”.${hidden ? " Visitors cannot see a link in the cut part." : ""} Make the tile taller or the text shorter.`);
    }
  }
  return out;
}

/** Two fit maps hold the same notes. */
export function sameFit(a: Map<string, string>, b: Map<string, string>): boolean {
  if (a.size !== b.size) return false;
  for (const [k, v] of a) if (b.get(k) !== v) return false;
  return true;
}
