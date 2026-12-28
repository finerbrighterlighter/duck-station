/**
 * Auto colour (plan docs/plans/done/2026-12-06-auto-colour.md): the hard rules on the live boards
 * (fixture from make_autocolour_fixture.py), stability, pins, photos, successors and Next.
 */
import { describe, expect, test } from "vitest";
import data from "./fixtures/auto-colour-boards.json";
import { arrange, placeTiles, resolve, settleHolders, tileColour, tilesOn, type LayoutName, type TileColour } from "../src/lib/tiles";
import type { Tile } from "../src/lib/pb";
import { AUTO_STYLES, autoColour, isRed, kindOf, ruleReport, successorColours, SHARE, type AutoPlace, type AutoStyle } from "../src/lib/auto-colour";

const NOW = new Date("2026-12-06T12:00:00Z");
const TILES = data.tiles as unknown as Tile[];
const STYLES = AUTO_STYLES.map((s) => s.id);
const COLS: Record<LayoutName, 2 | 4> = { desktop: 4, phone: 2 };

/** The board as the admin shows it (layout.ts layoutNow): resolve at now, settleHolders, placeTiles. */
function placesOf(tiles: Tile[], which: LayoutName): AutoPlace[] {
  return placeTiles(settleHolders(arrange(resolve(tilesOn(tiles, which), NOW), which), COLS[which]), COLS[which]).places;
}
const withColour = <T extends Tile>(t: T, colour: TileColour | undefined): T => (colour ? { ...t, settings: { ...t.settings, colour } } : t);
const withColours = (tiles: Tile[], colours: Record<string, TileColour>) => tiles.map((t) => withColour(t, colours[t.id]));

const touch = (a: AutoPlace, b: AutoPlace) => {
  const v = (a.row + a.h === b.row || b.row + b.h === a.row) && Math.min(a.col + a.w, b.col + b.w) > Math.max(a.col, b.col);
  const h = (a.col + a.w === b.col || b.col + b.w === a.col) && Math.min(a.row + a.h, b.row + b.h) > Math.max(a.row, b.row);
  return v || h;
};

