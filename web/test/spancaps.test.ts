/**
 * List tile caps from the free span (2026-12-03, owner: "Works at 2 rows shows only 2").
 *
 * Unit: web/src/lib/spancaps.mjs makes web/src/components/tiles/spancaps.json; tiles.ts reads
 * it (capOf, maxCountAny, listPlan). Stress build: a fixture board of list tiles at free spans,
 * with long work and post titles, a long song and long cover titles (now.json), and a short
 * Name tile, then ops/check_layout.js at 390, 1440 and 1920 px and the tablet widths on / and /mm/.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parse } from "node-html-parser";
import { FIXTURES_DIR } from "../src/lib/pb";
import { arrange, capOf, homeBoard, listPlan, maxCountAny, onLayout, showCount, spanCapOf, type SpanCap } from "../src/lib/tiles";
// @ts-ignore plain JS module (the generator)
import { buildTable as buildTableJs, spanCap, tableText } from "../src/lib/spancaps.mjs";

/** spancaps.mjs fills the table key by key; TS infers `{}` from its first line. */
const buildTable = buildTableJs as () => Record<string, Record<"desktop" | "phone", Record<string, SpanCap>>>;

const WEB = resolve(__dirname, "..");
type Slot = { position: number; size: string; span?: { cols: number; rows: number }; hidden?: boolean };
const t = (type: string, d: Slot, p: Slot, settings: Record<string, any> = {}) =>
  ({ id: "x", type, size: d.size, position: d.position, layout: { desktop: d, phone: p }, settings }) as any;

describe("spancaps.json", () => {
  it("is the formula's output (run node web/src/lib/spancaps.mjs --write after a change)", () => {
    expect(readFileSync(join(WEB, "src/components/tiles/spancaps.json"), "utf-8")).toBe(tableText(buildTable()));
  });

  it("Works 7 x 2 on desktop: 8 entries in two columns, 3-line titles of 130 characters", () => {
    expect(spanCap("Works", "desktop", 7, 2)).toEqual({ n: 8, c: 2, l: 3, b: 130, m: 56 });
  });

  it("Posts 5 x 1.5 on desktop: 6 entries in two columns", () => {
    expect(spanCap("Posts", "desktop", 5, 1.5)).toMatchObject({ n: 6, c: 2, l: 2 });
  });

  it("phone spans: Works 2 x 2 holds 4 in two columns, 1 x 2 holds 2, 2 x 1.5 holds 2 with 3-line titles", () => {
    expect(spanCap("Works", "phone", 2, 2)).toMatchObject({ n: 4, c: 2, l: 4 });
    expect(spanCap("Works", "phone", 1, 2)).toMatchObject({ n: 2, c: 1, l: 4 });
    expect(spanCap("Works", "phone", 2, 1.5)).toMatchObject({ n: 2, c: 1, l: 3 });
    expect(spanCap("Posts", "phone", 2, 1.5)).toMatchObject({ n: 4, c: 2 });
  });

  it("every cap is 1 to 12; a bigger span never holds fewer entries", () => {
    const table = buildTable();
    for (const type of Object.keys(table))
      for (const which of ["desktop", "phone"] as const) {
        const cols = which === "desktop" ? 12 : 2;
        for (let c = 1; c <= cols; c++)
          for (let h = 1; h <= 12; h++) {
            const n = table[type][which][`${c}x${h / 2}`].n;
            expect(n).toBeGreaterThanOrEqual(1);
            expect(n).toBeLessThanOrEqual(12);
            if (h < 12) expect(table[type][which][`${c}x${(h + 1) / 2}`].n, `${type} ${which} ${c}x${h / 2}`).toBeGreaterThanOrEqual(n);
          }
      }
  });

  it("at the named sizes' shapes the formula gives the measured Posts and cover maxima (registry.json)", () => {
    const shapes = { small: [3, 1], wide: [6, 1], tall: [3, 2], large: [6, 2] } as const;
    for (const [size, [c, r]] of Object.entries(shapes)) {
      expect(spanCap("Posts", "desktop", c, r)!.n, size).toBe({ small: 2, wide: 4, tall: 5, large: 10 }[size]);
      expect(spanCap("Watching", "desktop", c, r)!.n, size).toBe({ small: 2, wide: 4, tall: 5, large: 10 }[size]);
    }
    expect(spanCap("Watching", "desktop", 3, 2)!.n).toBe(5);
    expect(spanCap("Watching", "desktop", 6, 2)!.n).toBe(10);
  });
});

