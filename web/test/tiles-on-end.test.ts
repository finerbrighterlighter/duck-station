// @vitest-environment jsdom
/**
 * "When it ends" (settings.on_end; owner request 2026-12-04, decisions "When it ends"): what takes
 * the place of a tile that ends with no successor. lib/tiles.ts onEndOf, endHolder, resolve,
 * standIns, fillGaps; Tile.astro (colour, aria-hidden); the browser swap (tiles-runtime.js
 * checkExpiry) on the built page.
 *   blank (default)  a blank block in the tile's colour, the tile's span
 *   duck             the duck, the tile's span
 *   none             nothing: the grid closes up
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve as resolvePath } from "node:path";
import { parse } from "node-html-parser";
import { FIXTURES_DIR, type Tile } from "../src/lib/pb";
import { endHolder, fillGaps, homeBoard, onEndOf, placeTiles, resolve, slotOf, spanOf, standIns, tilesOn, arrange } from "../src/lib/tiles";
// @ts-ignore plain JS module served from /js/
import * as rt from "../public/js/tiles-runtime.js";

const WEB = resolvePath(__dirname, "..");
type Slot = { position: number; size: string; span?: { cols: number; rows: number } };
const rec = (id: string, type: string, desktop: Slot, phone: Slot, settings: Record<string, any> = {}, extra: Record<string, any> = {}) => {
  const fields = { type, size: desktop.size, position: desktop.position, layout: { desktop, phone }, settings, i18n: {}, show_from: null, show_until: null, successor: "", ...extra };
  return { id, collectionId: "pbc_tiles", collectionName: "tiles", published: fields, published_at: "2026-12-01 00:00:00.000Z", ...fields, pending: false, unpublish: false };
};
const W6 = (position: number): Slot => ({ position, size: "wide", span: { cols: 6, rows: 1 } });
const P2 = (position: number): Slot => ({ position, size: "wide", span: { cols: 2, rows: 1 } });
const ENDED = "2027-01-10 00:00:00.000Z";
const LATER = "2030-01-01 00:00:00.000Z";
const AT = "2027-01-12T00:00:00Z";

/** desktop: Name 12x1 ; A | B ; C | D ; E (6x1 each). A, B, C end on 10 Jan 2027; E ends in 2030. */
const BOARD = [
  rec("oename00000001", "Name", { position: 10, size: "large", span: { cols: 12, rows: 1 } }, { position: 10, size: "large", span: { cols: 2, rows: 1 } },
    { name: "Htun Teza", line: "data" }),
  rec("oeblank0000001", "NextStop", W6(20), P2(20), { place: "TRONDHEIM", when: "JAN", colour: "navy" }, { show_until: ENDED }),
  rec("oeduck00000001", "WorkingOn", W6(30), P2(30), { text: "TRONDHEIM", status: "Arrived", on_end: "duck" }, { show_until: ENDED }),
  rec("oenone00000001", "Text", W6(40), P2(40), { title: "Goes", on_end: "none" }, { show_until: ENDED }),
  rec("oeafter0000001", "Text", W6(50), P2(50), { title: "After" }),
  rec("oelater0000001", "Text", W6(60), P2(60), { title: "Later", colour: "yellow" }, { show_until: LATER }),
];
const tiles = () => BOARD.map((r) => structuredClone(r) as unknown as Tile);

describe("onEndOf, endHolder, resolve, standIns (lib/tiles.ts)", () => {
  it("unset or unknown is blank; each option's holder", () => {
    const [, a, b, c] = tiles();
    expect([onEndOf(a), onEndOf(b), onEndOf(c), onEndOf({ settings: { on_end: "x" } } as any)]).toEqual(["blank", "duck", "none", "blank"]);
    const ha = endHolder(a)!;
    expect([ha.id, ha.type, ha.settings]).toEqual(["end-oeblank0000001", "Duck", { filler: "end", blank: true, colour: "navy" }]);
    expect(spanOf(ha, "desktop")).toEqual(spanOf(a, "desktop"));
    expect(spanOf(ha, "phone")).toEqual(spanOf(a, "phone"));
    expect(endHolder(b)!.settings).toEqual({ filler: "end" });
    expect(endHolder(c)).toBeNull();
    // a Photo without a tint has no colour of its own: a light block
    expect(endHolder({ ...a, type: "MyPhoto", settings: {} } as Tile)!.settings.colour).toBe("light");
  });

  it("after the end: blank and duck hold the place (nothing moves); none closes the grid up", () => {
    const at = new Date(AT);
    const ids = resolve(tilesOn(tiles(), "desktop"), at).map((t) => t.id);
    expect(ids).toEqual(["oename00000001", "end-oeblank0000001", "end-oeduck00000001", "oeafter0000001", "oelater0000001"]);
    const { places } = placeTiles(arrange(resolve(tilesOn(tiles(), "desktop"), at), "desktop"), 4);
    const where = (id: string) => places.find((p) => p.tile.id === id)!;
    expect([where("end-oeblank0000001").row, where("end-oeblank0000001").col]).toEqual([2, 0]); // A's place
    expect([where("end-oeduck00000001").row, where("end-oeduck00000001").col]).toEqual([2, 6]); // B's place
    expect([where("oeafter0000001").row, where("oeafter0000001").col]).toEqual([4, 0]); // D moved into C's place
    // before the end nothing changes
    expect(resolve(tilesOn(tiles(), "desktop"), new Date("2027-01-01T00:00:00Z")).map((t) => t.id)).not.toContain("end-oeblank0000001");
  });

  it("a chain that ends: the last tile's choice, in the first tile's place; a successor of another size still gets the duck", () => {
    const [, a, b] = tiles();
    const head = { ...a, successor: b.id, settings: { ...a.settings, on_end: "none" } } as Tile;
    const shown = resolve([head, b], new Date(AT));
    expect(shown.map((t) => t.id)).toEqual(["end-oeduck00000001"]);
    expect(slotOf(shown[0], "desktop").position).toBe(20);
    // in the browser: a successor of the same shape stands in; another shape: the duck (unchanged)
    const waitNow = new Date("2026-12-04T00:00:00Z");
    const big = { ...b, show_until: null, layout: { desktop: { position: 30, size: "small", span: { cols: 3, rows: 1 } }, phone: P2(30) } } as unknown as Tile;
    const [w] = standIns(resolve([head, big], waitNow), [head, big]);
    expect([w.tile.id, w.tile.type, w.tile.settings]).toEqual([`duck-for-${a.id}`, "Duck", {}]);
  });

  it("standIns: the holder waits for a tile with no successor; none: nothing waits", () => {
    const ts = tiles();
    const s = standIns(resolve(ts, new Date("2026-12-04T00:00:00Z")), ts);
    expect(s.map((x) => [x.for, x.tile.id])).toEqual([
      ["oeblank0000001", "end-oeblank0000001"], ["oeduck00000001", "end-oeduck00000001"], ["oelater0000001", "end-oelater0000001"],
    ]);
  });

  it("fillGaps: a blank holder is not a duck, so the first gap filler is still the duck", () => {
    const [, a] = tiles();
    const filled = fillGaps([endHolder(a)!], 4);
    expect(filled[1].settings).toEqual({ filler: 4, colour: "yellow" });
  });
});