describe.each(["desktop", "phone"] as const)("live %s board", (which) => {
  const places = placesOf(TILES, which);

  test("a queued successor is not an input", () => {
    const queued = TILES.filter((t) => t.layout_name === which && TILES.some((p) => p.successor === t.id)).map((t) => t.id);
    expect(queued.length).toBeGreaterThan(0);
    for (const id of queued) expect(places.some((p) => p.tile.id === id)).toBe(false);
  });

  test.each(STYLES)("%s keeps every hard rule", (style) => {
    const r = autoColour(places, { which, style });
    expect(r.breaks).toEqual([]);
    const col = (p: AutoPlace) => r.colours[p.tile.id];
    for (const p of places) {
      const k = kindOf(p.tile);
      if (k.kind === "neutral") expect(col(p)).toBeUndefined();
      if (p.tile.type === "Name") expect(col(p)).toBe("yellow");
      if (k.kind === "free" && isRed(p.tile)) expect(col(p)).not.toBe("navy");
      if (p.tile.type === "Unsplash") expect(col(p)).toBe("white");
    }
    // the bands cover every coloured tile once, and tiles of different bands that touch differ
    const bandOf = new Map(r.bands.flatMap((b, k) => b.map((id) => [id, k] as const)));
    for (const p of places) if (col(p)) expect(bandOf.has(p.tile.id)).toBe(true);
    for (const a of places) for (const b of places) {
      if (a === b || !col(a) || !col(b) || bandOf.get(a.tile.id) === bandOf.get(b.tile.id) || !touch(a, b)) continue;
      expect(col(a), `${a.tile.type} / ${b.tile.type}`).not.toBe(col(b));
      expect([col(a), col(b)].sort().join()).not.toBe("light,white");
    }
    // nothing navy touches the navy footer; navy area under yellow area; one navy band per screen
    const bottom = Math.max(...places.map((p) => p.row + p.h));
    for (const p of places) if (p.row + p.h === bottom) expect(col(p)).not.toBe("navy");
    expect(r.stats.navy).toBeLessThan(r.stats.yellow);
    expect(r.stats.navyPerScreen).toBeLessThanOrEqual(1);
    if (style === "split") expect(r.stats.splits).toBeGreaterThanOrEqual(1);
    expect(r.line).toMatch(new RegExp(`^${AUTO_STYLES.find((s) => s.id === style)!.label}: \\d+ bands`));
  });

  test.each(STYLES)("%s is stable on its own result", (style) => {
    const first = autoColour(places, { which, style });
    const again = autoColour(placesOf(withColours(TILES, first.colours), which), { which, style });
    expect(again.changed).toEqual([]);
    expect(again.colours).toEqual(first.colours);
  });

  test("Bands prefers one split row; Calm is calmer than Bands", () => {
    const bands = autoColour(places, { which, style: "bands" });
    const calm = autoColour(places, { which, style: "calm" });
    expect(bands.stats.splits).toBeGreaterThanOrEqual(1);
    expect(calm.stats.strong).toBeLessThanOrEqual(bands.stats.strong);
  });

  test("Next: seeded, repeatable, other results, wraps round", () => {
    const a = autoColour(places, { which, style: "bands", seed: 0 });
    expect(a.count).toBeGreaterThan(1);
    const b = autoColour(places, { which, style: "bands", seed: 1 });
    expect(b.index).toBe(1);
    expect(b.colours).not.toEqual(a.colours);
    expect(autoColour(places, { which, style: "bands", seed: 1 }).colours).toEqual(b.colours);
    expect(autoColour(places, { which, style: "bands", seed: a.count }).colours).toEqual(a.colours);
  });

  test("a pinned tile keeps its colour", () => {
    const free = places.find((p) => kindOf(p.tile).kind === "free" && p.tile.type !== "Name")!;
    const first = autoColour(places, { which, style: "bands" });
    // pin it to a colour the result did not give it
    const odd = (["light", "white", "yellow"] as TileColour[]).find((c) => c !== first.colours[free.tile.id])!;
    const pin = <T extends Tile>(t: T): T => ({ ...t, settings: { ...t.settings, colour: odd, colour_pin: true } });
    const pinned = TILES.map((t) => (t.id === free.tile.id ? pin(t) : t));
    for (const style of STYLES) {
      const r = autoColour(placesOf(pinned, which), { which, style });
      expect(r.colours[free.tile.id]).toBe(odd);
      expect(r.changed).not.toContain(free.tile.id);
    }
  });
});

test("a band may mix two strong colours when the rules need it (desktop board without Featured paper)", () => {
  // Watching moves up beside Text and Cited by (navy) and sits on the white photo: it must be yellow
  const tiles = TILES.filter((t) => t.type !== "FeaturedPaper");
  const r = autoColour(placesOf(tiles, "desktop"), { which: "desktop", style: "bands" });
  expect(r.breaks).toEqual([]);
});

