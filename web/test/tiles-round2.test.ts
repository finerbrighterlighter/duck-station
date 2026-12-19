/**
 * Tile round 2 (2026-12-03): no gaps, list tiles where the size sets the most
 * entries, the FeaturedPaper tile, and safe-area edge classes.
 *
 * Unit tests for the pure helpers in src/lib/tiles.ts, then one fixture build
 * with a board of Works, Posts and FeaturedPaper tiles at every size.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parse, type HTMLElement } from "node-html-parser";
import { FIXTURES_DIR, type Tile, type TileSize } from "../src/lib/pb";
import { asTile } from "../src/lib/tile-types";

import {
  REGISTRY, TITLE_BUDGET, countErrors, cutWords, dropMissingPapers, edgeClasses, featuredWork,
  maxCount, paperHeadline, showCount,
} from "../src/lib/tiles";
import { testBrowser } from "./kit";

const WEB = resolve(__dirname, "..");
const SIZES: TileSize[] = ["small", "wide", "tall", "large"];

let n = 0;
function tile(type: string, size: TileSize, settings: Record<string, unknown> = {}, id?: string): Tile {
  n += 1;
  return asTile({
    id: id ?? `r2t${n}`, collectionId: "pbc_tiles", collectionName: "tiles", published_at: null,
    type, size, position: n * 10, settings, label_mm: "", show_from: null, show_until: null, successor: "",
  });
}

describe("list tile counts", () => {
  // phone: measured at 390 px (round 2); desktop: measured at 1440 px (round 3)
  const PHONE: Record<string, number[]> = {
    Works: [1, 1, 2, 4],
    Posts: [1, 2, 3, 6],
    Watching: [1, 2, 3, 6],
    Reading: [1, 2, 3, 6],
    Photos: [1, 2, 2, 4],
  };
  const DESKTOP: Record<string, number[]> = {
    Works: [1, 1, 3, 6],
    Posts: [2, 4, 5, 10],
    Watching: [2, 4, 5, 10],
    Reading: [2, 4, 5, 10],
    Photos: [1, 3, 3, 6],
  };

  it("the registry holds the measured maximum per size and layout", () => {
    for (const [type, counts] of Object.entries(PHONE)) {
      expect(SIZES.map((s) => maxCount(type, s, "phone")), type).toEqual(counts);
      expect(SIZES.map((s) => maxCount(type, s, "desktop")), type).toEqual(DESKTOP[type]);
      expect(SIZES.map((s) => maxCount(type, s)), `${type} default desktop`).toEqual(DESKTOP[type]);
      SIZES.forEach((s, i) => expect(DESKTOP[type][i], `${type} ${s}`).toBeGreaterThanOrEqual(counts[i]));
    }
    expect(maxCount("Clock", "small")).toBeUndefined();
  });

  it("showCount: empty shows the layout's maximum, Show means up to N", () => {
    for (const [type, phone] of Object.entries(PHONE)) {
      SIZES.forEach((size, i) => {
        for (const [which, max] of [["phone", phone[i]], ["desktop", DESKTOP[type][i]]] as const) {
          expect(showCount(tile(type, size), which), `${type} ${size} ${which}`).toBe(max);
          expect(showCount(tile(type, size, { count: 1 }), which)).toBe(1);
          expect(showCount(tile(type, size, { count: max + 3 }), which)).toBe(max);
          expect(showCount(tile(type, size, { count: 0 }), which)).toBe(max);
          expect(showCount(tile(type, size, { count: "x" }), which)).toBe(max);
        }
      });
    }
    // Show 4 on a Posts tall: 3 on phone, 4 on desktop
    expect(showCount(tile("Posts", "tall", { count: 4 }), "phone")).toBe(3);
    expect(showCount(tile("Posts", "tall", { count: 4 }), "desktop")).toBe(4);
  });

  it("countErrors: Show goes up to the larger of the two maxima", () => {
    expect(countErrors("Works", "large", { count: 6 })).toEqual([]);
    expect(countErrors("Works", "large", {})).toEqual([]);
    expect(countErrors("Works", "large", { count: 7 })[0]).toMatch(/1 to 6/);
    expect(countErrors("Posts", "tall", { count: 1.5 })[0]).toMatch(/1 to 5/);
    // per layout sizes: the larger maximum of both
    expect(countErrors("Posts", { desktop: "small", phone: "large" }, { count: 6 })).toEqual([]);
    expect(countErrors("Posts", { desktop: "small", phone: "large" }, { count: 7 })[0]).toMatch(/1 to 6/);
  });
});

describe("cutWords", () => {
  const title = "Incidence and Prognosis of Apparent Treatment-Resistant Hypertension: A Multi-State Analysis";

  it("leaves text that fits unchanged", () => {
    expect(cutWords("Short title", 40)).toBe("Short title");
    expect(cutWords(title, title.length)).toBe(title);
  });

  it("cuts at a word boundary and adds one ellipsis", () => {
    for (const max of [20, 33, 48, 64, 80]) {
      const out = cutWords(title, max);
      expect(out.length, String(max)).toBeLessThanOrEqual(max);
      expect(out.endsWith("…")).toBe(true);
      const body = out.slice(0, -1);
      // the kept text is whole words of the title, and the next title character is a space
      expect(title.startsWith(body)).toBe(true);
      expect(title[body.length] === " " || /[,:;.\-–—]/.test(title[body.length])).toBe(true);
      expect(body).not.toMatch(/[\s,:;]$/);
    }
    expect(cutWords(title, 40)).toBe("Incidence and Prognosis of Apparent…");
  });

  it("budgets exist for every Works and Posts size, phone shorter than desktop", () => {
    for (const type of ["Works", "Posts"]) {
      for (const s of SIZES) {
        const b = TITLE_BUDGET[type][s]!;
        expect(b.phone).toBeGreaterThan(10);
        expect(b.phone).toBeLessThanOrEqual(b.desktop);
      }
    }
  });
});

describe("no gaps", () => {
  const css = readFileSync(join(WEB, "src/components/tiles/tiles.css"), "utf-8");
  const rule = (sel: string) => css.match(new RegExp(`(^|\\n)${sel.replace(".", "\\.")} \\{([^}]*)\\}`))?.[2] ?? "";

  it("the tile grid has gap 0 and fixed rows", () => {
    const tiles = rule(".tiles");
    expect(tiles).toMatch(/\bgap:\s*0\s*;/);
    expect(tiles).not.toMatch(/gap:\s*var\(--gap\)/);
    expect(tiles).toMatch(/grid-auto-rows:\s*calc\(var\(--row\) \/ 2\)/); // v3: half-row grid rows
    expect(css).not.toMatch(/(row|column)-gap:\s*[1-9][^;]*;\s*\}\s*\n\.tile \{/);
  });

  it("tiles pad their content per side by the safe-area inset, never one value for both sides", () => {
    for (const c of [2, 4]) {
      expect(css).toMatch(new RegExp(`\\.tile\\.edge-l-${c} \\{ padding-left: max\\(var\\(--tile-pad\\), var\\(--safe-l\\)\\); \\}`));
      expect(css).toMatch(new RegExp(`\\.tile\\.edge-r-${c} \\{ padding-right: max\\(var\\(--tile-pad\\), var\\(--safe-r\\)\\); \\}`));
      expect(css).toMatch(new RegExp(`\\.tile\\.edge-b-${c} \\{ padding-bottom: max\\(var\\(--tile-pad\\), var\\(--safe-b\\)\\); \\}`));
    }
    const tokens = readFileSync(join(WEB, "src/styles/tokens.css"), "utf-8");
    expect(tokens).toMatch(/--safe-l: env\(safe-area-inset-left, 0px\)/);
    expect(tokens).toMatch(/--safe-r: env\(safe-area-inset-right, 0px\)/);
    expect(tokens).toMatch(/--safe-b: env\(safe-area-inset-bottom, 0px\)/);
  });
});

describe("edgeClasses", () => {
  // 4 columns: L L W W / L L S S ; 2 columns: L L / L L / W W / S S
  const big = tile("Name", "large", {}, "big");
  const wide = tile("Duck", "wide", {}, "wide");
  const s1 = tile("Duck", "small", {}, "s1");
  const s2 = tile("Duck", "small", {}, "s2");
  const all = [big, wide, s1, s2];

  it("at 4 columns", () => {
    const e = edgeClasses(all, 4);
    expect(e.get("big")).toEqual(["edge-l-4", "edge-b-4"]);
    expect(e.get("wide")).toEqual(["edge-r-4"]);
    expect(e.get("s1")).toEqual(["edge-b-4"]);
    expect(e.get("s2")).toEqual(["edge-r-4", "edge-b-4"]);
  });

  it("at 2 columns", () => {
    const e = edgeClasses(all, 2);
    expect(e.get("big")).toEqual(["edge-l-2", "edge-r-2"]);
    expect(e.get("wide")).toEqual(["edge-l-2", "edge-r-2"]);
    expect(e.get("s1")).toEqual(["edge-l-2", "edge-b-2"]);
    expect(e.get("s2")).toEqual(["edge-r-2", "edge-b-2"]);
  });
});

describe("FeaturedPaper helpers", () => {
  const works = [
    { id: "w1", render: true, title: "A long full title of the paper about blood pressure", short_title: "Blood pressure" },
    { id: "w2", render: false, title: "Old render=false work", short_title: "" },
  ];

  it("featuredWork finds works on the site; the retired render flag does not hide them", () => {
    expect(featuredWork(tile("FeaturedPaper", "small", { work: "w1" }), works)?.id).toBe("w1");
    expect(featuredWork(tile("FeaturedPaper", "small", { work: "w2" }), works)?.id).toBe("w2");
    expect(featuredWork(tile("FeaturedPaper", "small", { work: "gone" }), works)).toBeUndefined();
    expect(featuredWork(tile("FeaturedPaper", "small", {}), works)).toBeUndefined();
  });

  it("dropMissingPapers leaves out papers without a shown work", () => {
    const keep = tile("FeaturedPaper", "small", { work: "w1" }, "keep");
    const hide = tile("FeaturedPaper", "small", { work: "w3-gone" }, "hide");
    const list = tile("Works", "tall", {}, "list");
    expect(dropMissingPapers([keep, hide, list], works).map((t) => t.id)).toEqual(["keep", "list"]);
  });

  it("headline: settings, else short title, else the title cut at a word", () => {
    expect(paperHeadline({ settings: { headline: "Mine" } }, works[0])).toBe("Mine");
    expect(paperHeadline({ settings: {} }, works[0])).toBe("Blood pressure");
    expect(paperHeadline({ settings: {} }, { title: "x ".repeat(40).trim(), short_title: "" }).endsWith("…")).toBe(true);
  });

  it("is a professional tile with all four sizes", () => {
    expect(REGISTRY.FeaturedPaper.sizes).toEqual(SIZES);
    expect(REGISTRY.FeaturedPaper.category).toBe("professional");
  });
});

// ------------------------------------------------------------------ fixture build

let tmp = "";
let out = "";
const home = (url = "/"): HTMLElement => parse(readFileSync(join(out, url, "index.html"), "utf-8"));
let shownWork: any;
let hiddenWorkId = "";

function tileRecord(id: string, type: string, size: string, position: number, settings: Record<string, any> = {}) {
  const fields = { type, size, position, settings, label_mm: "", show_from: null, show_until: null, successor: "" };
  return { id, collectionId: "pbc_tiles", collectionName: "tiles", published: fields, ...fields, pending: false, unpublish: false };
}

beforeAll(() => {
  const base = join(WEB, "node_modules", ".htb-test");
  mkdirSync(base, { recursive: true });
  tmp = mkdtempSync(join(base, "round2-"));
  const fx = join(tmp, "fixtures");
  cpSync(FIXTURES_DIR, fx, { recursive: true, filter: (src) => !src.startsWith(join(FIXTURES_DIR, "files")) });
  symlinkSync(join(FIXTURES_DIR, "files"), join(fx, "files"));
  const works = JSON.parse(readFileSync(join(fx, "works.json"), "utf-8"));
  const pub = (w: any) => w.published ?? w;
  const rendered = works.filter((w: any) => pub(w).type === "journal").sort((a: any, b: any) => (pub(b).date ?? "").localeCompare(pub(a).date ?? ""));
  shownWork = { id: rendered[0].id, ...pub(rendered[0]) };
  // the render flag is retired: "hidden" now means a work marked removed (no snapshot on the site)
  hiddenWorkId = "r2nosuchwork001";
  const tiles = [tileRecord("r2name000000001", "Name", "large", 1, { name: "Htun Teza", line: "x" })];
  let pos = 10;
  for (const type of ["Works", "Posts"]) {
    for (const size of SIZES) tiles.push(tileRecord(`r2${type.toLowerCase()}${size}`.padEnd(15, "0"), type, size, pos += 10));
  }
  tiles.push(tileRecord("r2workscount001", "Works", "large", pos += 10, { count: 2 }));
  for (const size of SIZES) {
    tiles.push(tileRecord(`r2fp${size}`.padEnd(15, "0"), "FeaturedPaper", size, pos += 10, { work: shownWork.id, headline: "Blood pressure paths" }));
  }
  tiles.push(tileRecord("r2fpmissing0001", "FeaturedPaper", "small", pos += 10, { work: "nosuchwork00000", headline: "Gone" }));
  tiles.push(tileRecord("r2fphidden00001", "FeaturedPaper", "small", pos += 10, { work: hiddenWorkId, headline: "Hidden" }));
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

/** A tile in the desktop grid (default) or the phone grid. */
const byId = (doc: HTMLElement, id: string, w: "d" | "p" = "d") => doc.querySelector(`.tiles-${w} [data-tile-id="${id}"]`);

