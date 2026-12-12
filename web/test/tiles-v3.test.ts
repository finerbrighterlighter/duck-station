/**
 * v3 "OsloMet pass" (2026-12-03): free spans on a 12-column desktop grid and a
 * 2-column phone grid with half-row grid rows, the white colour and a phone colour,
 * and the Photo and Text tile types.
 *
 * Unit tests for src/lib/tiles.ts and src/lib/text-tile.ts, then one fixture build of
 * the approved v3 arrangement (English and Burmese home).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve as resolvePath } from "node:path";
import { parse, type HTMLElement } from "node-html-parser";
import { FIXTURES_DIR, type Tile, type TileFields, type TileSize, type TileSpan } from "../src/lib/pb";
import { asTile } from "../src/lib/tile-types";
import {
  arrange, bigCoverCounts, fillGaps, forLayout, homeBoard, placeTiles, resolve, slotOf, spanOf, standIns, tileColour, validSpan,
} from "../src/lib/tiles";
import { ROLE_STYLE } from "../src/lib/name-role";
import { inlineMd, isExternal, localHref, plainMd, safeHref, textParts, withCount } from "../src/lib/text-tile";

const WEB = resolvePath(__dirname, "..");
type Slot = { position: number; size: TileSize; span?: TileSpan };

/** `t` with other settings (a test's stored record of the same type). */
const withSettings = <T extends Tile>(t: T, settings: T["settings"]): T => ({ ...t, settings });

let n = 0;
function tile(type: string, desktop: Slot, phone: Slot, extra: Partial<TileFields> & { settings?: Record<string, unknown> } = {}): Tile {
  n += 1;
  return asTile({
    id: extra.id ?? `v3t${n}`, collectionId: "pbc_tiles", collectionName: "tiles", published_at: null,
    type, size: desktop.size, position: desktop.position, layout: { desktop, phone },
    settings: {}, label_mm: "", show_from: null, show_until: null, successor: "", ...extra,
  });
}

