/**
 * Tile type scales with the tile box (2026-12-03, iPad report). Every board tile is a size
 * container; focal type (split-flaps, the name, the song, the paper headline) uses cqi / cqh,
 * not vw; the split-flap cell takes the smallest of its ceiling, the width per cell and the
 * tile's height budget (--flap-h). The publish layout check covers the tablet widths.
 * The browser side (no overflow at those widths) runs in polish.test.ts and spancaps.test.ts.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";

const WEB = resolve(__dirname, "..");
const TILES = join(WEB, "src", "components", "tiles");
const read = (p: string) => readFileSync(p, "utf-8");
/** A tile's CSS: its component's global style, plus its inline/<Type>.css (on a page only where drawn, 2026-12-08). */
const styles = (f: string) => [...read(join(TILES, f)).matchAll(/<style is:global>([\s\S]*?)<\/style>/g)].map((m) => m[1])
  .concat(existsSync(join(TILES, "inline", f.replace(".astro", ".css"))) ? [read(join(TILES, "inline", f.replace(".astro", ".css")))] : []).join("\n");
const fontDecls = (css: string) => [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/(?:font-size|font)\s*:([^;}]*)/g)].map((m) => m[1]);
const req = createRequire(import.meta.url);

describe("check_layout widths", () => {
  const { WIDTHS, insetFor } = req(join(WEB, "..", "ops", "check_layout.js"));
  it("checks the phone, the tablets (744, 820, 1024, 1366) and the desktops", () => {
    expect(WIDTHS.map(([w]: number[]) => w)).toEqual([390, 744, 820, 1024, 1366, 1440, 1920]);
  });
  it("fakes a bottom inset on phone widths, side insets on desktop widths", () => {
    expect(insetFor(390)).not.toMatch(/safe-l/);
    expect(insetFor(744)).not.toMatch(/safe-l/);
    expect(insetFor(820)).toMatch(/--safe-l:47px/);
    expect(insetFor(1366)).toMatch(/--safe-r:47px/);
  });
});

describe("tile type follows the tile box", () => {
  it("board tiles are size containers", () => {
    expect(read(join(TILES, "tiles.css"))).toMatch(/\.tiles > \.tile \{ container-type: size; \}/);
  });

  it("phone rows grow with the width from 190 px up to 228 px", () => {
    expect(read(join(TILES, "tiles.css"))).toMatch(/--row: clamp\(190px, calc\(\(100vw - var\(--safe-l\) - var\(--safe-r\)\) \* \.3\), 228px\)/);
  });

  it("split-flap cells take the smallest of the ceiling, the width per cell and the height budget", () => {
    const css = read(join(WEB, "src", "components", "board", "SplitFlap.astro"));
    const font = fontDecls(css).find((d) => d.includes("var(--mono)"))!;
    expect(font).toMatch(/min\(var\(--flap-size, 1\.6rem\)/);
    expect(font).toMatch(/100cqi - var\(--n, 1\) \* 3px/);
    expect(font).toMatch(/\(var\(--flap-h, 100cqh\) - 2px\) \/ 1\.35/);
  });

  it("Next stop, Working on and Clock give their flaps a height budget from 100cqh", () => {
    expect(styles("NextStop.astro")).toMatch(/--nx-av: calc\(100cqh/);
    expect(styles("NextStop.astro")).toMatch(/\.k \+ \.flap \{ --flap-h/);
    expect(styles("NextStop.astro")).toMatch(/\.flap \+ \.flap \{ --flap-h/);
    expect(styles("WorkingOn.astro")).toMatch(/--wo-av: calc\(100cqh/);
    expect(styles("Clock.astro")).toMatch(/--flap-h: calc\(100cqh/);
  });

  it("short Next stop and Working on tiles drop the status line first", () => {
    for (const f of ["NextStop.astro", "WorkingOn.astro"]) expect(styles(f)).toMatch(/@container \(max-height: 130px\) \{[^@]*\.status \{ display: none; \}/);
  });

  it("no focal font size in a tile reads the viewport (vw)", () => {
    for (const f of ["Name.astro", "NextStop.astro", "WorkingOn.astro", "Clock.astro", "Listening.astro", "FeaturedPaper.astro", "Text.astro"]) {
      for (const d of fontDecls(styles(f))) expect(d, `${f}: ${d}`).not.toMatch(/\d(vw|vh)\b/);
    }
    expect(styles("Name.astro")).not.toMatch(/min-height: 62vh/);
  });
});