describe("tiles.ts: the span wins, the size is the fallback", () => {
  const works = t("Works", { position: 1, size: "tall", span: { cols: 7, rows: 2 } }, { position: 1, size: "tall" });

  it("capOf and showCount per layout", () => {
    expect(capOf(works, "desktop")).toBe(8);
    expect(capOf(works, "phone")).toBe(2); // no phone span: tall on the phone (registry)
    expect(showCount(works, "desktop")).toBe(8);
    expect(showCount({ ...works, settings: { count: 5 } }, "desktop")).toBe(5);
    expect(spanCapOf(works, "phone")).toBeUndefined();
    expect(capOf(t("Clock", { position: 1, size: "small", span: { cols: 7, rows: 2 } }, { position: 1, size: "small" }), "desktop")).toBeUndefined();
  });

  it("maxCountAny takes spans", () => {
    expect(maxCountAny("Works", { desktop: "tall", phone: "tall" })).toBe(3);
    expect(maxCountAny("Works", { desktop: "tall", phone: "tall" }, { desktop: { cols: 7, rows: 2 } })).toBe(8);
    expect(maxCountAny("Works", { desktop: "tall", phone: "tall" }, { desktop: { cols: 7, rows: 9 } })).toBe(3); // not a valid span
  });

  it("listPlan: two columns, title lines and cuts from the span; the size's design without one", () => {
    const p = listPlan(works);
    expect(p).toMatchObject({ d: 8, p: 2, n: 8 });
    expect(p.cls).toEqual(["c2-d", "tl-d"]);
    expect(p.style).toBe("--tld:3");
    expect(p.title).toEqual({ desktop: 130, phone: 68 });
    const named = listPlan(t("Works", { position: 1, size: "large" }, { position: 1, size: "large" }));
    expect(named.cls).toEqual(["c2-d", "c2-p"]);
    expect(named.style).toBeUndefined();
    const photos = listPlan(t("Photos", { position: 1, size: "wide", span: { cols: 7, rows: 2 } }, { position: 1, size: "wide" }));
    expect(photos.cls).toEqual(["sc-d"]);
    expect(photos.style).toMatch(/^--nd:\d+$/);
  });
});

describe("own set of tiles per layout (layout.<l>.hidden)", () => {
  const d = t("Clock", { position: 1, size: "small" }, { position: 1, size: "small", hidden: true } as any);
  it("onLayout and arrange leave a hidden tile out of that layout only", () => {
    expect([onLayout(d, "desktop"), onLayout(d, "phone")]).toEqual([true, false]);
    expect(arrange([d], "phone")).toEqual([]);
    expect(arrange([d], "desktop")).toHaveLength(1);
  });
  it("homeBoard: a desktop-only tile is only on the desktop board (no phone filler, no phone edges)", () => {
    const tile = (id: string, l: any) => ({ id, collectionId: "", collectionName: "tiles", published_at: null, type: "Clock", size: "small", position: l.desktop.position, layout: l, settings: {}, label_mm: "", show_from: null, show_until: null, successor: "" }) as any;
    const a = tile("a", { desktop: { position: 1, size: "small", span: { cols: 12, rows: 1 } }, phone: { position: 1, size: "small", hidden: true } });
    const b = tile("b", { desktop: { position: 2, size: "small", hidden: true }, phone: { position: 2, size: "small", span: { cols: 2, rows: 1 } } });
    const hb = homeBoard([a, b], [], new Date());
    expect(hb.desktop.tiles.map((x) => x.id)).toEqual(["a"]);
    expect(hb.phone.tiles.map((x) => x.id)).toEqual(["b"]);
    expect(hb.phone.fill).toHaveLength(0);
    expect(hb.desktop.fill).toHaveLength(0);
    expect(hb.desktop.edges("a").some((e) => e.endsWith("-2"))).toBe(false);
    expect(hb.phone.edges("a")).toEqual([]);
  });
});

// ------------------------------------------------------------------ stress build

let tmp = "";
let out = "";
const rec = (id: string, type: string, desktop: Slot, phone: Slot, settings: Record<string, any> = {}, labelMm = "") => {
  const fields = { type, size: desktop.size, position: desktop.position, layout: { desktop, phone }, settings, label_mm: labelMm, show_from: null, show_until: null, successor: "" };
  return { id, collectionId: "pbc_tiles", collectionName: "tiles", published: fields, ...fields, pending: false, unpublish: false };
};
const LONG = "A remarkably long title about secondary health data, hospital records, cohorts, confounding, imputation and everything else that makes a work title run over many lines of text";

/**
 * desktop (12 columns): Name 7x1.5 | Posts 5x1.5 ; Works 7x2 | Watching big 5x2 ;
 *   Listening 6x1 | Reading 3x1 | Photos 3x1 ; Works 5x2 | Watching 4x2 | Photos 3x2
 * phone (2 columns): Name 2x2 ; Posts 2x1.5 ; Works 2x2 ; Watching big 2x2 ; Listening 2x1 ;
 *   Reading 1x1.5 | Photos 1x1.5 ; Works 1x2 | Watching 1x2 ; Photos 2x1
 */