/** More for a V3 row: its text per language, and the settings of a phone record of its own (a phone colour). */
type V3More = { i18n?: TileFields["i18n"]; phone?: Record<string, any> };
/** The approved v3 board: [id, type, desktop slot, phone slot, settings, more]. */
const V3: [string, string, Slot, Slot, Record<string, any>, V3More?][] = [
  ["v3name000000001", "Name", { position: 10, size: "large", span: { cols: 5, rows: 2 } }, { position: 1, size: "large", span: { cols: 2, rows: 2 } },
    { name: "Htun Teza", line: "I check when hospital records can answer an epidemiology question, and when they cannot.",
      role: "  Graduate Research Assistant,\n  <b>Mahidol</b> University  " }],
  ["v3me0000000001a", "MyPhoto", { position: 20, size: "large", span: { cols: 7, rows: 2 } }, { position: 5, size: "small", span: { cols: 1, rows: 1.5 } },
    { src: "/docs/home/me.webp", alt: "", tint: "navy", tint_strength: "texture", focus: "50% 38%" }],
  ["v3works00000001", "Text", { position: 30, size: "large", span: { cols: 7, rows: 1.5 } }, { position: 2, size: "large", span: { cols: 2, rows: 1.5 } },
    { title: "Works", text: "{count} papers, talks and a dissertation.", href: "/works/", link_on: "tile", feed: "works", colour: "white" }, { i18n: { mm: { title: "စာတမ်းများ" } } }],
  ["v3posts00000001", "Text", { position: 40, size: "large", span: { cols: 5, rows: 1.5 } }, { position: 4, size: "large", span: { cols: 1, rows: 1.5 } },
    { title: "Posts", href: "/posts/", feed: "posts", colour: "yellow" }],
  ["v3leaf000000001", "MyPhoto", { position: 50, size: "large", span: { cols: 8, rows: 2 } }, { position: 6, size: "wide", span: { cols: 2, rows: 1.5 } },
    { style: "bleed", src: "/docs/home/leaf.webp", alt: "A yellow leaf held up in a temple garden", caption: "Photo: Htun Teza, Unsplash", caption_href: "https://unsplash.com/@finerbrighterlighter" }],
  ["v3next000000001", "NextStop", { position: 60, size: "wide", span: { cols: 4, rows: 1 } }, { position: 3, size: "wide", span: { cols: 2, rows: 1 } },
    { place: "TRONDHEIM", when: "JAN 2027", status: "Boarding soon", colour: "navy" }],
  ["v3listen0000001", "Listening", { position: 70, size: "wide", span: { cols: 4, rows: 1 } }, { position: 7, size: "wide", span: { cols: 2, rows: 1 } },
    { colour: "yellow" }, { phone: { colour: "white" } }],
  ["v3watch00000001", "Watching", { position: 80, size: "large", span: { cols: 5, rows: 2 } }, { position: 9, size: "tall", span: { cols: 1, rows: 2 } },
    { view: "big", colour: "white" }],
  ["v3read000000001", "Reading", { position: 90, size: "large", span: { cols: 7, rows: 2 } }, { position: 8, size: "large", span: { cols: 2, rows: 2 } },
    { view: "big", colour: "navy" }],
  ["v3about00000001", "Text", { position: 100, size: "wide", span: { cols: 4, rows: 1 } }, { position: 10, size: "tall", span: { cols: 1, rows: 2 } },
    { title: "About", text: "A dentist from Yangon, a data researcher in Bangkok.", href: "/about/", colour: "navy" }],
  ["v3blood00000001", "Text", { position: 110, size: "wide", span: { cols: 8, rows: 1 } }, { position: 11, size: "wide", span: { cols: 2, rows: 1 } },
    { title: "Blood donation", text: "Where to give blood in Bangkok and Yangon.", href: "/blood/", colour: "yellow" }, { i18n: { mm: { title: "သွေးလှူ", text: "သွေးလှူရာနေရာများ" } } }],
];
/** The id of the phone record that goes with record `id` ("v3listen0000001" → "v3listenphone01"). */
const phoneId = (id: string) => `${id.slice(0, 8)}phone${id.slice(13)}`;
/**
 * The V3 rows as records: one record on both layouts, or, for a row with phone settings, one
 * record per layout (`layout_name`), each with its own settings.
 */
function v3Records<R>(make: (id: string, type: string, d: Slot, p: Slot, settings: Record<string, any>, more: Partial<TileFields>) => R): R[] {
  return V3.flatMap(([id, type, d, p, settings, more]) => {
    const i18n = more?.i18n ? { i18n: more.i18n } : {};
    if (!more?.phone) return [make(id, type, d, p, settings, i18n)];
    return [
      make(id, type, d, p, settings, { ...i18n, layout_name: "desktop", layout: { desktop: d } }),
      make(phoneId(id), type, p, p, more.phone, { ...i18n, layout_name: "phone", layout: { phone: p } }),
    ];
  });
}
const v3Tiles = () => v3Records((id, type, d, p, settings, more) => tile(type, d, p, { id, settings, ...more }));

