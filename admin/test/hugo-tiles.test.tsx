/**
 * Hugo tiles (plan docs/plans/done/2026-12-05-hugo-tiles.md) in the admin:
 *   - fit.ts: the five templates are in the Work group, each with a line, a whole board row
 *   - TileView: each one drawn with the site's own markup (lib/hugo-tiles.ts) and classes
 *   - the author row's Corresponding flag (H11): kept on load, written only when on, kept by a merge
 */
import { cleanup, render } from "@testing-library/preact";
import { afterEach, describe, expect, test } from "vitest";
import type { ResearcherRec, TileRec, WorkRec } from "../src/records";
import { MIN_ROWS, WHAT, categoryOf, fits } from "../src/screens/Home/fit";
import { TileView, type SiteData } from "../src/screens/Home/TileView";
import { authorsForSave, peopleFrom, rowsFrom } from "../src/screens/Works/authors";
import { planMerge } from "../src/screens/People/people";
import { SchemaForm } from "../src/screens/Home/SchemaForm";

const NEW = ["Authorship", "CiteYears", "Ielts", "GitHub", "Collab"];
const NOW = new Date("2026-12-05T05:00:00Z");
const tile = (id: string, type: string, settings: Record<string, unknown>, size = "wide") =>
  ({ id, type, size, position: 1, layout_name: "desktop", layout: { desktop: { position: 1, size } }, settings, label_mm: "", unpublish: false }) as unknown as TileRec;
const work = (id: string, authors: unknown[]) => ({ id, title: id, date: "2025-01-01", type: "journal", authors, unpublish: false }) as unknown as WorkRec;
const REPO = { name: "hugo_between", owner: "me", description: "The old site", language: "HTML", stars: 2, pushed_at: "2026-12-01T00:00:00Z",
  created_at: "2026-09-01T00:00:00Z", url: "https://github.com/me/hugo_between", fork: false, archived: false };
const SITE: SiteData = {
  works: [work("w1", [{ person: "me", highlight: true }, { person: "x", affiliations: ["a"] }]), work("w2", [{ person: "x", affiliations: ["a"] }, { person: "me", highlight: true, corresponding: true }])],
  posts: [], files: [], unsplash: [], live: {}, now: NOW, seed: 1, tiles: [],
  settings: {
    ielts: { sittings: [{ date: "2023-06-30", listening: 8.5, reading: 8.5, writing: 6.5, speaking: 8, overall: 8 }] },
    github_repository: { groups: [{ label: "Mine", owner: "me", repos: [{ label: "Hugo-Between", name: "hugo_between" }] }] },
  },
  feeds: {
    openalex: { years_all: [{ year: 2025, count: 17 }, { year: 2026, count: 31 }], author_id: "A1" },
    github: { version: 1, updated_at: "x", accounts: ["me"], repos: { "me/hugo_between": REPO }, latest: { pushed: "me/hugo_between", created: "me/hugo_between" },
      activity: { weeks: [{ week: "2026-11-23", pushes: 1 }, { week: "2026-11-30", pushes: 3 }] } },
    researchers: [{ key: "me", self: true, affiliations: [] }, { key: "x", affiliations: [{ key: "a", text: "Mahidol University, Bangkok, Thailand" }] }] as unknown as ResearcherRec[],
  },
};

afterEach(cleanup);

function draw(t: TileRec, data: SiteData = SITE): HTMLElement {
  const { container } = render(<TileView t={t} pl={{ row: 0, col: 0, w: 6, h: 2 } as any} which="desktop" rows={2} cols={12} data={data} />);
  return container.querySelector(".tile") as HTMLElement;
}

describe("fit.ts", () => {
  test("Work group, a line each, a whole board row, and they fit their sizes only", () => {
    for (const t of NEW) {
      expect(categoryOf(t), t).toBe("work");
      expect(WHAT[t], t).toBeTruthy();
      expect(MIN_ROWS[t], t).toBe(1);
    }
    expect(fits("Authorship", { cols: 6, rows: 1 }, "desktop")).toBe(true);
    expect(fits("Authorship", { cols: 3, rows: 1 }, "desktop")).toBe(false); // small: not a size of it
    expect(fits("GitHub", { cols: 3, rows: 1 }, "desktop")).toBe(true);
  });
});

