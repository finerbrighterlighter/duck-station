/** public/js/posts-wall.js: tiles of the posts wall touch, so no two neighbours may share a colour. */
import { describe, expect, it } from "vitest";
// @ts-ignore plain JS module served from /js/
import { wallShades } from "../public/js/posts-wall.js";

/** The wall as rows of letters (y = the newest post, "." = empty, "-" = a year row), from a separate placement. */
function draw(items: string[], cols: number): string[][] {
  const shades: string[] = wallShades(items, cols);
  const rows: string[][] = [];
  const at = (r: number, c: number) => (rows[r] ??= Array(cols).fill("."))[c];
  let pos = 0;
  items.forEach((kind, i) => {
    const w = kind === "year" ? cols : kind === "feat" ? 2 : 1;
    const h = kind === "feat" && cols > 2 ? 2 : 1;
    for (; ; pos++) {
      const r = Math.floor(pos / cols), c = pos % cols;
      if (c + w <= cols && Array.from({ length: w }, (_, k) => at(r, c + k)).every((x) => x === ".")) {
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { at(r + y, c + x); rows[r + y][c + x] = kind === "year" ? "-" : kind === "feat" ? "y" : shades[i]; }
        break;
      }
    }
  });
  return rows;
}

describe("posts wall colours", () => {
  const walls = [
    ["feat", ...Array(17).fill("tile")],
    ["feat", "tile", "year", "tile", "tile", "tile", "year", ...Array(9).fill("tile")],
    ["year", "tile", "tile", ...Array(6).fill("tile")], // a filter that hides the newest post
    ["tile"],
    [],
  ];
  for (const cols of [4, 2]) for (const [n, items] of walls.entries()) {
    it(`wall ${n}, ${cols} columns: neighbours differ`, () => {
      const rows = draw(items, cols);
      const tile = (x?: string) => x === "n" || x === "g" || x === "w";
      rows.forEach((row, r) => row.forEach((x, c) => {
        if (!tile(x)) return;
        expect(row[c + 1], `row ${r} column ${c}`).not.toBe(x);
        expect(rows[r + 1]?.[c], `row ${r} column ${c}`).not.toBe(x);
      }));
    });
  }
  it("no navy tile in the first or the last row (the head and the footer are navy)", () => {
    for (const cols of [4, 2]) for (let k = 1; k < 30; k++) for (const top of [["feat"], []]) {
      const rows = draw([...top, ...Array(k).fill("tile")], cols);
      expect(rows[0], `${k} tiles`).not.toContain("n");
      expect(rows.at(-1), `${k} tiles`).not.toContain("n");
    }
  });
  it("the newest post and the year rows take no letter", () => expect(wallShades(["feat", "year", "tile"], 4).slice(0, 2)).toEqual(["", ""]));
});