describe("free spans", () => {
  it("validSpan keeps whole columns in range and rows in steps of 0.5", () => {
    expect(validSpan({ cols: 7, rows: 1.5 }, "desktop")).toEqual({ cols: 7, rows: 1.5 });
    expect(validSpan({ cols: 13, rows: 1 }, "desktop")).toBeUndefined();
    expect(validSpan({ cols: 3, rows: 1 }, "phone")).toBeUndefined();
    expect(validSpan({ cols: 2, rows: 1.25 }, "phone")).toBeUndefined();
    expect(validSpan({ cols: 2, rows: 0 }, "phone")).toBeUndefined();
    expect(validSpan({ cols: 2.5, rows: 1 }, "desktop")).toBeUndefined();
    expect(validSpan(null, "desktop")).toBeUndefined();
  });

  it("spanOf: a free span wins, else the size gives 3 grid columns per board column (1 on the phone) and 2 grid rows per row", () => {
    const t = tile("Duck", { position: 1, size: "large", span: { cols: 7, rows: 1.5 } }, { position: 1, size: "tall" });
    expect(spanOf(t, "desktop")).toEqual({ w: 7, h: 3 });
    expect(spanOf(t, "phone")).toEqual({ w: 1, h: 4 });
    const old = { ...t, layout: null };
    expect(spanOf(old, "desktop")).toEqual({ w: 6, h: 4 });
    expect(slotOf(t, "desktop").span).toEqual({ cols: 7, rows: 1.5 });
    expect(slotOf(t, "phone").span).toBeUndefined();
  });

  it("the v3 board packs with no hole at both widths, in the approved places", () => {
    const tiles = v3Tiles();
    const desk = placeTiles(arrange(tiles, "desktop"), 4);
    expect(desk.cols).toBe(12);
    expect(desk.grid.every((r) => r.every(Boolean))).toBe(true);
    expect(desk.grid.length).toBe(17); // 8.5 board rows
    const at = (id: string) => desk.places.find((p) => p.tile.id === id)!;
    expect([at("v3leaf000000001").row, at("v3leaf000000001").col]).toEqual([7, 0]);
    expect([at("v3next000000001").row, at("v3next000000001").col]).toEqual([7, 8]);
    expect([at("v3listen0000001").row, at("v3listen0000001").col]).toEqual([9, 8]);
    expect([at("v3blood00000001").row, at("v3blood00000001").col]).toEqual([15, 4]);
    const phone = placeTiles(arrange(tiles, "phone"), 2);
    expect(phone.grid.every((r) => r.every(Boolean))).toBe(true);
    const ph = (id: string) => phone.places.find((p) => p.tile.id === id)!;
    expect([ph("v3posts00000001").col, ph("v3me0000000001a").col, ph("v3posts00000001").row]).toEqual([0, 1, ph("v3me0000000001a").row]);
    expect(fillGaps(arrange(tiles, "desktop"), 4)).toHaveLength(arrange(tiles, "desktop").length);
    expect(fillGaps(arrange(tiles, "phone"), 2)).toHaveLength(arrange(tiles, "phone").length);
  });

  it("fillGaps closes every hole with spans, without growing the board", () => {
    let seed = 7;
    const rand = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
    for (let run = 0; run < 300; run++) {
      const count = 1 + Math.floor(rand() * 10);
      const tiles = Array.from({ length: count }, (_, i) => tile("Duck",
        { position: i, size: "small", span: { cols: 1 + Math.floor(rand() * 12), rows: (1 + Math.floor(rand() * 6)) / 2 } },
        { position: i, size: "small", span: { cols: 1 + Math.floor(rand() * 2), rows: (1 + Math.floor(rand() * 4)) / 2 } }));
      for (const [cols, which] of [[4, "desktop"], [2, "phone"]] as const) {
        const board = arrange(tiles, which);
        const rows = placeTiles(board, cols).grid.length;
        const filled = fillGaps(board, cols);
        const { grid } = placeTiles(filled, cols);
        expect(grid.length).toBe(rows);
        for (const row of grid) expect(row.every(Boolean)).toBe(true);
        for (const f of filled.slice(board.length)) {
          const s = spanOf(f, which);
          expect(s.w).toBeLessThanOrEqual(which === "desktop" ? 3 : 1);
          expect(s.h).toBeLessThanOrEqual(2);
        }
      }
    }
  });

  it("a stand-in Duck keeps the dated tile's spans", () => {
    const dated = tile("NextStop", { position: 1, size: "wide", span: { cols: 4, rows: 1 } }, { position: 1, size: "wide" },
      { id: "d", show_until: "2030-01-01T00:00:00.000Z" });
    const [w] = standIns([dated], [dated]);
    expect(spanOf(w.tile, "desktop")).toEqual({ w: 4, h: 2 });
  });

  it("a successor stands in its predecessor's place with its own spans", () => {
    const old = tile("NextStop", { position: 5, size: "wide", span: { cols: 4, rows: 1 } }, { position: 2, size: "wide" },
      { id: "o", show_until: "2026-01-01T00:00:00.000Z", successor: "s" });
    const next = tile("WorkingOn", { position: 99, size: "wide", span: { cols: 4, rows: 1 } }, { position: 9, size: "wide" }, { id: "s" });
    const [shown] = resolve([old, next], new Date("2027-01-01T00:00:00Z"));
    expect(shown.id).toBe("s");
    expect(slotOf(shown, "desktop")).toEqual({ position: 5, size: "wide", span: { cols: 4, rows: 1 } });
  });
});

