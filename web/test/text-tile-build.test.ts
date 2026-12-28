/**
 * Text tile rendering in the browser (plan 2026-12-06-text-tile.md, Part 1): the clamp follows
 * the real box, a cut line always ends in "…" and is never cut in half, title and text stay one
 * centred group, long words never run out sideways, paragraphs, Burmese line height, link
 * colours, and the whole-tile and live-line links still cover what they cover.
 * One fixture build with stress tiles; measured at 390 and 1440 px in the run's Chromium.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve as resolvePath } from "node:path";
import { parse } from "node-html-parser";
import { FIXTURES_DIR } from "../src/lib/pb";
import { testBrowser } from "./kit";

const WEB = resolvePath(__dirname, "..");
const require = createRequire(import.meta.url);
const { findOverflows } = require(join(WEB, "..", "ops", "check_layout.js"));

const LONG = "Hospital records are messy, and that is the point. I study what routine data from Thai hospitals can and cannot tell us about dementia, stroke and the people who care for them, and how to read them honestly. More words follow here so that even a tall tile has to cut this text somewhere near its end, and then some more.";
const MID = "Hospital records are messy, and that is the point. I study what routine data can and cannot tell us, and how to read them honestly, one cohort at a time.";

type Slot = { position: number; size: string; span?: { cols: number; rows: number } };
function rec(id: string, desktop: Slot, phone: Slot, settings: Record<string, any>, i18n: Record<string, any> = {}) {
  const fields = { type: "Text", size: desktop.size, position: desktop.position, layout: { desktop, phone }, settings, i18n, label_mm: "", show_from: null, show_until: null, successor: "" };
  return { id, collectionId: "pbc_tiles", collectionName: "tiles", published: fields, ...fields, pending: false, unpublish: false };
}

const TILES = [
  // the audit's large 6 x 1 span: line 5 was cut in half
  rec("txlong000000001", { position: 1, size: "large", span: { cols: 6, rows: 1 } }, { position: 1, size: "large", span: { cols: 2, rows: 1.5 } },
    { title: "About my work", text: LONG, colour: "white" }),
  // a text-only small tile: it stopped at 3 lines and left half the tile empty
  rec("txonly000000001", { position: 2, size: "small", span: { cols: 3, rows: 2 } }, { position: 2, size: "small", span: { cols: 1, rows: 2 } },
    { text: MID, colour: "light" }),
  rec("txword000000001", { position: 3, size: "small", span: { cols: 3, rows: 2 } }, { position: 3, size: "small", span: { cols: 1, rows: 2 } },
    { title: "Pharmacoepidemiologically", text: "Read it at https://doi.org/10.1016/j.jclinepi.2024.111234567/supplementary-materials today.", colour: "yellow" }),
  rec("txshort00000001", { position: 4, size: "tall", span: { cols: 3, rows: 2 } }, { position: 4, size: "tall", span: { cols: 1, rows: 2 } },
    { title: "Now", text: "One short line.", colour: "navy" }),
  rec("txparas00000001", { position: 5, size: "wide", span: { cols: 6, rows: 1 } }, { position: 5, size: "wide", span: { cols: 2, rows: 1.5 } },
    { title: "Paragraphs", text: "First paragraph, short.\n\nSecond one with [a link](/about/) in it.", colour: "white" }, { mm: { title: "စာပိုဒ်", text: "ဆေးရုံမှတ်တမ်းများက ဘာကိုပြောနိုင်ပြီး ဘာကိုမပြောနိုင်သလဲ။\n\nဒီမှာ ပိုဖတ်ပါ။" } }),
  rec("txstretch000001", { position: 6, size: "small", span: { cols: 6, rows: 1 } }, { position: 6, size: "small", span: { cols: 2, rows: 1 } },
    { text: "The whole tile is one link, with no title.", href: "/about/", colour: "navy" }),
  rec("txfeed000000001", { position: 7, size: "small", span: { cols: 6, rows: 1 } }, { position: 7, size: "small", span: { cols: 2, rows: 1 } },
    { title: "Posts", href: "/posts/", feed: "posts", colour: "light" }),
  rec("txlinks00000001", { position: 8, size: "small", span: { cols: 12, rows: 1 } }, { position: 8, size: "wide", span: { cols: 2, rows: 1 } },
    { title: "Links", text: "See [my CV](/cv/).", colour: "navy" }),
  // Part 2: vertical position, lists, the big number
  rec("txtop0000000001", { position: 9, size: "tall", span: { cols: 3, rows: 2 } }, { position: 9, size: "tall", span: { cols: 1, rows: 2 } },
    { title: "Top", text: "Short.", valign: "top", colour: "white" }),
  rec("txbottom0000001", { position: 10, size: "tall", span: { cols: 3, rows: 2 } }, { position: 10, size: "tall", span: { cols: 1, rows: 2 } },
    { title: "Bottom", text: "Short.", valign: "bottom", colour: "yellow" }),
  rec("txlist000000001", { position: 11, size: "small", span: { cols: 6, rows: 1 } }, { position: 11, size: "wide", span: { cols: 2, rows: 1 } },
    { title: "Now", text: "- **Dementia** cohort, three hospitals and many years of records\n- *Stroke* care\n- Caregivers\n- Burden\n- More\n- Even more", colour: "light" }),
  // a title-only tile keeps the markup it had before 2026-12-06, byte for byte
  rec("txduck000000001", { position: 13, size: "small", span: { cols: 3, rows: 1 } }, { position: 13, size: "small", span: { cols: 1, rows: 1 } },
    { title: "Everyone needs a duck", href: "https://duck.htunteza.com", heading: "small", align: "centre", colour: "yellow" }),
  rec("txnum0000000001", { position: 12, size: "small", span: { cols: 3, rows: 1 } }, { position: 12, size: "small", span: { cols: 1, rows: 1 } },
    { title: "16", text: "papers since 2019", style: "number", href: "/works/", colour: "navy" }),
];

let tmp = "";
let out = "";
const html = (p = "/") => parse(readFileSync(join(out, p, "index.html"), "utf-8"));

beforeAll(() => {
  const base = join(WEB, "node_modules", ".htb-test");
  mkdirSync(base, { recursive: true });
  tmp = mkdtempSync(join(base, "text-tile-"));
  const fx = join(tmp, "fixtures");
  cpSync(FIXTURES_DIR, fx, { recursive: true, filter: (src) => !src.startsWith(join(FIXTURES_DIR, "files")) });
  symlinkSync(join(FIXTURES_DIR, "files"), join(fx, "files"));
  writeFileSync(join(fx, "tiles.json"), JSON.stringify(TILES));
  out = join(tmp, "dist");
  const env: Record<string, string | undefined> = { ...process.env, HTB_SOURCE: "fixtures", HTB_FIXTURES_DIR: fx, ASTRO_TELEMETRY_DISABLED: "1" };
  execFileSync(join(WEB, "node_modules/.bin/astro"), ["build", "--outDir", out], { cwd: WEB, env, stdio: "pipe", timeout: 240_000 });
}, 300_000);

afterAll(() => {
  if (tmp) rmSync(tmp, { recursive: true, force: true });
});

describe("built Text tile body", () => {
  it("paragraphs: one <p> per block, the gap count, and an aria-hidden ghost without links", () => {
    const t = html().querySelector('.tiles-d [data-tile-id="txparas00000001"]')!;
    const body = t.querySelector(".tx-b")!;
    expect(body.getAttribute("style")).toBe("--g:1");
    expect(t.querySelectorAll(".tx-f .tx-text > p")).toHaveLength(2);
    const ghost = t.querySelector(".tx-g")!;
    expect(ghost.getAttribute("aria-hidden")).toBe("true");
    expect(ghost.querySelectorAll("a")).toHaveLength(0);
    expect(t.querySelectorAll("a")).toHaveLength(1);
  });

  it("lists are lists; the big number is a figure, its tile link named with the label", () => {
    const l = html().querySelector('.tiles-d [data-tile-id="txlist000000001"]')!;
    expect(l.querySelectorAll(".tx-f ul > li")).toHaveLength(6);
    const n = html().querySelector('.tiles-d [data-tile-id="txnum0000000001"]')!;
    expect(n.querySelector("h2")).toBeNull();
    const a = n.querySelector("p.tx-fig > a.stretch")!;
    expect(a.text).toBe("16 papers since 2019");
    expect(n.querySelector(".tx-b")!.getAttribute("aria-hidden")).toBe("true");
  });

  it("a title-only tile keeps its markup byte for byte", () => {
    const t = html().querySelector('.tiles-d [data-tile-id="txduck000000001"] .tx')!;
    expect(t.outerHTML).toBe('<div class="tx tx-h-small tx-centre"> <h2 class="tx-title"> <a class="stretch" href="https://duck.htunteza.com" rel="noopener" target="_blank"><span class="sign">Everyone needs a duck</span><span class="sr-only"> (opens in a new tab)</span></a> </h2>   </div>');
  });

  it("a whole-tile link on the text is the body itself", () => {
    const t = html().querySelector('.tiles-d [data-tile-id="txstretch000001"]')!;
    expect(t.querySelector("a.stretch.tx-b")!.getAttribute("href")).toBe("/about/");
    expect(t.querySelector(".tx-f a")).toBeNull();
  });
});

type Fit = {
  id: string; n: number; lines: number; clamped: boolean; inside: boolean; whole: boolean; sideways: boolean;
  topGap: number; bottomGap: number; lineH: number; fontPx: number; linkColour: string;
};

async function measure(pg: any, id: string, grid: "d" | "p"): Promise<Fit> {
  return pg.evaluate((id: string, grid: string) => {
    const tile = document.querySelector(`.tiles-${grid} [data-tile-id="${id}"]`) as HTMLElement;
    const x = tile.querySelector(".tx-f .tx-text") as HTMLElement | null;
    const ghost = tile.querySelector(".tx-g") as HTMLElement | null;
    const cs = getComputedStyle(tile);
    const r = tile.getBoundingClientRect();
    const top = r.top + parseFloat(cs.paddingTop);
    const bottom = r.bottom - parseFloat(cs.paddingBottom);
    const tx = tile.querySelector(".tx") as HTMLElement;
    const kids = [...tx.children].map((c) => c.getBoundingClientRect()).filter((b) => b.height > 0);
    const xs = x ? getComputedStyle(x) : null;
    const lineH = xs ? parseFloat(xs.lineHeight) : 0;
    const xr = x?.getBoundingClientRect();
    const sideways = [...tile.querySelectorAll(".tx-title, .tx-text")].some((e) => (e as HTMLElement).scrollWidth > (e as HTMLElement).clientWidth + 1);
    const a = tile.querySelector(".tx-f .tx-text a:not(.above):not(.tx-link)") as HTMLElement | null;
    return {
      id,
      n: xs ? Number(xs.webkitLineClamp) : 0,
      lines: xr && lineH ? xr.height / lineH : 0,
      clamped: !!(x && ghost && ghost.offsetHeight > x.offsetHeight + 1),
      inside: !!xr && xr.bottom <= bottom + 1 && xr.top >= top - 1,
      whole: !!xr && Math.abs(xr.height / lineH - Math.round(xr.height / lineH)) < 0.02,
      sideways,
      topGap: Math.min(...kids.map((b) => b.top)) - top,
      bottomGap: bottom - Math.max(...kids.map((b) => b.bottom)),
      lineH, fontPx: xs ? parseFloat(xs.fontSize) : 0,
      linkColour: a ? getComputedStyle(a).textDecorationColor : "",
    };
  }, id, grid);
}

describe("Text tile in the browser", () => {
  it("clamps by the box, ends a cut in '…' on whole lines, keeps the group centred, never runs out sideways", async () => {
    const { serve } = require(join(WEB, "..", "ops", "serve_static.js"));
    const srv = await serve(out);
    const browser = await testBrowser(srv.url);
    try {
      for (const [w, h, grid] of [[1440, 900, "d"], [390, 844, "p"]] as const) {
        const pg = await browser.newPage();
        await pg.setViewport({ width: w, height: h });
        await pg.goto(`${srv.url}/`, { waitUntil: "load" });
        await pg.evaluate(() => document.fonts.ready.then(() => true));
        const long = await measure(pg, "txlong000000001", grid);
        expect(long.clamped, `${w}: long text is cut`).toBe(true);
        expect(long.inside, `${w}: long text inside the tile`).toBe(true);
        expect(long.whole, `${w}: whole lines only (${long.lines})`).toBe(true);
        expect(long.n, `${w}: the clamp is the lines shown`).toBe(Math.round(long.lines));
        const only = await measure(pg, "txonly000000001", grid);
        expect(only.inside, `${w}: text-only inside`).toBe(true);
        expect(only.lines, `${w}: text-only uses the tall box`).toBeGreaterThan(3);
        const word = await measure(pg, "txword000000001", grid);
        expect(word.sideways, `${w}: long words break`).toBe(false);
        const short = await measure(pg, "txshort00000001", grid);
        expect(short.clamped).toBe(false);
        expect(Math.abs(short.topGap - short.bottomGap), `${w}: the group is centred (${short.topGap} / ${short.bottomGap})`).toBeLessThan(3);
        const links = await measure(pg, "txlinks00000001", grid);
        expect(links.linkColour, `${w}: a link on navy has a yellow underline`).toBe("rgb(255, 220, 0)");
        const paras = await measure(pg, "txparas00000001", grid);
        expect(paras.linkColour, `${w}: a link on white has an underline in the text colour`).toBe("rgb(0, 32, 91)");
        // the whole-tile link on the text covers the tile; the live line link stays clickable
        const hits = await pg.evaluate((grid: string) => {
          const at = (id: string) => document.querySelector(`.tiles-${grid} [data-tile-id="${id}"]`) as HTMLElement;
          const s = at("txstretch000001");
          s.scrollIntoView({ block: "center" });
          const r = s.getBoundingClientRect();
          const corner = document.elementFromPoint(r.left + 4, r.top + 4);
          const f = at("txfeed000000001");
          f.scrollIntoView({ block: "center" });
          const fa = f.querySelector(".tx-f a.above") as HTMLElement;
          const fr = fa.getClientRects()[0];
          return {
            corner: !!corner?.closest("a.stretch.tx-b"),
            feed: document.elementFromPoint(fr.left + 3, fr.top + fr.height / 2) === fa,
          };
        }, grid);
        expect(hits.corner, `${w}: whole-tile link covers the corner`).toBe(true);
        expect(hits.feed, `${w}: the live line link is on top`).toBe(true);
        // vertical position: top and bottom put the group at that edge
        const top = await measure(pg, "txtop0000000001", grid);
        const bot = await measure(pg, "txbottom0000001", grid);
        expect(top.topGap, `${w}: top`).toBeLessThan(3);
        expect(bot.bottomGap, `${w}: bottom`).toBeLessThan(3);
        // a list is clamped like text: whole lines, inside the tile
        const list = await measure(pg, "txlist000000001", grid);
        expect(list.clamped && list.inside && list.whole, `${w}: list clamp ${JSON.stringify(list)}`).toBe(true);
        // the big number: a large figure with even-width numerals
        const fig = await pg.evaluate((grid: string) => {
          const f = document.querySelector(`.tiles-${grid} [data-tile-id="txnum0000000001"] .tx-fig`) as HTMLElement;
          const cs = getComputedStyle(f);
          return { size: parseFloat(cs.fontSize), num: cs.fontVariantNumeric };
        }, grid);
        expect(fig.size, `${w}: figure size`).toBeGreaterThanOrEqual(44);
        expect(fig.num).toContain("tabular-nums");
        const over = (await pg.evaluate(findOverflows)) as string[];
        expect(over.filter((o) => o.startsWith("Text")), `${w}: no Text tile overflows`).toEqual([]);
        await pg.close();
      }
      // Burmese: the text line height is 1.8
      const pg = await browser.newPage();
      await pg.setViewport({ width: 1440, height: 900 });
      await pg.goto(`${srv.url}/mm/`, { waitUntil: "load" });
      const mm = await measure(pg, "txparas00000001", "d");
      expect(mm.lineH / mm.fontPx).toBeCloseTo(1.8, 2);
      await pg.close();
    } finally {
      await browser.close();
      await srv.close?.();
    }
  }, 180_000);
});
