import { describe, expect, it } from "vitest";
import { BadTileSize, categoryColour, fillGaps, flapErrors, placeTiles, resolve, tileColour } from "../src/lib/tiles";
import registry from "../src/components/tiles/registry.json";
import type { Tile, TileFields, TileSize } from "../src/lib/pb";
import { asTile, type TileType } from "../src/lib/tile-types";

let n = 0;
function tile(p: Partial<TileFields> & { type?: TileType; settings?: Record<string, unknown> }): Tile {
  n += 1;
  return asTile({
    id: p.id ?? `t${n}`,
    collectionId: "pbc_tiles",
    collectionName: "tiles",
    published_at: null,
    size: p.size ?? "small",
    position: p.position ?? n * 10,
    type: p.type ?? "Duck",
    settings: p.settings ?? {},
    label_mm: "",
    show_from: p.show_from ?? null,
    show_until: p.show_until ?? null,
    successor: p.successor ?? "",
  });
}

describe("registry.json", () => {
  it("declares the 8 launch types, the 3 cover types, the v3 Text type, the two Photo types (split 2026-12-05) the step 5 types and the Hugo tiles (2026-12-05) with their sizes", () => {
    // tiles B (2026-12-05): appended as their own list, so another batch's list merges cleanly
    const TILES_B = ["AirToday", "Bots", "Climates", "LightsOut", "MlbTeam", "NewPaper", "PhotoReach"];
    expect(Object.keys(registry).sort()).toEqual(
      [...["Authorship", "CiteYears", "CitedBy", "Cities", "Clock", "Collab", "Countdown", "Daylight", "Duck", "FeaturedPaper", "GitHub", "Ielts", "Listening", "MyPhoto", "Name", "NextStop", "Photos", "Posts",
        "Reading", "Text", "TopArtist", "Unsplash", "Watching", "WorkHours", "WorkingOn", "Works"], ...TILES_B,
        // tiles A (2026-12-05; Watch and Ord removed 2026-12-27)
        "Aurora", "Blood", "NextH", "Places", "Quack",
        // Contact tile (2026-12-07)
        "Contact"].sort(),
    );
    expect(registry.Contact.sizes).toEqual(["small", "wide", "tall", "large"]);
    expect(registry.Climates.sizes).toEqual(["wide"]);
    expect(registry.LightsOut.sizes).toEqual(["small"]); // owner 2026-12-14: wide added nothing
    expect(registry.Watching.sizes).toEqual(["small", "wide", "tall", "large"]);
    expect(registry.Reading.sizes).toEqual(["small", "wide", "tall", "large"]);
    expect(registry.Photos.sizes).toEqual(["small", "wide", "tall", "large"]);
    expect(registry.Name.sizes).toEqual(["wide", "large"]);
    expect(registry).not.toHaveProperty("Thanks");
    expect(registry.Duck.sizes).toEqual(["small", "wide", "tall", "large"]);
    for (const spec of Object.values(registry) as any[]) {
      for (const max of Object.values(spec.flapMax ?? {})) expect(max as number).toBeLessThanOrEqual(12);
    }
  });

  it("flapErrors rejects a value over the limit", () => {
    expect(flapErrors("NextStop", { place: "TRONDHEIM" })).toEqual([]);
    expect(flapErrors("NextStop", { place: "TRONDHEIM CENTRAL" })[0]).toMatch(/12/);
  });
});

