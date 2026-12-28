/**
 * Contact tile, built (docs/plans/done/2026-12-07-contact-tile.md): a fixture board with the owner's work
 * contacts (contact-fixtures.ts) and a Contact tile at each size on both grids, in navy, yellow and white.
 *
 * Build: each size draws every row; the tile CSS is inline once; /js/contact-tile.js once and only where
 * a tile shows the address; the plain fixtures home (no Contact tile) carries none of it.
 * Browser (390 and 1440 px): each tile takes the layout contactLayout gives for its content box, the
 * address form addressFormFor gives, and no value is cut (the email wraps at "@" at most). The map chooser is
 * not on the page: a focus loads it and makes the address link a button, Enter opens it under the address
 * (anchor positioning), Tab goes into it, Escape goes back; a first tap opens it at once; Apple Maps first on
 * an iPhone, Google Maps elsewhere; Copy address writes the full address. Without script the address is a
 * link to the OpenStreetMap search.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { parse } from "node-html-parser";
import { FIXTURES_DIR } from "../src/lib/pb";
import { addressFormFor, contactLayout } from "../src/lib/contact-tile";
import { plainDist, testBrowser } from "./kit";
import { addContactData } from "./contact-fixtures";

const WEB = resolve(__dirname, "..");
const req = createRequire(import.meta.url);
const SIZES = ["small", "wide", "tall", "large"] as const;
const COLOURS = ["navy", "yellow", "white"] as const;
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1";
const id = (s: string) => s.padEnd(15, "0").slice(0, 15);

let tmp = "";
let out = "";
let srv: { url: string; close: () => Promise<void> };

const rec = (rid: string, pos: number, size: string, settings: Record<string, any>) => {
  const slot = { position: pos, size };
  const fields = { type: "Contact", size, position: pos, layout: { desktop: slot, phone: { ...slot } }, settings, label_mm: "", show_from: null, show_until: null, successor: "" };
  return { id: rid, collectionId: "pbc_tiles", collectionName: "tiles", published: fields, ...fields, pending: false, unpublish: false };
};

beforeAll(async () => {
  const base = join(WEB, "node_modules", ".htb-test");
  mkdirSync(base, { recursive: true });
  tmp = mkdtempSync(join(base, "contact-"));
  const fx = join(tmp, "fixtures");
  cpSync(FIXTURES_DIR, fx, { recursive: true, filter: (src) => !src.startsWith(join(FIXTURES_DIR, "files")) });
  symlinkSync(join(FIXTURES_DIR, "files"), join(fx, "files"));
  addContactData(fx);
  const tiles: any[] = [];
  let pos = 0;
  for (const c of COLOURS) for (const s of SIZES) tiles.push(rec(id(`ct${c[0]}${s}`), ++pos, s, { colour: c }));
  tiles.push(rec(id("ctnomap"), ++pos, "small", { show: ["email", "phone"] }));
  writeFileSync(join(fx, "tiles.json"), JSON.stringify(tiles));
  out = join(tmp, "dist");
  execFileSync(join(WEB, "node_modules/.bin/astro"), ["build", "--outDir", out], {
    cwd: WEB, env: { ...process.env, HTB_SOURCE: "fixtures", HTB_FIXTURES_DIR: fx, ASTRO_TELEMETRY_DISABLED: "1" }, stdio: "pipe", timeout: 300_000,
  });
  srv = await req(join(WEB, "..", "ops", "serve_static.js")).serve(out);
}, 360_000);

afterAll(async () => {
  await srv?.close();
  if (tmp && !process.env.HTB_KEEP_STRESS) rmSync(tmp, { recursive: true, force: true });
});

const home = () => readFileSync(join(out, "index.html"), "utf-8");

describe("built", () => {
  it("each size draws the four rows, on both grids, with unique chooser ids", () => {
    const doc = parse(home());
    for (const s of SIZES) {
      for (const grid of ["tiles-d", "tiles-p"]) {
        const el = doc.querySelector(`.${grid} [data-tile-id="${id(`ctn${s}`)}"]`)!;
        expect(el.classList.contains(`t-Contact`), s).toBe(true);
        expect(el.querySelectorAll(".ct-r").map((r) => r.getAttribute("class")!.split(" ")[1]), s).toEqual(["ct-email", "ct-phone", "ct-address", "ct-link"]);
      }
    }
    // no chooser on the page: a link to the OpenStreetMap search (no script), the chooser loads on first use
    expect(doc.querySelectorAll("[popover]").length).toBe(0);
    expect(doc.querySelectorAll(".ct-address a.ct-v").every((a) => a.getAttribute("href")!.startsWith("https://www.openstreetmap.org/search?query=4th%20Floor"))).toBe(true);
  });
  it("the CSS is inline once; the script once; the plain fixtures home has neither", () => {
    const html = home();
    expect(html.split(".t-Contact .ct{").length - 1).toBe(1);
    expect(html.split('src="/js/contact-tile.js"').length - 1).toBe(1);
    expect(html).not.toMatch(/contact-map\.(js|css)/); // the lazy chooser is not on the page
    const plain = readFileSync(join(plainDist(), "index.html"), "utf-8");
    expect(plain).not.toContain("t-Contact");
    expect(plain).not.toContain("contact-tile.js");
  });
  it("small cost: the tile CSS under 1.3 KB and the page script under 400 B (gzip)", () => {
    const css = parse(home()).querySelectorAll("style").map((s) => s.text).find((t) => t.includes(".t-Contact .ct{"))!;
    expect(gzipSync(css, { level: 9 }).length).toBeLessThan(1300);
    expect(gzipSync(readFileSync(join(out, "js", "contact-tile.js")), { level: 9 }).length).toBeLessThan(400);
  });
  it("no yellow text: values in the tile's value colour, underlines in the sign colour", () => {
    const css = readFileSync(join(WEB, "src/components/tiles/inline/Contact.css"), "utf-8");
    expect(css).toMatch(/\.ct-v \{[^}]*color: var\(--t-hi\)/);
    expect(css).toMatch(/text-decoration-color: var\(--t-sign\)/);
    expect(css).not.toMatch(/(?<![-\w])color: var\(--yellow\)/);
  });
});

/** What a tile shows in the browser: its content box, the layout the CSS gave, the address form, cut values. */
async function measure(page: any, grid: string) {
  return page.$$eval(`.${grid} .t-Contact`, (els: HTMLElement[]) => els.map((el) => {
    const cs = getComputedStyle(el);
    const w = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const h = el.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    const ul = el.querySelector(".ct") as HTMLElement;
    const ucs = getComputedStyle(ul);
    const n = el.querySelectorAll(".ct-r").length;
    const li = getComputedStyle(el.querySelector(".ct-r")!).display;
    const layout = n === 1 ? "one" : ucs.display === "flex" ? (ucs.flexDirection === "column" ? "tall" : "icons") : li === "flex" ? "two" : h > 260 ? "tall" : "rows";
    const form = ["s", "l", "m", "f"].find((f) => { const a = el.querySelector(`.ct-a-${f}`); return a && getComputedStyle(a).display !== "none"; });
    const box = el.getBoundingClientRect();
    const cut = [...el.querySelectorAll<HTMLElement>(".ct-t")].filter((t) => {
      if (layout === "icons") return false;
      const r = t.getBoundingClientRect();
      return t.scrollWidth > t.clientWidth + 1 || r.right > box.right - parseFloat(cs.paddingRight) + 2;
    }).map((t) => t.textContent);
    const email = el.querySelector<HTMLElement>(".ct-email .ct-t");
    const lines = email ? Math.round(email.getBoundingClientRect().height / parseFloat(getComputedStyle(email).lineHeight)) : 0;
    return { id: el.dataset.tileId, w, h, n, layout, form, cut, lines };
  }));
}