describe("v3 colours", () => {
  it("white is a colour; each layout's record has its own colour", () => {
    const l = tile("Listening", { position: 1, size: "wide" }, { position: 1, size: "wide" }, { settings: { colour: "white" } });
    expect(tileColour(forLayout(l, "desktop"))).toBe("white");
    expect(tileColour(forLayout(withSettings(l, { colour: "navy" }), "phone"))).toBe("navy");
    expect(forLayout(l, "phone").settings).toEqual({ colour: "white" });
    // an untinted full-bleed Photo stays "photo"; a tinted one takes its colour
    const ph = tile("MyPhoto", { position: 1, size: "small" }, { position: 1, size: "small" });
    expect(tileColour(forLayout(ph, "phone"))).toBe("photo");
    expect(tileColour(forLayout(withSettings(ph, { tint: "navy", colour: "yellow" }), "phone"))).toBe("yellow");
  });

  it("a Photo without a tint is \"photo\"; a tinted Photo is navy", () => {
    const ph = tile("MyPhoto", { position: 1, size: "small" }, { position: 1, size: "small" });
    expect(tileColour(ph)).toBe("photo");
    expect(tileColour(withSettings(ph, { tint: "navy" }))).toBe("navy");
  });
});

describe("big covers", () => {
  it("count follows the tile width; Show picks fewer", () => {
    const w = tile("Watching", { position: 1, size: "large", span: { cols: 5, rows: 2 } }, { position: 1, size: "tall", span: { cols: 1, rows: 2 } }, { settings: { view: "big" } });
    expect(bigCoverCounts(w)).toEqual({ d: 2, p: 1, n: 2 });
    const r = tile("Reading", { position: 1, size: "large", span: { cols: 7, rows: 2 } }, { position: 1, size: "large", span: { cols: 2, rows: 2 } });
    expect(bigCoverCounts(r)).toEqual({ d: 3, p: 3, n: 3 });
    expect(bigCoverCounts(withSettings(r, { count: 1 }))).toEqual({ d: 1, p: 1, n: 1 });
    expect(bigCoverCounts(r, "desktop")).toEqual({ d: 3, p: 0, n: 3 });
  });
});