describe("built board (round 2)", () => {
  it("Works and Posts show the size's maximum, and Show picks fewer", () => {
    const doc = home();
    // each grid renders its own layout's count; data-dn / data-pn: what that layout shows
    const desk: Record<string, number[]> = { works: [1, 1, 3, 6], posts: [2, 4, 5, 10] };
    const phone: Record<string, number[]> = { works: [1, 1, 2, 4], posts: [1, 2, 3, 6] };
    const available: Record<string, number> = { works: 10, posts: 36 };
    for (const [type, counts] of Object.entries(desk)) {
      SIZES.forEach((size, i) => {
        const el = byId(doc, `r2${type}${size}`.padEnd(15, "0"))!;
        expect(el, `${type} ${size}`).toBeTruthy();
        const ul = el.querySelector("ul.entries")!;
        expect(el.querySelectorAll("ul.entries li").length, `${type} ${size}`).toBe(Math.min(counts[i], available[type]));
        expect(ul.getAttribute("data-dn"), `${type} ${size}`).toBe(String(counts[i]));
        const pl = byId(doc, `r2${type}${size}`.padEnd(15, "0"), "p")!;
        expect(pl.querySelectorAll("ul.entries li").length, `${type} ${size} phone`).toBe(Math.min(phone[type][i], available[type]));
        expect(pl.querySelector("ul.entries")!.getAttribute("data-pn"), `${type} ${size}`).toBe(String(phone[type][i]));
      });
    }
    expect(byId(doc, "r2workscount001")!.querySelectorAll("ul.entries li").length).toBe(2);
    expect(byId(doc, "r2workslarge000")!.querySelector("ul.entries")!.classList.contains("c2-d")).toBe(true);
    expect(byId(doc, "r2workslarge000", "p")!.querySelector("ul.entries")!.classList.contains("c2-p")).toBe(true);
  });

  it("Works entries use full titles: accessible name and title attribute, word cuts with …", () => {
    const doc = home();
    for (const a of byId(doc, "r2workslarge000")!.querySelectorAll("ul.entries a")) {
      const full = a.getAttribute("aria-label")!;
      expect(full.length).toBeGreaterThan(20);
      expect(a.getAttribute("title")).toBe(full);
      for (const cut of a.querySelectorAll(".cut-d, .cut-p")) {
        const text = cut.text;
        if (text === full) continue;
        expect(text.endsWith("…")).toBe(true);
        const body = text.slice(0, -1);
        expect(full.startsWith(body)).toBe(true);
        expect(full[body.length]).toMatch(/[\s,:;.\-–—]/);
      }
    }
  });

  it("FeaturedPaper: per size content, the whole tile links to the work", () => {
    const doc = home();
    const fp = (size: string) => byId(doc, `r2fp${size}`.padEnd(15, "0"))!;
    const year = String(shownWork.date).slice(0, 4);
    for (const size of SIZES) {
      const el = fp(size);
      expect(el.classList.contains("t-FeaturedPaper")).toBe(true);
      expect(el.classList.contains("c-navy")).toBe(true);
      const link = el.querySelector("a.stretch")!;
      expect(link.getAttribute("href")).toBe(shownWork.url);
      expect(link.getAttribute("aria-label")).toBe(shownWork.title);
      expect(el.querySelector(".fp-head")!.text).toBe("Blood pressure paths");
    }
    expect(fp("small").querySelector(".fp-venue")!.text).toBe(year);
    expect(fp("small").querySelector(".fp-facts")).toBeNull();
    expect(fp("small").querySelector(".fp-read")).toBeNull();
    for (const size of ["wide", "tall", "large"]) {
      // polish 2026-12-03: the full line for screen readers and hover; the visible copies
      // cut the journal at a word boundary and keep the year
      const v = fp(size).querySelector(".fp-venue")!;
      expect(v.querySelector(".sr-only")!.text).toBe(`${shownWork.venue}, ${year}`);
      expect(v.getAttribute("title")).toBe(`${shownWork.venue}, ${year}`);
      for (const cut of v.querySelectorAll(".cut-d, .cut-p")) {
        expect(cut.getAttribute("aria-hidden")).toBe("true");
        expect(cut.text.endsWith(`, ${year}`)).toBe(true);
        const journal = cut.text.slice(0, -`, ${year}`.length);
        expect(journal === shownWork.venue || (journal.endsWith("…") && shownWork.venue.startsWith(journal.slice(0, -1) + " "))).toBe(true);
      }
    }
    expect(fp("wide").querySelector(".fp-read")).toBeNull();
    expect(fp("tall").querySelector(".fp-read")!.text).toMatch(/Read the paper/);
    expect(fp("large").querySelector(".fp-read")).toBeTruthy();
    if ((shownWork.facts?.show ?? []).length) {
      expect(fp("wide").querySelectorAll(".fp-facts > div").length).toBeGreaterThan(0);
    }
  });

  it("FeaturedPaper hides when its work is missing or not rendered", () => {
    for (const url of ["/", "/mm/"]) {
      const doc = home(url);
      expect(byId(doc, "r2fpmissing0001"), url).toBeNull();
      expect(byId(doc, "r2fphidden00001"), url).toBeNull();
    }
  });

  it("every tile carries its safe-area edge classes; the viewport allows the page under the insets", () => {
    const doc = home();
    // each grid's copy carries the edge classes of its own layout only
    const name = byId(doc, "r2name000000001")!;
    expect(name.classList.contains("edge-l-4")).toBe(true);
    expect(name.classList.contains("edge-r-4")).toBe(false);
    expect(name.classList.contains("edge-l-2")).toBe(false);
    const phoneName = byId(doc, "r2name000000001", "p")!;
    expect(phoneName.classList.contains("edge-l-2")).toBe(true);
    expect(phoneName.classList.contains("edge-r-2")).toBe(true);
    expect(phoneName.classList.contains("edge-l-4")).toBe(false);
    for (const url of ["/", "/mm/", "/cv/", "/works/"]) {
      const meta = home(url).querySelector('meta[name="viewport"]')!;
      expect(meta.getAttribute("content"), url).toMatch(/viewport-fit=cover/);
    }
  });
});

