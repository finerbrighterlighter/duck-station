// @vitest-environment jsdom
/**
 * Portrait art in the Photo tile (docs/plans/done/2026-12-05-portrait-tile.md): the Source choice,
 * the shape filter, the ink per tile colour, the style per size, the tile colour, the shipped
 * files, and the picker in tiles-runtime.js. The built markup: photo-portrait-build.test.ts.
 */
import { afterEach, describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { SettingsFor } from "../src/lib/tile-types";
import { PHOTO_SOURCES, photoSource } from "../src/lib/tile-options";
import { isPhotoType, photoInstant } from "../src/lib/photo-type";
import { PORTRAITS, PORTRAIT_INKS, contrast, portraitInk, portraitInks, portraitPaper, portraitPool, portraitStyle, portraitUrl, type Portrait } from "../src/lib/portraits";
import { tileColour } from "../src/lib/tiles";
// @ts-ignore plain JS module served from /js/
import * as rt from "../public/js/tiles-runtime.js";

const WEB = resolve(__dirname, "..");
const P = (name: string, aspect: number): Portrait => ({ name, aspect });

describe("Source choice per Photo type (lib/tile-options, lib/photo-type)", () => {
  it("My photo: This image or Random portrait; Unsplash: One photo or Random from my Unsplash", () => {
    expect(PHOTO_SOURCES.MyPhoto.map((c) => [c.value, c.label])).toEqual([["", "This image"], ["portrait", "Random portrait"]]);
    expect(PHOTO_SOURCES.Unsplash.map((c) => [c.value, c.label])).toEqual([["", "One photo"], ["unsplash", "Random from my Unsplash"]]);
  });

  it("a source the type does not take reads as its first choice", () => {
    expect([photoSource({ source: "portrait" }, "MyPhoto"), photoSource({ source: "unsplash" }, "MyPhoto"), photoSource(undefined, "MyPhoto")]).toEqual(["portrait", "", ""]);
    expect([photoSource({ source: "unsplash" }, "Unsplash"), photoSource({ source: "portrait" }, "Unsplash"), photoSource({ source: "flickr" }, "Unsplash")]).toEqual(["unsplash", "", ""]);
  });

  it("the Photo types are My photo and Unsplash (no data has the old \"Photo\" since migration 1700000045)", () => {
    expect([isPhotoType("MyPhoto"), isPhotoType("Unsplash"), isPhotoType("Photo"), isPhotoType("Photos")]).toEqual([true, true, false, false]);
  });

  it("instant by default for Unsplash, full bleed for My photo; a style setting wins", () => {
    expect([photoInstant("Unsplash", {}), photoInstant("MyPhoto", {}), photoInstant("Unsplash", { style: "bleed" }), photoInstant("MyPhoto", { style: "instant" })])
      .toEqual([true, false, false, true]);
  });
});

describe("lib/portraits", () => {
  // the portraits are not in git (all rights reserved): ops/sync_private_assets.py copies them;
  // a public clone has none, and these two tests skip
  it.skipIf(!PORTRAITS.length)("the shipped list is the public set, each with its files for both styles and both masters", () => {
    expect(PORTRAITS.map((p) => p.name)).toEqual(["closeup", "laugh", "hood", "eyes", "pout", "boat", "steps", "calton"]);
    for (const p of PORTRAITS) for (const style of ["engraving", "engraving_bold"] as const) for (const dark of [false, true]) {
      expect(existsSync(join(WEB, "public", portraitUrl(p.name, style, dark)))).toBe(true);
    }
  });

  it.skipIf(!PORTRAITS.length)("tall tiles take tall portraits, wide tiles wide ones, in list order", () => {
    expect(portraitPool(PORTRAITS, "p").map((p) => p.name)).toEqual(["closeup", "eyes", "pout"]);
    expect(portraitPool(PORTRAITS, "l").map((p) => p.name)).toEqual(["laugh", "hood", "boat", "steps", "calton"]);
  });

  it("no portrait of that shape: the closest one; an empty list: none", () => {
    const tallOnly = [P("a", 0.75), P("b", 0.95), P("c", 0.6)];
    expect(portraitPool(tallOnly, "l").map((p) => p.name)).toEqual(["b"]);
    expect(portraitPool([P("w", 1.33), P("x", 1.1)], "p").map((p) => p.name)).toEqual(["x"]);
    expect(portraitPool([], "p")).toEqual([]);
  });

  it("Automatic ink per tile colour (owner mapping): navy on the light master, white on the dark master on navy", () => {
    const auto = (ink: string, dark: boolean) => ({ ink, dark, custom: false, fallback: false });
    expect(["yellow", "white"].map((c) => portraitInk(c))).toEqual(Array(2).fill(auto("#00205B", false)));
    // light tile: pencil, an engraving on paper (owner 2026-12-06); choosing navy there is a custom ink
    expect(portraitInk("light")).toEqual(auto("#3A3A3A", false));
    expect(portraitInk("light", "navy")).toEqual({ ink: "#00205B", dark: false, custom: true, fallback: false });
    expect(portraitInk("light", "pencil")).toEqual(auto("#3A3A3A", false));
    expect(portraitInk("navy")).toEqual(auto("#FFFFFF", true));
    expect(portraitUrl("closeup", "engraving", true)).toBe("/portraits/engraving-dark/closeup.svg");
    expect(portraitUrl("closeup", "engraving", false, "/admin/")).toBe("/admin/portraits/engraving/closeup.svg");
  });

  it("only inks with a WCAG ratio of 4.5 or more on the paper are offered", () => {
    expect(portraitInks("white")).toEqual(["navy", "pencil", "black"]);
    expect(portraitInks("light")).toEqual(["navy", "pencil", "black"]);
    expect(portraitInks("yellow")).toEqual(["navy", "pencil", "black"]);
    expect(portraitInks("navy")).toEqual(["yellow", "white"]);
    for (const c of ["white", "light", "yellow", "navy"]) for (const k of portraitInks(c)) expect(contrast(PORTRAIT_INKS[k], portraitPaper(c))).toBeGreaterThanOrEqual(4.5);
    expect(contrast("#00205B", "#FFFFFF")).toBeCloseTo(15.47, 1);
    // an instant print: the window is the paper (white on yellow and light tiles, light on white)
    expect(portraitPaper("white", true)).toBe("#F2F2F2");
    expect(portraitPaper("yellow", true)).toBe("#FFFFFF");
  });

  it("a chosen ink: inline when it reads; an ink that does not read falls back to Automatic", () => {
    expect(portraitInk("white", "pencil")).toEqual({ ink: "#3A3A3A", dark: false, custom: true, fallback: false });
    expect(portraitInk("navy", "yellow")).toEqual({ ink: "#FFDC00", dark: true, custom: true, fallback: false });
    expect(portraitInk("white", "navy")).toEqual({ ink: "#00205B", dark: false, custom: false, fallback: false }); // = Automatic
    expect(portraitInk("white", "yellow")).toEqual({ ink: "#00205B", dark: false, custom: false, fallback: true });
    expect(portraitInk("navy", "black")).toEqual({ ink: "#FFFFFF", dark: true, custom: false, fallback: true });
    expect(portraitInk("yellow", "chalk").fallback).toBe(true);
  });

  it("the fine engraving on tall and large tiles, the bold one on small and wide tiles", () => {
    expect(["small", "wide", "tall", "large"].map(portraitStyle)).toEqual(["engraving_bold", "engraving_bold", "engraving", "engraving"]);
  });

  it("the site CSS uses the same inks as portraitInk", () => {
    const css = readFileSync(join(WEB, "src/components/tiles/Photo.astro"), "utf-8");
    expect(css).toMatch(/\.t-Photo \.ph-pt \{ background-color: var\(--pt-ink, var\(--navy\)\);/);
    expect(css).toMatch(/\.t-Photo\.c-navy \.ph-pt \{ background-color: var\(--pt-ink, var\(--white\)\); \}/);
    const tokens = readFileSync(join(WEB, "src/styles/tokens.css"), "utf-8");
    expect(tokens).toContain(`--navy: ${portraitInk("yellow").ink};`);
    expect(tokens).toContain(`--white: ${portraitInk("navy").ink};`);
  });

  it("a portrait tile is yellow unless it names a colour; an instant print is white; never 'photo'", () => {
    const t = (settings: SettingsFor<"MyPhoto">) => ({ type: "MyPhoto" as const, settings });
    expect(tileColour(t({ source: "portrait" }))).toBe("yellow");
    expect(tileColour(t({ source: "portrait", colour: "navy" }))).toBe("navy");
    expect(tileColour(t({ source: "portrait", style: "instant" }))).toBe("white");
    expect(tileColour(t({ source: "" }))).toBe("photo");
    expect(tileColour({ type: "Unsplash", settings: { source: "portrait", style: "bleed" } })).toBe("photo"); // Unsplash takes no portrait
  });
});

describe("tiles-runtime pickPortraits", () => {
  afterEach(() => { document.body.innerHTML = ""; });
  const mount = (list?: string) => {
    document.body.innerHTML = `<div class="ph-pt" role="img"${list ? ` data-pt="${list}"` : ""} style="--pt0:url(/portraits/engraving_bold-dark/closeup.svg);--pt-ink:#FFDC00"></div>`;
    return document.querySelector<HTMLElement>(".ph-pt")!;
  };

  it("picks one name of the list into --pt; the style, master, ink and the built --pt0 stay", () => {
    const el = mount("closeup eyes pout");
    rt.pickPortraits(document, () => 0.99);
    expect(el.style.getPropertyValue("--pt")).toBe("url(/portraits/engraving_bold-dark/pout.svg)");
    rt.pickPortraits(document, () => 0.4);
    expect(el.style.getPropertyValue("--pt")).toBe("url(/portraits/engraving_bold-dark/eyes.svg)");
    expect(el.style.getPropertyValue("--pt0")).toBe("url(/portraits/engraving_bold-dark/closeup.svg)");
    expect(el.style.getPropertyValue("--pt-ink")).toBe("#FFDC00");
  });

  it("--ptd is the inverted master for dark mode; an inverted one stays as it is", () => {
    document.body.innerHTML = `<div class="ph-pt" data-pt="laugh" style="--pt0:url(/portraits/engraving/hood.svg)"></div>`;
    const el = document.querySelector<HTMLElement>(".ph-pt")!;
    rt.pickPortraits(document, () => 0);
    expect(el.style.getPropertyValue("--pt")).toBe("url(/portraits/engraving/laugh.svg)");
    expect(el.style.getPropertyValue("--ptd")).toBe("url(/portraits/engraving-dark/laugh.svg)");
    const dark = mount("closeup");
    rt.pickPortraits(document, () => 0);
    expect(dark.style.getPropertyValue("--ptd")).toBe("url(/portraits/engraving_bold-dark/closeup.svg)");
  });

  it("no list (one portrait of that shape): --pt is the built portrait", () => {
    const el = mount();
    rt.pickPortraits(document, () => 0.5);
    expect(el.style.getPropertyValue("--pt")).toBe("url(/portraits/engraving_bold-dark/closeup.svg)");
  });

  it("the CSS shows --pt0 without script and waits for --pt with script", () => {
    const css = readFileSync(join(WEB, "src/components/tiles/Photo.astro"), "utf-8");
    expect(css).toContain("mask: var(--pt, var(--pt0)) center bottom / contain no-repeat;");
    expect(css).toContain("@media (scripting: enabled) { .t-Photo .ph-pt { -webkit-mask-image: var(--pt, none); mask-image: var(--pt, none); } }");
  });
});
