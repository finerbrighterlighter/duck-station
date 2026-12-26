/**
 * Tiles A (plan docs/plans/done/2026-12-05-tiles-a.md): models and markup of lib/tiles-a.ts, the Countdown
 * Day N option, and the small browser scripts (aurora.js, day-tiles.js, quack-tile.js).
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { join, resolve } from "node:path";
import { parse } from "node-html-parser";
import { JSDOM } from "jsdom";
import registry from "../src/components/tiles/registry.json";
import EN from "../src/i18n/en.json";
import {
  auroraHtml, auroraModel, bloodHtml, daysTo, donationsOf, eligibleOn, emptyListTile, nextHHtml, nextHLine, nextHModel,
  ordHtml, pickOfDay, placesHtml, placesModel, quackHtml, quackSymbol, quackVariant, QUACK_VARIANTS, watchesOf, watchHtml, wordsOf, workCounts,
} from "../src/lib/tiles-a";
import type { NowDoc } from "../src/lib/feed-tiles";
import { countdownModel, schemaOf } from "../src/lib/tile-options";
import { dropMissingPapers, flapErrors, homeBoard } from "../src/lib/tiles";
import { autoDuck } from "../src/lib/tile-duck";
import { readOpenalex } from "../src/lib/build-feeds";

const WEB = resolve(__dirname, "..");
const html = (s: string) => parse(`<div>${s}</div>`);
const NEW = ["Aurora", "Blood", "NextH", "Watch", "Ord", "Places", "Quack"];
const BKK = { based_in: { zone: "Asia/Bangkok", city: "Bangkok", moves: [{ from: "2027-01-19", zone: "Europe/Oslo", city: "Trondheim" }] } };
const OSLO = { based_in: { zone: "Europe/Oslo", city: "Trondheim" } };
const at = (iso: string) => new Date(iso);
const sec = (likely: boolean, fetched = "2026-12-05T08:30:00Z", extra: object = {}) =>
  ({ ok: true, fetched_at: fetched, data: { likely, kp: 4.33, dark: true, cloud: 20.4, place: "Trondheim", ...extra } });

describe("registry and shared lists", () => {
  it("each new type: sizes as the plan, a default label, an empty option list", () => {
    const reg = registry as Record<string, any>;
    expect(reg.Aurora.sizes).toEqual(["small"]);
    expect(reg.Blood.sizes).toEqual(["small"]);
    expect(reg.NextH.sizes).toEqual(["small", "wide"]);
    expect(reg.Watch.sizes).toEqual(["small", "wide"]);
    expect(reg.Ord.sizes).toEqual(["small"]); // owner 2026-12-14: wide added nothing
    expect(reg.Places.sizes).toEqual(["wide"]);
    expect(reg.Quack.sizes).toEqual(["small", "wide"]);
    for (const t of NEW) expect(reg[t].defaultLabel, t).toBeTruthy();
  });

  it("the Quack tile has no tile duck option; the others have one", () => {
    expect(schemaOf("Quack").some((o) => o.key === "duck")).toBe(false);
    for (const t of NEW.filter((x) => x !== "Quack")) expect(schemaOf(t).some((o) => o.key === "duck"), t).toBe(true);
    expect(autoDuck("Aurora", {})).toBe("aurora");
    expect(autoDuck("Blood", {})).toBe("blood-donor");
  });

  it("i18n prefixes do not reuse the Authorship ones (au.)", () => {
    const keys = Object.keys(EN);
    for (const p of ["ar.", "bd.", "nh.", "wa.", "ord.", "pl.", "qk."]) expect(keys.some((k) => k.startsWith(p)), p).toBe(true);
    expect(keys.filter((k) => k.startsWith("au.")).every((k) => !/yes|no$|lat/.test(k))).toBe(true);
  });
});

describe("Aurora verdict (D2)", () => {
  it("based in Bangkok: No. and the latitude; the browser takes over from the move date", () => {
    const m = auroraModel(sec(true), BKK, at("2026-12-05T09:00:00Z"));
    expect([m.word, m.line, m.yes, m.au]).toEqual(["No.", "Latitude 13°.", false, "2027-01-19"]);
    expect(m.texts.split("~")).toHaveLength(6);
  });

  it("based in Bangkok with no move to Norway: no browser work at all", () => {
    const m = auroraModel(sec(true), { based_in: { zone: "Asia/Bangkok" } }, at("2026-12-05T09:00:00Z"));
    expect(m.au).toBe("");
    expect(auroraHtml(m, { label: "Aurora tonight" })).not.toContain("data-au");
  });

  it("an unknown zone: Wrong latitude.", () => {
    expect(auroraModel(null, { based_in: { zone: "America/Lima" } }, at("2026-12-05T09:00:00Z")).line).toBe("Wrong latitude.");
  });

  it("based in Norway: Yes. with Kp and cloud while fresh; No. when not likely; daylight; stale data", () => {
    const now = at("2026-12-05T09:00:00Z");
    const y = auroraModel(sec(true), OSLO, now);
    expect([y.word, y.line, y.yes, y.au]).toEqual(["Yes.", "Kp 4.3 · cloud 20 %", true, "1970-01-01"]);
    expect(auroraModel(sec(false, undefined, { dark: false }), OSLO, now).line).toBe("Kp 4.3 · cloud 20 % · daylight");
    expect(auroraModel(sec(false), OSLO, now).word).toBe("No.");
    // kp null (2026-12-11): a solar wind storm alone gives likely; the line shows a dash, not 0 or "null"
    const storm = auroraModel(sec(true, undefined, { kp: null, cloud: 6 }), OSLO, now);
    expect([storm.word, storm.line, storm.yes]).toEqual(["Yes.", "Kp – · cloud 6 %", true]);
    const old = auroraModel(sec(true, "2026-12-05T07:30:00Z"), OSLO, now);
    expect([old.word, old.line]).toEqual(["No idea.", "No data."]);
    expect(auroraModel({ ok: false, fetched_at: "2026-12-05T08:59:00Z", data: null }, OSLO, now).word).toBe("No idea.");
  });

  it("markup: the label, the word, the line; texts escaped", () => {
    const h = html(auroraHtml(auroraModel(sec(true), OSLO, at("2026-12-05T09:00:00Z")), { label: "Aurora <tonight>" }));
    expect(h.querySelector(".k")!.text).toBe("Aurora <tonight>");
    expect(h.querySelector(".ar.yes b")!.text).toBe("Yes.");
    expect(h.querySelector(".ar")!.getAttribute("data-au-t")).toContain("No idea.");
  });
});

describe("Blood donations (D3, D4)", () => {
  const pages = (donations: unknown, url = "/blood/") => [{ url, data: { blood: { title: "x", donations } } }, { url: "/mm/blood/", data: { blood: { donations: { count: 99 } } } }];
  it("reads the English record only; bad values are ignored", () => {
    expect(donationsOf(pages({ count: 18, last: "2026-11-12", gap_days: 90 }))).toEqual({ count: 18, last: "2026-11-12", gap: 90 });
    expect(donationsOf(pages({ count: "x", last: "12 Nov", gap_days: -1 }))).toEqual({ count: null, last: "", gap: 90 });
    expect(donationsOf([{ url: "/mm/blood/", data: { blood: { donations: { count: 3 } } } }]).count).toBeNull();
    expect(donationsOf(null).count).toBeNull();
  });

  it("eligibility: last + gap days; the text counts down, then says today", () => {
    const d = { count: 18, last: "2026-11-12", gap: 90 };
    expect(eligibleOn(d)).toBe("2027-02-10");
    const h = html(bloodHtml(d, at("2026-12-05T10:00:00Z"), { label: "Blood", href: "/blood/" }));
    expect(h.querySelector(".bd-n")!.text).toBe("18");
    expect(h.querySelector(".bd-last")!.text).toBe("Last: Nov 2026");
    expect(h.querySelector(".bd-elig")!.text).toBe(`Eligible again in ${daysTo("2027-02-10", at("2026-12-05T10:00:00Z"))} days`);
    expect(h.querySelector(".bd-elig")!.getAttribute("data-elig")).toBe("2027-02-10");
    expect(h.querySelector("a.stretch")!.getAttribute("href")).toBe("/blood/");
    expect(h.querySelector(".sr-only")!.text).toBe(". 18 donations. Last: Nov 2026.");
    expect(html(bloodHtml(d, at("2027-02-10T00:00:00Z"), { label: "Blood", href: "/blood/" })).querySelector(".bd-elig")!.text).toBe("Eligible today.");
    expect(html(bloodHtml({ count: 1, last: "2027-02-08", gap: 3 }, at("2027-02-10T00:00:00Z"), { label: "B", href: "/" })).querySelector(".bd-elig")!.text).toBe("Eligible again in 1 day");
  });

  it("no count: No count yet.; never a blood type", () => {
    expect(html(bloodHtml({ count: null, last: "", gap: 90 }, new Date(), { label: "Blood", href: "/blood/" })).text).toContain("No count yet.");
    const out = bloodHtml(donationsOf(pages({ count: 2, type: "O+", blood_type: "O+" })), new Date(), { label: "Blood", href: "/blood/" });
    expect(out).not.toMatch(/O\+/);
  });
});

describe("Next h (D5)", () => {
  it("one paper short, several short, too few papers, none", () => {
    const one = nextHModel([17, 15, 7, 6, 3, 3, 2, 1]);
    expect([one.h, one.need, one.short, one.next]).toEqual([4, 2, 1, 3]);
    expect(nextHLine(one)).toBe("Paper 5 needs 2 more citations.");
    const many = nextHModel([9, 5, 3, 3, 2]);
    expect([many.h, many.need, many.short]).toEqual([3, 2, 2]);
    expect(nextHLine(many)).toBe("2 more citations across 2 papers.");
    expect(nextHLine(nextHModel([3, 3, 2, 0]))).toBe("Paper 3 needs 1 more citation.");
    expect(nextHLine(nextHModel([5, 5]))).toBe("Paper 3 does not exist yet.");
    expect(nextHModel([]).known).toBe(false);
    expect(nextHModel([0, 0]).h).toBe(0);
  });

  it("the build feed fixture gives the live numbers; wide adds the bar and the calm line", () => {
    const m = nextHModel(workCounts(readOpenalex()));
    expect(m.known).toBe(true);
    const w = html(nextHHtml(nextHModel([17, 15, 7, 6, 3]), { label: "h-index", size: "wide" }));
    expect(w.querySelector(".nh-h")!.text).toBe("4");
    expect(w.querySelector(".nh-bar i")!.getAttribute("style")).toBe("width:60%");
    expect(w.querySelector(".nh-line")!.text).toBe("Paper 5 needs 2 more citations. No pressure.");
    const s = html(nextHHtml(nextHModel([17, 15, 7, 6, 3]), { label: "h-index", size: "small" }));
    expect(s.querySelector(".nh-bar")).toBeNull();
    expect(s.querySelector(".sr-only")!.text).toBe(". h-index 4. Paper 5 needs 2 more citations.");
    expect(html(nextHHtml(nextHModel(null), { label: "h", size: "small" })).text).toContain("No count yet.");
  });
});

describe("Watch of the day and Dagens ord (D6-D10)", () => {
  const data = { watches: [{ name: "Seiko 5", movement: "automatic" }, { name: "Casio F-91W", movement: "quartz", photo: "/docs/w.webp" }, { name: "Off", active: false }, { name: " " }], words: [{ word: "Å", ipa: "/oː/", gloss: "vowel" }, { word: "" }] };
  it("lists: active watches with a name; words with a word; a photo only as a site path", () => {
    expect(watchesOf(data).map((w) => w.name)).toEqual(["Seiko 5", "Casio F-91W"]);
    expect(watchesOf({ watches: [{ name: "X", photo: "javascript:x" }] })[0].photo).toBe("");
    expect(wordsOf(data)).toEqual([{ word: "Å", ipa: "/oː/", gloss: "vowel" }]);
    expect(watchesOf({})).toEqual([]);
  });

  it("pick: whole UTC days since 1970 modulo the list", () => {
    const l = ["a", "b", "c"];
    const d = at("2026-12-05T23:59:00Z");
    expect(pickOfDay(l, d)!.index).toBe(Math.floor(d.getTime() / 864e5) % 3);
    expect(pickOfDay(l, at("2026-12-06T00:00:00Z"))!.index).toBe((pickOfDay(l, d)!.index + 1) % 3);
    expect(pickOfDay([], d)).toBeNull();
  });

  it("markup: the day's entry, the list as JSON (quotes escaped), Norwegian marked", () => {
    const list = [{ name: 'A "quoted" <one>', movement: "m", photo: "" }];
    const h = html(watchHtml(list, new Date(), { label: "On the wrist (probably)", size: "wide" }));
    expect(h.querySelector(".wa b")!.text).toBe('A "quoted" <one>');
    expect(JSON.parse(h.querySelector(".wa")!.getAttribute("data-day-list")!)).toEqual([['A "quoted" <one>', "m", ""]]);
    expect(h.querySelector(".wa-ph")!.hasAttribute("hidden")).toBe(true);
    expect(html(watchHtml(list, new Date(), { label: "x", size: "small" })).querySelector("img")).toBeNull();
    const o = html(ordHtml(wordsOf(data), new Date(), { label: "Dagens ord", size: "small" }));
    expect(o.querySelector('b[lang="nb"]')!.text).toBe("Å");
    expect(o.querySelector(".od-ipa")!.text).toBe("/oː/");
  });

  it("an empty list tile is left out on the site board (no hole), also as a stand-in", () => {
    const tile = (id: string, type: string, position: number) => ({ id, type, size: "small", position, settings: {}, layout: { desktop: { position, size: "small" }, phone: { position, size: "small" } } }) as any;
    const tiles = [tile("w", "Watch", 1), tile("o", "Ord", 2), tile("t", "Text", 3)];
    expect(emptyListTile(tiles[0], {})).toBe(true);
    expect(emptyListTile(tiles[0], data)).toBe(false);
    expect(dropMissingPapers(tiles, [], (t) => emptyListTile(t, {})).map((t) => t.id)).toEqual(["t"]);
    const b = homeBoard(tiles, [], at("2026-12-05T00:00:00Z"), (t) => emptyListTile(t, {}));
    expect(b.desktop.tiles.map((t) => t.id)).toEqual(["t"]);
  });
});

describe("Three places (D12)", () => {
  const H = (text: string, id: string) => ({ depth: 2, text, id }) as any;
  const heads = [H("Yangon, 2012–2019", "yangon"), H("Bangkok, 2019–2027", "bangkok"), H("Trondheim, from 2027", "trondheim"), H("What I am working on", "w")];
  it("years per place to the build date; a future place is next", () => {
    const m = placesModel(heads, undefined, at("2026-12-05T00:00:00Z"));
    expect(m.places.map((p) => [p.place, Math.round(p.years * 10) / 10, p.next])).toEqual([["Yangon", 7, false], ["Bangkok", 7.9, false], ["Trondheim", 0, true]]);
    expect(m.since).toBe(2012);
    const h = html(placesHtml(m, { label: "Where I have lived" }));
    expect(h.querySelectorAll(".pl-bar i")).toHaveLength(3);
    expect(h.querySelector(".pl-bar .pl-x")).toBeTruthy();
    expect(h.querySelector(".sr-only")!.text).toBe(". Yangon 7 years, Bangkok 7.9 years, Trondheim from 2027.");
    expect(h.querySelector(".pl-since")!.text).toBe("Since 2012.");
  });

  it("overlaps end the earlier place; hidden and renamed stops follow the About timeline; Myanmar digits", () => {
    const m = placesModel([H("Yangon, 2012–2019", "y"), H("Ramathibodi, since 2021", "r"), H("Bangkok, 2019–2027", "b")], undefined, at("2026-01-01T00:00:00Z"));
    expect(m.places.map((p) => [p.place, p.years])).toEqual([["Yangon", 7], ["Bangkok", 2], ["Ramathibodi", 5]]);
    const t = placesModel(heads, [{ id: "yangon", show: false }, { id: "bangkok", label: "BKK" }], at("2026-12-05T00:00:00Z"));
    expect(t.places.map((p) => p.place)).toEqual(["BKK", "Trondheim"]);
    const mm = placesModel([H("ရန်ကုန်၊ ၂၀၁၂–၂၀၁၉", "a")], undefined, at("2026-01-01T00:00:00Z"));
    expect(mm.places[0].years).toBe(7);
  });

  it("no stops: No places yet.", () => {
    expect(html(placesHtml(placesModel([], undefined, new Date()), { label: "x" })).text).toContain("No places yet.");
  });
});

describe("Quack button (D13, D14)", () => {
  const svg = readFileSync(join(WEB, "src/assets/quack/quack.svg"), "utf-8");
  it("the quack count is same-origin: the CSP names no quack host", () => {
    const csp = readFileSync(join(WEB, "public/_headers"), "utf-8").match(/Content-Security-Policy:.*?(connect-src [^;]*)/)![1];
    expect(csp.split(" ")).toContain("'self'");
    expect(csp).not.toContain("quack.");
  });

  it("variant by tile colour", () => {
    expect(quackVariant("yellow")).toBe("quack-blueprint");
    expect(quackVariant("navy")).toBe("quack-blueprint-white");
    for (const c of ["white", "light"]) expect(quackVariant(c)).toBe("quack");
    // the sync copies exactly the variants the tile uses (both read lib/ducks-used.json)
    expect(new Set(["yellow", "navy", "photo", "white", "light"].map(quackVariant))).toEqual(new Set(QUACK_VARIANTS));
    expect(readFileSync(join(WEB, "..", "ops", "sync_ducks.py"), "utf-8")).toMatch(/^QUACK = USED\["quack"\]$/m);
  });

  it("the symbol: no kit ids, no comment, the moving groups read the custom properties", () => {
    const s = quackSymbol(svg, "quack");
    expect(s.startsWith('<symbol id="qk-quack" viewBox="46 -7 450 526"')).toBe(true);
    expect(s.match(/\sid="/g)).toHaveLength(1);
    expect(s).not.toContain("<!--");
    expect(s).toContain("rotate(calc(var(--qk-r,0)*1deg));transition:transform 0.08s linear");
    expect(s.match(/opacity:var\(--qk-o,0\)/g)).toHaveLength(2);
    expect(s).toContain('transform-origin="355.3px 222.6px"');
    // a line render keeps its paint (fill none, navy strokes) on the symbol
    const bp = quackSymbol(readFileSync(join(WEB, "src/assets/quack/quack-blueprint.svg"), "utf-8"), "quack-blueprint");
    expect(bp).toMatch(/^<symbol id="qk-quack-blueprint" viewBox="[^"]+" fill="none" stroke="#00205b" stroke-linejoin="round" stroke-linecap="round">/);
  });

  it("markup: a real button with data-quack, the duck a <use> hidden from screen readers, many before a count", () => {
    const h = html(quackHtml({ label: "Say hello", href: "/ducks/quack-tile/quack.svg#qk", url: "https://quack.htunteza.com" }));
    const b = h.querySelector("button.qk-b")!;
    expect(b.hasAttribute("data-quack")).toBe(true);
    expect(b.querySelector("svg")!.getAttribute("aria-hidden")).toBe("true");
    expect(b.querySelector("use")!.getAttribute("href")).toBe("/ducks/quack-tile/quack.svg#qk");
    expect(b.text.trim()).toBe("Quack.");
    expect(h.querySelector(".qk-n")!.text).toBe("Quacks received: many. Replies: 0.");
    expect(h.querySelector(".qk-n")!.hasAttribute("aria-live")).toBe(false);
    expect(h.querySelector(".qk")!.getAttribute("data-qk-t")).toBe("Quacks received: {n}. Replies: 0.");
    expect(h.querySelector("symbol")).toBeNull();
  });
});

describe("Day N (D11)", () => {
  const s = { date: "2027-01-19", after: "count", count_sub: "in Trondheim", count_label: "Trondheim" };
  it("before, on the day, after: the day itself is day 1, the next day DAY 2", () => {
    const before = countdownModel(s, at("2027-01-10T12:00:00Z"));
    expect([before.state, before.value, before.label, before.countLabel]).toEqual(["before", 9, "Days to go", "Trondheim"]);
    expect(countdownModel(s, at("2027-01-19T12:00:00Z")).value).toBe("TODAY");
    const after = countdownModel(s, at("2027-03-02T12:00:00Z"));
    expect([after.value, after.sub, after.label, after.after]).toEqual(["DAY 43", "in Trondheim", "Trondheim", "DAY {n}"]);
    expect(countdownModel({ ...s, count_label: "" }, at("2027-03-02T12:00:00Z")).label).toBe("Days to go");
  });

  it("the count text is checked with a 4-digit number; count never ends the tile", () => {
    expect(flapErrors("Countdown", { count_text: "DAY {n}" })).toEqual([]);
    expect(flapErrors("Countdown", { count_text: "TRONDHEIM {n}" })).toHaveLength(1);
  });
});

describe("browser scripts", () => {
  const gz = (f: string) => gzipSync(readFileSync(join(WEB, "public/js", f)), { level: 9 }).length;
  it("stay small (gzip)", () => {
    expect(gz("quack-tile.js")).toBeLessThanOrEqual(600);
    expect(gz("day-tiles.js")).toBeLessThan(700);
    expect(gz("aurora.js")).toBeLessThan(600);
  });

  it("day-tiles.js: the pick of the UTC day, the eligibility days, the Day N swap", async () => {
    const { run } = await import("../public/js/day-tiles.js");
    const d = new JSDOM(`<div>
      <p class="wa" data-day-list='[["A","m1",""],["B","m2","/b.webp"]]'><img hidden src=""><b>A</b><small>m1</small></p>
      <span data-elig="2026-12-08" data-elig-t="in {n} day~in {n} days~today"></span>
      <div class="tile t-Countdown"><span class="k" data-up-label="Trondheim">Days to go</span><span data-days="2026-12-01"></span><span data-up hidden>in Trondheim</span></div>
    </div>`).window.document;
    const root = d;
    const atMs = Date.UTC(2026, 11, 5, 12) + (1 - (Math.floor(Date.UTC(2026, 11, 5, 12) / 864e5) % 2)) * 864e5; // a day that picks "B"
    run(root, atMs);
    const day = Math.floor(atMs / 864e5);
    expect(d.querySelector(".wa b")!.textContent).toBe("B");
    expect(d.querySelector(".wa small")!.textContent).toBe("m2");
    expect(d.querySelector(".wa img")!.getAttribute("src")).toBe("/b.webp");
    expect(d.querySelector(".wa img")!.hasAttribute("hidden")).toBe(false);
    const n = Math.round((Date.parse("2026-12-08T00:00:00Z") - day * 864e5) / 864e5);
    expect(d.querySelector("[data-elig]")!.textContent).toBe(n > 0 ? `in ${n} day${n === 1 ? "" : "s"}` : "today");
    expect(d.querySelector("[data-up]")!.hasAttribute("hidden")).toBe(false);
    expect(d.querySelector(".k")!.textContent).toBe("Trondheim");
  });

  it("quack-tile.js: GET once when shown, POST on click, the count shown; failures keep many", async () => {
    const { arm } = await import("../public/js/quack-tile.js");
    const calls: string[] = [];
    let listener: any = null;
    const cls = new Set<string>();
    const line = { textContent: "Quacks received: many. Replies: 0.", attrs: {} as Record<string, string>, setAttribute(k: string, v: string) { this.attrs[k] = v; } };
    const el: any = {
      dataset: { qk: "https://q.example", qkT: "Quacks received: {n}. Replies: 0." },
      classList: { add: (c: string) => cls.add(c), remove: (c: string) => cls.delete(c) },
      querySelector: (s: string) => (s === ".qk-n" ? line : { addEventListener: (_: string, f: any) => { listener = f; } }),
    };
    const f = async (url: string, o: any) => { calls.push(o.method); return { json: async () => ({ count: o.method === "POST" ? 1213 : 1212 }) }; };
    const ask = arm(el, f as any); // a 429 answer {count: null} keeps the line (below)
    await ask(); // shown: GET once
    await ask();
    expect(line.textContent).toBe("Quacks received: 1,212. Replies: 0.");
    (globalThis as any).matchMedia = () => ({ matches: false });
    listener();
    expect(cls.has("quacking")).toBe(true);
    await new Promise((r) => setTimeout(r, 230));
    expect(cls.has("quacking")).toBe(false); // shut from 200 ms
    listener(); // within 280 ms: no new opening
    expect(cls.has("quacking")).toBe(false);
    await new Promise((r) => setTimeout(r, 80));
    (globalThis as any).matchMedia = () => ({ matches: true });
    listener(); // reduced motion: no class (the sound still plays: quack.js)
    expect(cls.has("quacking")).toBe(false);
    delete (globalThis as any).matchMedia;
    expect((line as any).ariaLive).toBe("polite");
    await new Promise((r) => setTimeout(r, 10));
    expect(calls).toEqual(["GET", "POST", "POST", "POST"]);
    expect(line.textContent).toBe("Quacks received: 1,213. Replies: 0.");
    const bad = arm({ ...el, dataset: { ...el.dataset } }, (async () => { throw new Error("down"); }) as any);
    line.textContent = "Quacks received: many. Replies: 0.";
    await bad("GET");
    expect(line.textContent).toBe("Quacks received: many. Replies: 0.");
    const limited = arm(el, (async () => ({ json: async () => ({ count: null }) })) as any);
    await limited("POST");
    expect(line.textContent).toBe("Quacks received: many. Replies: 0.");
  });

  it("aurora.js: from the move date, the verdict from now.json; before it, nothing changes", async () => {
    // aurora.js has `now = lastNow` (null at load), so TS infers a null-only `now`
    const update = (await import("../public/js/aurora.js")).update as (root: Document, now: NowDoc, at: number) => void;
    const mk = (au: string) => {
      const b = { textContent: "No." }, s = { textContent: "Latitude 13°." }, cl = new Set<string>();
      return { el: { dataset: { au, auT: "Yes.~No.~No idea.~Kp {k} · cloud {c} %~ · daylight~No data." }, firstChild: b, lastChild: s, classList: { toggle: (c: string, on: boolean) => (on ? cl.add(c) : cl.delete(c)) } }, b, s, cl };
    };
    const later = mk("2999-01-01"), now = mk("1970-01-01");
    const root = { querySelectorAll: () => [later.el, now.el] } as any;
    const at = Date.parse("2026-12-05T09:00:00Z");
    update(root, { aurora: sec(true) }, at);
    expect(later.b.textContent).toBe("No.");
    expect([now.b.textContent, now.s.textContent, now.cl.has("yes")]).toEqual(["Yes.", "Kp 4.3 · cloud 20 %", true]);
    update(root, { aurora: sec(true, undefined, { kp: null, cloud: 6 }) }, at); // storm alone, no Kp
    expect([now.b.textContent, now.s.textContent, now.cl.has("yes")]).toEqual(["Yes.", "Kp – · cloud 6 %", true]);
    update(root, { aurora: sec(true, "2026-12-05T06:00:00Z") }, at);
    expect([now.b.textContent, now.s.textContent, now.cl.has("yes")]).toEqual(["No idea.", "No data.", false]);
    update(root, null, at); // no read, no build time: too old
    expect(now.b.textContent).toBe("No idea.");
    const fresh = mk("1970-01-01");
    (fresh.el.dataset as any).auF = "2026-12-05T08:30:00Z";
    update({ querySelectorAll: () => [fresh.el] } as any, null, at); // no read, the built verdict is 30 min old: it stays
    expect(fresh.b.textContent).toBe("No.");
    update({ querySelectorAll: () => [fresh.el] } as any, null, at + 36e5); // an hour later: No idea.
    expect(fresh.b.textContent).toBe("No idea.");
  });
});

describe("Quack vertical position (2026-12-08)", () => {
  const base = { label: "Say hello", href: "/ducks/quack-tile/quack.svg#qk", url: "" };
  it("bottom (the default) adds no class, so the old markup stays", () => {
    expect(quackHtml(base)).toContain('<div class="qk" data-qk=');
    expect(quackHtml({ ...base, valign: "bottom" })).toContain('<div class="qk" data-qk=');
  });
  it("top and centre add a class the CSS moves", () => {
    expect(quackHtml({ ...base, valign: "top" })).toContain('class="qk qk-v-top"');
    expect(quackHtml({ ...base, valign: "centre" })).toContain('class="qk qk-v-centre"');
    const css = readFileSync(resolve(__dirname, "../src/components/tiles/inline/Quack.css"), "utf8");
    expect(css).toContain(".qk-v-top .qk-b { margin-bottom: auto; }");
    expect(css).toContain(".qk-v-centre .qk-b { margin-block: auto; }");
  });
  it("the registry offers the option with bottom as default", () => {
    const o = (registry as any).Quack.schema.find((x: any) => x.key === "valign");
    expect(o.default).toBe("bottom");
    expect(o.options.map((x: any) => x.value)).toEqual(["top", "centre", "bottom"]);
  });
});
