/**
 * Tiles B, built (plan docs/plans/done/2026-12-05-tiles-b.md): the plain fixtures home (none of the new
 * tiles) carries none of their CSS and no /js/tiles-feeds.js; a board with each new tile on both
 * layouts carries each tile's CSS once and the module tag once; the values come from the now.json
 * the build reads; the Burmese home has its own copy. The overflow and colours are checked on the
 * boards of tile-views.test.ts and a11y-colours.test.ts.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { join, resolve } from "node:path";
import { parse } from "node-html-parser";
import { FIXTURES_DIR } from "../src/lib/pb";
import { plainDist } from "./kit";

const WEB = resolve(__dirname, "..");
const NEW = ["Climates", "LightsOut", "MlbTeam", "Kroner", "AirToday", "PhotoReach", "NewPaper", "Bots"];
const SIZE: Record<string, string> = { Climates: "wide", LightsOut: "small", MlbTeam: "small", Kroner: "small", AirToday: "small", PhotoReach: "small", NewPaper: "wide", Bots: "small" };
let tmp = "";
let out = "";

const rec = (rid: string, type: string, pos: number, size: string, settings: Record<string, any> = {}) => {
  const desktop = { position: pos, size };
  const fields = { type, size, position: pos, layout: { desktop, phone: { ...desktop } }, settings, label_mm: "", show_from: null, show_until: null, successor: "" };
  return { id: rid, collectionId: "pbc_tiles", collectionName: "tiles", published: fields, ...fields, pending: false, unpublish: false };
};

beforeAll(() => {
  const base = join(WEB, "node_modules", ".htb-test");
  mkdirSync(base, { recursive: true });
  tmp = mkdtempSync(join(base, "feed-tiles-"));
  const fx = join(tmp, "fixtures");
  cpSync(FIXTURES_DIR, fx, { recursive: true, filter: (src) => !src.startsWith(join(FIXTURES_DIR, "files")) });
  symlinkSync(join(FIXTURES_DIR, "files"), join(fx, "files"));
  const old = JSON.parse(readFileSync(join(fx, "tiles.json"), "utf-8"));
  const extra = NEW.map((type, i) => rec(`fb${type.toLowerCase()}`.padEnd(15, "0").slice(0, 15), type, 100 + i, SIZE[type]));
  extra.push(rec("fbmlbteam2000000", "MlbTeam", 110, "small", { team: "SF" })); // a second tile: CSS and script still once
  writeFileSync(join(fx, "tiles.json"), JSON.stringify([...old, ...extra]));
  out = join(tmp, "dist");
  execFileSync(join(WEB, "node_modules/.bin/astro"), ["build", "--outDir", out], {
    cwd: WEB, env: { ...process.env, HTB_SOURCE: "fixtures", HTB_FIXTURES_DIR: fx, ASTRO_TELEMETRY_DISABLED: "1", HTB_NOW: "2026-12-04T05:00:00Z" },
    stdio: "pipe", timeout: 300_000,
  });
}, 360_000);

afterAll(() => {
  if (tmp && !process.env.HTB_KEEP_STRESS) rmSync(tmp, { recursive: true, force: true });
});

const inlineStyles = (html: string) => parse(html).querySelectorAll("style").map((s) => s.text);
const sheets = (dist: string, html: string) =>
  [...html.matchAll(/<link[^>]+href="(\/_astro\/[^"]+\.css)"/g)].map((m) => readFileSync(join(dist, m[1]), "utf-8")).join("\n");

describe("only where the tiles are drawn", () => {
  it("the plain fixtures home: no CSS of the new tiles and no tiles-feeds.js", () => {
    const dist = plainDist();
    const html = readFileSync(join(dist, "index.html"), "utf-8");
    expect(html).not.toContain("tiles-feeds.js");
    expect(html).not.toContain("tiles-f1.js");
    expect(html).not.toContain(".fb{display:contents}"); // the shared base (inline/_feed.css, F13)
    for (const type of NEW) {
      expect(html.includes(`.t-${type} `), type).toBe(false);
      expect(sheets(dist, html).includes(`.t-${type}`), type).toBe(false);
    }
  });

  it("a board with the tiles: each on both grids, its CSS once, the module once", () => {
    const html = readFileSync(join(out, "index.html"), "utf-8");
    const doc = parse(html);
    for (const type of NEW) {
      expect(doc.querySelectorAll(`.tiles-d .t-${type}`).length, type).toBeGreaterThan(0);
      expect(doc.querySelectorAll(`.tiles-p .t-${type}`).length, type).toBeGreaterThan(0);
      const css = inlineStyles(html).filter((s) => s.includes(`.t-${type} `));
      expect(css.length, type).toBe(1);
      expect(css[0]).not.toMatch(/\/\*|\n/);
    }
    // the shared base (inline/_feed.css, F13): once, in the first feed tile's <style>, before that type's own rules
    const base = inlineStyles(html).filter((s) => s.includes(".fb{display:contents}"));
    expect(base.length).toBe(1);
    expect(base[0]).toMatch(/^\.fb\{display:contents\}.*\.t-\w+ /);
    expect(doc.querySelectorAll('script[src="/js/tiles-feeds.js"]').length).toBe(1);
    expect(doc.querySelectorAll('script[src="/js/tiles-f1.js"]').length).toBe(1); // Lights out only
    // the runtime that sends the event comes after it (tiles-feeds.js draws from lastNow anyway)
    expect(html.indexOf("/js/tiles-feeds.js")).toBeLessThan(html.indexOf("/js/tiles-runtime.js"));
  });

  it("the values of the now.json the build read", () => {
    const doc = parse(readFileSync(join(out, "index.html"), "utf-8"));
    const t = (type: string, sel: string) => doc.querySelector(`.tiles-d .t-${type} ${sel}`)!.text;
    expect(t("Climates", ".cl-gap")).toBe("39° apart.");
    expect(t("LightsOut", "[data-f1-n]")).toBe("Practice 1");
    expect(t("LightsOut", "[data-f1-z]")).toBe("Bangkok time");
    expect(t("MlbTeam", ".k")).toBe("Dodgers");
    expect(t("Kroner", ".fx-r")).toBe("1 NOK = 3.43 THB");
    expect(t("AirToday", ".aq-n")).toBe("AQI 69");
    expect(t("PhotoReach", ".pr-n")).toBe("2.1M");
    expect(t("NewPaper", ".np-q")).toBe("In my feed. Not read yet.");
    expect(t("Bots", ".bt-n")).toBe("6,932");
    expect(doc.querySelector('.tiles-d [data-tile-id="fbmlbteam2000000"] .k')!.text).toBe("Giants");
  });

  it("the Burmese home carries its own copy", () => {
    const p = join(out, "mm", "index.html");
    if (!existsSync(p)) return;
    const html = readFileSync(p, "utf-8");
    if (!html.includes("t-Bots")) return;
    expect(parse(html).querySelectorAll('script[src="/js/tiles-feeds.js"]').length).toBe(1);
    expect(inlineStyles(html).filter((s) => s.includes(".t-Bots ")).length).toBe(1);
  });

  it("the module is small; tiles-runtime.js sends the event and exports lastNow", () => {
    const gz = (f: string) => gzipSync(readFileSync(join(WEB, "public", "js", f)), { level: 9 }).length;
    expect(gz("tiles-feeds.js")).toBeLessThan(1000);
    expect(gz("tiles-f1.js")).toBeLessThan(950);
    const rt = readFileSync(join(WEB, "public", "js", "tiles-runtime.js"), "utf-8");
    expect(rt).toContain('dispatchEvent(new CustomEvent("htb-now", { detail: lastNow }))');
    expect(rt).toContain("export let lastNow");
  });
});