describe("tiles.resolve", () => {
  const until = "2027-01-15T00:00:00.000Z";

  it("test_expired_tile_replaced_by_successor", () => {
    const next = tile({ id: "next", type: "NextStop", size: "wide", position: 50, show_until: until, successor: "arr" });
    const arr = tile({ id: "arr", type: "WorkingOn", size: "wide", position: 999, show_from: until });
    const a = tile({ id: "a", position: 40 });
    const b = tile({ id: "b", position: 60 });
    const all = [b, arr, next, a];

    const before = resolve(all, new Date("2026-12-31T00:00:00Z"));
    expect(before.map((t) => t.id)).toEqual(["a", "next", "b"]);

    const after = resolve(all, new Date("2027-02-01T00:00:00Z"));
    expect(after.map((t) => t.id)).toEqual(["a", "arr", "b"]);
    expect(after[1].position).toBe(50);
  });

  it("successor without show_from waits for its predecessor to expire", () => {
    const next = tile({ id: "next", position: 10, show_until: until, successor: "arr" });
    const arr = tile({ id: "arr", position: 20 });
    expect(resolve([next, arr], new Date("2026-12-31T00:00:00Z")).map((t) => t.id)).toEqual(["next"]);
    expect(resolve([next, arr], new Date("2027-12-31T00:00:00Z")).map((t) => t.id)).toEqual(["arr"]);
  });

  it("follows a chain of expired successors", () => {
    const a = tile({ id: "a", position: 5, show_until: "2026-01-01T00:00:00Z", successor: "b" });
    const b = tile({ id: "b", position: 70, show_until: "2026-06-01T00:00:00Z", successor: "c" });
    const c = tile({ id: "c", position: 90 });
    expect(resolve([a, b, c], new Date("2026-12-01T00:00:00Z")).map((t) => [t.id, t.position])).toEqual([["c", 5]]);
  });

  it("drops tiles outside show_from..show_until", () => {
    const early = tile({ id: "early", show_from: "2030-01-01T00:00:00Z" });
    const late = tile({ id: "late", show_until: "2020-01-01T00:00:00Z", settings: { on_end: "none" } });
    const now = tile({ id: "now" });
    expect(resolve([early, late, now], new Date("2026-12-03T00:00:00Z")).map((t) => t.id)).toEqual(["now"]);
    // "When it ends" unset: a blank block holds the ended tile's place (decisions "When it ends")
    expect(resolve([early, { ...late, settings: {} }, now], new Date("2026-12-03T00:00:00Z")).map((t) => t.id)).toEqual(["end-late", "now"]);
  });

  it("test_unsupported_size_throws", () => {
    expect(() => resolve([tile({ type: "Name", size: "small" })], new Date())).toThrow(BadTileSize);
    expect(() => resolve([tile({ type: "NextStop", size: "large" })], new Date())).toThrow(/NextStop/);
  });
});

// deterministic PRNG for the property test
function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

describe("tiles.fillGaps", () => {
  it("test_fill_gaps_no_holes_2_and_4_columns", () => {
    const rand = rng(42);
    const sizes: TileSize[] = ["small", "wide", "tall", "large"];
    for (let run = 0; run < 400; run++) {
      const count = 1 + Math.floor(rand() * 12);
      const tiles = Array.from({ length: count }, (_, i) =>
        tile({ type: "Duck", size: sizes[Math.floor(rand() * 4)], position: i }));
      for (const cols of [2, 4]) {
        const filled = fillGaps(tiles, cols);
        expect(filled.slice(0, tiles.length)).toEqual(tiles);
        const { grid } = placeTiles(filled, cols);
        for (const row of grid) expect(row.every(Boolean)).toBe(true);
        for (const f of filled.slice(tiles.length)) {
          expect(f.type).toBe("Duck");
          expect(f.size).toBe("small");
          expect(f.settings.filler).toBe(cols);
        }
      }
    }
  });

  it("adds no filler when the grid is already full", () => {
    const tiles = [tile({ size: "large" }), tile({ size: "wide" }), tile({ size: "wide" })];
    expect(fillGaps(tiles, 4)).toHaveLength(3);
  });

  it("packs dense, as CSS grid-auto-flow: row dense", () => {
    // wide, small, wide in 4 board columns: small backfills nothing; row 0 = w w s _, row 1 = w w.
    // v3: places are in grid cells (12 columns, 2 grid rows per board row)
    const tiles = [tile({ id: "w1", size: "wide" }), tile({ id: "s", size: "small" }), tile({ id: "w2", size: "wide" })];
    const { places } = placeTiles(tiles, 4);
    expect(places.map((p) => [p.row, p.col])).toEqual([[0, 0], [0, 6], [2, 0]]);
    expect(fillGaps(tiles, 4)).toHaveLength(3 + 3);
  });
});

describe("tile colours", () => {
  it("every type has a category; the category gives the default colour", () => {
    for (const spec of Object.values(registry) as any[]) expect(["fun", "professional", "personal"]).toContain(spec.category);
    for (const t of ["Listening", "Watching", "Reading", "Photos", "Duck", "Name"]) expect(categoryColour(t)).toBe("yellow");
    for (const t of ["Works", "WorkingOn"]) expect(categoryColour(t)).toBe("navy");
    for (const t of ["Clock", "NextStop", "Posts"]) expect(categoryColour(t)).toBe("light");
  });

  it("settings.colour overrides the category colour; a bad value is ignored", () => {
    expect(tileColour(tile({ type: "Works" }))).toBe("navy");
    expect(tileColour(tile({ type: "Works", settings: { colour: "yellow" } }))).toBe("yellow");
    expect(tileColour(tile({ type: "Clock", settings: { colour: "navy" } }))).toBe("navy");
    expect(tileColour(tile({ type: "Clock", settings: { colour: "pink" } }))).toBe("light");
    expect(categoryColour("Nope")).toBe("light"); // a type the registry lacks (asTile stops such a record at the build)
  });
});

