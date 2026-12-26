/**
 * Tiles A (plan docs/plans/done/2026-12-05-tiles-a.md) in the admin:
 *   - fit.ts: a line each, a whole board row, the picker group from the registry category
 *   - TileView: each new tile drawn with the site's own markup (lib/tiles-a.ts)
 *   - layout.ts: an empty Watch or Dagens ord tile is left out once the settings are loaded, as on the site
 *   - Settings, Watches and Words: rows edit the lists; the checks name a missing model or word
 */
import { cleanup, fireEvent, render } from "@testing-library/preact";
import { afterEach, describe, expect, test } from "vitest";
import type { PageRec, TileRec } from "../src/records";
import { MIN_ROWS, WHAT, categoryOf } from "../src/screens/Home/fit";
import { TileView, type SiteData } from "../src/screens/Home/TileView";
import { layout, setListData } from "../src/screens/Home/layout";
import { dayListProblems, WatchesSection, WordsSection } from "../src/screens/Settings/DayLists";

const NEW = ["Aurora", "Blood", "NextH", "Watch", "Ord", "Places", "Quack"];
const NOW = new Date("2026-12-05T05:00:00Z");
const tile = (id: string, type: string, settings: Record<string, unknown>, size = "small", position = 1) =>
  ({ id, type, size, position, layout_name: "desktop", layout: { desktop: { position, size } }, settings, label_mm: "", unpublish: false }) as unknown as TileRec;
const SITE: SiteData = {
  works: [], posts: [], files: [], unsplash: [], now: NOW, seed: 1, tiles: [],
  live: { aurora: { ok: true, fetched_at: "2026-12-05T04:50:00Z", data: { likely: true, kp: 5, dark: true, cloud: 10 } } } as any,
  citations: { "10.1/a": 17, "10.1/b": 15, "10.1/c": 7, "10.1/d": 6, "10.1/e": 3 },
  settings: { based_in: { zone: "Europe/Oslo", city: "Trondheim" }, watches: [{ name: "Seiko 5", movement: "automatic" }], words: [{ word: "Å", ipa: "/oː/", gloss: "vowel" }] },
  feeds: {
    pages: [
      { url: "/blood/", data: { blood: { donations: { count: 18, last: "2026-11-12" } } } },
      { url: "/about/", body: "## Yangon, 2012–2019\n\nx\n\n## Bangkok, 2019–2027\n\ny\n", data: {} },
    ] as unknown as PageRec[],
  },
};

afterEach(() => { cleanup(); setListData(undefined); });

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
  test("Aurora, Blood, Next h, Watch, Dagens ord, Places, Quack", () => {
    expect(draw(tile("a1", "Aurora", {})).querySelector(".ar.yes b")!.textContent).toBe("Yes.");
    expect(draw(tile("a2", "Blood", {})).querySelector(".bd-n")!.textContent).toBe("18");
    expect(draw(tile("a3", "NextH", {}, "wide")).querySelector(".nh-line")!.textContent).toContain("Paper 5 needs 2 more citations.");
    expect(draw(tile("a4", "Watch", {})).querySelector(".wa b")!.textContent).toBe("Seiko 5");
    expect(draw(tile("a5", "Ord", {})).querySelector(".od b")!.textContent).toBe("Å");
    expect([...draw(tile("a6", "Places", {}, "wide")).querySelectorAll(".pl b")].map((b) => b.textContent)).toEqual(["Yangon", "Bangkok"]);
    const q = draw(tile("a7", "Quack", { colour: "navy" }));
    expect(q.querySelector("symbol#qk-quack-blueprint-white-a7")).toBeTruthy(); // one id per tile on the board
    expect(q.querySelector("button[data-quack]")!.textContent).toContain("Quack.");
  });

  test("Countdown Day N: the count and the line after the day", () => {
    const el = draw(tile("a8", "Countdown", { date: "2026-11-01", after: "count", count_sub: "in Trondheim", count_label: "Trondheim" }));
    expect(el.querySelector(".k")!.textContent).toContain("Trondheim");
    expect(el.querySelector(".cd-sub")!.textContent).toBe("in Trondheim");
  });
});

describe("layout.ts: empty list tiles", () => {
  test("left out once the settings are loaded; kept before", () => {
    const tiles = [tile("w1", "Watch", {}, "small", 1), tile("t1", "Text", { title: "x" }, "small", 2)];
    expect(layout(tiles, 4, NOW, []).places.map((p) => p.tile.id)).toContain("w1");
    setListData({ watches: [] });
    expect(layout(tiles, 4, NOW, []).places.map((p) => p.tile.id)).toEqual(["t1"]);
    setListData({ watches: [{ name: "Seiko 5" }] });
    expect(layout(tiles, 4, NOW, []).places.map((p) => p.tile.id)).toContain("w1");
  });
});

describe("Settings, Watches and Words", () => {
  test("add and edit a watch; remove a word", () => {
    let rows: any[] = [];
    const { container, getByText, rerender } = render(<WatchesSection rows={rows} errors={{}} onChange={(r) => { rows = r; }} />);
    fireEvent.click(getByText("+ Watch"));
    expect(rows).toEqual([{ name: "", movement: "", active: true }]);
    rerender(<WatchesSection rows={rows} errors={{}} onChange={(r) => { rows = r; }} />);
    fireEvent.input(container.querySelector("#watches-0-name")!, { target: { value: "Seiko 5" } });
    expect(rows[0].name).toBe("Seiko 5");
    let words = [{ word: "Å", ipa: "/oː/", gloss: "vowel" }];
    const w = render(<WordsSection rows={words} errors={{}} onChange={(r) => { words = r as any; }} />);
    // one data-entry system (2026-12-07): a row opens to edit; Remove is in its ⋯ menu and asks first
    fireEvent.click(w.getByRole("button", { name: /^Word 1 · Å\. Open to edit/ }));
    expect(w.container.querySelector("#words-0-word")!.getAttribute("lang")).toBe("nb");
    fireEvent.click(w.getByRole("button", { name: "More for Word 1 · Å" }));
    fireEvent.click(w.getByRole("button", { name: "Remove" }));
    expect(words).toHaveLength(1); // asks first
    fireEvent.click(w.getAllByRole("button", { name: "Remove" }).at(-1)!);
    expect(words).toEqual([]);
  });

  test("checks: a model and a word are required; a photo is a site path", () => {
    expect(dayListProblems({ watches: [{ name: "" }, { name: "X", photo: "javascript:alert(1)" }], words: [{ word: " " }] })).toEqual({
      "watches.0.name": "Write the model name.", "watches.1.photo": "Use an address (/docs/…) or an https:// link.", "words.0.word": "Write the word.",
    });
  });
});
