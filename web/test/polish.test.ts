/**
 * Polish round (owner, 2026-12-03): Blood gallery, home tile typography and word
 * cuts, focal sizes, post title alignment and TOC, two-column About and Blood.
 *
 * Unit tests for the pure helpers, then one fixture build (the launch board plus
 * the three cover tiles) checked as HTML and in a browser at 390, 1440 and 1920 px.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { parse } from "node-html-parser";
import { FIXTURES_DIR, type Tile } from "../src/lib/pb";
import { META_BUDGET, venueLine } from "../src/lib/tiles";
import { galleryOf, restCells } from "../src/lib/gallery";
import { nextStop, placeCase, stopsFromHeadings, timeline, whenText } from "../src/lib/about";
import { cutAtWord, fitWords } from "../public/js/tiles-covers.js";
import { testBrowser } from "./kit";

const WEB = resolve(__dirname, "..");
const NOW = "2026-12-03T05:00:00Z";
const req = createRequire(import.meta.url);

// ------------------------------------------------------------------ unit

describe("word cuts", () => {
  it("cutAtWord (live text) cuts at the last space before the budget, never inside a word", () => {
    expect(cutAtWord("Season 5, episode 16", 14)).toBe("Season 5…");
    expect(cutAtWord("Season 5, episode 16", 40)).toBe("Season 5, episode 16");
    expect(cutAtWord("The Apothecary Diaries season 3", 20)).toBe("The Apothecary…");
    for (let max = 4; max < 40; max++) {
      const out = cutAtWord("Grand Blue Dreaming, chapter 112 of 176", max);
      if (out.endsWith("…") && out.includes(" ")) { // shorter than the first word: nothing to keep
        const kept = out.slice(0, -1);
        expect("Grand Blue Dreaming, chapter 112 of 176".startsWith(kept + (kept.endsWith(",") ? "" : ""))).toBe(true);
        expect(out.length).toBeLessThanOrEqual(max);
        // the next character in the source after the kept words is a space or punctuation, not a letter
        const next = "Grand Blue Dreaming, chapter 112 of 176".charAt(kept.length);
        expect(/[\s,]/.test(next) || kept.length <= 1).toBe(true);
      }
    }
  });


  it("venueLine cuts the journal at a word and keeps the year", () => {
    expect(venueLine("American Journal of Hypertension", "2025", 80)).toBe("American Journal of Hypertension, 2025");
    expect(venueLine("American Journal of Hypertension", "2025", 26)).toBe("American Journal…, 2025");
    expect(venueLine("", "2025", 10)).toBe("2025");
    for (const sizes of Object.values(META_BUDGET)) {
      for (const b of Object.values(sizes)) expect(b!.phone).toBeLessThan(b!.desktop);
    }
  });

  it("fitWords leaves text alone where there is no layout (hidden copy)", () => {
    const el = { dataset: {} as Record<string, string>, textContent: "Last song", getClientRects: () => [] };
    expect(fitWords(el)).toBe(false);
    expect(el.dataset.full).toBe("Last song");
  });
});

describe("gallery helpers", () => {
  const page = {
    url: "/blood/",
    images: ["a_full.webp", "a_thumb.webp", "b_full.webp"],
    gallery: [
      { name: "a.jpg", full: "a_full.webp", thumb: "a_thumb.webp", width: 2000, height: 2667, alt: "Record A", date: "" },
      { name: "b.jpg", full: "b_full.webp", thumb: "missing.webp", width: 10, height: 10, alt: "", date: "" },
    ],
  };
  it("galleryOf keeps photos whose files exist, in order, with hrefs next to the page", () => {
    expect(galleryOf(page as any)).toEqual([{ href: "/blood/a_full.webp", src: "/blood/a_thumb.webp", alt: "Record A", width: 2000, height: 2667 }]);
    expect(galleryOf(undefined)).toEqual([]);
  });
  it("restCells closes the last row", () => {
    expect([restCells(19, 4), restCells(19, 3), restCells(20, 4), restCells(0, 4)]).toEqual([1, 2, 0, 0]);
  });
});

describe("About timeline helpers", () => {
  const heads = [
    { depth: 2 as const, id: "yangon-20122019", text: "Yangon, 2012–2019" },
    { depth: 2 as const, id: "bangkok", text: "Bangkok, 2019–2021" },
    { depth: 2 as const, id: "rama", text: "Ramathibodi, since 2021" },
    { depth: 2 as const, id: "work", text: "What I am working on" },
    { depth: 3 as const, id: "x", text: "Oslo, 2030–2031" },
  ];
  const next: Tile = {
    id: "ns", collectionId: "c", collectionName: "tiles", published_at: null, type: "NextStop", size: "wide", position: 1,
    settings: { place: "TRONDHEIM", when: "JAN 2027" }, label_mm: "", show_from: null, show_until: "2027-01-15T00:00:00.000Z", successor: "",
  } as Tile;
  it("stops come from h2 headings with years only", () => {
    expect(stopsFromHeadings(heads)).toEqual([
      { place: "Yangon", when: "2012–2019", href: "#yangon-20122019" },
      { place: "Bangkok", when: "2019–2021", href: "#bangkok" },
      { place: "Ramathibodi", when: "since 2021", href: "#rama" },
    ]);
  });
  it("the Next stop tile adds the last stop while it is shown", () => {
    expect(placeCase("TRONDHEIM")).toBe("Trondheim");
    expect(placeCase("New York")).toBe("New York");
    expect(whenText("JAN 2027")).toBe("from January 2027");
    expect(nextStop([next], new Date(NOW))).toEqual({ place: "Trondheim", when: "from January 2027", next: true });
    expect(nextStop([next], new Date("2027-02-01T00:00:00Z"))).toBeUndefined();
    expect(timeline(heads, [next], new Date(NOW)).map((s) => s.place)).toEqual(["Yangon", "Bangkok", "Ramathibodi", "Trondheim"]);
  });
  it("a heading for the Next stop's place shows once, with the tile's date and tag", () => {
    const withT = [...heads, { depth: 2 as const, id: "trd", text: "Trondheim, from 2027" }];
    const out = timeline(withT, [next], new Date(NOW));
    expect(out.map((s) => s.place)).toEqual(["Yangon", "Bangkok", "Ramathibodi", "Trondheim"]);
    expect(out[3]).toEqual({ place: "Trondheim", when: "from January 2027", href: "#trd", next: true });
    expect(timeline(withT, [next], new Date("2027-02-01T00:00:00Z"))[3]).toEqual({ place: "Trondheim", when: "from 2027", href: "#trd" });
  });
});

// ------------------------------------------------------------------ build

let tmp = "";
let out = "";
const html = (p: string) => parse(readFileSync(join(out, p, "index.html"), "utf-8"));
const cssText = () => readdirSync(join(out, "_astro")).filter((f) => f.endsWith(".css"))
  .map((f) => readFileSync(join(out, "_astro", f), "utf-8")).join("\n");

function coverTile(id: string, type: string, size: string, position: number, settings: Record<string, any>) {
  const fields = { type, size, position, settings, label_mm: "", show_from: null, show_until: null, successor: "" };
  return { id, collectionId: "pbc_tiles", collectionName: "tiles", published: fields, ...fields, pending: false, unpublish: false };
}

beforeAll(() => {
  const base = join(WEB, "node_modules", ".htb-test");
  mkdirSync(base, { recursive: true });
  tmp = mkdtempSync(join(base, "polish-"));
  const fx = join(tmp, "fixtures");
  cpSync(FIXTURES_DIR, fx, { recursive: true, filter: (src) => !src.startsWith(join(FIXTURES_DIR, "files")) });
  symlinkSync(join(FIXTURES_DIR, "files"), join(fx, "files"));
  const tiles = JSON.parse(readFileSync(join(fx, "tiles.json"), "utf-8"));
  tiles.push(coverTile("pphotos00000001", "Photos", "large", 101, { colour: "navy" }));
  tiles.push(coverTile("pwatching000001", "Watching", "tall", 102, { colour: "light" }));
  tiles.push(coverTile("preading0000001", "Reading", "tall", 103, { colour: "light" }));
  writeFileSync(join(fx, "tiles.json"), JSON.stringify(tiles));
  out = join(tmp, "dist");
  const env: Record<string, string | undefined> = {
    ...process.env, HTB_SOURCE: "fixtures", HTB_FIXTURES_DIR: fx, HTB_NOW: NOW,
    ASTRO_TELEMETRY_DISABLED: "1", HTB_SIMKL_CLIENT_ID: "", HTB_SIMKL_TOKEN: "", HTB_UNSPLASH_KEY: "",
  };
  execFileSync(join(WEB, "node_modules/.bin/astro"), ["build", "--outDir", out], { cwd: WEB, env, stdio: "pipe", timeout: 240_000 });
}, 300_000);

afterAll(() => {
  if (tmp) rmSync(tmp, { recursive: true, force: true });
});

describe("Blood gallery (built)", () => {
  const fixturePage = () => JSON.parse(readFileSync(join(FIXTURES_DIR, "pages.json"), "utf-8"))
    .map((r: any) => r.published).find((p: any) => p?.url === "/blood/");

  for (const url of ["/blood/", "/mm/blood/"]) {
    it(`${url} shows every photo as a lazy tile with alt text, linked to the full WebP`, () => {
      const want = fixturePage().gallery as any[];
      expect(want.length).toBe(19);
      const grid = html(url).querySelector("[data-gallery]")!;
      expect(grid).toBeTruthy();
      const imgs = grid.querySelectorAll("li:not(.rest) img");
      expect(imgs.length).toBe(want.length);
      imgs.forEach((img, i) => {
        expect(img.getAttribute("alt")).toBe(want[i].alt);
        expect(img.getAttribute("alt")!.length).toBeGreaterThan(10);
        expect(img.getAttribute("loading")).toBe("lazy");
        expect(img.getAttribute("src")).toBe(`/blood/${want[i].thumb}`);
        const a = img.parentNode as any;
        expect(a.getAttribute("href")).toBe(`/blood/${want[i].full}`);
        expect(existsSync(join(out, "blood", want[i].full))).toBe(true);
        expect(existsSync(join(out, "blood", want[i].thumb))).toBe(true);
      });
      // the last row closes with one decorative block: 19 photos = 1 cell left at 4 columns, 2 at 3
      const rest = grid.querySelector("li.rest")!;
      expect(rest.getAttribute("aria-hidden")).toBe("true");
      expect(rest.classList.contains("rest-d-1") && rest.classList.contains("rest-p-2")).toBe(true);
    });
  }
  it("the gallery heading follows hugo_between (Gallery / ပုံတွေ)", () => {
    expect(html("/blood/").querySelector(".photo-gallery h2")!.text).toBe("Gallery");
    expect(html("/mm/blood/").querySelector(".photo-gallery h2")!.text).toContain("ပုံ");
  });
});

describe("home tiles (built)", () => {
  it("titles are never uppercased by CSS; the song uses the normal font", () => {
    expect(cssText()).not.toMatch(/text-transform:\s*uppercase/i);
    const song = html("/").querySelector("[data-song]")!;
    expect(song.classList.contains("v")).toBe(false);
    expect(song.parentNode!.classList.contains("song")).toBe(true);
    expect((song.parentNode as any).tagName).toBe("A");
  });
  it("cover entries have no fade-in", () => {
    expect(cssText()).not.toMatch(/cov-in/);
  });
  it("focal values use the large split-flap sizes", () => {
    const doc = html("/");
    expect(doc.querySelector(".t-Clock .flap")!.classList.contains("flap--l")).toBe(true);
    expect(doc.querySelector(".t-NextStop .flap")!.classList.contains("flap--xl")).toBe(true);
    expect(doc.querySelector(".t-WorkingOn:not([hidden]) .flap")!.classList.contains("flap--l")).toBe(true);
  });
});

describe("post TOC and About (built)", () => {
  it("a post with 2+ headings has the contents list; one without has none", () => {
    expect(html("/posts/where_how_what/").querySelectorAll("nav.toc a").length).toBe(5);
    expect(html("/posts/DScHc/").querySelector("nav.toc")).toBeNull();
  });
  it("About lists the timeline from its headings and the Next stop tile", () => {
    const places = html("/about/").querySelectorAll(".timeline .place").map((e) => e.text);
    expect(places.slice(-1)).toEqual(["Trondheim"]);
    expect(places.length).toBeGreaterThanOrEqual(2);
  });
});

// ------------------------------------------------------------------ browser

/** In-page script (a string, so Vite does not rewrite its import): fill every cover
 *  tile with long fake entries, then report opacity, animation and the word cuts. */
