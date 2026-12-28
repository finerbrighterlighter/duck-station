// Physical split-flap cells (docs/plans/done/2026-12-07-flap-physical.md): the cell CSS in SplitFlap.astro.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const src = readFileSync(join(__dirname, "..", "src", "components", "board", "SplitFlap.astro"), "utf-8");
const css = (src.match(/<style is:global>([\s\S]*?)<\/style>/)?.[1] ?? "").replace(/\/\*[\s\S]*?\*\//g, "");
/** The declarations of every rule whose selector list contains `sel` exactly, joined. */
const rule = (sel: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .filter((m) => m[1].split(",").map((s) => s.trim()).includes(sel)).map((m) => m[2]).join(";");

describe("physical split-flap cells (SplitFlap.astro)", () => {
  it("the cell: solid background (axe reads it), rounded, shadow with a light edge, own stacking context", () => {
    const c = rule(".flap .c");
    expect(c).toMatch(/background:\s*#[0-9A-Fa-f]{6}/);
    expect(c).not.toMatch(/gradient/);
    expect(c).toMatch(/border-radius/);
    expect(c).toMatch(/box-shadow:[^;]*0 0 0 1px/);
    expect(c).toMatch(/isolation:\s*isolate/);
  });
  it("the halves and the dark seam sit behind the text", () => {
    const b = rule(".flap .c::before");
    expect(b).toMatch(/background:\s*var\(--flap-face\)/);
    expect(rule(".flap")).toMatch(/--flap-face:\s*linear-gradient\(#0A0B0E, #0A0B0E\) 0 50%/); // the seam band first
    expect(b).toMatch(/z-index:\s*-1/);
  });
  it("pins only on large cells; the old hairline is gone", () => {
    expect(rule(".flap--l .c::after")).toMatch(/content/);
    expect(rule(".flap--xl .c::after")).toMatch(/content/);
    expect(css).not.toMatch(/top:\s*50%;\s*height:\s*1px/);
  });
  it("separators and plain text get no halves, no pins", () => {
    for (const s of [".flap .c.sp::before", ".flap .c.sp::after", ".flap--plain .c.plain::before", ".flap--plain .c.plain::after"]) {
      expect(rule(s), s).toMatch(/display:\s*none/);
    }
  });
  it("half-flap leaves: the glyph from data-ch, a falling top and a landing bottom", () => {
    expect(rule(".flap .leaf::before")).toMatch(/content:\s*attr\(data-ch\)/);
    expect(css).toMatch(/@keyframes flap-fall/);
    expect(css).toMatch(/@keyframes flap-land/);
    expect(css).not.toMatch(/flap-flip/);
    expect(css).toMatch(/prefers-reduced-motion[^{]*\{[^}]*\.flap \.leaf\s*\{\s*display:\s*none/);
  });
  it("yellow glyphs stay above 7:1 (AAA) on the cell and on every gradient stop (ops/a11y.js skips axe's pseudo-element answer on flap cells)", () => {
    const lum = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
    const stops = [...`${rule(".flap .c")};${rule(".flap")}`.matchAll(/#[0-9A-Fa-f]{6}/g)].map((m) => m[0]);
    expect(stops.length).toBeGreaterThanOrEqual(6);
    for (const c of stops) expect(ratio("#FFDC00", c), c).toBeGreaterThan(7);
  });
});