const STRESS = [
  rec("sname000000001", "Name", { position: 10, size: "large", span: { cols: 7, rows: 1.5 } }, { position: 10, size: "large", span: { cols: 2, rows: 2 } },
    { name: "Htun Teza", line: "I check when hospital records can answer an epidemiology question, and when they cannot, and I write it all down.", hint: "Something on this page is looking at you.", show_hint: false }),
  rec("sposts00000001", "Posts", { position: 20, size: "wide", span: { cols: 5, rows: 1.5 } }, { position: 20, size: "wide", span: { cols: 2, rows: 1.5 } }, {}, "ပို့စ်များ"),
  rec("sworks00000001", "Works", { position: 30, size: "tall", span: { cols: 7, rows: 2 } }, { position: 30, size: "tall", span: { cols: 2, rows: 2 } }, { colour: "navy" }, "လက်ရာများ"),
  rec("swatchbig00001", "Watching", { position: 40, size: "large", span: { cols: 5, rows: 2 } }, { position: 40, size: "large", span: { cols: 2, rows: 2 } }, { view: "big", colour: "light" }),
  rec("slisten0000001", "Listening", { position: 50, size: "wide", span: { cols: 6, rows: 1 } }, { position: 50, size: "wide", span: { cols: 2, rows: 1 } }),
  rec("sreading000001", "Reading", { position: 60, size: "small", span: { cols: 3, rows: 1 } }, { position: 60, size: "small", span: { cols: 1, rows: 1.5 } }, { colour: "light" }),
  rec("sphotos0000001", "Photos", { position: 70, size: "small", span: { cols: 3, rows: 1 } }, { position: 70, size: "small", span: { cols: 1, rows: 1.5 } }, { colour: "navy" }),
  rec("sworks00000002", "Works", { position: 80, size: "tall", span: { cols: 5, rows: 2 } }, { position: 80, size: "tall", span: { cols: 1, rows: 2 } }, { colour: "light" }),
  rec("swatch00000001", "Watching", { position: 90, size: "tall", span: { cols: 4, rows: 2 } }, { position: 90, size: "tall", span: { cols: 1, rows: 2 } }, { colour: "yellow" }),
  rec("sphotos0000002", "Photos", { position: 100, size: "tall", span: { cols: 3, rows: 2 } }, { position: 100, size: "wide", span: { cols: 2, rows: 1 } }, { colour: "navy" }),
  // own set of tiles per layout: one tile on desktop only, one on the phone only (no hole either way)
  rec("sdeskonly00001", "Text", { position: 110, size: "wide", span: { cols: 12, rows: 1 } }, { position: 110, size: "wide", hidden: true }, { title: "Desktop only", colour: "white" }),
  rec("sphoneonly0001", "Text", { position: 120, size: "wide", hidden: true }, { position: 120, size: "wide", span: { cols: 2, rows: 1 } }, { title: "Phone only", colour: "light" }),
  rec("snowhere000001", "Clock", { position: 130, size: "small", hidden: true }, { position: 130, size: "small", hidden: true }),
];