const FILL_COVERS = `(async () => {
  const m = await import("/js/tiles-covers.js");
  const long = (i) => ({
    href: "https://example.org/" + i, image: "/duck_mascot.svg", alt: "Poster " + i,
    title: "The Apothecary Diaries season three with a very long subtitle indeed",
    meta: "Season 5, episode 16 of the long running series", width: 170, height: 250,
  });
  for (const root of document.querySelectorAll("[data-covers]")) {
    m.renderCovers(root, Array.from({ length: 10 }, (_, i) => long(i)));
  }
  await new Promise((r) => setTimeout(r, 100));
  const items = [...document.querySelectorAll(".cov .cover")].filter((e) => e.getClientRects().length);
  const all = items.flatMap((e) => [e, ...e.querySelectorAll("*")]);
  const dim = all.filter((e) => Number(getComputedStyle(e).opacity) < 1).length;
  const anim = all.filter((e) => getComputedStyle(e).animationName !== "none").length;
  const texts = items.flatMap((e) => [...e.querySelectorAll(".cover-meta, .cover-title")])
    .filter((e) => e.getClientRects().length).map((e) => ({
      text: e.textContent, full: e.dataset.full,
      over: e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + parseFloat(getComputedStyle(e).fontSize) / 2,
      upper: getComputedStyle(e).textTransform,
    }));
  return { n: items.length, dim, anim, texts };
})()`;

