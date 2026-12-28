/**
 * Tile round 3 (2026-12-03): a maximum per screen width, taller rows on wide
 * monitors, and a separate arrangement (order and size) per layout.
 *
 * Unit tests for the layout helpers in src/lib/tiles.ts, CSS rule checks, then
 * one fixture build where the phone and desktop boards differ.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve as resolvePath } from "node:path";
import { parse, type HTMLElement } from "node-html-parser";
import { FIXTURES_DIR, type Tile, type TileFields, type TileSize } from "../src/lib/pb";
import { asTile } from "../src/lib/tile-types";
import {
  BadTileSize, arrange, atLayout, homeBoard, layoutsOf, listCounts, maxCountAny, placeTiles, resolve,
  slotOf, standIns,
} from "../src/lib/tiles";

const WEB = resolvePath(__dirname, "..");
type Slot = { position: number; size: TileSize };

let n = 0;
function tile(type: string, desktop: Slot, phone?: Slot, extra: Partial<TileFields> & { settings?: Record<string, unknown> } = {}): Tile {
  n += 1;
  return asTile({
    id: extra.id ?? `r3t${n}`, collectionId: "pbc_tiles", collectionName: "tiles", published_at: null,
    type, size: desktop.size, position: desktop.position, layout: phone ? { desktop, phone } : null,
    settings: {}, label_mm: "", show_from: null, show_until: null, successor: "", ...extra,
  });
}

describe("layout slots", () => {
  it("slotOf reads layout[which], and falls back to size and position", () => {
    const old = tile("Duck", { position: 5, size: "wide" });
    expect(slotOf(old, "phone")).toEqual({ position: 5, size: "wide" });
    expect(slotOf(old, "desktop")).toEqual({ position: 5, size: "wide" });
    const t = tile("Duck", { position: 1, size: "large" }, { position: 9, size: "small" });
    expect(slotOf(t, "phone")).toEqual({ position: 9, size: "small" });
    expect(slotOf(t, "desktop")).toEqual({ position: 1, size: "large" });
    // a broken slot falls back field by field
    const bad = { ...t, layout: { phone: { position: "" as any, size: "huge" as any } } };
    expect(slotOf(bad, "phone")).toEqual({ position: 1, size: "large" });
    expect(layoutsOf(t)).toEqual({ desktop: { position: 1, size: "large" }, phone: { position: 9, size: "small" } });
  });

  it("atLayout and arrange give each layout its own order and sizes", () => {
    const a = tile("Duck", { position: 1, size: "large" }, { position: 3, size: "small" }, { id: "a" });
    const b = tile("Duck", { position: 2, size: "small" }, { position: 1, size: "wide" }, { id: "b" });
    const c = tile("Duck", { position: 3, size: "tall" }, { position: 2, size: "tall" }, { id: "c" });
    expect(atLayout(a, "phone").size).toBe("small");
    expect(arrange([a, b, c], "desktop").map((t) => `${t.id}:${t.size}`)).toEqual(["a:large", "b:small", "c:tall"]);
    expect(arrange([a, b, c], "phone").map((t) => `${t.id}:${t.size}`)).toEqual(["b:wide", "c:tall", "a:small"]);
  });

  it("resolve checks the size of both layouts", () => {
    const t = tile("Name", { position: 1, size: "large" }, { position: 1, size: "small" }, { id: "nm" });
    expect(() => resolve([t], new Date())).toThrow(BadTileSize);
    expect(() => resolve([t], new Date())).toThrow(/does not support size small/);
  });

  it("a successor takes its predecessor's position in each layout, with its own sizes", () => {
    const now = new Date("2027-01-01T00:00:00Z");
    const old = tile("NextStop", { position: 10, size: "wide" }, { position: 2, size: "small" },
      { id: "old", show_until: "2026-12-31T00:00:00.000Z", successor: "new" });
    const next = tile("Clock", { position: 50, size: "tall" }, { position: 70, size: "small" }, { id: "new" });
    const [shown] = resolve([old, next], now);
    expect(shown.id).toBe("new");
    expect(slotOf(shown, "desktop")).toEqual({ position: 10, size: "tall" });
    expect(slotOf(shown, "phone")).toEqual({ position: 2, size: "small" });
  });

  it("a stand-in waits in the place of a dated tile; a different size in either layout gives a Duck", () => {
    const dated = tile("NextStop", { position: 10, size: "wide" }, { position: 2, size: "small" },
      { id: "dated", show_until: "2030-01-01T00:00:00.000Z", successor: "succ" });
    const same = tile("Clock", { position: 50, size: "wide" }, { position: 7, size: "small" }, { id: "succ" });
    const [s1] = standIns([dated], [dated, same]);
    expect(s1.tile.id).toBe("succ");
    expect(layoutsOf(s1.tile)).toEqual({ desktop: { position: 10, size: "wide" }, phone: { position: 2, size: "small" } });
    const other = { ...same, layout: { desktop: { position: 50, size: "wide" as TileSize }, phone: { position: 7, size: "wide" as TileSize } } };
    const [s2] = standIns([dated], [dated, other]);
    expect(s2.tile.type).toBe("Duck");
    expect(layoutsOf(s2.tile)).toEqual(layoutsOf(dated));
  });
});

describe("homeBoard per layout", () => {
  const works: { id: string; render: boolean }[] = [];
  // desktop: Name large, Works small, Posts small, Clock wide -> 4 x 2, no hole
  // phone:   Posts small, Clock small, Name wide, Works wide   -> 2 x 3, no hole
  const tiles = [
    tile("Name", { position: 1, size: "large" }, { position: 3, size: "wide" }, { id: "name" }),
    tile("Works", { position: 2, size: "small" }, { position: 4, size: "wide" }, { id: "works" }),
    tile("Posts", { position: 3, size: "small" }, { position: 1, size: "small" }, { id: "posts" }),
    tile("Clock", { position: 4, size: "wide" }, { position: 2, size: "small" }, { id: "clock" }),
  ];
  const board = homeBoard(tiles, works, new Date());

  it("gives each layout its own board in its own order, each tile a record of that layout", () => {
    expect(board.desktop.which).toBe("desktop");
    expect(board.desktop.tiles.map((t) => t.id)).toEqual(["name", "works", "posts", "clock"]);
    expect(board.phone.tiles.map((t) => t.id)).toEqual(["posts", "clock", "name", "works"]);
    // an older record on both layouts gives one copy per layout, with that layout's slot
    const name = board.phone.tiles.find((t) => t.id === "name")!;
    expect(name.layout_name).toBe("phone");
    expect(name.layout).toEqual({ phone: { position: 3, size: "wide" } });
    expect(name.size).toBe("wide");
  });

  it("fills holes and finds edges from each layout's own sizes", () => {
    expect(board.desktop.fill).toEqual([]);
    expect(board.phone.fill).toEqual([]);
    // desktop: works (col 3) is not on an edge column but on the top row; clock bottom right
    expect(board.desktop.edges("clock")).toEqual(expect.arrayContaining(["edge-r-4", "edge-b-4"]));
    expect(board.phone.edges("clock")).toContain("edge-r-2");
    expect(board.phone.edges("posts")).toContain("edge-l-2");
    expect(board.desktop.edges("posts")).toContain("edge-r-4");
    // phone: works is the bottom wide tile
    expect(board.phone.edges("works")).toEqual(expect.arrayContaining(["edge-l-2", "edge-r-2", "edge-b-2"]));
    expect(board.desktop.edges("works")).not.toContain("edge-l-4");
    expect(board.desktop.edges("works").some((e) => e.endsWith("-2"))).toBe(false);
  });

  it("adds Duck fillers per layout where only one layout has a hole", () => {
    const t2 = tiles.map((t) => (t.id === "works" ? { ...t, layout: { ...t.layout!, phone: { position: 4, size: "small" as TileSize } } } : t));
    const b = homeBoard(t2, works, new Date());
    expect(b.desktop.fill).toEqual([]);
    expect(b.phone.fill.map((t) => t.id)).toEqual(["duck-fill-2-1"]);
    expect(b.phone.fill[0].layout_name).toBe("phone");
    // the placement the browser makes: the phone grid's DOM order, phone sizes
    const { grid } = placeTiles([...b.phone.tiles, ...b.phone.fill], 2);
    expect(grid.flat().every(Boolean)).toBe(true);
  });
});

describe("list counts per copy", () => {
  it("one copy for both layouts renders the larger count; a layout copy only its own", () => {
    const t = { type: "Posts" as const, size: "tall" as TileSize, settings: {} };
    expect(listCounts(t, "both")).toEqual({ d: 5, p: 3, n: 5 });
    expect(listCounts(t, "desktop")).toEqual({ d: 5, p: 0, n: 5 });
    expect(listCounts(t, "phone")).toEqual({ d: 0, p: 3, n: 3 });
    expect(listCounts({ ...t, settings: { count: 4 } }, "both")).toEqual({ d: 4, p: 3, n: 4 });
    expect(maxCountAny("Posts", { desktop: "small", phone: "large" })).toBe(6);
    expect(maxCountAny("Clock", "small")).toBeUndefined();
  });
});

describe("CSS (round 3)", () => {
  const css = readFileSync(join(WEB, "src/components/tiles/tiles.css"), "utf-8");

  it("desktop rows grow with the column width, from 270 px at 1440 px up to 420 px", () => {
    expect(css).toMatch(/--row: clamp\(15rem, calc\(\(100vw - var\(--safe-l\) - var\(--safe-r\)\) \/ 4 \* 0\.75\), 420px\);/);
    // 1440 / 4 * 0.75 = 270: the rows the desktop maxima were measured at
    expect((1440 / 4) * 0.75).toBe(270);
    // phone rows: 190 px up to 633 px wide, then 30 % of the width, at most 228 px (tile-fit.test.ts)
    expect(css).toMatch(/--row: clamp\(190px, calc\(\(100vw - var\(--safe-l\) - var\(--safe-r\)\) \* \.3\), 228px\);/);
  });

  it("each width shows its own grid; spans and list counts per width", () => {
    // one grid per layout: the other width's grid is not drawn
    expect(css).toMatch(/@media \(min-width: 761px\) \{ \.tiles\.tiles-p \{ display: none; \} \}/);
    expect(css).toMatch(/@media \(max-width: 760px\) \{ \.tiles\.tiles-d \{ display: none; \} \}/);
    // spans come from --w / --h, set per tile by Tile.astro for its grid
    expect(css).toMatch(/\.tiles > \.tile \{ grid-column: span var\(--w, 3\); grid-row: span var\(--h, 2\); \}/);
    expect(css).not.toMatch(/--od|--op|lay-d|lay-p|off-d|off-p|\.cp-|data-cols/);
    const desk = css.slice(css.indexOf("@media (min-width: 761px) {\n"));
    const phone = css.slice(css.indexOf("@media (max-width: 760px) {\n"));
    expect(desk).toMatch(/\[data-dn="3"\] > li:nth-child\(n\+4\)/);
    expect(phone).toMatch(/\[data-pn="3"\] > li:nth-child\(n\+4\)/);
    expect(css).toMatch(/\.lay \{ display: contents; background: inherit; \}/);
  });
});

// ------------------------------------------------------------------ fixture build

let tmp = "";
let out = "";
const home = (url = "/"): HTMLElement => parse(readFileSync(join(out, url, "index.html"), "utf-8"));
const grid = (doc: HTMLElement, w: "d" | "p") => doc.querySelector(`.tiles.tiles-${w}`)!;
const byId = (doc: HTMLElement, id: string, w: "d" | "p" = "d") => grid(doc, w).querySelector(`[data-tile-id="${id}"]`)!;

function rec(id: string, type: string, desktop: Slot, phone: Slot, settings: Record<string, any> = {}) {
  const fields = {
    type, size: desktop.size, position: desktop.position, layout: { desktop, phone }, settings, label_mm: "",
    show_from: null, show_until: null, successor: "",
  };
  return { id, collectionId: "pbc_tiles", collectionName: "tiles", published: fields, ...fields, pending: false, unpublish: false };
}

beforeAll(() => {
  const base = join(WEB, "node_modules", ".htb-test");
  mkdirSync(base, { recursive: true });
  tmp = mkdtempSync(join(base, "round3-"));
  const fx = join(tmp, "fixtures");
  cpSync(FIXTURES_DIR, fx, { recursive: true, filter: (src) => !src.startsWith(join(FIXTURES_DIR, "files")) });
  symlinkSync(join(FIXTURES_DIR, "files"), join(fx, "files"));
  const tiles = [
    rec("r3name000000001", "Name", { position: 1, size: "large" }, { position: 3, size: "wide" }, { name: "Htun Teza", line: "x" }),
    rec("r3works00000001", "Works", { position: 2, size: "tall" }, { position: 4, size: "wide" }),
    rec("r3posts00000001", "Posts", { position: 3, size: "tall" }, { position: 1, size: "tall" }, { count: 4 }),
    rec("r3clock00000001", "Clock", { position: 4, size: "wide" }, { position: 2, size: "tall" }, { timezone: "Asia/Bangkok", city: "BANGKOK" }),
    rec("r3duck000000001", "Duck", { position: 5, size: "wide" }, { position: 5, size: "wide" }),
  ];
  writeFileSync(join(fx, "tiles.json"), JSON.stringify(tiles));
  out = join(tmp, "dist");
  const env: Record<string, string | undefined> = {
    ...process.env, HTB_SOURCE: "fixtures", HTB_FIXTURES_DIR: fx, ASTRO_TELEMETRY_DISABLED: "1",
  };
  execFileSync(join(WEB, "node_modules/.bin/astro"), ["build", "--outDir", out], { cwd: WEB, env, stdio: "pipe", timeout: 240_000 });
}, 300_000);

afterAll(() => {
  if (tmp) rmSync(tmp, { recursive: true, force: true });
});

describe("built board (round 3)", () => {
  it("one grid per layout, each in its own DOM order", () => {
    const doc = home();
    const ids = (w: "d" | "p") => grid(doc, w).querySelectorAll(":scope > .tile:not(.filler)").map((t) => t.getAttribute("data-tile-id"));
    expect(ids("d")).toEqual(["r3name000000001", "r3works00000001", "r3posts00000001", "r3clock00000001", "r3duck000000001"]);
    expect(ids("p")).toEqual(["r3posts00000001", "r3clock00000001", "r3name000000001", "r3works00000001", "r3duck000000001"]);
    expect(grid(doc, "d").getAttribute("data-layout")).toBe("desktop");
    expect(grid(doc, "p").getAttribute("data-layout")).toBe("phone");
    expect(doc.querySelector(".boards[data-tiles]")).not.toBeNull();
    expect(doc.toString()).not.toMatch(/--od|--op/);
  });

  it("size classes per grid; each grid holds one copy of the tile, in that layout's size", () => {
    const doc = home();
    const d = byId(doc, "r3name000000001", "d");
    const p = byId(doc, "r3name000000001", "p");
    expect(d.classList.contains("sd-large")).toBe(true);
    expect(d.classList.contains("sp-wide")).toBe(false);
    expect(p.classList.contains("sp-wide")).toBe(true);
    expect(d.querySelectorAll(".lay").map((l) => l.classList.toString())).toEqual(["lay s-large"]);
    expect(p.querySelectorAll(".lay").map((l) => l.classList.toString())).toEqual(["lay s-wide"]);
    expect(d.getAttribute("style")).toBe("--w:6;--h:4");
    expect(p.getAttribute("style")).toBe("--w:2;--h:2");
  });

  it("Show 4 on a Posts tall: 4 on desktop, 3 (the phone maximum) on phone", () => {
    const d = byId(home(), "r3posts00000001", "d").querySelector("ul.entries")!;
    expect(d.querySelectorAll("li").length).toBe(4);
    expect(d.getAttribute("data-dn")).toBe("4");
    const p = byId(home(), "r3posts00000001", "p").querySelector("ul.entries")!;
    expect(p.querySelectorAll("li").length).toBe(3);
    expect(p.getAttribute("data-pn")).toBe("3");
  });

  it("each copy of a list tile counts for its own layout and size", () => {
    const d = byId(home(), "r3works00000001", "d").querySelector("ul.entries")!;
    const p = byId(home(), "r3works00000001", "p").querySelector("ul.entries")!;
    expect(d.getAttribute("data-dn")).toBe("3"); // tall on desktop
    expect(d.hasAttribute("data-pn")).toBe(false);
    expect(p.getAttribute("data-pn")).toBe("1"); // wide on phone
    expect(p.hasAttribute("data-dn")).toBe(false);
    expect(p.querySelectorAll("li").length).toBe(1);
  });

  it("the Burmese home uses the same layouts", () => {
    const doc = home("/mm/");
    expect(byId(doc, "r3clock00000001", "d").getAttribute("style")).toBe("--w:6;--h:2");
    expect(byId(doc, "r3clock00000001", "p").getAttribute("style")).toBe("--w:1;--h:4");
    expect(byId(doc, "r3clock00000001", "p").classList.contains("sp-tall")).toBe(true);
    expect(grid(doc, "p").querySelectorAll(":scope > .tile:not(.filler)").map((t) => t.getAttribute("data-tile-id"))[0]).toBe("r3posts00000001");
  });
});
