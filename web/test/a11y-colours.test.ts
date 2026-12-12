/**
 * Accessibility at both widths for every tile colour (2026-12-03).
 *
 * The publish a11y check (ops/a11y.js) runs pa11y (axe + htmlcs) at phone width (390 px)
 * and desktop width (1440 px). The tile colours are independent per layout, so each tile
 * type gets 4 tiles here: one per desktop colour (yellow, navy, light, white), each with
 * another colour on the phone. Across the 4 tiles every type shows every colour in both
 * layouts. The board is built from the fixtures with a now.json beside it (the Listening
 * and cover tiles fill from it in the browser), and the a11y script must report 0 errors
 * on "/" at both widths. The only ignores are the ones in a11y.js (Mermaid SVG text, KaTeX).
 * Step 3 (2026-12-04): every named view (Clock, Working on, covers) and every option that changes
 * the markup is on the board too, in every colour. Step 5: Three cities, Countdown, Daylight
 * (also a polar day) and Cited by. Working hours (2026-12-04): every view (clock at one and two rows),
 * at work and a day off.
 * Red dot (2026-12-04): Listening, Top artist, Watching, Reading and a Countdown on its day show the dot.
 * Top artist, 2026-12-04: both views, the quiet line. Reading with manga, books and audiobooks
 * mixed (kind marks; a book and an audiobook text row; the Strip badge; the one-item kind label).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve as resolvePath } from "node:path";
import { parse } from "node-html-parser";
import { FIXTURES_DIR } from "../src/lib/pb";
import { addTilesAData } from "./tiles-a-fixtures";
import { addContactData } from "./contact-fixtures";
import registry from "../src/components/tiles/registry.json";

const WEB = resolvePath(__dirname, "..");
const COLOURS = ["yellow", "navy", "light", "white"] as const;
/** desktop and phone columns per copy: 6 / 2, 3 / 1, 4 / 1, 6 / 2 */
const SPANS = [[6, 2], [3, 1], [4, 1], [6, 2]];
const PHONE_OF: Record<string, string> = { yellow: "navy", navy: "light", light: "white", white: "yellow" };