describe("in a browser", () => {
  it("layout: post title on the body edge, TOC, two columns, full-opacity covers with word cuts", async () => {
    const { serve } = req(join(WEB, "..", "ops", "serve_static.js"));
    const srv = await serve(out);
    const browser = await testBrowser(srv.url);
    try {
      const page = await browser.newPage();
      await page.setViewport({ width: 1440, height: 900 });

      // P1: title, kind and meta start on the body's left edge; the TOC sits left of the body
      await page.goto(`${srv.url}/posts/where_how_what/`, { waitUntil: "load" });
      const post = await page.evaluate(() => {
        const l = (s: string) => document.querySelector(s)!.getBoundingClientRect();
        const toc = document.querySelector("nav.toc")!;
        return {
          h1: l(".top h1").left, kind: l(".top .kind").left, meta: l(".top .meta").left, body: l(".post-body").left,
          tocVisible: getComputedStyle(toc).display !== "none" && toc.getBoundingClientRect().width > 0,
          tocRight: toc.getBoundingClientRect().right, tocPos: getComputedStyle(toc.closest(".toc-box") ?? toc).position, // duck pass: the box with the TOC and its duck is sticky
        };
      });
      for (const x of [post.h1, post.kind, post.meta]) expect(Math.abs(x - post.body)).toBeLessThanOrEqual(2);
      expect(post.tocVisible).toBe(true);
      expect(post.tocRight).toBeLessThanOrEqual(post.body);
      expect(post.tocPos).toBe("sticky");

      // phone: no TOC; the aside after the body holds only the post end duck (phone duck pass)
      await page.setViewport({ width: 390, height: 844 });
      await page.reload({ waitUntil: "load" });
      const phone = await page.evaluate(() => {
        const nav = document.querySelector("nav.toc")!, duck = nav.closest("aside")!.querySelector(".toc-duck");
        return { nav: getComputedStyle(nav).display, duck: duck ? getComputedStyle(duck).display : "none", below: duck ? duck.getBoundingClientRect().top > document.querySelector(".post-body")!.getBoundingClientRect().bottom : false };
      });
      expect(phone.nav).toBe("none");
      if (phone.duck !== "none") expect(phone.below).toBe(true);

      // P2: About and Blood use two columns at 1440, one at 390
      for (const [url, side] of [["/about/", ".timeline"], ["/blood/", ".photo-gallery"]] as const) {
        for (const w of [1440, 390]) {
          await page.setViewport({ width: w, height: 900 });
          await page.goto(`${srv.url}${url}`, { waitUntil: "load" });
          const r = await page.evaluate((s: string) => {
            const a = document.querySelector(".two-col > .prose")!.getBoundingClientRect();
            const b = document.querySelector(s)!.getBoundingClientRect();
            return { aRight: a.right, bLeft: b.left, aTop: a.top, bTop: b.top, aBottom: a.bottom, vw: innerWidth, bRight: b.right };
          }, side);
          if (w === 1440) {
            expect(r.bLeft, url).toBeGreaterThan(r.aRight);
            expect(r.bTop, url).toBeLessThan(r.aBottom);
          } else {
            expect(r.bTop, url).toBeGreaterThanOrEqual(r.aBottom - 1);
            expect(r.bRight, url).toBeLessThanOrEqual(r.vw);
          }
        }
      }
      // Blood gallery tiles touch (no gaps) and are square
      await page.setViewport({ width: 1440, height: 900 });
      await page.goto(`${srv.url}/blood/`, { waitUntil: "load" });
      const g = await page.evaluate(() => {
        const li = [...document.querySelectorAll(".photo-grid li:not(.rest)")].map((e) => e.getBoundingClientRect());
        return { w: li[0].width, h: li[0].height, gap: li[1].left - li[0].right };
      });
      expect(Math.abs(g.w - g.h)).toBeLessThan(1);
      expect(Math.abs(g.gap)).toBeLessThan(1);

      // H4: a song that fits keeps every word; a long one is cut at a word
      for (const w of [1440, 390]) {
        await page.setViewport({ width: w, height: 900 });
        await page.goto(`${srv.url}/`, { waitUntil: "load" });
        const song = await page.evaluate(`(async () => {
          const m = await import("/js/tiles-covers.js");
          await (await import("/js/tiles-runtime.js")).ready; // the first now.json read is done
          const el = [...document.querySelectorAll("[data-song]")].find((e) => e.getClientRects().length);
          el.classList.remove("quiet"); // no now.json here: the quiet line uses a smaller font
          el.dataset.full = "Time Capsule, Davichi";
          m.fitWords(el);
          const short = el.textContent;
          el.dataset.full = "A very long song title that goes on and on and on, with a featured artist and a remix name, live";
          m.fitWords(el);
          const half = parseFloat(getComputedStyle(el).fontSize) / 2;
          return { short, long: el.textContent, over: el.scrollHeight > el.clientHeight + half, label: el.closest("a").textContent };
        })()`) as any;
        expect(song.short, String(w)).toBe("Time Capsule, Davichi");
        expect(song.long.endsWith("…"), String(w)).toBe(true);
        expect(song.over).toBe(false);
        expect(song.label).toContain("featured artist"); // the full title stays in the link (screen-reader copy)
      }

      // H2 + H4: fill the cover tiles with long fake entries, then check opacity and word cuts
      for (const w of [1440, 390]) {
        await page.setViewport({ width: w, height: 900 });
        await page.goto(`${srv.url}/`, { waitUntil: "load" });
        const res = await page.evaluate(FILL_COVERS);
        expect(res.n, String(w)).toBeGreaterThan(0);
        expect(res.dim, `${w}: elements under full opacity`).toBe(0);
        expect(res.anim, `${w}: animated cover parts`).toBe(0);
        for (const t of res.texts) {
          expect(t.over, `${w}: ${t.text}`).toBe(false);
          expect(t.upper).not.toBe("uppercase");
          if (t.text !== t.full) {
            expect(t.text.endsWith("…")).toBe(true);
            const kept = t.text.slice(0, -1);
            expect(t.full.startsWith(kept)).toBe(true);
            expect(/[\s,]/.test(t.full.charAt(kept.length)), `${w}: cut inside a word: ${t.text}`).toBe(true);
          }
        }
      }
      await page.close();
    } finally {
      await browser.close();
      await srv.close();
    }
  }, 120_000);

  it("overflow check passes at 390, 744, 820, 1024, 1366, 1440 and 1920 px (ops/check_layout.js)", () => {
    let outText = "";
    try {
      outText = execFileSync(process.execPath, [join(WEB, "..", "ops", "check_layout.js"), out], { encoding: "utf-8", timeout: 400_000, stdio: "pipe" });
    } catch (e: any) {
      outText = `${e.stdout ?? ""}${e.stderr ?? ""}`;
    }
    expect(outText).toMatch(/layout ok/);
  }, 450_000);
});