describe("safe areas in a browser (fake insets)", () => {
  it("edge tiles keep text inside the inset; backgrounds still reach the screen edge", async () => {
    const { createRequire } = await import("node:module");
    const req = createRequire(import.meta.url);
    const { serve } = req(join(WEB, "..", "ops", "serve_static.js"));
    const srv = await serve(out);
    const browser = await testBrowser(srv.url);
    const INSET = { l: 40, r: 56, b: 30 };
    try {
      for (const [w, cols] of [[390, 2], [1440, 4]] as const) {
        const page = await browser.newPage();
        await page.setViewport({ width: w, height: 900 });
        await page.goto(`${srv.url}/`, { waitUntil: "load" });
        // env() is 0 in a desktop browser: override the custom properties it feeds
        await page.addStyleTag({ content: `:root { --safe-l: ${INSET.l}px; --safe-r: ${INSET.r}px; --safe-b: ${INSET.b}px; }` });
        const res = await page.evaluate((cols: number) => {
          const vw = document.documentElement.clientWidth;
          // the grid of this width (the other layout's grid is display: none)
          const grid = [...document.querySelectorAll(".tiles")].find((g: any) => getComputedStyle(g).display !== "none")!;
          const tiles: any[] = [...grid.querySelectorAll(":scope > .tile")].filter((t: any) => getComputedStyle(t).display !== "none");
          const gridBottom = grid.getBoundingClientRect().bottom;
          const text = (t: any) => [...t.querySelectorAll("h1, h2, .k, .sub, .e-title, .e-meta, .line, .fp-venue")]
            .filter((e: any) => getComputedStyle(e).display !== "none" && e.getClientRects().length).map((e: any) => e.getBoundingClientRect());
          const left = tiles.filter((t: any) => t.classList.contains(`edge-l-${cols}`));
          const right = tiles.filter((t: any) => t.classList.contains(`edge-r-${cols}`));
          const bottom = tiles.filter((t: any) => t.classList.contains(`edge-b-${cols}`));
          return {
            vw,
            leftBg: left.map((t) => t.getBoundingClientRect().left),
            rightBg: right.map((t) => vw - t.getBoundingClientRect().right),
            bottomBg: bottom.map((t) => gridBottom - t.getBoundingClientRect().bottom),
            leftText: Math.min(...left.flatMap((t) => text(t).map((r) => r.left))),
            rightText: Math.max(...right.flatMap((t) => text(t).map((r) => r.right))),
            bottomText: Math.max(...bottom.flatMap((t) => text(t).map((r) => r.bottom))),
            gridBottom,
            counts: [left.length, right.length, bottom.length],
          };
        }, cols);
        expect(res.counts.every((c: number) => c > 0), String(w)).toBe(true);
        for (const x of [...res.leftBg, ...res.rightBg, ...res.bottomBg]) expect(Math.abs(x), String(w)).toBeLessThan(1);
        expect(res.leftText, `${w} left`).toBeGreaterThanOrEqual(INSET.l);
        expect(res.rightText, `${w} right`).toBeLessThanOrEqual(res.vw - INSET.r);
        expect(res.bottomText, `${w} bottom`).toBeLessThanOrEqual(res.gridBottom - INSET.b);
        await page.close();
      }
    } finally {
      await browser.close();
      await srv.close();
    }
  }, 120_000);
});
