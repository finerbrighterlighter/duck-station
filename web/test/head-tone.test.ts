/**
 * Top bar follows the first block (decisions.md, 2026-12-03).
 *
 * Unit: headTone() is the colour of the row 1, column 1 tile per layout; a tile colour
 * change (desktop colour, phone colour) changes the bar colour of that layout only.
 * Build: a copy of the fixtures with the first tile turned navy; the board carries
 * data-head-d / data-head-p, every page's first block carries data-head, and
 * theme-color is the phone colour.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parse } from "node-html-parser";
import { FIXTURES_DIR, type Tile } from "../src/lib/pb";
import { headTone, homeBoard } from "../src/lib/tiles";
import { DARK_HEX, DARK_MEDIA, DESKTOP_MEDIA, headTones, PHONE_MEDIA, phoneTone, TONE_HEX, withThemeColor } from "../src/integrations/head-tone";

const WEB = resolve(__dirname, "..");

function tile(id: string, type: string, size: string, position: number, settings: Record<string, any> = {}): Tile {
  return { id, type, size, position, settings, label_mm: "", show_from: null, show_until: null, successor: "" } as any;
}
/** The top bar colour per layout (each LayoutBoard carries its own head). */
const heads = (b: ReturnType<typeof homeBoard>) => ({ desktop: b.desktop.head, phone: b.phone.head });
const board = (first: Record<string, any>) => [
  tile("first0000000001", "Text", "small", 10, { title: "Hi", text: "x", ...first }),
  tile("second000000001", "Clock", "small", 20, { timezone: "Asia/Bangkok", city: "BANGKOK" }),
  tile("third0000000001", "Works", "wide", 30),
];

/** The board with the first tile as two records, one per layout (`layout_name`), each with its own colour. */
const pair = (desktop: string, phone: string) => {
  const [first, ...rest] = board({});
  const own = (which: "desktop" | "phone", colour: string) =>
    ({ ...first, id: `${first.id.slice(0, -1)}${which === "desktop" ? "d" : "p"}`, layout_name: which, settings: { ...first.settings, colour } }) as Tile;
  return [own("desktop", desktop), own("phone", phone), ...rest];
};

describe("headTone", () => {
  it("follows the colour of the first tile in each layout", () => {
    for (const c of ["yellow", "navy", "light", "white"]) {
      const b = homeBoard(board({ colour: c }), [], new Date());
      expect(heads(b)).toEqual({ desktop: c, phone: c });
    }
  });

  it("a phone colour changes only the phone bar", () => {
    const b = homeBoard(pair("yellow", "white"), [], new Date());
    expect(heads(b)).toEqual({ desktop: "yellow", phone: "white" });
  });

  it("a phone colour of another darkness changes only the phone bar", () => {
    expect(heads(homeBoard(pair("yellow", "navy"), [], new Date()))).toEqual({ desktop: "yellow", phone: "navy" });
    expect(heads(homeBoard(pair("navy", "light"), [], new Date()))).toEqual({ desktop: "navy", phone: "light" });
  });

  it("each layout reads its own first tile", () => {
    const tiles = board({ colour: "navy" });
    // on the phone the Clock comes first
    (tiles[1] as any).layout = { phone: { position: 1, size: "small" }, desktop: { position: 20, size: "small" } };
    (tiles[1] as any).settings.colour = "yellow";
    const b = homeBoard(tiles, [], new Date());
    expect(heads(b)).toEqual({ desktop: "navy", phone: "yellow" });
  });

  it("an untinted full-bleed photo gives navy; an empty board white", () => {
    expect(headTone([tile("p", "MyPhoto", "small", 1, { src: "/x.webp" })], "desktop")).toBe("navy");
    expect(headTone([], "phone")).toBe("white");
  });

  it("theme-color takes the phone tone of the first block in <main>", () => {
    const html = '<head><meta name="theme-color" content="#FFFFFF"></head><body><header data-head="white"></header>'
      + '<main><div data-head-d="navy" data-head-p="yellow"></div></main>';
    expect(phoneTone(html)).toBe("yellow");
    expect(withThemeColor("<main></main>")).toBe("<main></main>");
  });

  it("theme-color: one meta when both layouts agree, two with width media when they differ", () => {
    const head = '<head><meta name="theme-color" content="#FFFFFF"></head>';
    const same = withThemeColor(head + '<main><section data-head="navy"></section></main>');
    expect(same).toContain(`<meta name="theme-color" content="${TONE_HEX.navy}">`);
    expect(same).not.toContain("media=");
    const html = head + '<main id="main"><div class="tiles" data-head-d="navy" data-head-p="yellow"></div></main>';
    expect(headTones(html)).toEqual({ phone: "yellow", desktop: "navy" });
    const out = withThemeColor(html);
    expect(out).toContain(`<meta name="theme-color" media="${PHONE_MEDIA}" content="${TONE_HEX.yellow}">`);
    expect(out).toContain(`<meta name="theme-color" media="${DESKTOP_MEDIA}" content="${TONE_HEX.navy}">`);
    expect(out.match(/name="theme-color"/g)).toHaveLength(2);
    // the media queries match the CSS breakpoint of the block tones
    const css = readFileSync(join(WEB, "src/styles/base.css"), "utf-8");
    expect(css).toContain(`@media ${DESKTOP_MEDIA}`);
    expect(css).toContain(`@media ${PHONE_MEDIA}`);
  });
});