/** The build's time (the a11y board builds with the real clock): the red dots show (decisions "Red dot"). */
const TODAY_AT = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
const cover = (n: number, kind: string) => ({ at: TODAY_AT,
  href: `https://example.org/${kind}/${n}`, image: "/duck_mascot.svg", alt: `${kind} ${n}`, title: `A ${kind} title ${n}`, meta: `Episode ${n}`,
});
const NOW_DOC = {
  version: 1, updated_at: "2026-12-03T10:00:00Z",
  // red dot (2026-12-04): a song playing now, so Listening and Top artist show the dot in every colour
  listening: { ok: true, fetched_at: TODAY_AT, data: { track: "The End of the World", artist: "Skeeter Davis", now_playing: true } },
  watching: { ok: true, fetched_at: "2026-12-03T10:00:00Z", data: { items: [1, 2, 3, 4].map((n) => cover(n, "show")) } },
  reading: { ok: true, fetched_at: "2026-12-03T10:00:00Z", data: { items: [1, 2, 3, 4].map((n) => cover(n, "book")) } },
  photos: { ok: true, fetched_at: "2026-12-03T10:00:00Z", data: { items: [1, 2, 3, 4].map((n) => ({ ...cover(n, "photo"), raw: "/duck_mascot.svg", width: 400, height: 400, date: "2026-04-30", loc: "" })) } },
  top_artists: { ok: true, fetched_at: "2026-12-03T10:00:00Z", data: { source: "koito", href: "https://example.org/music",
    week: [1, 2, 3, 4, 5].map((n) => ({ name: `Artist ${n}`, count: 50 - n, href: `https://example.org/artist/${n}`, image: "/duck_mascot.svg" })),
    month: [], year: [{ name: "Year artist", count: 900, href: "https://example.org/artist/9" }] } },
};
// tiles B (2026-12-05): every section fresh at the real clock; the F1 sessions ahead of it
const inH = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString().replace(/\.\d{3}Z$/, "Z");
const fresh = (data: unknown) => ({ ok: true, fetched_at: TODAY_AT, data });
Object.assign(NOW_DOC, {
  climate: fresh({ bangkok: { t: 35, cond: "partly" }, trondheim: { t: -14, cond: "sleet" }, gap: 49 }),
  air: fresh({ "Asia/Bangkok": { aqi: 169, band: "unhealthy", pol: "PM2.5", at: TODAY_AT } }),
  fx: fresh({ rate: 3.43, week: 3.47, pct: 1.3, dir: "down", date: TODAY_AT.slice(0, 10) }),
  f1: fresh({ race: "São Paulo Grand Prix of Very Long Names", season: 2026, round: 21, sessions: [{ k: "sq", t: inH(30) }, { k: "race", t: inH(80) }],
    state: "on", gap_days: null, next: { k: "sq", t: inH(30), in_n: 30, in_u: "h", at: { "Asia/Bangkok": { w: "Wed 23:59" }, "Europe/Oslo": { w: "Wed 17:59" } } } }),
  mlb: fresh({ season: 2026, phase: "regular", spring: null, opening: null, spring_days: null, opening_days: null,
    teams: { LAD: { w: 101, l: 61, rank: 1, div: "NL West", gb: "-", last: { opp: "ATH", us: 12, them: 10, home: true, date: TODAY_AT.slice(0, 10), res: "W" } } } }),
  research: fresh({ title: "A very long title of a preprint about conditional average treatment effects in registries, with missing data and many more words than fit", url: "https://example.org/paper", source: "medRxiv · Epi", date: TODAY_AT.slice(0, 10) }),
  bots: fresh({ week: 123456, days: 7, more: true }),
  photo_reach: fresh({ views: 21345678, downloads: 142110, views_s: "21.3M", downloads_s: "142.1K", href: "https://example.org/photos" }),
});
// Reading with books and audiobooks (2026-12-04): an audiobook with a cover, text rows (no cover, no
// link) for a book and an audiobook, then the manga, as the merged list draws them
NOW_DOC.reading.data.items.unshift(
  { source: "audiobook", href: "", image: "/duck_mascot.svg", alt: "Cover: An audiobook", title: "An audiobook title", meta: "45 % listened · An author" } as any,
  { source: "book", href: "", image: "", alt: "Cover: A book", title: "A book in progress", meta: "35 % · An author" } as any,
  { source: "audiobook", href: "", image: "", alt: "Cover: No cover", title: "An audiobook without a cover", meta: "3 % listened · Another author" } as any,
);

/** [type, settings, desktop rows, phone rows]. The 4 copies of a type take different widths
 *  (SPANS), so text and split-flaps show at their small and their large sizes. */
