/**
 * Tiles A, built (plan docs/plans/done/2026-12-05-tiles-a.md): a fixture board with each new tile on both
 * grids carries each tile's CSS once, inline; each small script once, only where a tile needs it; the
 * quack duck once per variant as a <symbol>, and no duplicate ids; Day N counts up. The plain fixtures
 * home (none of the new tiles) carries none of it, and its runtime only grows by the Day N fill.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parse } from "node-html-parser";
import { FIXTURES_DIR } from "../src/lib/pb";
import { plainDist } from "./kit";
import { addTilesAData } from "./tiles-a-fixtures";

const WEB = resolve(__dirname, "..");
const NEW = ["Aurora", "Blood", "NextH", "Watch", "Ord", "Places", "Quack"];
const SIZE: Record<string, string> = { Aurora: "small", Blood: "small", NextH: "wide", Watch: "wide", Ord: "small", Places: "wide", Quack: "small" };
const SCRIPTS = ["/js/aurora.js", "/js/day-tiles.js", "/js/quack-tile.js"];
// Day N on a page built before the day: day-tiles.js swaps the label and the line
let tmp = "";
let out = "";

const rec = (rid: string, type: string, pos: number, size: string, settings: Record<string, any> = {}) => {
  const desktop = { position: pos, size };
  const fields = { type, size, position: pos, layout: { desktop, phone: { ...desktop } }, settings, label_mm: "", show_from: null, show_until: null, successor: "" };
  return { id: rid, collectionId: "pbc_tiles", collectionName: "tiles", published: fields, ...fields, pending: false, unpublish: false };
};
const id = (s: string) => s.padEnd(15, "0").slice(0, 15);

beforeAll(() => {
  const base = join(WEB, "node_modules", ".htb-test");
  mkdirSync(base, { recursive: true });
  tmp = mkdtempSync(join(base, "tiles-a-"));
  const fx = join(tmp, "fixtures");
  cpSync(FIXTURES_DIR, fx, { recursive: true, filter: (src) => !src.startsWith(join(FIXTURES_DIR, "files")) });
  symlinkSync(join(FIXTURES_DIR, "files"), join(fx, "files"));
  const read = (f: string) => JSON.parse(readFileSync(join(fx, f), "utf-8"));
  const write = (f: string, v: unknown) => writeFileSync(join(fx, f), JSON.stringify(v));
  const tiles = read("tiles.json");
  const extra = NEW.map((type, i) => rec(id(`ta${type.toLowerCase()}`), type, 100 + i, SIZE[type], type === "Quack" ? { colour: "white" } : {}));
  extra.push(rec(id("taquacknavy"), "Quack", 110, "wide", { colour: "navy" }));
  extra.push(rec(id("tadayn"), "Countdown", 111, "small", { date: "2026-11-01", after: "count", count_sub: "in Trondheim", count_label: "Trondheim" }));
  write("tiles.json", [...tiles, ...extra]);
  addTilesAData(fx);
  out = join(tmp, "dist");
  execFileSync(join(WEB, "node_modules/.bin/astro"), ["build", "--outDir", out], {
    cwd: WEB, env: { ...process.env, HTB_SOURCE: "fixtures", HTB_FIXTURES_DIR: fx, ASTRO_TELEMETRY_DISABLED: "1", HTB_NOW: "2026-12-05T05:00:00Z" },
    stdio: "pipe", timeout: 300_000,
  });
}, 360_000);

afterAll(() => {
  if (tmp && !process.env.HTB_KEEP_STRESS) rmSync(tmp, { recursive: true, force: true });
});

const inlineStyles = (html: string) => parse(html).querySelectorAll("style").map((s) => s.text);
const scripts = (html: string) => parse(html).querySelectorAll("script[src]").map((s) => s.getAttribute("src"));

describe("tiles A on a board", () => {
  it("the plain fixtures home has none of their CSS or scripts", () => {
    const html = readFileSync(join(plainDist(), "index.html"), "utf-8");
    for (const type of NEW) expect(html.includes(`.t-${type} `), type).toBe(false);
    for (const s of SCRIPTS) expect(scripts(html), s).not.toContain(s);
  });

  it("each tile on both grids, its CSS once and minified; each script once", () => {
    const html = readFileSync(join(out, "index.html"), "utf-8");
    const doc = parse(html);
    for (const type of NEW) {
      expect(doc.querySelectorAll(`.tiles-d .t-${type}`).length, type).toBeGreaterThan(0);
      expect(doc.querySelectorAll(`.tiles-p .t-${type}`).length, type).toBeGreaterThan(0);
      const css = inlineStyles(html).filter((s) => s.includes(`.t-${type} `));
      expect(css.length, type).toBe(1);
      expect(css[0]).not.toMatch(/\/\*|\n/);
    }
    for (const s of [...SCRIPTS, "/js/quack.js"]) expect(scripts(html).filter((x) => x === s).length, s).toBe(1);
  });

  it("no duplicate ids; the quack duck is a <use> of its variant file, which holds the symbol", () => {
    const html = readFileSync(join(out, "index.html"), "utf-8");
    const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    expect(ids.filter((x, i) => ids.indexOf(x) !== i)).toEqual([]);
    const doc = parse(html);
    expect(doc.querySelectorAll("symbol").length).toBe(0);
    expect(doc.querySelectorAll('use[href="/ducks/quack-tile/quack.svg#qk"]').length).toBe(2); // desktop and phone copies
    expect(doc.querySelectorAll('use[href="/ducks/quack-tile/quack-blueprint-white.svg#qk"]').length).toBe(2);
    for (const v of ["quack", "quack-blueprint", "quack-blueprint-white"]) {
      const svg = readFileSync(join(out, "ducks", "quack-tile", `${v}.svg`), "utf-8");
      expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"><symbol id="qk" viewBox="46 -7 450 526"'), v).toBe(true);
      expect(svg.match(/\sid="/g), v).toHaveLength(1);
    }
    expect(doc.querySelector(".t-Quack button[data-quack] svg[aria-hidden=true]")).toBeTruthy();
    expect(doc.querySelector(".t-Quack .qk")!.getAttribute("data-qk")).toBe("/quack");
  });

  it("the texts: aurora with its move date, blood, next h, the day's watch and word, places, Day N", () => {
    const doc = parse(readFileSync(join(out, "index.html"), "utf-8"));
    const ar = doc.querySelector(".tiles-d .t-Aurora .ar")!;
    expect(ar.querySelector("b")!.text).toBe("No.");
    expect(ar.getAttribute("data-au")).toBe("2027-01-19");
    expect(doc.querySelector(".tiles-d .t-Blood .bd-n")!.text).toBe("18");
    expect(doc.querySelector(".tiles-d .t-Blood a.stretch")!.getAttribute("href")).toBe("/blood/");
    expect(doc.querySelector(".tiles-d .t-NextH .nh-line")!.text).toMatch(/needs|across|does not exist/);
    expect(["Seiko 5", "Casio F-91W"]).toContain(doc.querySelector(".tiles-d .t-Watch .wa b")!.text);
    expect(doc.querySelector('.tiles-d .t-Ord b[lang="nb"]')).toBeTruthy();
    expect(doc.querySelector(".tiles-d .t-Places .sr-only")!.text).toContain("Yangon 7 years");
    const cd = doc.querySelector(`.tiles-d [data-tile-id="${id("tadayn")}"]`)!;
    expect(cd.querySelector("[data-days]")!.getAttribute("aria-label")).toBe("DAY 35");
    expect(cd.querySelector(".k")!.text).toContain("Trondheim");
    expect(cd.querySelector("[data-up]")!.hasAttribute("hidden")).toBe(false);
  });
});
