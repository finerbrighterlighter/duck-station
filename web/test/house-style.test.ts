/**
 * /house-style/ data (owner request 2026-12-07, lib/house-style.ts): every file the page names is a copy
 * from ops/sync_house_style.py, and every copy is used; the duck gallery uses synced kit ducks.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import kit from "../src/lib/kit-ducks.json";
import { DOWNLOADS, DUCK_PICKS, HOUSE_STYLE_REPO_PUBLIC, HOUSE_WALLPAPERS_REPO, MARKS, duckGallery, pageFiles } from "../src/lib/house-style";
import { RESERVED_SEGMENTS } from "../src/i18n/languages";

const PUB = resolve(__dirname, "..", "public");
const HS = join(PUB, "house-style");
const walk = (d: string): string[] =>
  readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [relative(HS, join(d, n))]));

describe("house style page data", () => {
  it("names exactly the synced copies", () => {
    expect(pageFiles()).toEqual(walk(HS).sort());
  });

  it("the duck gallery shows about 12 synced kit ducks, each with alt text", () => {
    const cards = duckGallery(kit as any);
    expect(cards).toHaveLength(DUCK_PICKS.length);
    expect(cards.length).toBeGreaterThanOrEqual(10);
    for (const c of cards) {
      expect(existsSync(join(PUB, c.src)), c.src).toBe(true);
      expect(c.alt.length, c.name).toBeGreaterThan(20);
    }
    expect(() => duckGallery([])).toThrow(/not a kit duck/);
  });

  it("licences: the professional marks are all rights reserved, the mascot and colour cards CC BY 4.0", () => {
    const lic = Object.fromEntries(DOWNLOADS.map((d) => [d.name, d.licence]));
    expect(lic).toEqual({
      "Lockup, single line": "arr", "Lockup, stacked": "arr", Wordmark: "arr", "Logo duck": "arr",
      "Mascot duck": "ccby", "Colour cards": "ccby",
    });
    expect(MARKS.map((m) => m.name)).toEqual(["Lockup", "Wordmark", "Logo duck", "Mascot"]);
  });

  it("the guide repo link is on: the house-style repo is public since 2026-12-07", () => {
    expect(HOUSE_STYLE_REPO_PUBLIC).toBe(true);
  });

  it("links the public house-wallpapers repo", () => {
    expect(HOUSE_WALLPAPERS_REPO).toBe("https://github.com/finerbrighterlighter/house-wallpapers");
  });

  it("house-style is a reserved path segment", () => {
    expect(RESERVED_SEGMENTS.has("house-style")).toBe(true);
  });
});