describe("TileView draws the site's markup", () => {
  test("Authorship: bars with the corresponding bar (a work has the flag)", () => {
    const el = draw(tile("t1", "Authorship", {}));
    expect(el.classList.contains("t-Authorship")).toBe(true);
    expect([...el.querySelectorAll(".au-l")].map((x) => x.textContent)).toEqual(["First", "Middle", "Last", "Corresponding"]);
    expect([...el.querySelectorAll(".au-n")].map((x) => x.textContent)).toEqual(["1", "0", "1", "1"]);
  });

  test("Citations by year, IELTS, GitHub views and Collaborators", () => {
    expect(draw(tile("t2", "CiteYears", {})).querySelectorAll(".cy li").length).toBe(2);
    expect(draw(tile("t3", "Ielts", {})).querySelectorAll(".ie-r").length).toBe(6);
    expect(draw(tile("t4", "GitHub", {})).querySelector(".gh-name")!.textContent).toBe("Hugo-Between");
    expect(draw(tile("t5", "GitHub", { show: "activity" })).querySelectorAll(".gh-w li").length).toBe(2);
    expect(draw(tile("t6", "GitHub", { show: "list" })).querySelectorAll(".gh-l li").length).toBe(1);
    expect([...draw(tile("t7", "Collab", {}, "small")).querySelectorAll(".co-n")].map((x) => x.textContent)).toEqual(["1", "1", "1"]);
  });

  test("no feeds yet: the plain lines, never an error", () => {
    const empty = { ...SITE, feeds: {}, settings: {} };
    expect(draw(tile("t8", "CiteYears", {}), empty).textContent).toContain("No count yet.");
    expect(draw(tile("t9", "GitHub", { show: "latest" }), empty).textContent).toContain("Nothing yet.");
    expect(draw(tile("ta", "Ielts", {}), empty).textContent).toContain("No sittings yet.");
  });
});

describe("SchemaForm: the GitHub view key is `show`", () => {
  test("a new GitHub tile shows the Repo field (the default view is Featured repo); Latest shows Newest by", () => {
    const { container, unmount } = render(<SchemaForm part="options" type="GitHub" settings={{}} onChange={() => {}} />);
    expect(container.textContent).toContain("Repo");
    expect(container.textContent).not.toContain("Newest by");
    unmount();
    const latest = render(<SchemaForm part="options" type="GitHub" settings={{ show: "latest" }} onChange={() => {}} />);
    expect(latest.container.textContent).toContain("Newest by");
    expect(latest.container.textContent).not.toContain("Repo");
  });
});

describe("Corresponding author (H11)", () => {
  const people = peopleFrom([{ id: "p1", key: "me", name: "Me", self: true, affiliations: [] }, { id: "p2", key: "x", name: "X", affiliations: [{ key: "a", text: "A" }] }]);
  test("kept on load; written only when on, so an untouched work keeps its JSON", () => {
    const rows = rowsFrom([{ person: "x", affiliations: ["a"], highlight: false }, { person: "me", affiliations: [], highlight: true, corresponding: true }], people);
    expect(rows[1].corresponding).toBe(true);
    expect(authorsForSave(rows)).toEqual([
      { person: "x", affiliations: ["a"], highlight: false },
      { person: "me", affiliations: [], highlight: true, corresponding: true },
    ]);
    expect(JSON.stringify(authorsForSave(rowsFrom([{ person: "x", affiliations: ["a"], highlight: false }], people)))).not.toContain("corresponding");
    expect(authorsForSave([{ ...rows[1], corresponding: false }])[0]).not.toHaveProperty("corresponding");
  });

  test("a people merge keeps the flag", () => {
    const src = { key: "x2", affiliations: [{ key: "a", text: "A" }] } as unknown as ResearcherRec;
    const dst = { key: "x", affiliations: [{ key: "a", text: "A" }] } as unknown as ResearcherRec;
    const plan = planMerge(src, dst, [work("w9", [{ person: "x2", affiliations: ["a"], highlight: false, corresponding: true }])], { a: "a" });
    expect(plan.works[0].authors[0]).toEqual({ person: "x", affiliations: ["a"], highlight: false, corresponding: true });
  });
});