describe("rules on small boards", () => {
  const tile = (id: string, type: string, settings: Record<string, any> = {}) => ({ id, type, settings }) as Tile;
  const at = (t: Tile, row: number, col: number, w: number, h: number): AutoPlace => ({ tile: t, row, col, w, h });

  test("tile kinds: untinted bleed photo neutral, instant white, portrait free, pin fixed", () => {
    expect(kindOf(tile("a", "MyPhoto", { src: "x" })).kind).toBe("neutral");
    expect(kindOf(tile("b", "Unsplash", { source: "unsplash" }))).toEqual({ kind: "fixed", colour: 3 });
    expect(kindOf(tile("c", "MyPhoto", { source: "portrait", colour: "white" })).kind).toBe("free");
    expect(kindOf(tile("d", "Quack", { colour: "navy", colour_pin: true }))).toEqual({ kind: "fixed", colour: 1 });
    expect(kindOf(tile("e", "Duck", { filler: 4, blank: true })).kind).toBe("neutral");
  });

  test("red marks that keep a tile off navy: Works, Posts; a live dot does not (white ring on navy)", () => {
    expect(isRed(tile("w", "Works"))).toBe(true);
    expect(isRed(tile("l", "Listening"))).toBe(false);
    expect(isRed(tile("l2", "Listening", { live_dot: false }))).toBe(false);
    expect(isRed(tile("q", "Quack"))).toBe(false);
  });

  test("a stacked pair on the phone is one band", () => {
    // both light now: as one band they keep their colour; as two bands one of them must change
    const places = [
      at(tile("n", "Name"), 0, 0, 2, 4),
      at(tile("a", "Quack", { colour: "light" }), 4, 0, 2, 2),
      at(tile("b", "Quack", { colour: "light" }), 6, 0, 2, 2),
      at(tile("c", "CitedBy", { colour: "yellow" }), 8, 0, 1, 2),
      at(tile("d", "Text", { colour: "white" }), 8, 1, 1, 2),
    ];
    const r = autoColour(places, { which: "phone", style: "bands" });
    expect(r.breaks).toEqual([]);
    // CitedBy and FeaturedPaper share one band, so they share one colour
    expect(r.bands.some((b) => b.includes("a") && b.includes("b"))).toBe(true);
    expect(r.colours.a).toBe(r.colours.b);
  });

  test("the line names a share the rules cannot reach", () => {
    // a board of a Name tile alone: 100 % strong
    const r = autoColour([at(tile("n", "Name"), 0, 0, 2, 4)], { which: "phone", style: "calm" });
    expect(r.colours.n).toBe("yellow");
    expect(r.line).toContain(`strong 100 % (target ${SHARE.calm[0] * 100}-${SHARE.calm[1] * 100} %)`);
    expect(r.count).toBe(1);
  });

  test("an empty full-width row does not stop the search", () => {
    const places = [at(tile("n", "Name"), 0, 0, 2, 4), at(tile("q", "Quack", { colour: "light" }), 6, 0, 2, 2)];
    const r = autoColour(places, { which: "phone", style: "bands" });
    expect(r.count).toBeGreaterThan(0);
    expect(r.colours.n).toBe("yellow");
    expect(r.colours.q).toBeDefined();
    expect(r.bands.length).toBe(2);
  });

  test("ruleReport finds broken rules", () => {
    const places = [at(tile("n", "Name"), 0, 0, 2, 2), at(tile("l", "Works"), 2, 0, 2, 2)];
    const r = ruleReport(places, { n: "navy", l: "navy" }, [["n"], ["l"]], "phone", "split");
    expect(r.breaks).toEqual(expect.arrayContaining([
      "red mark on navy (Works)", "Name is not yellow", "same colour across bands (Name, Works)",
      "navy beside the navy footer (Works)", "navy area is not less than yellow area", "the first band has no yellow", "no split row",
    ]));
  });

  test("successors take their predecessor's colour, unless pinned", () => {
    const recs = [
      { id: "p", type: "NextStop", settings: {}, successor: "s" },
      { id: "s", type: "Text", settings: { colour: "navy" }, successor: "s2" },
      { id: "s2", type: "Text", settings: {}, successor: "" },
      { id: "q", type: "NextStop", settings: {}, successor: "pin" },
      { id: "pin", type: "Text", settings: { colour: "navy", colour_pin: true }, successor: "" },
    ] as any[];
    expect(successorColours(recs, { p: "light", q: "yellow" })).toEqual({ s: "light", s2: "light" });
  });

  test("the colour of every tile counts from tileColour", () => {
    // the fixture colours read as the board shows them
    for (const which of ["desktop", "phone"] as const) {
      for (const p of placesOf(TILES, which)) expect(["yellow", "navy", "light", "white", "photo"]).toContain(tileColour(p.tile));
    }
  });
});
