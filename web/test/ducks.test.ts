import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { duckSrc, nameDuck, tileDuck, type DuckVariant } from "../src/lib/ducks";
import { postDuck, postDuckWarning } from "../src/lib/tile-duck";

describe("duck pass variants (lib/ducks.ts)", () => {
  it("Name tile: navy lines on light tiles, yellow lines on navy", () => {
    for (const c of ["yellow", "white", "light", "photo"]) expect(nameDuck(c)).toBe("blueprint/duck");
    expect(nameDuck("navy")).toBe("blueprint-yellow/duck");
  });
  it("Duck tile: navy on yellow, chonk when large, master elsewhere", () => {
    expect(tileDuck("yellow", "large")).toBe("navy");
    expect(tileDuck("light", "large")).toBe("chonk");
    expect(tileDuck("light", "wide")).toBe("duck");
    expect(tileDuck("light", "small", 4)).toBe("duck"); // a gap filler
  });
  it("When it ends holder: chonk when large, blink otherwise", () => {
    expect(tileDuck("light", "large", "end")).toBe("chonk");
    expect(tileDuck("navy", "small", "end")).toBe("blink");
  });
  it("every variant file exists in web/public and admin/public", () => {
    const all: DuckVariant[] = ["duck", "blueprint/duck", "blueprint-yellow/duck", "chonk", "blink", "navy", "sleep", "grad-cap", "writer"];
    for (const v of all) {
      expect(existsSync(join(__dirname, "..", "public", duckSrc(v)))).toBe(true);
      expect(existsSync(join(__dirname, "..", "..", "admin", "public", duckSrc(v)))).toBe(true);
    }
  });
  it("post duck choice: a kit duck, else Automatic; unknown names warn", () => {
    expect([undefined, "", "auto", "duck", "no-such-duck", "book"].map(postDuck)).toEqual([null, null, null, null, null, "book"]);
    expect(postDuckWarning({ url: "/posts/x/", duck: "no-such-duck" })).toMatch(/no-such-duck/);
    expect(postDuckWarning({ url: "/posts/x/", duck: "book" })).toBe("");
    expect(postDuckWarning({ url: "/posts/x/" })).toBe("");
  });
});