describe("text tile rules", () => {
  it("inlineMd: links, emphasis, line breaks, escaped HTML, unsafe links dropped", () => {
    expect(inlineMd("Hi **there**\n*you* and _me_")).toBe("Hi <strong>there</strong><br><em>you</em> and <em>me</em>");
    expect(inlineMd("<b>x</b> & y")).toBe("&lt;b&gt;x&lt;/b&gt; &amp; y");
    expect(inlineMd("[Works](/works/) or [site](https://example.org/?a=1&b=2)")).toBe(
      '<a href="/works/">Works</a> or <a href="https://example.org/?a=1&amp;b=2" rel="noopener">site</a>');
    expect(inlineMd("[x](javascript:alert)")).toBe("x");
    expect(inlineMd("[Works](/works/)", { links: false })).toBe("Works");
    expect(plainMd("**A** [b](/c/) _d_")).toBe("A b d");
  });

  it("safeHref, isExternal and localHref", () => {
    expect(safeHref("/about/")).toBe("/about/");
    expect(safeHref("javascript:x")).toBe("");
    expect(safeHref("//x.org/")).toBe("https://x.org/");
    expect(isExternal("https://a.b/")).toBe(true);
    expect(isExternal("/a/")).toBe(false);
    expect(localHref("/about/", "my")).toBe("/mm/about/");
    expect(localHref("/works/x/", "my")).toBe("/works/x/");
    expect(localHref("/about/", "en")).toBe("/about/");
  });

  it("textParts: empty is a padder with no link", () => {
    const pad = textParts({ href: "/x/" });
    expect(pad.empty).toBe(true);
    expect(pad.tileLink).toBeUndefined();
    const none = textParts({ title: "A", text: "b" });
    expect(none.tileLink ?? none.titleLink ?? none.textLink).toBeUndefined();
  });

  it("textParts on /mm/: the Burmese fields, else the English title and no text", () => {
    expect(textParts({ title: "A", text: "b" }, "my", { title: "က", text: "ခ" })).toMatchObject({ title: "က", text: "ခ" });
    const p = textParts({ title: "A", text: "b", href: "/blood/" }, "my");
    expect(p).toMatchObject({ title: "A", titleLang: "en", text: "", tileLink: { href: "/mm/blood/" } });
  });

  it("withCount fills {count}", () => {
    expect(withCount("{count} works", 1600)).toBe("1,600 works");
  });
});

// ------------------------------------------------------------------ fixture build

let tmp = "";
let out = "";
const page = (url = "/"): HTMLElement => parse(readFileSync(join(out, url, "index.html"), "utf-8"));
/** A tile in the desktop grid (default) or the phone grid. */
const byId = (doc: HTMLElement, id: string, w: "d" | "p" = "d") => doc.querySelector(`.tiles-${w} [data-tile-id="${id}"]`)!;

function rec(id: string, type: string, desktop: Slot, phone: Slot, settings: Record<string, any> = {}, more: Partial<TileFields> = {}) {
  const fields = {
    type, size: desktop.size, position: desktop.position, layout: { desktop, phone }, settings, label_mm: "",
    show_from: null, show_until: null, successor: "", ...more,
  };
  return { id, collectionId: "pbc_tiles", collectionName: "tiles", published: fields, ...fields, pending: false, unpublish: false };
}

/** A full-row Text tile as two records: `desktop` colour on desktop, navy on the phone. */
function flip(id: string, dpos: number, ppos: number, settings: Record<string, any>, desktop: string) {
  const d: Slot = { position: dpos, size: "small", span: { cols: 12, rows: 0.5 } };
  const p: Slot = { position: ppos, size: "wide", span: { cols: 2, rows: 1 } };
  return [
    rec(id, "Text", d, p, { ...settings, colour: desktop }, { layout_name: "desktop", layout: { desktop: d } }),
    rec(phoneId(id), "Text", p, p, { ...settings, colour: "navy" }, { layout_name: "phone", layout: { phone: p } }),
  ];
}