const TYPES: [string, Record<string, any>, number, number][] = [
  ["Name", { name: "Htun Teza", line: "I check when hospital records can answer an epidemiology question, and when they cannot.", hint: "Something on this page is looking at you." }, 2, 2],
  ["Works", { count: 3 }, 2, 2],
  ["FeaturedPaper", { work: "o7pm1jhxtagukwu" }, 2, 2],
  ["Posts", { count: 2 }, 2, 2],
  ["NextStop", { place: "TRONDHEIM", when: "JAN 2027", status: "Boarding soon" }, 1, 1],
  ["Clock", { timezone: "Asia/Bangkok", city: "BANGKOK" }, 1, 1],
  ["Listening", {}, 1, 1],
  ["WorkingOn", { text: "DEMENTIA", detail: "Dementia cohort, three hospitals", status: "Steady", href: "/works/" }, 1, 1],
  ["WorkingOn", { text: "TROMSO", detail: "Small word, wide tile", status: "Arrived" }, 1, 1],
  ["Watching", {}, 2, 2],
  ["Reading", { view: "big" }, 2, 2],
  ["Photos", {}, 2, 2],
  ["Duck", { line: "The duck runs this station." }, 1, 1],
  ["Unsplash", { style: "instant", src: "/docs/home/leaf.webp", alt: "A leaf", caption: "Photo: Htun Teza, Unsplash", caption_href: "https://unsplash.com/" }, 2, 2],
  ["Text", { title: "About", text: "A dentist from Yangon, a *data researcher* in [Bangkok](/about/).", href: "/about/", link_on: "title", feed: "works" }, 2, 2],
  // step 3 (2026-12-04): every named view and the options that change the markup
  ["Clock", { view: "plain", zone: "trondheim", date: true, offset_from: "bangkok" }, 1, 1],
  ["Clock", { zone: "yangon", hours: "12", date: true, offset_from: "utc", label: "Home, {city}" }, 1, 1],
  ["Clock", { view: "plain", show_label: false, hours: "12" }, 1, 1],
  ["NextStop", { place: "OSLO", date: "2027-01-18", format: "countdown", status: "Soon", live_dot: false }, 1, 1],
  ["WorkingOn", { view: "plain", text: "TRONDHEIM", detail: "Moving north", status: "Arrived" }, 1, 1],
  ["Listening", { artist: false, status_line: false, label: "On repeat" }, 1, 1],
  ["Watching", { view: "grid", meta: false }, 2, 2],
  ["Watching", { view: "strip" }, 2, 2],
  ["Reading", { view: "single" }, 2, 2],
  ["Photos", { view: "list" }, 2, 2],
  ["Photos", { view: "strip" }, 2, 2],
  ["Works", { count: 3, meta: false, sort: "cited" }, 2, 2],
  ["Posts", { count: 2, meta: false }, 2, 2],
  ["FeaturedPaper", { work: "o7pm1jhxtagukwu", cited: "show", facts: false }, 2, 2],
  ["Text", { title: "Centred", text: "A short line, centred.", heading: "big", align: "centre" }, 2, 2],
  ["Text", { title: "Small title", text: "A short line.", heading: "small" }, 2, 2],
  // Text links (2026-12-04): a contact tile, an email title link and a phone text link
  ["Text", { title: "you@example.com", title_href: "mailto:you@example.com", text: "+66 2 201 0833", text_href: "tel:+66 2 201 0833", heading: "small" }, 1, 1],
  // 2026-12-06: paragraphs and lists, a big number with a whole-tile link, a top-aligned text-only tile with a link
  ["Text", { title: "Now", text: "Three things:\n- **Dementia** cohort\n- *Stroke* care\n\n1. one\n2. two", valign: "top" }, 2, 2],
  ["Text", { title: "16", text: "papers since 2019", style: "number", href: "/works/" }, 1, 1],
  ["Text", { text: "Read [the CV](/cv/) or [write](mailto:a@b.co).", valign: "bottom" }, 2, 1],
  // step 5 (2026-12-04): the new templates, each view and the states that change the markup
  ["Cities", { offsets: true }, 1, 1],
  ["Cities", { view: "plain", hours: "12", offsets: true }, 1, 1],
  ["Countdown", { date: "2099-01-18", label: "Days to Trondheim" }, 1, 1],
  ["Countdown", { date: "2020-01-18" }, 1, 1],
  ["Countdown", {}, 1, 1],
  ["Countdown", { date: TODAY_AT.slice(0, 10) }, 1, 1], // the day itself: the red dot
  ["Daylight", {}, 1, 1],
  ["Daylight", { view: "bar" }, 1, 1],
  ["Daylight", { view: "bar", lat: 89.9, lon: 0, place: "the North Pole", zone: "utc" }, 1, 1],
  ["CitedBy", {}, 1, 1],
  // Working hours (2026-12-04): every view, the work state (red dot) and an off day, ticks;
  // the clock view at one row (the status beside the flaps) and at two rows (under them)
  ["WorkHours", { view: "bar", days: Object.fromEntries(["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((d) => [d, { start: "00:00", end: "23:59" }])), ticks: true }, 1, 1],
  ["WorkHours", { view: "compact" }, 1, 1],
  ["WorkHours", { view: "bar", days: Object.fromEntries(["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((d) => [d, { off: true }])) }, 1, 1],
  ["WorkHours", { label: "Bangkok (usually)", text_work: "Office hours", days: Object.fromEntries(["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((d) => [d, { start: "00:00", end: "23:59" }])) }, 1, 1],
  ["WorkHours", { label: "Bangkok (usually)", days: Object.fromEntries(["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((d) => [d, { off: true }])) }, 2, 2],
  // live tiles from the oslo feeds (2026-12-04): both views each, the quiet line, a coverless row
  ["TopArtist", {}, 1, 1],
  ["TopArtist", { view: "list", length: 5 }, 2, 2],
  ["TopArtist", { flap: true, period: "year" }, 1, 1],
  ["TopArtist", { period: "month" }, 1, 1],
  ["Reading", { sources: ["books"] }, 2, 2],
  ["Reading", { sources: ["manga"], view: "strip" }, 2, 2], // the corner badge (every item has a cover)
  ["Reading", { view: "list" }, 2, 2],
  // Hugo tiles (2026-12-05): bars, lollipops, the box plot, each GitHub view, the numbers
  ["Authorship", {}, 1, 1],
  ["CiteYears", {}, 1, 1],
  ["Ielts", {}, 1, 1],
  ["GitHub", {}, 1, 1],
  ["GitHub", { show: "list" }, 2, 2],
  ["GitHub", { show: "activity" }, 1, 1],
  ["Collab", {}, 1, 1],
  // tiles A (2026-12-05): verdict, count, next h, the day's watch and word, the places bar, the quack button, Day N
  ["Aurora", {}, 1, 1],
  ["Blood", {}, 1, 1],
  ["NextH", {}, 1, 1],
  ["Watch", {}, 1, 1],
  ["Ord", {}, 1, 1],
  ["Places", {}, 1, 1],
  ["Quack", {}, 1, 1],
  ["Countdown", { date: "2020-01-18", after: "count", count_sub: "in Trondheim", count_label: "Trondheim" }, 1, 1],
  // tiles B (2026-12-05): the eight live tiles (small-only types draw at one cell on the phone)
  ["Climates", {}, 1, 1],
  ["LightsOut", {}, 1, 1],
  ["LightsOut", { time: "base" }, 1, 1],
  ["MlbTeam", {}, 1, 1],
  ["Kroner", {}, 1, 1],
  ["AirToday", {}, 1, 1],
  ["PhotoReach", {}, 1, 1],
  ["NewPaper", {}, 1, 1],
  ["Bots", {}, 1, 1],
  // Contact tile (2026-12-07): the map chooser button and the rows (wide, one row), tall (two rows), icon buttons (phone 1 column)
  ["Contact", {}, 1, 1],
  ["Contact", {}, 2, 2],
  ["Contact", { show: ["email"] }, 1, 1],
];

/** The id of the phone record that goes with desktop record `id`. */
const phoneId = (id: string) => `ap${id.slice(2)}`;

let tmp = "";
let out = "";

beforeAll(() => {
  const base = join(WEB, "node_modules", ".htb-test");
  mkdirSync(base, { recursive: true });
  tmp = mkdtempSync(join(base, "a11y-colours-"));
  const fx = join(tmp, "fixtures");
  cpSync(FIXTURES_DIR, fx, { recursive: true, filter: (src) => !src.startsWith(join(FIXTURES_DIR, "files")) });
  symlinkSync(join(FIXTURES_DIR, "files"), join(fx, "files"));
  const tiles: any[] = [];
  let pos = 0;
  TYPES.forEach(([type, settings, rd, rp], t) => COLOURS.forEach((colour, c) => {
    pos += 1;
    const id = `ac${String(t).padStart(2, "0")}${c}`.padEnd(15, "0");
    const sizes: string[] = (registry as any)[type].sizes;
    const size = type === "Name" ? "large" : sizes.includes("wide") ? "wide" : sizes[0];
    const desktop = { position: pos, size, span: { cols: SPANS[c][0], rows: rd } };
    const phone = { position: pos, size, span: { cols: SPANS[c][1], rows: rp } };
    // one record per layout (layout_name), each with its own colour: the phone record has the phone colour
    const own = (rid: string, which: "desktop" | "phone", slot: typeof desktop, tone: string) => {
      const fields = {
        type, size, position: pos, layout_name: which, layout: { [which]: slot }, settings: { ...settings, colour: tone },
        label_mm: "", show_from: null, show_until: null, successor: "",
      };
      tiles.push({ id: rid, collectionId: "pbc_tiles", collectionName: "tiles", published: fields, ...fields, pending: false, unpublish: false });
    };
    own(id, "desktop", desktop, colour);
    own(phoneId(id), "phone", phone, PHONE_OF[colour]);
  }));
  writeFileSync(join(fx, "tiles.json"), JSON.stringify(tiles));
  addTilesAData(fx);
  addContactData(fx);
  const nowFile = join(tmp, "now.json");
  writeFileSync(nowFile, JSON.stringify(NOW_DOC));
  out = join(tmp, "dist");
  const env: Record<string, string | undefined> = {
    ...process.env, HTB_SOURCE: "fixtures", HTB_FIXTURES_DIR: fx, HTB_NOW_FILE: nowFile, HTB_NOW_URL: "/now.json",
    ASTRO_TELEMETRY_DISABLED: "1", HTB_SIMKL_CLIENT_ID: "", HTB_SIMKL_TOKEN: "", HTB_UNSPLASH_KEY: "",
  };
  execFileSync(join(WEB, "node_modules/.bin/astro"), ["build", "--outDir", out], { cwd: WEB, env, stdio: "pipe", timeout: 240_000 });
  writeFileSync(join(out, "now.json"), JSON.stringify(NOW_DOC));
}, 300_000);

afterAll(() => {
  if (tmp && !process.env.HTB_KEEP_STRESS) rmSync(tmp, { recursive: true, force: true });
});

describe("every tile type in every colour", () => {
  it("the board holds each type in each colour, with another colour on the phone", () => {
    const doc = parse(readFileSync(join(out, "index.html"), "utf-8"));
    for (const [t, [type]] of TYPES.entries()) {
      for (const [c, colour] of COLOURS.entries()) {
        const id = `ac${String(t).padStart(2, "0")}${c}`.padEnd(15, "0");
        const el = doc.querySelector(`.tiles-d [data-tile-id="${id}"]`);
        expect(el, `${type} ${colour}`).toBeTruthy();
        expect(el!.classList.contains(`c-${colour}`), `${type} ${colour}`).toBe(true);
        // the phone record has the phone colour
        const ph = doc.querySelector(`.tiles-p [data-tile-id="${phoneId(id)}"]`);
        expect(ph!.classList.contains(`c-${PHONE_OF[colour]}`), `${type} ${colour} phone`).toBe(true);
      }
    }
  });

  it("ops/a11y.js finds no error on / at 390 px and at 1440 px", () => {
    let text = "";
    let code = 0;
    try {
      text = execFileSync(process.execPath, [join(WEB, "..", "ops", "a11y.js"), out, "--pages", "/"], { encoding: "utf-8", timeout: 400_000, stdio: "pipe",
        // its own Chromium with the publish flags, not the shared test browser (--hide-scrollbars changes the 1440 px viewport)
        env: { ...process.env, HTB_TEST_BROWSER_WS: "" } });
    } catch (e: any) {
      code = e.status ?? 1;
      text = `${e.stdout ?? ""}${e.stderr ?? ""}`;
    }
    expect(text.trim()).toBe("a11y ok");
    expect(code).toBe(0);
  }, 450_000);
});
