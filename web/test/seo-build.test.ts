/**
 * Search snippet and metadata (decisions.md, 2026-12-09) in the plain fixtures build:
 *   - every home board tile except the Name tile has Google's data-nosnippet, so no search result
 *     quotes tile text (the Contact tile's labels and its three address lengths);
 *   - the footer has data-nosnippet;
 *   - the fixtures have no search description, so the home description is the Name tile's line.
 * The build with a search description is burmese-off.test.ts (one extra build for several settings).
 */
import { beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse, type HTMLElement } from "node-html-parser";
import { loadAll } from "../src/lib/pb";
import { firstOfType } from "../src/lib/tiles";
import { noSnippet } from "../src/lib/core-tiles";
import { searchDescription } from "../src/lib/search-description";
import { plainDist } from "./kit";

let home: HTMLElement;
beforeAll(() => {
  home = parse(readFileSync(join(plainDist(), "index.html"), "utf-8"));
}, 300_000);

describe("data-nosnippet", () => {
  it("the rule: every tile type but Name", () => {
    expect(noSnippet("Name")).toBe(false);
    for (const t of ["Contact", "Text", "Works", "Duck", "Clock"]) expect(noSnippet(t), t).toBe(true);
  });

  it("built home: the Name tile has none, every other tile has it", () => {
    const tiles = home.querySelectorAll(".tiles .tile");
    expect(tiles.length).toBeGreaterThan(10);
    const names = tiles.filter((t) => t.classList.contains("t-Name"));
    expect(names.length).toBeGreaterThan(0);
    for (const t of tiles) {
      const id = `${t.getAttribute("class")} ${t.getAttribute("data-tile-id")}`;
      expect(t.hasAttribute("data-nosnippet"), id).toBe(!t.classList.contains("t-Name"));
    }
    // the Contact tile, the source of the "word salad", is covered
    const contact = tiles.filter((t) => t.classList.contains("t-Contact"));
    for (const t of contact) expect(t.hasAttribute("data-nosnippet")).toBe(true);
  });

  it("the footer has it", () => {
    expect(home.querySelector("footer.site-foot")?.hasAttribute("data-nosnippet")).toBe(true);
  });
});

describe("home description without a search description", () => {
  it("falls back to the Name tile line (meta and og)", async () => {
    const site = await loadAll({ source: "fixtures" });
    expect(searchDescription(site.settings)).toBe("");
    const line = firstOfType(site.tiles, "Name")?.settings?.line;
    expect(line).toBeTruthy();
    expect(home.querySelector('meta[name="description"]')?.getAttribute("content")).toBe(line);
    expect(home.querySelector('meta[property="og:description"]')?.getAttribute("content")).toBe(line);
  });

  it("searchDescription: folds spaces; a missing or non-text value is empty", () => {
    expect(searchDescription({ search_description: "  a \n b  " })).toBe("a b");
    expect(searchDescription({ search_description: 3 })).toBe("");
    expect(searchDescription(null)).toBe("");
  });
});
