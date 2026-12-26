/**
 * Scroll duck Safari fix (2026-12-05, decisions.md; ScrollDuck.astro, public/js/scroll-duck.js).
 * Chromium runs the CSS scroll-driven animation. The script path runs where GestureEvent exists
 * (WebKit): here a stub GestureEvent forces it in Chromium, and the duck must show the same state
 * as the CSS path at each scroll position (desktop scroll(root), phone view() ranges).
 * Reads the shared plain fixtures build (test/kit.ts plainDist).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { plainDist, testBrowser } from "./kit";

const WEB = resolve(__dirname, "..");
const req = createRequire(import.meta.url);
const POST = "/posts/261029-uncertainty-imputation-package/";
const FRACTIONS = [0, 0.25, 0.5, 0.75, 0.9, 0.95, 1];

// the duck's state: [shadow part moved (0..1), line opacity, 1 - face opacity, script on]
const STATE = `(() => {
  const dk = [...document.querySelectorAll(".dk")].find((e) => e.getClientRects().length);
  const m = new DOMMatrix(getComputedStyle(dk.querySelector("#dk-shadow")).transform);
  return [m.f / 210, +getComputedStyle(dk.querySelector(".dk-line")).opacity,
    1 - getComputedStyle(dk.querySelector(".dk-face")).opacity, dk.style.animationName === "none"];
})()`;

let srv: { url: string; close: () => Promise<void> };
let browser: Awaited<ReturnType<typeof testBrowser>>;

beforeAll(async () => {
  const { serve } = req(join(WEB, "..", "ops", "serve_static.js"));
  srv = await serve(plainDist());
  browser = await testBrowser(srv.url);
}, 300_000);
afterAll(async () => { await browser?.close(); await srv?.close(); });

async function states(path: string, w: number, h: number, opts: { webkit?: boolean; reduced?: boolean } = {}) {
  const page = await browser.newPage();
  try {
    await page.setViewport({ width: w, height: h });
    if (opts.webkit) await page.evaluateOnNewDocument(() => { (window as any).GestureEvent = function () {}; });
    if (opts.reduced) await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
    await page.goto(srv.url + path, { waitUntil: "load" });
    const out: [number, number, number, boolean][] = [];
    for (const f of FRACTIONS) {
      await page.evaluate((f: number) => scrollTo(0, Math.round(f * (document.documentElement.scrollHeight - innerHeight))), f);
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      out.push(await page.evaluate(STATE));
    }
    return out;
  } finally {
    await page.close();
  }
}

describe("scroll duck (built, in a browser)", () => {
  for (const [path, w, h] of [["/general/credits/", 1440, 900], ["/general/credits/", 390, 844], [POST, 1440, 900], [POST, 390, 844]] as const) {
    it(`${path} at ${w} px: the script path shows what the CSS path shows`, async () => {
      const css = await states(path, w, h);
      const js = await states(path, w, h, { webkit: true });
      expect(css.every((s) => !s[3]), "Chromium: CSS only").toBe(true);
      expect(js.every((s) => s[3]), "WebKit stub: the script drives the duck").toBe(true);
      // the CSS path moves: the blueprint at the top, the whole duck at the end
      expect(css[0][0]).toBeCloseTo(1, 2);
      expect(css.at(-1)![0]).toBeCloseTo(0, 2);
      for (let i = 0; i < FRACTIONS.length; i++) {
        for (const k of [0, 1, 2] as const) expect(Math.abs(js[i][k] - css[i][k]), `${FRACTIONS[i]} [${k}]`).toBeLessThan(0.02);
      }
    }, 120_000);
  }

  it("reduced motion: the whole duck, still, also on the script path", async () => {
    for (const s of await states("/general/credits/", 1440, 900, { webkit: true, reduced: true })) {
      expect(s.slice(0, 3)).toEqual([0, 0, 0]);
    }
  }, 120_000);

  it("scroll-duck.js stays small (gzip)", () => {
    expect(gzipSync(readFileSync(join(WEB, "public", "js", "scroll-duck.js")), { level: 9 }).length).toBeLessThanOrEqual(760); // +Safari 17-18 path (no scroll timelines), 2026-12-05
  });
});