beforeAll(() => {
  const base = join(WEB, "node_modules", ".htb-test");
  mkdirSync(base, { recursive: true });
  tmp = mkdtempSync(join(base, "spancaps-"));
  const fx = join(tmp, "fixtures");
  cpSync(FIXTURES_DIR, fx, { recursive: true, filter: (src) => !src.startsWith(join(FIXTURES_DIR, "files")) });
  symlinkSync(join(FIXTURES_DIR, "files"), join(fx, "files"));
  writeFileSync(join(fx, "tiles.json"), JSON.stringify(STRESS));
  // long titles, and more papers than any cap (12), so every list tile is full
  const works = JSON.parse(readFileSync(join(fx, "works.json"), "utf-8"));
  const papers = works.filter((w: any) => w.published?.type === "journal");
  const extra = Array.from({ length: 12 }, (_, i) => {
    const w = structuredClone(papers[i % papers.length]);
    w.id = `sx${String(i).padStart(13, "0")}`;
    w.published.url = `${w.published.url.replace(/\/$/, "")}-s${i}/`;
    if (w.published.slug) w.published.slug = `${w.published.slug}-s${i}`;
    return w;
  });
  for (const w of [...works, ...extra]) if (w.published) { w.published.title = `${LONG} ${w.id}`; if ("short_title" in w.published) w.published.short_title = ""; }
  writeFileSync(join(fx, "works.json"), JSON.stringify([...works, ...extra]));
  const posts = JSON.parse(readFileSync(join(fx, "posts.json"), "utf-8"));
  for (const p of posts) if (p.published) { p.published.title = LONG; p.published.short_title = ""; }
  writeFileSync(join(fx, "posts.json"), JSON.stringify(posts));
  // now.json with a long song and long cover titles: the build reads it, the browser fetches it
  const now = JSON.parse(readFileSync(join(WEB, "test", "fixtures", "now.json"), "utf-8"));
  now.listening.data = { track: `${LONG} (Extended Live Remastered Deluxe Version)`, artist: "The Band With A Remarkably Long Name", now_playing: true, href: "https://music.htunteza.com" };
  now.listening.fetched_at = new Date().toISOString().slice(0, 19) + "Z";
  for (const k of ["watching", "reading"]) for (const it of now[k].data.items) { it.title = `${LONG} ${it.title}`; it.meta = "Season 12, episode 1234 of a very long running show"; }
  const nowFile = join(tmp, "now.json");
  writeFileSync(nowFile, JSON.stringify(now));
  out = join(tmp, "dist");
  const env: Record<string, string | undefined> = {
    ...process.env, HTB_SOURCE: "fixtures", HTB_FIXTURES_DIR: fx, ASTRO_TELEMETRY_DISABLED: "1", HTB_NOW_FILE: nowFile,
  };
  execFileSync(join(WEB, "node_modules/.bin/astro"), ["build", "--outDir", out], { cwd: WEB, env, stdio: "pipe", timeout: 240_000 });
  cpSync(nowFile, join(out, "now.json"));
}, 300_000);

afterAll(() => {
  if (tmp && !process.env.HTB_KEEP_STRESS) rmSync(tmp, { recursive: true, force: true });
});

describe("stress board (built)", () => {
  const page = () => parse(readFileSync(join(out, "index.html"), "utf-8"));

  it("Works 7x2 renders its 8 entries in two columns with 3-line titles (phone 2x2: 4 in two columns)", () => {
    const ul = page().querySelector('.tiles-d [data-tile-id="sworks00000001"] ul.entries')!;
    expect(ul.getAttribute("data-dn")).toBe("8");
    expect(ul.querySelectorAll("li")).toHaveLength(8);
    expect(ul.classList.contains("c2-d")).toBe(true);
    expect(ul.getAttribute("style")).toBe("--tld:3");
    const up = page().querySelector('.tiles-p [data-tile-id="sworks00000001"] ul.entries')!;
    expect(up.getAttribute("data-pn")).toBe("4");
    expect(up.querySelectorAll("li")).toHaveLength(4);
    expect(up.getAttribute("style")).toBe("--tlp:4");
    expect(up.classList.contains("c2-p")).toBe(true);
  });

  it("Name with show_hint false: no hint line on / and /mm/, the duck stays", () => {
    for (const f of ["index.html", "mm/index.html"]) {
      const name = parse(readFileSync(join(out, f), "utf-8")).querySelector('[data-tile-id="sname000000001"]')!;
      expect(name.querySelector(".hint")).toBeNull();
      expect(name.querySelector(".name-in")!.classList.contains("no-hint")).toBe(true);
      expect(name.querySelector(".hide-duck")).toBeTruthy();
    }
  });

  it("a tile on one layout only is hidden on the other; a tile on neither is not drawn", () => {
    const doc = page();
    // a tile on one layout is in that layout's grid only
    expect(doc.querySelectorAll('[data-tile-id="sdeskonly00001"]')).toHaveLength(1);
    expect(doc.querySelector('.tiles-d [data-tile-id="sdeskonly00001"]')!.querySelectorAll(".lay")).toHaveLength(1);
    expect(doc.querySelectorAll('[data-tile-id="sphoneonly0001"]')).toHaveLength(1);
    expect(doc.querySelector('.tiles-p [data-tile-id="sphoneonly0001"]')).not.toBeNull();
    expect(doc.querySelector('[data-tile-id="snowhere000001"]')).toBeNull();
  });

  it("no overflow and no hole at 390, 744, 820, 1024, 1366, 1440 and 1920 px, on / and /mm/ (ops/check_layout.js)", () => {
    let text = "";
    try {
      text = execFileSync(process.execPath, [join(WEB, "..", "ops", "check_layout.js"), out], { encoding: "utf-8", timeout: 400_000, stdio: "pipe" });
    } catch (e: any) {
      text = `${e.stdout ?? ""}${e.stderr ?? ""}`;
    }
    expect(text).not.toMatch(/overflow/);
    expect(text).toMatch(/layout ok/);
  }, 450_000);
});
