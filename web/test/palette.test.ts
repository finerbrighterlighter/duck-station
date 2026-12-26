/**
 * lib/palette.ts holds hex copies of the CSS colour tokens (A-F8). The CSS is the truth: this
 * test parses styles/tokens.css and the dark-mode :root of styles/dark.css and fails on drift.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DARK_TONE_HEX, TONE_HEX, TONE_VAR } from "../src/lib/palette";
import { TILE_COLOURS } from "../src/lib/tiles";

const css = (f: string) => readFileSync(resolve(__dirname, "../src/styles", f), "utf8");
/** The custom properties of the first `:root { ... }` block in a CSS text. */
function rootVars(text: string): Record<string, string> {
  const block = text.match(/:root\s*\{([^}]*)\}/);
  if (!block) throw new Error("no :root block");
  const out: Record<string, string> = {};
  for (const m of block[1].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out[m[1]] = m[2].trim().toUpperCase();
  return out;
}

describe("palette.ts against the CSS tokens", () => {
  const light = rootVars(css("tokens.css"));
  const dark = { ...light, ...rootVars(css("dark.css")) };
  it("covers every tile colour", () => {
    expect(Object.keys(TONE_HEX).sort()).toEqual([...TILE_COLOURS].sort());
    expect(Object.keys(DARK_TONE_HEX).sort()).toEqual([...TILE_COLOURS].sort());
  });
  for (const c of TILE_COLOURS) {
    it(`${c}: light hex is tokens.css ${TONE_VAR[c]}`, () => expect(TONE_HEX[c]).toBe(light[TONE_VAR[c]]));
    // a navy block takes --navy-f: in dark mode --navy is the text colour
    it(`${c}: dark hex is dark.css`, () => expect(DARK_TONE_HEX[c]).toBe(dark[c === "navy" ? "--navy-f" : TONE_VAR[c]]));
  }
});

describe("dark-mode islands read the block palette (A-F7)", () => {
  const light = rootVars(css("tokens.css"));
  it("the -b tokens hold the light values of tokens.css", () => {
    for (const v of ["navy", "white", "grey", "ink", "muted", "red", "rule"]) expect(light[`--${v}-b`], v).toBe(light[`--${v}`]);
    for (const v of ["navy", "red"]) expect(light[`--${v}-f`], v).toBe(light[`--${v}`]); // navy blocks
  });
  it("no island spells a colour: each reads var(--…-b), a navy block var(--…-f) for its ground and red", () => {
    const { readdirSync, statSync } = require("node:fs") as typeof import("node:fs");
    const walk = (d: string): string[] => readdirSync(d).flatMap((f) => {
      const p = resolve(d, f);
      return statSync(p).isDirectory() ? walk(p) : /\.(css|astro)$/.test(f) ? [p] : [];
    });
    const islands = walk(resolve(__dirname, "../src")).flatMap((f) =>
      [...readFileSync(f, "utf8").matchAll(/color-scheme: light;([^}]*)\}/g)].map((m) => [f, m[1]] as const));
    expect(islands.length).toBeGreaterThanOrEqual(10);
    for (const [f, decls] of islands) {
      expect(decls, f).not.toMatch(/#[0-9a-f]{3,6}\b/i);
      for (const v of ["white", "grey", "ink", "muted", "rule"]) expect(decls, `${f} --${v}`).toContain(`--${v}: var(--${v}-b)`);
      const s = decls.includes("--navy: var(--navy-f)") ? "f" : "b";
      for (const v of ["navy", "red"]) expect(decls, `${f} --${v}`).toContain(`--${v}: var(--${v}-${s})`);
    }
  });
});
