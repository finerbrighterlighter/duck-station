/**
 * Tiles B (plan docs/plans/done/2026-12-05-tiles-b.md) in the admin:
 *   - fit.ts: each template in its picker group, with a line and a whole board row
 *   - TileView: each one drawn with the site's markup (lib/feed-tiles.ts) on /api/now data at the
 *     board's date; Based in moves Air today; no data: the plain lines
 */
import { cleanup, render } from "@testing-library/preact";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import type { TileRec } from "../src/records";
import { MIN_ROWS, WHAT, categoryOf } from "../src/screens/Home/fit";
import { TileView, type SiteData } from "../src/screens/Home/TileView";

const LIVE = JSON.parse(readFileSync(join(__dirname, "..", "..", "web", "test", "fixtures", "now.json"), "utf-8"));
const NOW = new Date("2026-12-04T05:00:00Z");
const GROUP: Record<string, string> = {
  Climates: "live", AirToday: "live", Kroner: "live", NewPaper: "work", LightsOut: "fun", MlbTeam: "fun", PhotoReach: "fun", Bots: "fun",
};
const tile = (id: string, type: string, settings: Record<string, unknown> = {}, size = "small") =>
  ({ id, type, size, position: 1, layout_name: "desktop", layout: { desktop: { position: 1, size } }, settings, label_mm: "", unpublish: false }) as unknown as TileRec;
const SITE: SiteData = { works: [], posts: [], files: [], unsplash: [], live: LIVE, now: NOW, seed: 1, tiles: [], settings: {} };

afterEach(cleanup);

function draw(t: TileRec, data: SiteData = SITE): HTMLElement {
  const { container } = render(<TileView t={t} pl={{ row: 0, col: 0, w: 6, h: 2 } as any} which="desktop" rows={2} cols={12} data={data} />);
  return container.querySelector(".tile") as HTMLElement;
}
const vis = (el: Element, sel: string) => { const e = el.querySelector(sel) as HTMLElement | null; return e && !e.hidden ? e.textContent : null; };

describe("fit.ts", () => {
  test("picker groups, a line each, a whole board row", () => {
    for (const [t, g] of Object.entries(GROUP)) {
      expect(categoryOf(t), t).toBe(g);
      expect(WHAT[t], t).toBeTruthy();
      expect(MIN_ROWS[t], t).toBe(1);
    }
  });
});

describe("TileView draws the site's markup", () => {
  test("each tile with data", () => {
    expect(vis(draw(tile("a", "Climates", {}, "wide")), ".cl-gap")).toBe("39° apart.");
    expect(vis(draw(tile("b", "LightsOut")), "[data-f1-n]")).toBe("Practice 1");
    const m = draw(tile("c", "MlbTeam", { team: "SF" }));
    expect(m.querySelector(".k")!.textContent).toBe("Giants");
    expect(vis(m, ".mlb-last")).toBe("Last: won 7–3 vs COL");
    expect(draw(tile("c2", "MlbTeam")).querySelector(".k")!.textContent).toBe("Dodgers");
    expect(vis(draw(tile("d", "Kroner")), ".fx-r")).toBe("1 NOK = 3.43 THB");
    expect(vis(draw(tile("e", "AirToday")), ".aq-n")).toBe("AQI 69");
    expect(vis(draw(tile("f", "PhotoReach")), ".pr-n")).toBe("2.1M");
    expect(vis(draw(tile("g", "NewPaper", {}, "wide")), ".np-q")).toBe("In my feed. Not read yet.");
    expect(vis(draw(tile("h", "Bots")), ".bt-n")).toBe("6,932");
  });

  test("Air today follows Based in at the board's date", () => {
    const moved = { ...SITE, settings: { based_in: { zone: "Asia/Bangkok", city: "Bangkok", moves: [{ from: "2026-12-01", zone: "Europe/Oslo", city: "Trondheim" }] } } };
    const el = draw(tile("i", "AirToday"), moved);
    expect(vis(el, ".aq-n")).toBe("AQI 12");
    expect(el.querySelector("[data-city-t]")!.textContent).toBe("Trondheim");
  });

  test("no data or stale data: the plain lines, never an error", () => {
    const empty = { ...SITE, live: {} };
    expect(vis(draw(tile("j", "Climates", {}, "wide"), empty), "[data-none]")).toBe("No weather yet.");
    expect(vis(draw(tile("k", "Bots"), { ...SITE, now: new Date("2026-12-09T00:00:00Z") }), "[data-none]")).toBe("No count yet.");
  });
});
