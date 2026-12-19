/**
 * Weather ducks (2026-12-06, docs/plans/done/2026-12-06-weather-ducks.md): Based in coordinates
 * (lat, lon) and /data/place.json (lib/based-in.ts placeFile), the file now.py on oslo reads.
 */
import { describe, expect, it } from "vitest";
import { BASED_SEED, KNOWN_COORDS, basedProblems, coordsOf, coordsProblem, placeAt, placeFile, settleBasedIn } from "../src/lib/based-in";

describe("Based in coordinates", () => {
  it("the seed and the known cities have them", () => {
    expect(KNOWN_COORDS).toEqual({ Bangkok: [13.775, 100.524], Trondheim: [63.421, 10.391] });
    expect(coordsOf(" Trondheim ")).toEqual([63.421, 10.391]);
    expect(coordsOf("Tokyo")).toBeNull();
    expect([BASED_SEED.lat, BASED_SEED.lon, BASED_SEED.moves![0].lat, BASED_SEED.moves![0].lon]).toEqual([13.775, 100.524, 63.421, 10.391]);
    expect(basedProblems(BASED_SEED)).toEqual({});
  });

  it("bad coordinates are named, and never drop a move", () => {
    expect(coordsProblem({})).toBe("");
    expect(coordsProblem({ lat: null, lon: null })).toBe("");
    expect(coordsProblem({ lat: 10 })).toMatch(/both/);
    expect(coordsProblem({ lat: 91, lon: 0 })).toMatch(/latitude/);
    expect(coordsProblem({ lat: 0, lon: -181 })).toMatch(/longitude/);
    expect(coordsProblem({ lat: "1" as any, lon: 2 })).toMatch(/latitude/);
    const b = { zone: "Asia/Bangkok", lat: 100, lon: 0, moves: [{ from: "2027-01-19", zone: "Europe/Oslo", city: "Trondheim", lat: 63 }] };
    expect(Object.keys(basedProblems(b))).toEqual(["coords", "moves.0.coords"]);
    expect(placeAt(b, new Date("2027-02-01T12:00:00Z"))).toEqual({ zone: "Europe/Oslo", city: "Trondheim" });
  });

  it("settling a past move takes its coordinates along", () => {
    expect(settleBasedIn(BASED_SEED, new Date("2027-02-01T12:00:00Z")))
      .toEqual({ zone: "Europe/Oslo", city: "Trondheim", lat: 63.421, lon: 10.391, moves: [] });
    const noCoords = { zone: "Asia/Bangkok", moves: [{ from: "2027-01-19", zone: "Asia/Tokyo" }] };
    expect(settleBasedIn(noCoords, new Date("2027-02-01T12:00:00Z"))).toEqual({ zone: "Asia/Tokyo", moves: [] });
  });
});

describe("/data/place.json (placeFile)", () => {
  it("the seed: base and move with resolved cities and coordinates", () => {
    expect(placeFile({ based_in: BASED_SEED })).toEqual({
      zone: "Asia/Bangkok", city: "Bangkok", lat: 13.775, lon: 100.524,
      moves: [{ from: "2027-01-19", zone: "Europe/Oslo", city: "Trondheim", lat: 63.421, lon: 10.391 }],
    });
  });

  it("nothing stored: Bangkok with the known coordinates, no moves", () => {
    expect(placeFile({})).toEqual({ zone: "Asia/Bangkok", city: "Bangkok", lat: 13.775, lon: 100.524, moves: [] });
    expect(placeFile(undefined).moves).toEqual([]);
  });

  it("stored coordinates win; known cities fill the gaps; unknown cities get null; bad moves and coordinates are left out", () => {
    const b = {
      zone: "Asia/Bangkok", lat: 13.75, lon: 100.49,
      moves: [
        { from: "2028-01-01", zone: "Asia/Tokyo" },
        { from: "2027-01-19", zone: "Europe/Oslo", city: "Trondheim" },
        { from: "bad", zone: "UTC" },
        { from: "2029-01-01", zone: "Asia/Yangon", city: "Yangon", lat: 999, lon: 96.2 },
      ],
    };
    expect(placeFile({ based_in: b })).toEqual({
      zone: "Asia/Bangkok", city: "Bangkok", lat: 13.75, lon: 100.49,
      moves: [
        { from: "2027-01-19", zone: "Europe/Oslo", city: "Trondheim", lat: 63.421, lon: 10.391 },
        { from: "2028-01-01", zone: "Asia/Tokyo", city: "Tokyo", lat: null, lon: null },
        { from: "2029-01-01", zone: "Asia/Yangon", city: "Yangon", lat: null, lon: null },
      ],
    });
  });

  it("the older duck_rules.base has no reader (2026-12-08)", () => {
    expect(placeFile({ duck_rules: { base: { zone: "Europe/Oslo" } } })).toEqual(placeFile({}));
  });
});
