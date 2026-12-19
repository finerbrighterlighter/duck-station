/**
 * Hugo tiles, built (plan docs/plans/done/2026-12-05-hugo-tiles.md H12, H21, H22): the plain fixtures home
 * (none of the new tiles) carries none of their CSS; a board with each new tile on both layouts
 * carries each tile's CSS once, inline; the print colophon is on every page and shows only in print;
 * quackable ducks load /js/quack.js and link ducks are not marked. The tiles' overflow and colours
 * are checked on the boards of tile-views.test.ts and a11y-colours.test.ts.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parse } from "node-html-parser";
import { FIXTURES_DIR } from "../src/lib/pb";
import { plainDist } from "./kit";
import { placeFile } from "../src/lib/based-in";

const WEB = resolve(__dirname, "..");
const NEW = ["Authorship", "CiteYears", "Ielts", "GitHub", "Collab"];
const SIZE: Record<string, string> = { Authorship: "wide", CiteYears: "large", Ielts: "wide", GitHub: "tall", Collab: "small" };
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
  tmp = mkdtempSync(join(base, "hugo-tiles-"));
  const fx = join(tmp, "fixtures");
  cpSync(FIXTURES_DIR, fx, { recursive: true, filter: (src) => !src.startsWith(join(FIXTURES_DIR, "files")) });
  symlinkSync(join(FIXTURES_DIR, "files"), join(fx, "files"));
  const old = JSON.parse(readFileSync(join(fx, "tiles.json"), "utf-8"));
  const extra = NEW.map((type, i) => rec(`hg${type.toLowerCase()}`.padEnd(15, "0").slice(0, 15), type, 100 + i, SIZE[type]));
  // a second GitHub tile: its CSS still goes in once
  extra.push(rec("hggithub2000000", "GitHub", 110, "wide", { show: "activity" }));
  // a Duck filler: its duck quacks (the station master links to About)
  extra.push(rec("hgduckfill00000", "Duck", 111, "small", { filler: "" }));
  writeFileSync(join(fx, "tiles.json"), JSON.stringify([...old, ...extra]));
  out = join(tmp, "dist");
  execFileSync(join(WEB, "node_modules/.bin/astro"), ["build", "--outDir", out], {
    cwd: WEB, env: { ...process.env, HTB_SOURCE: "fixtures", HTB_FIXTURES_DIR: fx, ASTRO_TELEMETRY_DISABLED: "1", HTB_NOW: "2026-12-05T05:00:00Z" },
    stdio: "pipe", timeout: 300_000,
  });
}, 360_000);

afterAll(() => {
  if (tmp && !process.env.HTB_KEEP_STRESS) rmSync(tmp, { recursive: true, force: true });
});

const marker = (type: string) => `.t-${type} `;
const inlineStyles = (html: string) => parse(html).querySelectorAll("style").map((s) => s.text);
const sheets = (dist: string, html: string) =>
  [...html.matchAll(/<link[^>]+href="(\/_astro\/[^"]+\.css)"/g)].map((m) => readFileSync(join(dist, m[1]), "utf-8")).join("\n");

describe("tile CSS only where the tile is drawn (H12)", () => {
  it("the plain fixtures home has none of the new tiles' CSS, inline or in a stylesheet", () => {
    const dist = plainDist();
    const html = readFileSync(join(dist, "index.html"), "utf-8");
    for (const type of NEW) {
      expect(html.includes(marker(type)), type).toBe(false);
      expect(sheets(dist, html).includes(`.t-${type}`), type).toBe(false);
    }
  });

  it("a board with the tiles: each tile drawn on both grids, its CSS once, minified", () => {
    const html = readFileSync(join(out, "index.html"), "utf-8");
    const doc = parse(html);
    for (const type of NEW) {
      expect(doc.querySelectorAll(`.tiles-d .t-${type}`).length, type).toBeGreaterThan(0);
      expect(doc.querySelectorAll(`.tiles-p .t-${type}`).length, type).toBeGreaterThan(0);
      const css = inlineStyles(html).filter((s) => s.includes(`.t-${type} `));
      expect(css.length, type).toBe(1);
      expect(css[0]).not.toMatch(/\/\*|\n/);
    }
    // the charts carry their numbers outside the drawing
    expect(doc.querySelector(".tiles-d .t-CiteYears table.sr-only")).toBeTruthy();
    expect(doc.querySelector(".tiles-d .t-Ielts .ie[aria-hidden=true]")).toBeTruthy();
    expect(doc.querySelector(".tiles-d .t-GitHub .gh-w")).toBeTruthy();
  });

  it("another page with the same tiles (the Burmese home) carries its own copy of the CSS", () => {
    const html = readFileSync(join(out, "mm", "index.html"), "utf-8");
    for (const type of NEW) if (html.includes(`t-${type}"`) || html.includes(`t-${type} `)) expect(inlineStyles(html).filter((s) => s.includes(`.t-${type} `)).length, type).toBe(1);
    expect(parse(html).querySelectorAll(".t-Authorship").length).toBeGreaterThan(0);
  });
});

describe("print colophon (H21)", () => {
  it("every page has one, with the page URL and the build date; the CSS hides it on screen", () => {
    const dist = plainDist();
    for (const page of ["index.html", "works/index.html", "about/index.html"]) {
      const doc = parse(readFileSync(join(dist, page), "utf-8"));
      const pc = doc.querySelectorAll("aside.pc");
      expect(pc.length, page).toBe(1);
      expect(pc[0].text).toContain("Htun Teza · htunteza.com");
      expect(pc[0].text).toMatch(/Printed from https:\/\/htunteza\.com\//);
      expect(pc[0].text).toMatch(/Built \d{1,2} [A-Z][a-z]+ 20\d\d/);
    }
    const css = sheets(dist, readFileSync(join(dist, "index.html"), "utf-8"));
    expect(css).toMatch(/\.pc\{display:none\}/);
    expect(css).toMatch(/@media print\{\.pc\{[^}]*display:block/);
  });
});

describe("quack (H22)", () => {
  it("the mp3 ships; quack.js is small and loads where a quackable duck is", () => {
    // the mp3 is copied in at build (ops/sync_private_assets.py; Pixabay licence): a public clone has none
    if (existsSync(join(WEB, "public", "sounds", "duck_quack.mp3"))) expect(existsSync(join(out, "sounds", "duck_quack.mp3"))).toBe(true);
    expect(readFileSync(join(WEB, "public", "js", "quack.js")).length).toBeLessThan(1200);
    const html = readFileSync(join(out, "index.html"), "utf-8");
    const doc = parse(html);
    expect(doc.querySelectorAll('script[src="/js/quack.js"]').length).toBe(1); // once per page (Quack.astro)
    // the Name duck and the filler duck are marked; the station master Duck tile (a link) is not
    expect(doc.querySelector(".t-Name .hide-duck img[data-quack]")).toBeTruthy();
    expect(doc.querySelector('[data-tile-id="hgduckfill00000"] img.duck[data-quack]')).toBeTruthy();
    for (const d of doc.querySelectorAll(".t-Duck:not(.filler) img.duck")) expect(d.hasAttribute("data-quack")).toBe(false);
  });

  it("Credits has the scroll duck and the footer duck marked", () => {
    const doc = parse(readFileSync(join(plainDist(), "general", "credits", "index.html"), "utf-8"));
    expect(doc.querySelector(".dk[data-quack]")).toBeTruthy();
    expect(doc.querySelector('script[src="/js/quack.js"]')).toBeTruthy();
  });

  it("the runtime: a click on a marked duck plays, inside a link it does not", async () => {
    const played: string[] = [];
    const listeners: ((e: any) => void)[] = [];
    (globalThis as any).document = { addEventListener: (_: string, f: any) => listeners.push(f) };
    (globalThis as any).Element = class {};
    (globalThis as any).Audio = class { currentTime = 0; constructor(public src: string) {} play() { played.push(this.src); return Promise.resolve(); } };
    // quack.js is a side-effect script (no exports); a path held in a variable is imported for its effect only
    const quackJs: string = "../public/js/quack.js";
    await import(quackJs);
    const el = (inLink: boolean) => Object.assign(new (globalThis as any).Element(), {
      closest: (sel: string) => (sel === "[data-quack]" ? el(inLink) : inLink ? {} : null),
    });
    listeners[0]({ target: el(false) });
    listeners[0]({ target: el(true) });
    listeners[0]({ target: el(false) });
    expect(played).toEqual(["/sounds/duck_quack.mp3", "/sounds/duck_quack.mp3"]);
    delete (globalThis as any).document;
  });
});

describe("/data/github-list.json (feeds collector list, 2026-12-05)", () => {
  it("holds the Settings repos, is marked noindex, and no page or sitemap names it", () => {
    const dist = plainDist();
    const S = JSON.parse(readFileSync(join(FIXTURES_DIR, "settings.json"), "utf-8"))[0].published.data;
    const list = JSON.parse(readFileSync(join(dist, "data", "github-list.json"), "utf-8"));
    expect(Object.keys(list)).toEqual(["repos"]);
    expect(list.repos).toContain("rrwabina/uncertainty-imputation");
    expect(list.repos.length).toBe(S.github_repository.groups.reduce((n: number, g: any) => n + g.repos.length, 0));
    expect(readFileSync(join(dist, "_headers"), "utf-8")).toMatch(/\/data\/\*\n  X-Robots-Tag: noindex\n/);
    const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? walk(join(d, e.name)) : /\.(html|xml|txt|js)$/.test(e.name) ? [join(d, e.name)] : []);
    for (const f of walk(dist)) expect(readFileSync(f, "utf-8").includes("github-list"), f).toBe(false);
  });
});

describe("/data/place.json (weather ducks, 2026-12-06)", () => {
  it("holds Based in with coordinates, and no page names it", () => {
    const dist = plainDist();
    const S = JSON.parse(readFileSync(join(FIXTURES_DIR, "settings.json"), "utf-8"))[0].published.data;
    const place = JSON.parse(readFileSync(join(dist, "data", "place.json"), "utf-8"));
    expect(place).toEqual(placeFile(S));
    expect(Object.keys(place)).toEqual(["zone", "city", "lat", "lon", "moves"]);
    expect(typeof place.lat).toBe("number");
    const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? walk(join(d, e.name)) : /\.(html|xml|txt|js)$/.test(e.name) ? [join(d, e.name)] : []);
    for (const f of walk(dist)) expect(readFileSync(f, "utf-8").includes("place.json"), f).toBe(false);
  });
});

