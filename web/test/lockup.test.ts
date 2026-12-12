import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  BAR_MARKS, DUCK_MONO, DUCK_NAVY, DUCK_WHITE, LOCKUP_MONO, LOCKUP_NAVY, LOCKUP_WHITE, lockupSources, withBarMarks, type BarTone, type LockupTones,
} from "../src/lib/lockup";

const PUB = join(__dirname, "..", "public");
const plan = (t: LockupTones) => lockupSources(t).map((s) => `${s.media} ${s.srcset}`);
const P = "(max-width: 760px)";
const D = "(min-width: 761px)";
const DARK = "screen and (prefers-color-scheme: dark)";

describe("bar marks by ground (lib/lockup.ts)", () => {
  it("navy bars: the colour white marks on screen; phones the logo duck alone", () => {
    expect(plan({ phone: "navy", desktop: "navy" })).toEqual([`screen and ${P} ${DUCK_WHITE}`, `screen and ${D} ${LOCKUP_WHITE}`]);
  });
  it("yellow bars: the one-colour navy marks (light and dark mode alike)", () => {
    expect(plan({ phone: "yellow", desktop: "yellow" })).toEqual([`screen and ${P} ${DUCK_MONO}`, `screen and ${D} ${LOCKUP_MONO}`]);
  });
  it("white and light bars: colour navy, colour white in dark mode, per layout", () => {
    expect(plan({ phone: "yellow", desktop: "white" })).toEqual([`screen and ${P} ${DUCK_MONO}`, `${DARK} and ${D} ${LOCKUP_WHITE}`]);
    expect(plan({ phone: "light", desktop: "light" }))
      .toEqual([`${DARK} and ${P} ${DUCK_WHITE}`, `screen and ${P} ${DUCK_NAVY}`, `${DARK} and ${D} ${LOCKUP_WHITE}`]);
  });
  it("a yellow bar never gets a mark with a yellow (#FFDC00) beak, on any layout or scheme", () => {
    const tones: BarTone[] = ["yellow", "navy", "light", "white"];
    for (const phone of tones) for (const desktop of tones) {
      for (const s of lockupSources({ phone, desktop })) {
        const onYellow = (s.media.includes(P) && phone === "yellow") || (s.media.includes(D) && desktop === "yellow");
        if (onYellow) expect(readFileSync(join(PUB, s.srcset), "utf-8"), `${phone}/${desktop} ${s.media}`).not.toMatch(/#FFDC00/i);
      }
    }
    // the <img> fallback (colour navy lockup) is only for print and light desktop bars, never a yellow screen bar
    for (const phone of tones) {
      const m = lockupSources({ phone, desktop: "yellow" }).map((s) => s.media);
      expect(m).toContain(`screen and ${D}`);
      if (phone === "yellow") expect(m).toContain(`screen and ${P}`);
    }
  });
  it("every bar file is a synced copy in web/public", () => {
    for (const f of [LOCKUP_NAVY, ...BAR_MARKS]) expect(existsSync(join(PUB, f)), f).toBe(true);
  });
});

describe("bar sources after the build (withBarMarks; integrations/head-tone.ts)", () => {
  const bar = `<picture data-bar-mark><img src="${LOCKUP_NAVY}"></picture>`;
  it("puts the sources of the tones before the fallback <img>", () => {
    expect(withBarMarks(bar, { phone: "navy", desktop: "navy" })).toBe(
      `<picture data-bar-mark><source media="screen and ${P}" srcset="${DUCK_WHITE}" width="34" height="27">`
      + `<source media="screen and ${D}" srcset="${LOCKUP_WHITE}" width="162" height="28"><img src="${LOCKUP_NAVY}"></picture>`);
  });
  it("a page without a tone gets the white bar's sources; a page without a bar is unchanged", () => {
    expect(withBarMarks(bar, null)).toBe(withBarMarks(bar, { phone: "white", desktop: "white" }));
    expect(withBarMarks("<main></main>", null)).toBe("<main></main>");
  });
});

describe("print theme source (styles/base.css, layouts/Base.astro; the browser check is print-brand.test.ts)", () => {
  const css = readFileSync(join(__dirname, "..", "src", "styles", "base.css"), "utf-8").replace(/\/\*[\s\S]*?\*\//g, "");
  const dark = readFileSync(join(__dirname, "..", "src", "styles", "dark.css"), "utf-8");
  const base = readFileSync(join(__dirname, "..", "src", "layouts", "Base.astro"), "utf-8");
  it("paper forces the light head tokens, and dark mode never reaches paper", () => {
    const rule = css.match(/:root, \[data-head\], \[data-head-d\], \[data-head-p\] \{([^}]*)/)?.[1] ?? "";
    for (const v of ["--bar-bg: transparent !important", "--head-bg: transparent !important", "--bar-fg: #00205B !important", "--head-fg: #00205B !important"]) expect(rule).toContain(v);
    expect(dark).toMatch(/@media screen and \(prefers-color-scheme: dark\)/);
    expect(dark).not.toMatch(/@media \(prefers-color-scheme: dark\)/);
  });
  it("the colophon lockup is the navy file, with no ground of its own", () => {
    expect(base).toMatch(/<aside class="pc"><img src="\/house-style\/lockup\/lockup-single-navy\.svg"/);
    for (const m of css.matchAll(/\.pc[^{,]*\{([^}]*)\}/g)) expect(m[1]).not.toMatch(/background/);
  });
});
