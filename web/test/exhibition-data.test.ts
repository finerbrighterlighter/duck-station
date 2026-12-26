/**
 * Works data for /exhibition/ (decisions.md "Exhibition data and switches", 2026-12-09):
 * lib/exhibition.ts (label, order, JSON, placeholder) and the gate switch (lib/exhibition-gate.ts
 * gateOn). The built page: exhibition-build.test.ts.
 */
import { describe, expect, it } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXHIBITION_LABEL_MAX, exhibitionData, exhibitionLabel, injectExhibitionData, scriptJson } from "../src/lib/exhibition";
import { exhibitionShipped } from "../src/lib/exhibition-copy";
import { gateOn } from "../src/lib/exhibition-gate";
import { langSitemap } from "../src/lib/sitemap";

const work = (o: Record<string, unknown>): any => ({
  slug: "x", url: "/works/journal/x/", type: "journal", title: "A title", short_title: "", date: "2020-05-01T00:00:00.000Z", ...o,
});
const PH = '<script type="application/json" id="exhibition-data">{"works":[]}</script>';

describe("exhibitionLabel", () => {
  it("takes exhibition_label, else short_title, else title, trimmed", () => {
    expect(exhibitionLabel(work({ exhibition_label: " Poster ", short_title: "Short" }))).toBe("Poster");
    expect(exhibitionLabel(work({ exhibition_label: "  ", short_title: "Short " }))).toBe("Short");
    expect(exhibitionLabel(work({ short_title: "" }))).toBe("A title");
    expect(exhibitionLabel(work({ exhibition_label: undefined, short_title: undefined }))).toBe("A title");
    expect(EXHIBITION_LABEL_MAX).toBe(18);
  });
});

describe("exhibitionData", () => {
  it("lists every dated work oldest first with slug, url, date, type and label", () => {
    const d = exhibitionData([
      work({ slug: "b", url: "/works/poster/b/", type: "poster", date: "2024-03-02T00:00:00.000Z", exhibition_label: "B label" }),
      work({ slug: "a", url: "/works/journal/a/", date: "2018-01-09T00:00:00.000Z", short_title: "A short" }),
      work({ slug: "none", url: "/works/journal/none/", date: null }),
    ]);
    expect(d).toEqual({
      works: [
        { slug: "a", url: "/works/journal/a/", date: "2018-01-09", type: "journal", label: "A short" },
        { slug: "b", url: "/works/poster/b/", date: "2024-03-02", type: "poster", label: "B label" },
      ],
    });
    expect(Object.keys(d.works[0])).toEqual(["slug", "url", "date", "type", "label"]);
  });
});

describe("scriptJson and injectExhibitionData", () => {
  it("writes < as \\u003c, so a label cannot close the script", () => {
    const j = scriptJson({ works: [{ label: "</script><b>" }] });
    expect(j).not.toContain("<");
    expect(j).toContain("\\u003c/script>\\u003cb>");
    expect(JSON.parse(j).works[0].label).toBe("</script><b>");
  });

  it("replaces only the placeholder's content", () => {
    const html = `<head></head><body>${PH}<script src="app.js" defer></script></body>`;
    expect(injectExhibitionData(html, '{"works":[1]}')).toBe(
      '<head></head><body><script type="application/json" id="exhibition-data">{"works":[1]}</script><script src="app.js" defer></script></body>',
    );
  });

  it("does nothing without a placeholder and fails with two", () => {
    expect(injectExhibitionData("<body></body>", "{}")).toBeNull();
    expect(() => injectExhibitionData(PH + PH, "{}")).toThrow(/2 placeholders/);
  });

  it("exhibitionShipped looks for public/exhibition/index.html", () => {
    const d = mkdtempSync(join(tmpdir(), "exh-"));
    expect(exhibitionShipped(d)).toBe(false);
    mkdirSync(join(d, "public", "exhibition"), { recursive: true });
    writeFileSync(join(d, "public", "exhibition", "index.html"), "");
    expect(exhibitionShipped(d)).toBe(true);
  });
});

describe("gate switch (settings exhibition_gate)", () => {
  it("is on when the key is missing; only false turns it off", () => {
    expect(gateOn({})).toBe(true);
    expect(gateOn(undefined)).toBe(true);
    expect(gateOn({ exhibition_gate: true })).toBe(true);
    expect(gateOn({ exhibition_gate: "false" })).toBe(true);
    expect(gateOn({ exhibition_gate: false })).toBe(false);
  });
});

describe("sitemap", () => {
  const site: any = { settings: {}, pages: [], posts: [], works: [] };
  it("lists /exhibition/ in English, without alternates, when the tree has the copy", () => {
    const xml = langSitemap(site, "en", { exhibition: true });
    expect(xml).toContain("<url><loc>https://htunteza.com/exhibition/</loc></url>");
    expect(langSitemap(site, "en", { exhibition: false })).not.toContain("/exhibition/");
  });
});
