/**
 * Filler colour follows its neighbours (owner request 2026-12-04, decisions "Filler colour
 * follows its neighbours"): lib/tiles.ts fillerColour, fillGaps, settleHolders, standIns, homeBoard.
 */
import { describe, expect, it } from "vitest";
import type { Tile } from "../src/lib/pb";
import { FILLER_ORDER, fillGaps, fillerColour, homeBoard, placeTiles, settleHolders, standIns, endHolder } from "../src/lib/tiles";

type Slot = { position: number; size: string; span?: { cols: number; rows: number } };
const rec = (id: string, type: string, desktop: Slot, settings: Record<string, any> = {}, extra: Partial<Tile> = {}): Tile =>
  ({
    id, collectionId: "", collectionName: "tiles", published_at: null, type, size: desktop.size, position: desktop.position,
    layout_name: "desktop", layout: { desktop }, settings, label_mm: "", show_from: null, show_until: null, successor: "", ...extra,
  }) as Tile;
const S = (position: number, cols = 3): Slot => ({ position, size: "small", span: { cols, rows: 1 } });

describe("fillerColour", () => {
  it("no neighbours: light grey, the quiet default (FILLER_ORDER)", () => {
    expect(FILLER_ORDER[0]).toBe("light");
    expect(fillerColour([])).toBe("light");
  });
  it("takes prefer when no neighbour has it", () => {
    expect(fillerColour(["navy", "light"], "yellow")).toBe("yellow");
    expect(fillerColour(["photo"], "navy")).toBe("navy");
  });
  it("skips a colour a neighbour has, in FILLER_ORDER", () => {
    expect(fillerColour(["light"])).toBe("yellow"); // white and light grey clash (owner)
    expect(fillerColour(["white"])).toBe("yellow");
    expect(fillerColour(["light", "white"])).toBe("yellow");
    expect(fillerColour(["yellow", "light", "white"], "yellow")).toBe("navy");
    expect(fillerColour(["yellow"], "yellow")).toBe("light");
  });
  it("a photo neighbour clashes with nothing", () => {
    expect(fillerColour(["photo", "photo"])).toBe("light");
  });
  it("every colour clashes: the shortest shared edge, ties to prefer then the order", () => {
    expect(fillerColour(["light", "light", "white", "yellow", "navy", "navy"])).toBe("yellow");
    expect(fillerColour(["light", "white", "yellow", "navy"], "navy")).toBe("navy");
    expect(fillerColour(["light", "white", "yellow", "navy"])).toBe("yellow");
  });
});

describe("fillGaps colours", () => {
  // desktop: [yellow 3x1][navy 6x1][3x1 hole] over a yellow 12x1 row: the hole touches navy and yellow
  it("the duck filler next to a yellow tile is not yellow", () => {
    const board = [
      rec("fy", "Text", S(1), { colour: "yellow" }),
      rec("fz", "Text", { position: 2, size: "wide", span: { cols: 6, rows: 1 } }, { colour: "navy" }),
      rec("f2", "Text", { position: 4, size: "wide", span: { cols: 12, rows: 1 } }, { colour: "yellow" }),
    ];
    const fill = fillGaps(board, 4).slice(board.length);
    expect(fill).toHaveLength(1);
    expect(fill[0].settings.blank).toBeUndefined();
    expect(fill[0].settings.colour).toBe("light");
  });
  it("the duck keeps yellow where it fits; blank blocks next to each other differ", () => {
    const board = [rec("fa", "Text", { position: 1, size: "small", span: { cols: 6, rows: 1 } }, { colour: "light" })];
    const fill = fillGaps(board, 4).slice(1);
    // row 0: hole of 6 cols -> two 3x1 fillers; row 0.5 (half row) belongs to them (h = 2 rows)
    expect(fill.map((f) => f.settings.colour)).toEqual(["yellow", "light"]);
    const twoBlank = fillGaps([rec("fd", "Duck", { position: 1, size: "small", span: { cols: 6, rows: 1 } }, { colour: "light" })], 4).slice(1);
    expect(twoBlank.map((f) => f.settings.colour)).toEqual(["yellow", "light"]);
  });
});

describe("When it ends blocks and stand-ins", () => {
  const ENDED = "2027-01-10 00:00:00.000Z";
  // desktop row: [navy A 6x1][navy B 6x1]; A ends with a blank block (its colour navy)
  const board = () => [
    rec("ea", "Text", { position: 1, size: "wide", span: { cols: 6, rows: 1 } }, { colour: "navy" }, { show_until: ENDED }),
    rec("eb", "Text", { position: 2, size: "wide", span: { cols: 6, rows: 1 } }, { colour: "navy" }),
  ];
  it("settleHolders: a blank block next to a same-colour tile changes colour", () => {
    const [a, b] = board();
    const h = endHolder(a)!;
    expect(h.settings.colour).toBe("navy");
    const [s] = settleHolders([h, b], 4);
    expect(s.settings).toMatchObject({ filler: "end", blank: true, colour: "light" });
  });
  it("settleHolders: the ended tile's colour stays when it fits", () => {
    const [a, b] = board();
    const [s] = settleHolders([endHolder(a)!, { ...b, settings: { colour: "yellow" } }], 4);
    expect(s.settings.colour).toBe("navy");
  });
  it("homeBoard: the held place after the end and the waiting block before it agree", () => {
    const tiles = board();
    const before = homeBoard(tiles, [], new Date("2027-01-01T00:00:00Z")).desktop;
    expect(before.waiting.get("ea")!.settings.colour).toBe("light");
    const after = homeBoard(tiles, [], new Date("2027-01-12T00:00:00Z")).desktop;
    expect(after.tiles.find((t) => t.id === "end-ea")!.settings.colour).toBe("light");
  });
  it("standIns: a duck for a successor of another size takes the neighbours of the tile it replaces", () => {
    const a = rec("sa", "Text", { position: 1, size: "wide", span: { cols: 6, rows: 1 } }, { colour: "yellow" }, { show_until: ENDED, successor: "sn" });
    const b = rec("sb", "Text", { position: 2, size: "wide", span: { cols: 6, rows: 1 } }, { colour: "yellow" });
    const n = rec("sn", "Text", { position: 1, size: "small", span: { cols: 3, rows: 1 } }, { colour: "navy" });
    const [w] = standIns([a, b], [a, b, n], 4);
    expect(w.tile.id).toBe("duck-for-sa");
    expect(w.tile.settings.colour).toBe("light");
    // without columns: no colour (as before)
    expect(standIns([a, b], [a, b, n])[0].tile.settings.colour).toBeUndefined();
    expect(placeTiles([a, b], 4).owner[0]).toEqual([0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1]);
  });
});
