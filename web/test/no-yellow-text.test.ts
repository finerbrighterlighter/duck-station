/**
 * Site rule (decisions "No yellow text", 2026-12-06; OsloMet: yellow is a fill, never a text colour):
 * yellow characters only in split-flap cells (components/board/SplitFlap.astro). Yellow underlines,
 * rules, rings and fills stay. On a navy tile, values and accent links are white (--t-hi); marks
 * that stay yellow (bars, dots, outlines) read --t-ring.
 */
import { describe, expect, test } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const SRC = new URL("../src/", import.meta.url).pathname;
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(css|astro)$/.test(f) ? [p] : [];
  });
// a text colour (not background-color, border-color, outline-color, text-decoration-color, ...)
const TEXT_YELLOW = /(?<![-\w])color:\s*(var\(--yellow\)|#ffdc00)/gi;

describe("no yellow text", () => {
  test("only split-flap cells set yellow text", () => {
    const hits = files(SRC).flatMap((p) => {
      const n = (readFileSync(p, "utf-8").match(TEXT_YELLOW) ?? []).length;
      return n ? [`${relative(SRC, p)} (${n})`] : [];
    });
    expect(hits).toEqual(["components/board/SplitFlap.astro (1)"]);
  });

  test("a navy tile's accent text is white; its marks stay yellow", () => {
    const css = readFileSync(join(SRC, "components/tiles/tiles.css"), "utf-8");
    const navy = css.match(/\.tile\.c-navy, \.tile\.c-photo \{([^}]*)\}/)![1];
    expect(navy).toMatch(/--t-hi: var\(--white\)/);
    expect(navy).toMatch(/--t-ring: var\(--yellow\)/);
    // --t-ring draws marks, never text
    for (const p of files(SRC)) expect(readFileSync(p, "utf-8"), relative(SRC, p)).not.toMatch(/(?<![-\w])color:\s*var\(--t-ring/);
  });
});
