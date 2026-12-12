import { describe, expect, it } from "vitest";
import { pastedCoords } from "../src/screens/Settings/BasedIn";

describe("Based in: paste lat, lon from a map", () => {
  it("reads the Google Maps form and a space form", () => {
    expect(pastedCoords("13.775, 100.524")).toEqual({ lat: 13.775, lon: 100.524 });
    expect(pastedCoords(" 63.421 10.391 ")).toEqual({ lat: 63.421, lon: 10.391 });
    expect(pastedCoords("-33.86,151.21")).toEqual({ lat: -33.86, lon: 151.21 });
  });
  it("ignores one number, text and out-of-range values (a normal paste then)", () => {
    expect(pastedCoords("13.775")).toBeNull();
    expect(pastedCoords("Bangkok")).toBeNull();
    expect(pastedCoords("95, 100")).toBeNull();
    expect(pastedCoords("13, 200")).toBeNull();
  });
});
