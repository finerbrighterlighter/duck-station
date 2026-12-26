/**
 * Print theme (owner, 2026-12-07; styles/base.css "Print theme"): on paper every head block and the
 * top bar lose their coloured ground and use the navy ink, so each house style mark (bar lockup,
 * colophon) sits on white and head text never prints pale. Coloured tiles and blocks (home board,
 * /posts/ wall, work boards and facts, About timeline, pull quotes, end card) do the same and keep a
 * 1 px navy border. The /house-style/ mark cards show their navy files on paper. Checked in Chromium with print media,
 * in light and dark colour schemes (the computed styles are the same with or without printed
 * backgrounds). Reads the shared plain fixtures build (test/kit.ts plainDist).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { plainDist, testBrowser } from "./kit";

const WEB = resolve(__dirname, "..");
const req = createRequire(import.meta.url);
const PAGES = ["/works/", "/works/journal/2023_development_of_risk_prediction_models_for_severe_periodontitis/",
  "/works/conference/2022_big_cohort_data_for_ncds/", "/posts/", "/posts/blood_2022/", "/cv/", "/about/", "/house-style/", "/"];
const NAVY = "rgb(0, 32, 91)";

let srv: { url: string; close: () => Promise<void> };
let browser: Awaited<ReturnType<typeof testBrowser>>;
beforeAll(async () => {
  const { serve } = req(join(WEB, "..", "ops", "serve_static.js"));
  srv = await serve(plainDist());
  browser = await testBrowser(srv.url);
}, 300_000);
afterAll(async () => { await browser?.close(); await srv?.close(); });

const PROBE = `(() => {
  const clear = (s) => (s.backgroundColor === "rgba(0, 0, 0, 0)" || s.backgroundColor === "rgb(255, 255, 255)") && s.backgroundImage === "none";
  const marks = [...document.querySelectorAll('img[src*="/house-style/"], source[srcset*="/house-style/"]')]
    .map((e) => e.closest("picture")?.querySelector("img") ?? e)
    .filter((i) => i.closest("header.bar, .pc"));
  const grounds = [];
  for (const img of new Set(marks)) for (let n = img.parentElement; n; n = n.parentElement) {
    const s = getComputedStyle(n);
    if (!clear(s)) grounds.push((img.currentSrc || img.src).split("/").pop() + " on " + n.tagName + "." + n.className + " " + s.backgroundColor);
  }
  const heads = [...document.querySelectorAll("header.bar, [data-head], [data-head-d], [data-head-p]")];
  const ink = [];
  for (const h of heads) for (const e of [h, ...h.querySelectorAll("h1, h2, h3, p, label, span, a, dt, dd, li")]) {
    if (e.closest(".btn") || !e.getClientRects().length || !e.textContent.trim()) continue;
    const s = getComputedStyle(e);
    if (s.color !== "${NAVY}") ink.push(e.tagName + "." + e.className + " " + s.color);
  }
  const tiles = [];
  for (const t of document.querySelectorAll(".tiles .tile, .wall .t, .board, .facts > div, .timeline, .prose .pull, .done")) {
    if (!t.getClientRects().length) continue;
    const s = getComputedStyle(t);
    if (!clear(s) || s.color !== "${NAVY}" || s.borderTopColor !== "${NAVY}" || s.borderTopWidth !== "1px" || s.borderTopStyle !== "solid") {
      tiles.push(t.className + " " + s.backgroundColor + " " + s.color + " " + s.borderTop);
    }
    for (const e of t.querySelectorAll("h2, h3, p, span, b, a, li, dt, dd")) {
      if (e.closest(".btn") || !e.getClientRects().length || !e.textContent.trim()) continue;
      if (getComputedStyle(e).color !== "${NAVY}") tiles.push("text in " + t.className + ": " + e.tagName + " " + getComputedStyle(e).color);
    }
  }
  // the /house-style/ mark cards: the navy files on paper
  const cards = [...document.querySelectorAll(".marks img")].filter((i) => i.getClientRects().length).map((i) => i.currentSrc || i.src).filter((u) => /-white\.svg$/.test(u));
  return { marks: marks.length, grounds, ink: ink.slice(0, 5), heads: heads.length, tiles: tiles.slice(0, 5),
    ntiles: document.querySelectorAll(".tiles .tile, .wall .t").length, cards };
})()`;

describe("print theme (built, in a browser)", () => {
  for (const scheme of ["light", "dark"]) {
    it(`${scheme} scheme: marks sit on white, head text is navy`, async () => {
      const page = await browser.newPage();
      try {
        for (const path of PAGES) {
          await page.goto(srv.url + path, { waitUntil: "load" });
          // emulate after each load: set before goto, the print media did not apply in this context
          await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: scheme }]);
          await page.emulateMediaType("print");
          const r = await page.evaluate(PROBE);
          expect(r.marks, path).toBeGreaterThan(0); // the colophon at least
          expect(r.grounds, path).toEqual([]);
          expect(r.ink, path).toEqual([]);
          expect(r.tiles, path).toEqual([]);
          expect(r.cards, path).toEqual([]);
          if (path === "/" || path === "/posts/") expect(r.ntiles, path).toBeGreaterThan(5);
        }
      } finally {
        await page.close();
      }
    }, 120_000);
  }
});
