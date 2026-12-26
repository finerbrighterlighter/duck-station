/**
 * posts-wall.js: the colours of the posts wall (tiles touch, so neighbours must differ).
 * The build (templates/posts/index.astro) calls it for the full wall and posts-filter.js calls it
 * again for the tiles that a filter leaves, once per layout (4 columns, 2 on phones).
 * It places the tiles as the CSS grid does (row flow, no back filling) and gives each cell of the
 * grid a colour: grey (g) and white (w) as a chess board, with a navy tile (n) at a knight's move,
 * one in four, so no two navy tiles touch. The first and the last row have no navy tile: the
 * page head above the wall and the footer below it are navy.
 *   items  "feat" (yellow, 2 columns; 2 rows when cols is 4), "year" (a full row) or "tile"
 *   returns one letter per item; "" for the newest post and the year rows
 */
export function wallShades(items, cols) {
  const taken = new Set();
  const free = (r, c, w, h) => {
    for (let y = r; y < r + h; y++) for (let x = c; x < c + w; x++) if (x >= cols || taken.has(y * cols + x)) return false;
    return true;
  };
  let r = 0, c = 0;
  const at = items.map((kind) => {
    const w = kind === "year" ? cols : kind === "feat" ? 2 : 1;
    const h = kind === "feat" && cols > 2 ? 2 : 1;
    while (!free(r, c, w, h)) if (++c >= cols) { c = 0; r++; }
    for (let y = r; y < r + h; y++) for (let x = c; x < c + w; x++) taken.add(y * cols + x);
    return [kind, r, c, r + h - 1];
  });
  const last = Math.max(...at.map((a) => a[3]));
  return at.map(([kind, r, c]) => kind !== "tile" ? "" : r > 0 && r < last && (c + 2 * r) % 4 === 3 ? "n" : (r + c) % 2 ? "w" : "g");
}