describe("the site at a build after the end, and the browser swap", () => {
  let tmp = "";
  let out = "";
  beforeAll(() => {
    const base = join(WEB, "node_modules", ".htb-test");
    mkdirSync(base, { recursive: true });
    tmp = mkdtempSync(join(base, "on-end-"));
    const fx = join(tmp, "fixtures");
    cpSync(FIXTURES_DIR, fx, { recursive: true, filter: (src) => !src.startsWith(join(FIXTURES_DIR, "files")) });
    symlinkSync(join(FIXTURES_DIR, "files"), join(fx, "files"));
    writeFileSync(join(fx, "tiles.json"), JSON.stringify(BOARD));
    out = join(tmp, "dist");
    const env = { ...process.env, HTB_SOURCE: "fixtures", HTB_FIXTURES_DIR: fx, ASTRO_TELEMETRY_DISABLED: "1", HTB_NOW: AT };
    execFileSync(join(WEB, "node_modules/.bin/astro"), ["build", "--outDir", out], { cwd: WEB, env, stdio: "pipe", timeout: 300_000 });
  }, 360_000);
  afterAll(() => { if (tmp) rmSync(tmp, { recursive: true, force: true }); });

  const page = () => parse(readFileSync(join(out, "index.html"), "utf-8"));

  it("blank: a navy block with the tile's span, no duck, no link, hidden from screen readers", () => {
    for (const g of ["d", "p"]) {
      const el = page().querySelector(`.tiles-${g} [data-tile-id="end-oeblank0000001"]`)!;
      expect(el.classList.contains("c-navy") && el.classList.contains("t-Duck") && el.classList.contains("filler")).toBe(true);
      expect(el.getAttribute("aria-hidden")).toBe("true");
      expect(el.getAttribute("style")).toBe(g === "d" ? "--w:6;--h:2" : "--w:2;--h:2");
      expect(el.querySelectorAll("img, a, button, [tabindex]").length).toBe(0);
      expect(el.text.trim()).toBe("");
    }
  });

  it("duck: the decorative duck in the tile's span, no link; none: no block, the next tile follows", () => {
    const doc = page();
    const el = doc.querySelector('.tiles-d [data-tile-id="end-oeduck00000001"]')!;
    expect(el.getAttribute("aria-hidden")).toBe("true");
    expect(el.querySelector("img.duck")!.getAttribute("alt")).toBe("");
    expect(el.querySelectorAll("a, button, [tabindex]").length).toBe(0);
    expect(el.getAttribute("style")).toBe("--w:6;--h:2");
    expect(doc.querySelector('[data-tile-id="oenone00000001"]')).toBeNull();
    expect(doc.querySelector('[data-tile-id="end-oenone00000001"]')).toBeNull();
    const order = doc.querySelectorAll(".tiles-d > [data-tile-id]").map((x) => x.getAttribute("data-tile-id"));
    expect(order.slice(0, 5)).toEqual(["oename00000001", "end-oeblank0000001", "end-oeduck00000001", "oeafter0000001", "oelater0000001"]);
  });

  it("a later end: the blank block waits hidden; tiles-runtime swaps it in at the end time", () => {
    const html = readFileSync(join(out, "index.html"), "utf-8");
    document.body.innerHTML = parse(html).querySelector(".boards")!.toString();
    const tile = document.querySelector<HTMLElement>('.tiles-d [data-tile-id="oelater0000001"]')!;
    const wait = document.querySelector<HTMLElement>('.tiles-d [data-successor-of="oelater0000001"]')!;
    expect([wait.dataset.tileId, wait.hidden, wait.className.includes("c-yellow")]).toEqual(["end-oelater0000001", true, true]);
    expect(rt.checkExpiry(document, Date.parse("2029-12-31T23:59:59Z"))).toEqual([]);
    rt.checkExpiry(document, Date.parse("2030-01-01T00:00:00Z"));
    expect([tile.hidden, wait.hidden]).toEqual([true, false]);
    // homeBoard agrees: the same holder waits
    expect(homeBoard(tiles(), [], new Date(AT)).desktop.waiting.get("oelater0000001")!.id).toBe("end-oelater0000001");
  });
});