describe("in the browser", () => {
  for (const [width, grid] of [[390, "tiles-p"], [1440, "tiles-d"]] as const) {
    it(`${width} px: the layout and the address form of each tile follow its box; nothing is cut`, async () => {
      const b = await testBrowser(srv.url);
      try {
        const page = await b.newPage();
        await page.setViewport({ width, height: 900 });
        await page.goto(`${srv.url}/`, { waitUntil: "load" });
        const tiles = await measure(page, grid);
        expect(tiles.length).toBe(13);
        const seen = new Set<string>();
        for (const t of tiles) {
          const want = contactLayout(t.n, t.w, t.h);
          seen.add(want);
          expect(t.layout, `${t.id} ${t.w}x${t.h}`).toBe(want);
          if (t.form && want !== "icons") expect({ id: t.id, form: t.form }).toEqual({ id: t.id, form: addressFormFor(want, t.w)[0] });
          expect(t.cut, t.id).toEqual([]);
          expect(t.lines, t.id).toBeLessThanOrEqual(2);
        }
        expect([...seen].sort()).toEqual(width === 390 ? ["icons", "tall", "two"] : ["rows", "tall", "two"]);
      } finally {
        await b.close();
      }
    }, 120_000);
  }

  it("keyboard: a focus loads the chooser and makes the address a button; Enter opens it under the address, Google first; Copy; Escape", async () => {
    const b = await testBrowser(srv.url);
    try {
      const page = await b.newPage();
      await page.evaluateOnNewDocument(() => {
        (window as any).__copied = "";
        Object.defineProperty(navigator, "clipboard", { value: { writeText: async (t: string) => { (window as any).__copied = t; } } });
      });
      await page.setViewport({ width: 1440, height: 900 });
      await page.goto(`${srv.url}/`, { waitUntil: "load" });
      const sel = `.tiles-d [data-tile-id="${id("ctywide")}"]`;
      expect(await page.$$eval("link[href='/css/contact-map.css']", (l: Element[]) => l.length)).toBe(0);
      await page.$eval(`${sel} .ct-address a`, (e: HTMLElement) => { e.scrollIntoView({ block: "center" }); e.focus(); });
      const btn = `${sel} .ct-address button.ct-v`;
      await page.waitForSelector(btn);
      expect(await page.evaluate(() => document.activeElement?.localName)).toBe("button");
      expect(await page.$$eval("link[href='/css/contact-map.css']", (l: Element[]) => l.length)).toBe(1);
      await page.keyboard.press("Enter");
      await page.waitForFunction((s: string) => (document.querySelector(s)?.nextElementSibling as HTMLElement | null)?.matches(":popover-open"), {}, btn);
      await new Promise((r) => setTimeout(r, 200)); // the chooser CSS
      const pos = await page.$eval(btn, (bt: HTMLElement) => {
        const p = bt.nextElementSibling as HTMLElement;
        const a = bt.getBoundingClientRect(), r = p.getBoundingClientRect();
        return { dy: r.top - a.bottom, dx: r.left - a.left, order: [...p.querySelectorAll("a")].map((x) => x.dataset.map), dev: p.querySelector(".ct-dev")?.textContent };
      });
      expect(pos.dy).toBeGreaterThanOrEqual(0);
      expect(pos.dy).toBeLessThan(12);
      expect(Math.abs(pos.dx)).toBeLessThan(2);
      expect(pos.order).toEqual(["google", "apple", "osm"]);
      expect(pos.dev).toMatch(/^Google Maps\s*this device/);
      await page.keyboard.press("Tab");
      expect(await page.evaluate(() => (document.activeElement as HTMLElement).dataset.map)).toBe("google");
      await page.keyboard.press("Tab");
      await page.keyboard.press("Tab");
      await page.keyboard.press("Tab");
      expect(await page.evaluate(() => document.activeElement?.className)).toBe("ct-copy");
      await page.keyboard.press("Enter");
      await page.waitForFunction(() => (window as any).__copied);
      expect(await page.evaluate(() => (window as any).__copied)).toBe("4th Floor, Sukho Place Building, Sukhothai Road, Dusit, Bangkok 10300, Thailand");
      expect(await page.$eval(`${sel} .ct-done`, (e: Element) => e.textContent)).toBe("Copied.");
      await page.keyboard.press("Escape");
      expect(await page.$eval(btn, (bt: HTMLElement) => (bt.nextElementSibling as HTMLElement).matches(":popover-open"))).toBe(false);
      expect(await page.evaluate(() => document.activeElement?.closest(".ct-address") !== null)).toBe(true);
      // the next press toggles the chooser natively
      await page.focus(btn);
      await page.keyboard.press(" ");
      expect(await page.$eval(btn, (bt: HTMLElement) => (bt.nextElementSibling as HTMLElement).matches(":popover-open"))).toBe(true);
    } finally {
      await b.close();
    }
  }, 120_000);

  it("a first tap (no hover or focus before) opens the chooser at once; without script the address is the OpenStreetMap link", async () => {
    const b = await testBrowser(srv.url);
    try {
      const page = await b.newPage();
      await page.setViewport({ width: 390, height: 844 });
      await page.goto(`${srv.url}/`, { waitUntil: "load" });
      const sel = `.tiles-p [data-tile-id="${id("ctnwide")}"] .ct-address`;
      await page.$eval(`${sel} a`, (a: HTMLElement) => { a.scrollIntoView({ block: "center" }); a.click(); });
      await page.waitForFunction((s: string) => document.querySelector(`${s} [popover]`)?.matches(":popover-open"), {}, sel);
      expect(page.url()).toBe(`${srv.url}/`);
      const off = await b.newPage();
      await off.setJavaScriptEnabled(false);
      await off.goto(`${srv.url}/`, { waitUntil: "load" });
      expect(await off.$eval(`${sel} a`, (a: HTMLAnchorElement) => [a.href.startsWith("https://www.openstreetmap.org/search?query="), a.target])).toEqual([true, "_blank"]);
    } finally {
      await b.close();
    }
  }, 120_000);

  it("on an iPhone, Apple Maps comes first", async () => {
    const b = await testBrowser(srv.url);
    try {
      const page = await b.newPage();
      await page.setUserAgent(IPHONE);
      await page.setViewport({ width: 390, height: 844 });
      await page.goto(`${srv.url}/`, { waitUntil: "load" });
      await page.$eval(`.tiles-p [data-tile-id="${id("ctnwide")}"] .ct-address a`, (a: HTMLElement) => { a.scrollIntoView({ block: "center" }); a.click(); });
      await page.waitForSelector(`.tiles-p [data-tile-id="${id("ctnwide")}"] .ct-pop`);
      const order = await page.$eval(`.tiles-p [data-tile-id="${id("ctnwide")}"] .ct-pop`, (p: HTMLElement) => [...p.querySelectorAll("a")].map((x) => x.dataset.map));
      expect(order).toEqual(["apple", "google", "osm"]);
    } finally {
      await b.close();
    }
  }, 120_000);
});