beforeAll(() => {
  const base = join(WEB, "node_modules", ".htb-test");
  mkdirSync(base, { recursive: true });
  tmp = mkdtempSync(join(base, "v3-"));
  const fx = join(tmp, "fixtures");
  cpSync(FIXTURES_DIR, fx, { recursive: true, filter: (src) => !src.startsWith(join(FIXTURES_DIR, "files")) });
  symlinkSync(join(FIXTURES_DIR, "files"), join(fx, "files"));
  const tiles = [
    ...v3Records(rec),
    // extra Text tiles for the link targets (desktop: one more 12-column row; phone: one row)
    rec("v3padder0000001", "Text", { position: 120, size: "small", span: { cols: 3, rows: 1 } }, { position: 12, size: "small", span: { cols: 1, rows: 1 } }, { colour: "navy", href: "/x/" }),
    rec("v3ttitle0000001", "Text", { position: 130, size: "small", span: { cols: 3, rows: 1 } }, { position: 13, size: "small", span: { cols: 1, rows: 1 } },
      { title: "Hello", text: "See [the CV](/cv/).", title_href: "https://example.org/", link_on: "tile", colour: "yellow" }),
    rec("v3ttext00000001", "Text", { position: 140, size: "small", span: { cols: 6, rows: 1 } }, { position: 14, size: "wide", span: { cols: 2, rows: 1 } },
      { text: "Only *text* here, see [x](/x/)", text_href: "/posts/", link_on: "tile", colour: "white" }),
    // an instant print of a fixed image: landscape on desktop (12 x 1), portrait on the phone (1 x 2), beside a padder
    rec("v3instant000001", "MyPhoto", { position: 150, size: "wide", span: { cols: 12, rows: 1 } }, { position: 15, size: "tall", span: { cols: 1, rows: 2 } },
      { style: "instant", src: "/docs/home/leaf.webp", alt: "A leaf", caption: "Photo: Htun Teza, Unsplash", caption_href: "https://unsplash.com/@finerbrighterlighter" }),
    rec("v3pad2000000001", "Text", { position: 160, size: "small", span: { cols: 12, rows: 0.5 } }, { position: 16, size: "tall", span: { cols: 1, rows: 2 } }, {}),
    // colours per layout: yellow on desktop, navy on the phone (a full row in both layouts)
    // three full rows: yellow, white and light on desktop, all navy on the phone
    // (one record per layout, each with its own colour)
    ...flip("v3flip000000001", 170, 17, { title: "Flip", text: "Yellow on desktop, navy on the phone." }, "yellow"),
    ...flip("v3flip000000002", 180, 18, { title: "Flip 2" }, "white"),
    ...flip("v3flip000000003", 190, 19, { title: "Flip 3" }, "light"),
  ];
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

describe("built v3 board", () => {
  it("Name role line (2026-12-12): bold under the line in both grids, trimmed, a new line as a space, plain text", () => {
    const doc = page();
    for (const w of ["d", "p"] as const) {
      const name = byId(doc, "v3name000000001", w);
      const role = name.querySelector("p.role")!;
      expect(role.previousElementSibling!.classList.contains("line")).toBe(true);
      expect(role.getAttribute("style")).toBe(ROLE_STYLE);
      expect(role.text).toBe("Graduate Research Assistant, <b>Mahidol</b> University");
      expect(role.querySelector("b")).toBeNull();
    }
  });

  it("each tile carries its spans per layout; the home bar is yellow", () => {
    const doc = page();
    expect(byId(doc, "v3works00000001").getAttribute("style")).toBe("--w:7;--h:3");
    expect(byId(doc, "v3works00000001", "p").getAttribute("style")).toBe("--w:2;--h:3");
    expect(byId(doc, "v3leaf000000001").getAttribute("style")).toBe("--w:8;--h:4");
    expect(byId(doc, "v3leaf000000001", "p").getAttribute("style")).toBe("--w:2;--h:3");
    expect(doc.querySelector("header.bar")!.classList.contains("bar-home")).toBe(true);
    expect(doc.querySelectorAll(".tiles > .tile.filler")).toHaveLength(0);
  });

  it("a phone colour of another darkness: c-yellow in the desktop grid, c-navy in the phone grid", () => {
    expect(byId(page(), phoneId("v3listen0000001"), "p").classList.contains("c-white")).toBe(true);
    expect(byId(page(), "v3flip000000001").classList.contains("c-yellow")).toBe(true);
    expect(byId(page(), phoneId("v3flip000000001"), "p").classList.contains("c-navy")).toBe(true);
    // one colour class per copy, no phone-colour or darkness classes
    for (const w of ["d", "p"] as const) {
      const about = byId(page(), "v3about00000001", w);
      expect(about.getAttribute("class")!.split(/\s+/).filter((c) => /^(c|cp|dk)-/.test(c))).toEqual(["c-navy"]);
    }
  });

  it("the CSS turns each colour class into the text colour of its layout", () => {
    const css = readdirSync(join(out, "_astro")).filter((f) => f.endsWith(".css")).map((f) => readFileSync(join(out, "_astro", f), "utf-8")).join("\n");
    const flat = css.replace(/\s+/g, "");
    // one colour class per tile; each grid's copy has its own layout's colour
    expect(flat).toMatch(/\.tile\.c-yellow\{--t-bg:var\(--yellow\);--t-fg:var\(--navy\)/);
    expect(flat).toMatch(/\.tile\.c-navy,\.tile\.c-photo\{--t-bg:var\(--navy\);--t-fg:var\(--white\);--t-hi:var\(--white\)/);
    expect(flat).not.toMatch(/\.cp-(navy|yellow|light|white)/);
    expect(flat).toMatch(/\.tile\{background:var\(--t-bg\);color:var\(--t-fg\)\}/);
    expect(flat).not.toContain(".on-dark .v");
  });

  it("Photo: the stored image fills the tile; tint and caption; decorative without alt text", () => {
    const doc = page();
    const me = byId(doc, "v3me0000000001a");
    // My photo (split 2026-12-05): the tile links to About, so it is not hidden; the image is decorative
    expect(me.getAttribute("aria-hidden")).toBeUndefined();
    expect(me.querySelector("a.stretch.ph-about")!.getAttribute("href")).toBe("/about/");
    expect(me.classList.contains("c-navy")).toBe(true);
    const img = me.querySelector("img.ph-img")!;
    expect(img.getAttribute("src")).toBe("/docs/home/me.webp");
    expect(img.getAttribute("alt")).toBe("");
    expect(img.classList.contains("ph-tint")).toBe(true);
    expect(img.classList.contains("ph-tint-texture")).toBe(true); // tint_strength
    expect(img.getAttribute("style")).toBe("object-position:50% 38%");
    const leaf = byId(doc, "v3leaf000000001");
    expect(leaf.getAttribute("aria-hidden")).toBeFalsy();
    expect(leaf.querySelector("img")!.getAttribute("alt")).toBe("A yellow leaf held up in a temple garden");
    // My photo (2026-12-05): the caption is plain text; the tile links to About
    const cap = leaf.querySelector(".ph-cap")!;
    expect(cap.text.trim()).toBe("Photo: Htun Teza, Unsplash");
    expect(cap.querySelector("a")).toBeNull();
    expect(leaf.querySelectorAll("a").map((a) => a.getAttribute("href"))).toEqual(["/about/"]);
  });

  it("Text: link on the whole tile, on the title, on the text; an empty tile is a padder", () => {
    const doc = page();
    const about = byId(doc, "v3about00000001");
    const a = about.querySelector("h2.tx-title a.stretch")!;
    expect(a.getAttribute("href")).toBe("/about/");
    expect(a.querySelector(".sign")!.text).toBe("About");
    // desktop (wide) and phone (tall) sizes differ: one copy per grid, one link in each
    for (const w of ["d", "p"] as const) {
      const lays = byId(doc, "v3about00000001", w).querySelectorAll(".lay");
      expect(lays).toHaveLength(1);
      expect(lays[0].querySelectorAll("a")).toHaveLength(1);
    }

    const pad = byId(doc, "v3padder0000001");
    expect(pad.getAttribute("aria-hidden")).toBe("true");
    expect(pad.querySelectorAll("a, button, [tabindex]")).toHaveLength(0);
    expect(pad.querySelector(".tx")).toBeNull();

    const t = byId(doc, "v3ttitle0000001");
    const ta = t.querySelector("h2.tx-title a")!;
    expect(ta.getAttribute("href")).toBe("https://example.org/");
    expect(ta.getAttribute("rel")).toBe("noopener");
    expect(ta.classList.contains("stretch")).toBe(false);
    expect(t.querySelector(".tx-text a")!.getAttribute("href")).toBe("/cv/");

    const x = byId(doc, "v3ttext00000001");
    const xa = x.querySelector(".tx-text > a")!;
    expect(xa.getAttribute("href")).toBe("/posts/");
    expect(xa.innerHTML).toBe("Only <em>text</em> here, see x"); // no link inside a link
    expect(x.querySelector("h2")).toBeNull();
  });

  it("Text feeds: the works count and a featured work; the newest post", () => {
    const doc = page();
    const works = byId(doc, "v3works00000001");
    expect(works.querySelector(".tx-text")!.text).toMatch(/^\d+ papers, talks and a dissertation\.$/);
    expect(works.querySelector(".tx-more a")!.text).toMatch(/^Featured: /);
    const posts = byId(doc, "v3posts00000001");
    expect(posts.querySelector(".tx-text a.above")!.getAttribute("href")).toMatch(/^\/posts\//);
    expect(posts.querySelector(".tx-more")!.text).toMatch(/\d{4}$/);
  });

  it("instant photo: the white tile is the frame, its shape per layout, the caption linked in the chin", () => {
    const t = byId(page(), "v3instant000001");
    expect(t.classList.contains("c-white")).toBe(true);
    const fig = t.querySelector("figure.ph-frame")!;
    expect(fig.classList.contains("ph-od-l")).toBe(true);
    const figP = byId(page(), "v3instant000001", "p").querySelector("figure.ph-frame")!;
    expect(figP.classList.contains("ph-op-p")).toBe(true);
    expect(fig.querySelector(".ph-window img")!.getAttribute("alt")).toBe("A leaf");
    expect(fig.querySelector("figcaption.ph-note")!.text.trim()).toBe("Photo: Htun Teza, Unsplash");
    expect(t.querySelector("a.ph-about")!.getAttribute("href")).toBe("/about/");
  });

  it("big covers: the list carries the poster count per layout", () => {
    // desktop (large) and phone (tall) copies
    const d = byId(page(), "v3watch00000001").querySelector("ul.covers")!;
    const p = byId(page(), "v3watch00000001", "p").querySelector("ul.covers")!;
    expect(d.getAttribute("data-dn")).toBe("2");
    expect(p.getAttribute("data-pn")).toBe("1");
    expect(d.getAttribute("style")).toBe("--nd:2;--np:1");
    const r = byId(page(), "v3read000000001").querySelector("ul.covers")!;
    const rp = byId(page(), "v3read000000001", "p").querySelector("ul.covers")!;
    expect([r.getAttribute("data-dn"), rp.getAttribute("data-pn")]).toEqual(["3", "3"]);
    expect(byId(page(), "v3watch00000001").querySelector(".cov-big")).not.toBeNull();
  });

  it("the Burmese home: Burmese title and text where set, else the English title and no text; links to /mm/", () => {
    const doc = page("/mm/");
    const blood = byId(doc, "v3blood00000001");
    const plain = (s: string) => s.replace(/[\s\u200b]/g, ""); // the build wraps Burmese syllables
    expect(plain(blood.querySelector("h2")!.text)).toBe("သွေးလှူ");
    expect(plain(blood.querySelector(".tx-text")!.text)).toBe("သွေးလှူရာနေရာများ");
    expect(blood.querySelector("a.stretch")!.getAttribute("href")).toBe("/mm/blood/");
    const about = byId(doc, "v3about00000001");
    expect(about.querySelector("h2")!.getAttribute("lang")).toBe("en");
    expect(about.querySelector(".tx-text")).toBeNull();
    expect(doc.querySelector("header.bar")!.classList.contains("bar-home")).toBe(true);
  });

  it("homeBoard gives the v3 board no fillers at either width", () => {
    const b = homeBoard(v3Tiles(), [], new Date());
    expect(b.desktop.fill).toHaveLength(0);
    expect(b.phone.fill).toHaveLength(0);
  });
});
