/**
 * Tiles A (Aurora, Blood, NextH, Places, Quack) in the admin:
 *   - fit.ts: a line each, a whole board row, the picker group from the registry category
 *   - TileView: each tile drawn with the site's own markup (lib/tiles-a.ts)
 */
import { cleanup, render } from "@testing-library/preact";
import { afterEach, describe, expect, test } from "vitest";
import type { PageRec, TileRec } from "../src/records";
import { MIN_ROWS, WHAT, categoryOf } from "../src/screens/Home/fit";
import { TileView, type SiteData } from "../src/screens/Home/TileView";

const NEW = ["Aurora", "Blood", "NextH", "Places", "Quack"];
const NOW = new Date("2026-12-05T05:00:00Z");
const tile = (id: string, type: string, settings: Record<string, unknown>, size = "small", position = 1) =>
  ({ id, type, size, position, layout_name: "desktop", layout: { desktop: { position, size } }, settings, label_mm: "", unpublish: false }) as unknown as TileRec;
const SITE: SiteData = {
  works: [], posts: [], files: [], unsplash: [], now: NOW, seed: 1, tiles: [],
  live: { aurora: { ok: true, fetched_at: "2026-12-05T04:50:00Z", data: { likely: true, kp: 5, dark: true, cloud: 10 } } } as any,
  citations: { "10.1/a": 17, "10.1/b": 15, "10.1/c": 7, "10.1/d": 6, "10.1/e": 3 },
  settings: { based_in: { zone: "Europe/Oslo", city: "Trondheim" } },
  feeds: {
    pages: [
      { url: "/blood/", data: { blood: { donations: { count: 18, last: "2026-11-12" } } } },
      { url: "/about/", body: "## Yangon, 2012–2019\n\nx\n\n## Bangkok, 2019–2027\n\ny\n", data: {} },
    ] as unknown as PageRec[],
  },
};

afterEach(cleanup);

function draw(t: TileRec, data: SiteData = SITE): HTMLElement {
  const { container } = render(<TileView t={t} pl={{ row: 0, col: 0, w: 6, h: 2 } as any} which="desktop" rows={2} cols={12} data={data} />);
  return container.querySelector(".tile") as HTMLElement;
}

describe("fit.ts", () => {
  test("a line each, a whole board row; groups by the registry category", () => {
    for (const t of NEW) {
      expect(WHAT[t], t).toBeTruthy();
      expect(MIN_ROWS[t], t).toBe(1);
    }
    expect(categoryOf("Aurora")).toBe("live");
    expect(categoryOf("NextH")).toBe("work");
    expect(categoryOf("Blood")).toBe("personal");
    expect(categoryOf("Quack")).toBe("fun");
  });
});

describe("TileView draws the site's markup", () => {
  test("Aurora, Blood, Next h, Places, Quack", () => {
    expect(draw(tile("a1", "Aurora", {})).querySelector(".ar.yes b")!.textContent).toBe("Yes.");
    expect(draw(tile("a2", "Blood", {})).querySelector(".bd-n")!.textContent).toBe("18");
    expect(draw(tile("a3", "NextH", {}, "wide")).querySelector(".nh-line")!.textContent).toContain("Paper 5 needs 2 more citations.");
    expect([...draw(tile("a6", "Places", {}, "wide")).querySelectorAll(".pl b")].map((b) => b.textContent)).toEqual(["Yangon", "Bangkok"]);
    const q = draw(tile("a7", "Quack", { colour: "navy" }));
    expect(q.querySelector("symbol#qk-quack-blueprint-white-a7")).toBeTruthy();
    expect(q.querySelector("button[data-quack]")!.textContent).toContain("Quack.");
  });

  test("Countdown Day N: the count and the line after the day", () => {
    const el = draw(tile("a8", "Countdown", { date: "2026-11-01", after: "count", count_sub: "in Trondheim", count_label: "Trondheim" }));
    expect(el.querySelector(".k")!.textContent).toContain("Trondheim");
    expect(el.querySelector(".cd-sub")!.textContent).toBe("in Trondheim");
  });
});
