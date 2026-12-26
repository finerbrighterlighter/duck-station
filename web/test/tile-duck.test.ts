import { describe, expect, it, vi } from "vitest";
import { existsSync } from "node:fs";
import { join } from "node:path";
import registry from "../src/components/tiles/registry.json";
import kitDucks from "../src/lib/kit-ducks.json";
import { KIT_DUCKS, optionErrors, optionOf, schemaOf } from "../src/lib/tile-options";
import { CORNER_HIDE, autoDuck, chosenDuck, cornerDuck, cornerStyle, duckTileChoice, duckWarning } from "../src/lib/tile-duck";
import { placeDuck, zoneDuck } from "../src/lib/duck-map";

describe("tile duck option (lib/tile-duck.ts)", () => {
  it("registry: every type but Name has the switch, off by default; Duck has only the choice", () => {
    for (const type of Object.keys(registry)) {
      const keys = schemaOf(type).map((o) => o.key);
      if (type === "Name" || type === "Quack") expect(keys).not.toContain("duck_variant"); // Quack (tiles A): its duck is the content
      else if (type === "Duck") expect(keys).toEqual(["duck_variant"]);
      else {
        expect(keys.slice(-2), type).toEqual(["duck", "duck_variant"]);
        expect(optionOf(type, {}, "duck"), type).toBe(false);
        expect(optionOf(type, {}, "duck_variant"), type).toBe("auto");
        expect(schemaOf(type).find((o) => o.key === "duck_variant")!.when).toEqual({ duck: "true" });
      }
    }
  });

  it("automatic duck per type", () => {
    expect(autoDuck("Clock", { zone: "Europe/Oslo" })).toBe("norway");
    expect(autoDuck("Clock", {})).toBe("thai"); // default zone Asia/Bangkok
    expect(autoDuck("Clock", { zone: "America/New_York" })).toBe("duck");
    expect(autoDuck("Cities", {})).toBe("burmese"); // zone1 default Asia/Yangon
    expect(autoDuck("NextStop", { place: "TRONDHEIM" })).toBe("norway");
    expect(autoDuck("NextStop", { place: "PARIS" })).toBe("suitcase");
    const want: Record<string, string> = {
      Listening: "headphones", TopArtist: "headphones", Watching: "popcorn", Reading: "book", Works: "grad-cap",
      FeaturedPaper: "grad-cap", CitedBy: "grad-cap", Posts: "writer", WorkingOn: "laptop", WorkHours: "laptop",
      Countdown: "party-hat", Daylight: "sunglasses", Photo: "photographer", Text: "duck",
    };
    for (const [type, v] of Object.entries(want)) expect(autoDuck(type, {}), type).toBe(v);
    expect(zoneDuck("Asia/Rangoon")).toBe("burmese");
    expect(placeDuck("Bangkok")).toBe("thai");
  });

  it("every automatic duck is a kit duck the site carries (filled and blueprint)", () => {
    for (const d of kitDucks) {
      expect(existsSync(join(__dirname, "..", "public", "ducks", `${d.name}.svg`)), d.name).toBe(true);
      expect(existsSync(join(__dirname, "..", "public", "ducks", "blueprint", `${d.name}.svg`)), d.name).toBe(true);
      expect(existsSync(join(__dirname, "..", "..", "admin", "public", "ducks", `${d.name}.svg`)), d.name).toBe(true);
    }
    for (const v of ["headphones", "book", "popcorn", "suitcase", "grad-cap", "writer", "laptop", "party-hat", "sunglasses", "photographer", "norway", "thai", "burmese"]) {
      expect(KIT_DUCKS.has(v), v).toBe(true);
    }
  });

  it("corner duck: none while off; filled duck, on a white chip on yellow; none on Name and Duck", () => {
    const t = (settings: Record<string, unknown>, type = "Listening") => ({ id: "x", type, settings });
    expect(cornerDuck(t({}), "navy")).toBeNull();
    expect(cornerDuck(t({ duck: true }), "yellow")).toEqual({ src: "/ducks/headphones.svg", tint: "yellow" });
    expect(cornerDuck(t({ duck: true }), "navy")).toEqual({ src: "/ducks/headphones.svg", tint: "navy" });
    expect(cornerDuck(t({ duck: true, duck_variant: "viking" }), "white")).toEqual({ src: "/ducks/viking.svg", tint: "light" });
    expect(cornerDuck(t({ duck: true }, "Text"), "light")!.src).toBe("/duck_mascot.svg");
    expect(cornerDuck(t({ duck: true }, "Text"), "yellow")).toEqual({ src: "/duck_mascot.svg", tint: "yellow" });
    expect(cornerDuck(t({ duck: true }, "Name"), "yellow")).toBeNull();
    expect(cornerDuck(t({ duck: true }, "Duck"), "yellow")).toBeNull();
    expect(cornerDuck(t({ duck: true }), "navy", "/admin/")!.src).toBe("/admin/ducks/headphones.svg");
    expect(cornerStyle("yellow")).toMatch(/z-index:-1.*sepia\(1\) hue-rotate\(5deg\)/);
    expect(cornerStyle("navy")).toMatch(/grayscale\(1\) brightness/);
    expect(cornerStyle("light")).not.toMatch(/background|border-radius/);
  });

  it("one duck per tile: the corner duck hides while the sleep duck shows (quiet Listening, Top artist)", () => {
    expect(CORNER_HIDE).toContain(".t-Listening:has(.song-t.quiet) .tduck");
    expect(CORNER_HIDE).toContain(".t-TopArtist:has(.ta-quiet:not([hidden])) .tduck");
    expect(CORNER_HIDE).toMatch(/@container \(max-width:119px\) or \(max-height:119px\)\{\.tduck\{display:none\}\}/);
  });

  it("Duck tile: the choice picks its duck (blueprint on yellow); Automatic and fillers keep the rules", () => {
    expect(duckTileChoice({ type: "Duck", settings: {} }, "yellow")).toBeNull();
    expect(duckTileChoice({ type: "Duck", settings: { duck_variant: "viking" } }, "yellow")).toBe("/ducks/blueprint/viking.svg");
    expect(duckTileChoice({ type: "Duck", settings: { duck_variant: "viking" } }, "light")).toBe("/ducks/viking.svg");
    expect(duckTileChoice({ type: "Duck", settings: { duck_variant: "viking", filler: 3 } }, "light")).toBeNull();
  });

  it("an unknown name falls back to Automatic with a warning and an option error", () => {
    const s = { duck: true, duck_variant: "dragon" };
    expect(chosenDuck("Posts", s)).toBe("writer");
    expect(cornerDuck({ type: "Posts", settings: s }, "navy")!.src).toBe("/ducks/writer.svg");
    expect(duckWarning({ id: "p1", type: "Posts", settings: s })).toMatch(/p1 \(Posts\): duck_variant “dragon” is not a kit duck; using Automatic/);
    expect(duckWarning({ type: "Posts", settings: { duck_variant: "book" } })).toBe("");
    expect(optionErrors("Posts", s)).toEqual(["Which duck: “dragon” is not a kit duck; the site uses Automatic"]);
    expect(optionErrors("Posts", { duck: "yes" })[0]).toMatch(/^Duck:/);
    expect(optionErrors("Posts", { duck: true, duck_variant: "auto" })).toEqual([]);
    vi.restoreAllMocks();
  });
});