describe("theme-color in dark mode (docs/plans/done/2026-12-05-dark-mode.md)", () => {
  const BASE_HEAD = `<head><meta name="theme-color" media="${DARK_MEDIA}" content="${DARK_HEX.white}"><meta name="theme-color" content="#FFFFFF"></head>`;
  const metas = (html: string) => [...html.matchAll(/<meta name="theme-color"(?: media="([^"]*)")? content="([^"]*)">/g)].map((m) => [m[1] ?? "", m[2]]);

  it("Base.astro writes the dark default first, and the dark hexes match dark.css", () => {
    const base = readFileSync(join(WEB, "src/layouts/Base.astro"), "utf-8");
    expect(base).toContain(`<meta name="theme-color" media="${DARK_MEDIA}" content="${DARK_HEX.white}" />`);
    expect(base.indexOf(DARK_MEDIA)).toBeLessThan(base.indexOf('<meta name="theme-color" content="#FFFFFF"'));
    const dark = readFileSync(join(WEB, "src/styles/dark.css"), "utf-8");
    expect(dark).toContain(`--white: ${DARK_HEX.white}`);
    expect(dark).toContain(`--grey: ${DARK_HEX.light}`);
  });

  it("dark.css stays out of the admin (its board look-alike reads tokens, base and tile CSS only) and out of print", () => {
    const vite = readFileSync(join(WEB, "../admin/vite.config.ts"), "utf-8");
    expect(vite).not.toContain("dark.css");
    expect(readFileSync(join(WEB, "src/styles/dark.css"), "utf-8")).toContain("@media screen and (prefers-color-scheme: dark)");
  });

  it("a white or light block gets its dark hex first; navy and yellow need no dark meta", () => {
    expect(metas(withThemeColor(BASE_HEAD + '<main><section data-head="white"></section></main>')))
      .toEqual([[DARK_MEDIA, DARK_HEX.white], ["", TONE_HEX.white]]);
    expect(metas(withThemeColor(BASE_HEAD + '<main><section data-head="light"></section></main>')))
      .toEqual([[DARK_MEDIA, DARK_HEX.light], ["", TONE_HEX.light]]);
    for (const t of ["navy", "yellow"]) {
      expect(metas(withThemeColor(BASE_HEAD + `<main><section data-head="${t}"></section></main>`))).toEqual([["", TONE_HEX[t]]]);
    }
  });

  it("layouts that differ: the dark meta of each layout that needs one, before the light ones", () => {
    const out = withThemeColor(BASE_HEAD + '<main><div data-head-d="white" data-head-p="yellow"></div></main>');
    expect(metas(out)).toEqual([
      [`${DESKTOP_MEDIA} and ${DARK_MEDIA}`, DARK_HEX.white],
      [PHONE_MEDIA, TONE_HEX.yellow], [DESKTOP_MEDIA, TONE_HEX.white],
    ]);
  });

  it("a page without a tone keeps both defaults", () => {
    expect(metas(withThemeColor(BASE_HEAD + "<main></main>"))).toEqual([[DARK_MEDIA, DARK_HEX.white], ["", "#FFFFFF"]]);
  });
});

describe("Safari 26 status-bar tint (CSS)", () => {
  const base = readFileSync(join(WEB, "src/styles/base.css"), "utf-8");
  const foot = readFileSync(join(WEB, "src/components/Footer.astro"), "utf-8");

  it("html and body paint the top bar colour; main paints white over it", () => {
    expect(base).toMatch(/html, body \{\s*background: var\(--bar-bg, var\(--white\)\);/);
    expect(base).toMatch(/main \{ display: flow-root; background: var\(--white\); \}/);
  });

  it("the bar colour variables sit on :root, so html sees them", () => {
    expect(base).not.toMatch(/body:has\(#main/);
    for (const t of ["yellow", "navy", "light", "white"]) {
      for (const a of ["data-head", "data-head-d", "data-head-p"]) expect(base).toContain(`:root:has(#main [${a}="${t}"])`);
    }
  });

  it("the footer paints its navy to the bottom of the screen without a coloured html (Bands, 2026-12-06)", () => {
    expect(foot).not.toMatch(/html:has\(\.site-foot\)/);
    expect(foot).toMatch(/box-shadow: 0 100vh 0 100vh var\(--navy-b\)/); // the light palette token (F7): navy in dark mode too
  });
});

describe("built pages", () => {
  let tmp = "";
  let out = "";
  const page = (p: string) => parse(readFileSync(join(out, p, "index.html"), "utf-8"));
  const theme = (p: string) => page(p).querySelector('meta[name="theme-color"]')!.getAttribute("content");

  beforeAll(() => {
    const base = join(WEB, "node_modules", ".htb-test");
    mkdirSync(base, { recursive: true });
    tmp = mkdtempSync(join(base, "head-tone-"));
    const fx = join(tmp, "fixtures");
    cpSync(FIXTURES_DIR, fx, { recursive: true, filter: (src) => !src.startsWith(join(FIXTURES_DIR, "files")) });
    symlinkSync(join(FIXTURES_DIR, "files"), join(fx, "files"));
    const tiles = JSON.parse(readFileSync(join(fx, "tiles.json"), "utf-8"));
    // the Name tile on both layouts (one record per layout) turns navy; the Name ticks (2026-12-12):
    // a role and a line that the owner turned off stay in the record, unseen
    for (const name of tiles.filter((t: any) => t.published?.type === "Name")) {
      name.published.settings = { ...name.published.settings, colour: "navy", line: "Hidden line", show_line: false, role: "Hidden role", show_role: false };
    }
    writeFileSync(join(fx, "tiles.json"), JSON.stringify(tiles));
    out = join(tmp, "dist");
    const env = { ...process.env, HTB_SOURCE: "fixtures", HTB_FIXTURES_DIR: fx, ASTRO_TELEMETRY_DISABLED: "1" };
    execFileSync(join(WEB, "node_modules/.bin/astro"), ["build", "--outDir", out], { cwd: WEB, env, stdio: "pipe", timeout: 280_000 });
  }, 300_000);

  afterAll(() => {
    if (tmp) rmSync(tmp, { recursive: true, force: true });
  });

  it("home: the board carries the first tile's colour per layout; theme-color follows the phone", () => {
    const tiles = page("/").querySelector(".boards[data-tiles]")!;
    expect(tiles.getAttribute("data-head-d")).toBe("navy");
    expect(tiles.getAttribute("data-head-p")).toBe("navy");
    expect(theme("/")).toBe(TONE_HEX.navy);
  });

  it("home: show_line and show_role off hide the line and the role line (2026-12-12)", () => {
    // the meta description may still fall back to the line (index.astro): only the board hides it
    const board = page("/").querySelector(".boards")!.toString();
    expect(page("/").querySelector(".t-Name h1")).toBeTruthy();
    expect(page("/").querySelector(".t-Name .line")).toBeNull();
    expect(board).not.toContain("Hidden line");
    expect(board).not.toContain("Hidden role");
  });

  it("other pages: the first block names its colour, and theme-color matches", () => {
    const want: [string, string][] = [["/works/", "navy"], ["/posts/", "navy"], ["/about/", "yellow"], ["/cv/", "navy"], ["/posts/a-phe-ein/", "yellow"]];
    for (const [p, tone] of want) {
      const first = page(p).querySelector("#main [data-head], #main [data-head-p]")!;
      expect(first.getAttribute("data-head") ?? first.getAttribute("data-head-p"), p).toBe(tone);
      expect(theme(p), p).toBe(TONE_HEX[tone]);
    }
  });
});
