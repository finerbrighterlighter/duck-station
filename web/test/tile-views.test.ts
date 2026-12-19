/**
 * Tile templates step 3 (2026-12-04): named views and content options per template
 * (registry.json `schema`, lib/tile-options.ts).
 *
 * Unit: the schema (view first, generated label and live dot), defaults and invalid values,
 * the Clock (zone list, "other" with Intl, an invalid zone falls back to UTC, 12/24 h, date line,
 * time difference), the Clock migration, the Next stop date formats, the cover views, the
 * Featured paper parts, labels (English override, Burmese label, {city}), and the browser
 * runtime (tiles-runtime.js) drawing the same clock texts as the build.
 *
 * Build: a fixture board with every view and option variant of every template, at each of the
 * template's sizes and at free spans (narrow and short), on both layouts. Each view renders its
 * markup; a record without the new keys renders the same tile as one with every default written
 * out; an invalid time zone builds (UTC); then ops/check_layout.js: no overflow and no hole at
 * 390, 744, 820, 1024, 1366, 1440 and 1920 px on / and /mm/.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import { parse } from "node-html-parser";
import { FIXTURES_DIR } from "../src/lib/pb";
import registry from "../src/components/tiles/registry.json";
import {
  LEGACY_ZONES, ZONE_KEYS, citiesModel, clockDate, clockModel, clockText, countdownText, coverView, daylightModel, labelOf, liveDotOf,
  migrateZones, nextStopWhen, workModel, zoneOf,
  offsetText, optionErrors, optionOf, paperParts, schemaOf, validZone, viewOf,
} from "../src/lib/tile-options";
// @ts-ignore plain JS module (the browser runtime)
import * as runtime from "../public/js/tiles-runtime.js";
import vm from "node:vm";
import { testBrowser } from "./kit";
import { addTilesAData } from "./tiles-a-fixtures";
import { addContactData, CONTACT_MORE } from "./contact-fixtures";

const WEB = resolve(__dirname, "..");
const req = createRequire(import.meta.url);
const DEC = new Date("2026-12-04T05:00:00Z"); // 12:00 in Bangkok, 06:00 in Oslo (CET)
const JUL = new Date("2026-07-04T05:00:00Z"); // Oslo on summer time (CEST)

describe("schema (registry.json)", () => {
  it("every option has a known kind, a label, and choices for view and select", () => {
    for (const type of Object.keys(registry)) {
      for (const o of schemaOf(type)) {
        expect(["view", "select", "bool", "text", "date", "timezone", "number", "schedule", "checks", "contacts", "url", "duck"], `${type}.${o.key}`).toContain(o.kind);
        expect(o.label, `${type}.${o.key}`).toBeTruthy();
        if (o.kind === "view" || o.kind === "select") {
          expect(o.options?.length, `${type}.${o.key}`).toBeGreaterThan(1);
          if (o.default !== undefined) expect(o.options!.map((c) => c.value), `${type}.${o.key} default`).toContain(o.default);
        }
      }
    }
  });

  it("the view comes first; label and live dot are generated where the template has them", () => {
    expect(schemaOf("Clock").map((o) => o.key)).toEqual(["view", "zone", "city", "show_label", "hours", "date", "offset_from", "offset_city", "label", "duck", "duck_variant"]);
    expect(schemaOf("Watching").map((o) => o.key)).toEqual(["view", "meta", "label", "live_dot", "duck", "duck_variant"]);
    expect(schemaOf("Listening").map((o) => o.key)).toEqual(["artist", "status_line", "label", "live_dot", "duck", "duck_variant"]);
    expect(schemaOf("Text").map((o) => o.key)).toEqual(["heading", "align", "valign", "style", "duck", "duck_variant"]);
    expect(schemaOf("Name")).toEqual([]);
    for (const type of ["Clock", "Watching", "Reading", "Photos", "WorkingOn"]) expect(schemaOf(type)[0].kind, type).toBe("view");
  });

  it("the dead settings are gone from the schema (Listening user and source, covers user)", () => {
    for (const type of ["Listening", "Watching", "Reading", "Photos"]) {
      const keys = schemaOf(type).map((o) => o.key);
      expect(keys, type).not.toContain("user");
      expect(keys, type).not.toContain("source");
    }
  });

  it("defaults: a missing or invalid value gives the default; legacy big covers are the Grid view", () => {
    expect(viewOf("Watching", {})).toBe("list");
    expect(viewOf("Photos", {})).toBe("grid");
    expect(viewOf("Reading", { view: "big" })).toBe("grid");
    expect(viewOf("Clock", { view: "nope" })).toBe("flap");
    expect(optionOf("Listening", {}, "artist")).toBe(true);
    expect(optionOf("Listening", { artist: false }, "artist")).toBe(false);
    expect(optionOf("Listening", { artist: "no" }, "artist")).toBe(true);
    expect(optionOf("Works", {}, "sort")).toBe("newest");
    expect(optionOf("NextStop", { date: "2027-13-40" }, "date")).toBe("");
    expect(viewOf("Name", {})).toBe("");
  });

  it("optionErrors names invalid values, an unknown zone, and a Burmese choice while the Burmese site is off", () => {
    expect(optionErrors("Clock", { zone: "bangkok" })).toEqual([]);
    expect(optionErrors("Clock", { zone: "mars" })[0]).toMatch(/Time zone: “mars”/);
    expect(optionErrors("Clock", { zone: "other", timezone: "Mars/Olympus" })[0]).toMatch(/site shows UTC/);
    expect(optionErrors("Clock", { zone: "other" })).toEqual([]); // an older empty "other": UTC, as the site shows
    expect(optionErrors("NextStop", { date: "18 Jan" })[0]).toMatch(/not a date/);
    expect(optionErrors("Posts", { lang: "my" }, true)).toEqual([]);
    expect(optionErrors("Posts", { lang: "my" }, false)[0]).toMatch(/needs the Burmese site/);
    expect(optionErrors("Reading", { view: "big" })).toEqual([]);
  });
});

describe("Clock", () => {
  it("zones are IANA names (2026-12-04): any zone Intl knows, an alias too; the city defaults to the zone's last part", () => {
    for (const [type, key] of [["Clock", "zone"], ["Clock", "offset_from"], ["Cities", "zone1"], ["Cities", "zone3"], ["Daylight", "zone"]]) { // Working hours: no zone option since Based in (2026-12-05)
      expect(schemaOf(type).find((o) => o.key === key)?.kind, `${type}.${key}`).toBe("timezone");
      expect(schemaOf(type).some((o) => /^timezone/.test(o.key)), type).toBe(false);
    }
    expect(clockModel({ zone: "Asia/Tokyo" }, DEC)).toMatchObject({ tz: "Asia/Tokyo", city: "Tokyo", label: "Time in Tokyo", time: "14:00" });
    expect(clockModel({ zone: "Asia/Rangoon" }, DEC)).toMatchObject({ tz: "Asia/Rangoon", time: "11:30" });
    expect(clockModel({ zone: "America/Argentina/Buenos_Aires", city: "BA" }, DEC).label).toBe("Time in BA");
    expect(zoneOf("Cities", {}, "zone3", "city3")).toEqual({ tz: "Europe/Oslo", name: "Trondheim", fallback: false });
    expect(zoneOf("Cities", { zone3: "Europe/Oslo" }, "zone3", "city3").name).toBe("Oslo");
    expect(citiesModel({ zone3: "none" }, DEC).rows.length).toBe(2);
    expect(daylightModel({ zone: "Asia/Tokyo" }, DEC).tz).toBe("Asia/Tokyo");
    expect(workModel({ zone: "Europe/Paris" }, DEC)).toMatchObject({ tz: "Europe/Paris", city: "Paris" });
    expect(optionErrors("Clock", { zone: "Asia/Bangkok", offset_from: "Europe/Oslo" })).toEqual([]);
    expect(optionErrors("Clock", { zone: "Mars/Olympus" })[0]).toMatch(/Time zone: “Mars\/Olympus” is not a time zone, so the site shows UTC/);
    expect(optionErrors("Cities", { zone3: "none" })).toEqual([]);
    expect(optionErrors("Cities", { zone1: "none" })[0]).toMatch(/City 1/);
  });

  it("older preset values (bangkok, trondheim, other + timezone) read as before (LEGACY_ZONES)", () => {
    expect(Object.keys(LEGACY_ZONES)).toEqual(["yangon", "bangkok", "trondheim", "oslo", "utc"]);
  });

  it("a record from before step 3 reads as before: Time in BANGKOK, 24 h, split-flap", () => {
    const c = clockModel({ timezone: "Asia/Bangkok", city: "BANGKOK" }, DEC);
    expect([c.tz, c.label, c.time, c.view, c.date, c.offset, c.fallback]).toEqual(["Asia/Bangkok", "Time in BANGKOK", "12:00", "flap", "", undefined, false]);
    expect(clockModel({}, DEC).label).toBe("Time in Bangkok");
    expect(clockModel({ zone: "bangkok", city: "BANGKOK" }, DEC).label).toBe("Time in BANGKOK");
  });

  it("zone names: the city defaults to the zone's name; Trondheim and Oslo share Europe/Oslo", () => {
    expect(clockModel({ zone: "trondheim" }, DEC)).toMatchObject({ tz: "Europe/Oslo", city: "Trondheim", time: "06:00" });
    expect(clockModel({ zone: "oslo" }, DEC)).toMatchObject({ tz: "Europe/Oslo", city: "Oslo" });
    expect(clockModel({ zone: "yangon" }, DEC)).toMatchObject({ tz: "Asia/Yangon", time: "11:30" });
    expect(clockModel({ zone: "other", timezone: "America/New_York" }, DEC)).toMatchObject({ tz: "America/New_York", city: "New York" });
  });

  it("an invalid zone never breaks: the tile shows UTC, named UTC", () => {
    expect(validZone("Mars/Olympus")).toBe(false);
    const c = clockModel({ zone: "other", timezone: "Mars/Olympus", city: "Paris" }, DEC);
    expect([c.tz, c.city, c.label, c.time, c.fallback]).toEqual(["UTC", "UTC", "Time in UTC", "05:00", true]);
    expect(clockModel({ zone: "other" }, DEC).tz).toBe("UTC"); // an older empty "other": UTC
    expect(clockModel({ zone: "mars" }, DEC).tz).toBe("UTC"); // not an IANA name: UTC
    expect(clockModel({ zone: "Mars/Olympus", city: "Paris" }, DEC).label).toBe("Time in UTC");
  });

  it("12 h, the date line, the time difference line (summer time too), label off, label override", () => {
    const c = clockModel({ zone: "trondheim", hours: "12", date: true, offset_from: "bangkok" }, DEC);
    expect([c.time, c.date, c.offset?.text, c.h12]).toEqual(["06:00 AM", "Fri 4 Dec", "−6 h from Bangkok", true]);
    expect(clockModel({ zone: "bangkok", offset_from: "trondheim" }, DEC).offset?.text).toBe("+6 h from Trondheim");
    expect(clockModel({ zone: "bangkok", offset_from: "trondheim" }, JUL).offset?.text).toBe("+5 h from Trondheim");
    expect(clockModel({ zone: "yangon", offset_from: "bangkok" }, DEC).offset?.text).toBe("−30 min from Bangkok");
    expect(clockModel({ zone: "yangon", offset_from: "utc" }, DEC).offset?.text).toBe("+6 h 30 min from UTC");
    expect(clockModel({ zone: "oslo", offset_from: "trondheim" }, DEC).offset?.text).toBe("Same time as Trondheim");
    expect(clockModel({ zone: "bangkok", show_label: false }, DEC).label).toBe("");
    expect(clockModel({ zone: "utc", label: "Server time ({city})" }, DEC).label).toBe("Server time (UTC)");
    expect(clockModel({ zone: "bangkok", view: "plain" }, DEC).view).toBe("plain");
  });

  it("Burmese: the Burmese label, followed by the city as before step 3", () => {
    expect(clockModel({ zone: "bangkok", city: "BANGKOK" }, DEC, "my", "အချိန်").label).toBe("အချိန် BANGKOK");
    expect(clockModel({ zone: "bangkok" }, DEC, "my", "{city} အချိန်").label).toBe("Bangkok အချိန်");
    expect(clockModel({ zone: "bangkok" }, DEC, "my", "").label).toBe("Time in Bangkok");
  });

  it("migrateZones: presets become IANA names, Trondheim keeps its city, other takes its time zone, a Clock before step 3 too", () => {
    expect(migrateZones("Clock", { city: "BANGKOK", colour: "navy", timezone: "Asia/Bangkok" })).toEqual({ city: "BANGKOK", colour: "navy", zone: "Asia/Bangkok" });
    expect(migrateZones("Clock", { zone: "trondheim", offset_from: "trondheim" })).toEqual({ zone: "Europe/Oslo", city: "Trondheim", offset_from: "Europe/Oslo", offset_city: "Trondheim" });
    expect(migrateZones("Clock", { zone: "trondheim", city: "Home" })).toEqual({ zone: "Europe/Oslo", city: "Home" });
    expect(migrateZones("Clock", { zone: "oslo", timezone: "Europe/Paris" })).toEqual({ zone: "Europe/Oslo" });
    expect(migrateZones("Clock", { zone: "other", timezone: "Europe/Paris", city: "Paris" })).toEqual({ zone: "Europe/Paris", city: "Paris" });
    expect(migrateZones("Clock", { zone: "other" })).toEqual({ zone: "UTC" });
    expect(migrateZones("Cities", { zone1: "utc", zone2: "other", timezone2: "Asia/Tokyo", zone3: "none" })).toEqual({ zone1: "UTC", zone2: "Asia/Tokyo", zone3: "none" });
    expect(migrateZones("WorkHours", { zone: "other", timezone: "Asia/Bangkok", city: "Bangkok" })).toEqual({ zone: "Asia/Bangkok", city: "Bangkok" });
    const done = { zone: "Asia/Bangkok", city: "Bangkok" };
    expect(migrateZones("WorkHours", done)).toBe(done); // nothing to change: the same object
    expect(migrateZones("Text", { title: "x" })).toEqual({ title: "x" });
  });

  it("the PocketBase migration (1700000021_iana_zones.js) writes what migrateZones reads, and the site shows the same", () => {
    const ctx: Record<string, any> = { migrate: () => {}, arrayOf: () => [], DynamicModel: function () {} };
    vm.createContext(ctx);
    vm.runInContext(`${readFileSync(join(WEB, "..", "pb", "pb_migrations", "1700000021_iana_zones.js"), "utf-8")}\nthis.up = up; this.down = down;`, ctx);
    const old: [string, Record<string, any>][] = [
      ["Clock", { timezone: "Asia/Bangkok", city: "BANGKOK" }], ["Clock", { zone: "trondheim", offset_from: "bangkok", date: true }],
      ["Clock", { zone: "other", timezone: "Mars/Olympus", city: "Paris" }], ["Clock", { zone: "oslo", offset_from: "trondheim" }], ["Clock", {}],
      ["Clock", { timezone: "Europe/Oslo" }], ["Clock", { zone: "other" }],
      ["Cities", {}], ["Cities", { zone1: "trondheim", zone2: "other", timezone2: "America/New_York", zone3: "none" }],
      ["Daylight", { zone: "other", timezone: "Antarctica/McMurdo" }], ["Daylight", { zone: "yangon" }],
      ["WorkHours", { zone: "other", timezone: "Asia/Bangkok", city: "Bangkok" }], ["WorkHours", { zone: "trondheim" }],
    ];
    const view = (type: string, s: Record<string, any>) => JSON.stringify(type === "Clock" ? clockModel(s, DEC) : type === "Cities" ? citiesModel(s, DEC)
      : type === "Daylight" ? daylightModel(s, DEC) : workModel(s, DEC));
    for (const [type, s] of old) {
      const up = JSON.parse(JSON.stringify(ctx.up(type, structuredClone(s))));
      expect(up, `${type} ${JSON.stringify(s)}`).toEqual(migrateZones(type, s));
      expect(view(type, up), `${type} ${JSON.stringify(s)}`).toEqual(view(type, s));
      expect(JSON.stringify(ctx.up(type, up)), "a second run changes nothing").toBe(JSON.stringify(up));
      for (const [, tk] of ZONE_KEYS[type]) if (tk) expect(up[tk], `${type} ${tk}`).toBeUndefined();
      // down and up again: the same IANA settings
      expect(JSON.parse(JSON.stringify(ctx.up(type, ctx.down(type, up))))).toEqual(up);
    }
  });

  it("the browser runtime draws the same texts as the build", () => {
    // clockDate is one function (tiles-runtime.js; lib/tile-options.ts re-exports it): no parity check
    expect(clockDate("Asia/Bangkok", DEC)).toBe("Fri 4 Dec");
    // the runtime keeps its own clockText (a Bangkok fallback) and offsetText (the page's texts)
    for (const [tz, at] of [["Asia/Bangkok", DEC], ["Europe/Oslo", JUL], ["Asia/Yangon", DEC], ["UTC", DEC]] as const) {
      expect(runtime.clockText(tz, at)).toBe(clockText(tz, at));
      expect(runtime.clockText(tz, at, true)).toBe(clockText(tz, at, true));
      expect(runtime.offsetText(tz, "Europe/Oslo", "Trondheim", at)).toBe(offsetText(tz, "Europe/Oslo", "Trondheim", at));
    }
    for (const n of [0, 1, 45]) expect(runtime.countdownText(new Date(DEC.getTime() + n * 86_400_000).toISOString().slice(0, 10), DEC)).toBe(countdownText(n));
  });
});

describe("Next stop, covers, featured paper, labels", () => {
  it("the date in its format; no date: the free When text as before", () => {
    expect(nextStopWhen({ when: "JAN 2027" }, DEC)).toEqual({ text: "JAN 2027" });
    expect(nextStopWhen({ date: "2027-01-18", when: "SOON" }, DEC)).toEqual({ text: "JAN 2027" });
    expect(nextStopWhen({ date: "2027-01-18", format: "dd_mon_yyyy" }, DEC)).toEqual({ text: "18 JAN 2027" });
    expect(nextStopWhen({ date: "2027-01-18", format: "countdown" }, DEC)).toEqual({ text: "IN 45 DAYS", countdown: "2027-01-18" });
    expect(nextStopWhen({ date: "2026-12-05", format: "countdown" }, DEC).text).toBe("IN 1 DAY");
    expect(nextStopWhen({ date: "2026-12-04", format: "countdown" }, DEC).text).toBe("TODAY");
    expect(nextStopWhen({ date: "2026-11-01", format: "countdown" }, DEC)).toEqual({ text: "NOV 2026" });
    expect(nextStopWhen({ date: "2027-01-18 00:00:00.000Z" }, DEC).text).toBe("JAN 2027");
  });

  it("cover views per layout record", () => {
    expect(coverView({ type: "Watching", settings: {} })).toBe("list");
    expect(coverView({ type: "Photos", settings: { view: "strip" } })).toBe("strip");
    expect(coverView({ type: "Reading", settings: { view: "big" } })).toBe("grid");
  });

  it("featured paper parts: facts where they fit, cited-by on large by default", () => {
    expect(paperParts({}, "small")).toEqual({ facts: false, cited: false });
    expect(paperParts({}, "wide")).toEqual({ facts: true, cited: false });
    expect(paperParts({}, "large")).toEqual({ facts: true, cited: true });
    expect(paperParts({ cited: "show" }, "tall")).toEqual({ facts: true, cited: true });
    expect(paperParts({ cited: "show", facts: false }, "small")).toEqual({ facts: false, cited: false });
    expect(paperParts({ cited: "hide" }, "large")).toEqual({ facts: true, cited: false });
  });

  it("labels: English override, Burmese label, live dot", () => {
    expect(labelOf({ type: "NextStop", settings: {} })).toBe("Next stop");
    expect(labelOf({ type: "NextStop", settings: { label: "Then" } })).toBe("Then");
    expect(labelOf({ type: "NextStop", settings: { label: "Then" }, i18n: { mm: { label: "နောက်ဘူတာ" } } }, "my")).toBe("နောက်ဘူတာ");
    expect(labelOf({ type: "NextStop", settings: { label: "Then" }, i18n: {} }, "my")).toBe("Then");
    expect(liveDotOf({ type: "Listening", settings: {} })).toBe(true);
    expect(liveDotOf({ type: "Listening", settings: { live_dot: false } })).toBe(false);
    expect(liveDotOf({ type: "WorkingOn", settings: {} })).toBe(false);
  });
});

// ------------------------------------------------------------------ built board

const OWNER_DAYS = { ...Object.fromEntries(["mon", "tue", "wed", "thu", "fri"].map((d) => [d, { start: "08:30", end: "16:30", break_start: "12:00", break_end: "13:00" }])), sat: { off: true }, sun: { off: true } };
/** [tag, type, settings]: every view and option variant. Tags are 2 characters (part of the ids). */
const VARIANTS: [string, string, Record<string, any>][] = [
  ["c0", "Clock", { timezone: "Asia/Bangkok", city: "BANGKOK" }],
  ["c1", "Clock", { zone: "Europe/Oslo", city: "Trondheim", hours: "12", date: true, offset_from: "Asia/Bangkok" }],
  ["c2", "Clock", { view: "plain", zone: "yangon", date: true, offset_from: "utc" }],
  ["c3", "Clock", { view: "plain", show_label: false, hours: "12" }],
  ["c4", "Clock", { zone: "other", timezone: "Mars/Olympus", city: "Paris" }],
  ["c5", "Clock", { zone: "oslo", label: "Home time, {city}", show_label: true }],
  ["c6", "Clock", { zone: "America/Argentina/Buenos_Aires", offset_from: "Europe/Oslo", offset_city: "Trondheim", date: true }],
  ["n0", "NextStop", { place: "TRONDHEIM", when: "JAN 2027", status: "Boarding soon" }],
  ["n1", "NextStop", { place: "TRONDHEIM", date: "2027-01-18", format: "dd_mon_yyyy", status: "Boarding soon", label: "Then" }],
  ["n2", "NextStop", { place: "OSLO", date: "2027-01-18", format: "countdown", live_dot: false }],
  ["w0", "WorkingOn", { text: "DEMENTIA", detail: "Multicenter cohort; Three University Hospitals", status: "Steady" }],
  ["w1", "WorkingOn", { view: "plain", text: "TRONDHEIM", detail: "Multicenter cohort; Three University Hospitals", status: "Arrived", label: "Now" }],
  ["w2", "WorkingOn", { view: "plain", text: "ABCDEFGHIJKL" }],
  ["l0", "Listening", {}],
  ["l1", "Listening", { artist: false, status_line: false, label: "On repeat", live_dot: false }],
  ...(["Watching", "Reading", "Photos"] as const).flatMap((type, i) => [
    [`v${i}`, type, { view: "list" }], [`g${i}`, type, { view: "grid" }], [`s${i}`, type, { view: "single" }],
    [`t${i}`, type, { view: "strip" }], [`m${i}`, type, { view: "grid", meta: false }],
  ] as [string, string, Record<string, any>][]),
  ["k0", "Works", { meta: false }],
  ["k1", "Works", { sort: "cited", label: "Cited" }],
  ["p0", "Posts", { meta: false }],
  ["p1", "Posts", { lang: "my" }],
  ["f0", "FeaturedPaper", { work: "o7pm1jhxtagukwu", cited: "show" }],
  ["f1", "FeaturedPaper", { work: "o7pm1jhxtagukwu", facts: false, cited: "hide", label: "Read this" }],
  ["f2", "FeaturedPaper", { work: "o7pm1jhxtagukwu" }],
  ["x0", "Text", { title: "Small title", text: "A short line of text.", heading: "small" }],
  ["x1", "Text", { title: "Big", text: "A short line.", heading: "big", align: "centre" }],
  ["x2", "Text", { title: "Centred", text: "A short line of text in the middle.", align: "centre", href: "/about/", link_on: "title" }],
  // step 5 (2026-12-04): the new templates, every view and the options that change the markup
  ["y0", "Cities", {}],
  ["y1", "Cities", { view: "plain", hours: "12", offsets: true, zone3: "none" }],
  ["y2", "Cities", { zone1: "America/New_York", city1: "New York", zone2: "UTC", zone3: "Mars/Base", offsets: true }],
  ["y3", "Cities", { hours: "12", offsets: true, city2: "Krung Thep Maha Nakhon", label: "Home, then and now" }],
  ["o0", "Countdown", { date: "2027-01-18", label: "Days to Trondheim" }],
  ["o1", "Countdown", { date: "2026-12-04" }],
  ["o2", "Countdown", { date: "2026-11-01", after: "date" }],
  ["o3", "Countdown", { date: "2026-11-01" }],
  ["o4", "Countdown", {}],
  ["o5", "Countdown", { date: "2026-11-01", after: "hide" }],
  ["o6", "Countdown", { date: "2029-12-31", today: "SEE YOU THERE", after_text: "WELL, HERE WE ARE" }],
  ["a0", "Daylight", {}],
  ["a1", "Daylight", { view: "bar" }],
  ["a2", "Daylight", { view: "bar", lat: 69.65, lon: 18.96, place: "Tromsø" }],
  ["a3", "Daylight", { lat: -77.85, lon: 166.67, place: "McMurdo Station", zone: "other", timezone: "Antarctica/McMurdo" }],
  ["a4", "Daylight", { view: "bar", lat: 16.8, lon: 96.15, zone: "yangon", place: "Yangon" }],
  ["b0", "CitedBy", {}],
  ["b1", "CitedBy", { scope: "first", label: "Citations" }],
  ["b2", "CitedBy", { href: "https://scholar.google.com/citations?user=abc" }],
  ["b3", "CitedBy", { href: "/works/" }],
  // Working hours (2026-12-04): both views, ticks, text overrides, pinned zones. Since 2026-12-07 every tile draws the one
  // day plan of now.json `work` (at work at HTB_NOW, Fri 12:00 in Bangkok); the old days and hours values are not read
  ["h0", "WorkHours", { view: "bar" }],
  ["h1", "WorkHours", { view: "compact" }],
  ["h2", "WorkHours", { view: "bar", zone: "trondheim", ticks: true, hours: "12" }],
  ["h3", "WorkHours", { view: "bar", zone: "oslo", days: { thu: { start: "22:00", end: "07:00" } }, ticks: true }],
  ["h4", "WorkHours", { view: "bar", days: { fri: { start: "09:00", end: "17:00", break_start: "11:30", break_end: "12:30" } }, text_break: "Lunch, probably." }],
  ["h5", "WorkHours", { view: "bar", zone: "yangon", days: { fri: { off: true } }, city: "Yangon, Myanmar", label: "Office hours, {city}" }],
  ["h6", "WorkHours", { view: "compact", zone: "utc", days: { fri: { start: "06:00", end: "07:00" } }, text_before: "NOT YET. ABSOLUTELY NOT." }],
  ["h7", "WorkHours", { view: "bar", zone: "trondheim", days: { fri: { start: "03:00", end: "05:00" } }, live_dot: false }],
  // the clock view (2026-12-04, the default for new tiles): the owner's settings, every state at
  // HTB_NOW (Fri 12:00 in Bangkok), 12 h, no bar, an overnight window, long texts
  ["q0", "WorkHours", { label: "Bangkok (usually)", text_work: "Office hours", text_before: "Coffee first", days: OWNER_DAYS }],
  ["q1", "WorkHours", { label: "Bangkok (usually)", text_work: "Office hours", days: { fri: { start: "08:30", end: "16:30", break_start: "13:00", break_end: "14:00" } } }],
  ["q2", "WorkHours", { label: "Bangkok (usually)", text_before: "Coffee first", days: { fri: { start: "13:00", end: "17:00" } }, hours: "12" }],
  ["q3", "WorkHours", { zone: "Europe/Oslo", city: "Trondheim", days: { fri: { start: "03:00", end: "05:00" } }, day_bar: false }],
  ["q4", "WorkHours", { zone: "Asia/Yangon", days: { fri: { off: true } }, city: "Yangon, Myanmar", label: "Office hours, {city}, a long title", text_off: "A day off, a long one, all day long." }],
  ["q5", "WorkHours", { zone: "Europe/Oslo", days: { thu: { start: "22:00", end: "07:00" } }, hours: "12", live_dot: false }],
  // live tiles from the oslo feeds (2026-12-04): Top artist; Reading with books and audiobooks
  ["r0", "TopArtist", {}],
  ["r1", "TopArtist", { view: "list", length: 5 }],
  ["r2", "TopArtist", { flap: true, period: "month" }],
  ["r3", "TopArtist", { view: "list", length: 3, count: false, period: "year", label: "My year, {period}" }],
  ["r4", "TopArtist", { period: "year" }],
  ["e0", "Reading", { sources: "books" }], // an older text value (read as ["books"])
  ["e1", "Reading", { sources: ["manga"], view: "grid" }],
  ["e2", "Reading", { view: "grid" }],
  ["e3", "Reading", { sources: ["audiobooks"], view: "single" }],
  ["e4", "Reading", { sources: ["books", "audiobooks"], view: "strip" }],
  ["e5", "Reading", { view: "single", label: "On the shelf" }],
  // Hugo tiles (2026-12-05, plan 2026-12-05-hugo-tiles): every option that changes the markup
  ["u0", "Authorship", {}],
  ["u1", "Authorship", { scope: "papers", label: "Where I sit in the author list" }],
  ["u2", "CiteYears", {}],
  ["u3", "CiteYears", { span: "all", href: "/works/" }],
  ["i0", "Ielts", {}],
  ["i1", "Collab", {}],
  ["j0", "GitHub", {}],
  ["j1", "GitHub", { show: "list" }],
  ["j2", "GitHub", { show: "latest", latest_by: "created" }],
  ["j3", "GitHub", { show: "activity" }],
  ["j4", "GitHub", { show: "featured", repo: "finerbrighterlighter/hugo_between" }],
  // tiles A (2026-12-05, plan 2026-12-05-tiles-a)
  ["k0", "Aurora", {}],
  ["k1", "Blood", { label: "Blood donations, a long label for the small tile" }],
  ["k2", "NextH", {}],
  ["k3", "Watch", {}],
  ["k4", "Ord", {}],
  ["k5", "Places", {}],
  ["k6", "Quack", {}],
  ["k7", "Countdown", { date: "2020-01-18", after: "count", count_sub: "in Trondheim", count_label: "Trondheim" }],
  // tiles B (2026-12-05, plan 2026-12-05-tiles-b): every option, the longest values (LIVE_B)
  ["fb0", "Climates", {}],
  ["fb1", "LightsOut", {}],
  ["fb2", "LightsOut", { time: "base", label: "Lights out and away we go, eventually" }],
  ["fb3", "MlbTeam", { team: "SF" }],
  ["fb4", "MlbTeam", {}],
  ["fb5", "Kroner", {}],
  ["fb6", "AirToday", {}],
  ["fb7", "PhotoReach", {}],
  ["fb8", "NewPaper", {}],
  ["fb9", "Bots", {}],
  // Contact tile (2026-12-07): every type, each type alone, the label, more links than fit (contact-fixtures.ts)
  ["ct0", "Contact", {}],
  ["ct1", "Contact", { show: ["email"] }],
  ["ct2", "Contact", { show: ["address"], label: "Where to find me, a long label for the small tile" }],
  ["ct3", "Contact", { show: ["phone", "link"] }],
  ["ct4", "Contact", { show: ["email", "phone", "address"] }],
  ["ct5", "Contact", { show: ["email", "link"] }],
];
/** desktop spans (12 columns) and phone spans (2 columns) for the free-span copies: narrow, and
 *  full width at one row. Half-row spans are left out: no template, old or new, fits 0.5 rows. */
const FREE: [string, { cols: number; rows: number }, { cols: number; rows: number }][] = [
  ["n", { cols: 2, rows: 1 }, { cols: 1, rows: 1 }],
  ["h", { cols: 12, rows: 1 }, { cols: 2, rows: 1 }],
];
/** Working hours: the owner's clock shapes (desktop 5 x 1, phone 2 x 1; 2026-12-04). */
const OWNER_SPANS: typeof FREE = [["o", { cols: 5, rows: 1 }, { cols: 2, rows: 1 }]];
const SIZES = ["small", "wide", "tall", "large"] as const;
const id = (tag: string, shape: string) => `tv${tag}${shape}`.padEnd(15, "0");

/** The new sections at their longest (long names and titles, a book without a cover, an empty year). */
const LIVE2 = {
  top_artists: { ok: true, fetched_at: "2026-12-04T05:00:00Z", data: { source: "koito", href: "https://music.htunteza.com",
    week: [
      { name: "Wolfgang Amadeus Mozart and the Vienna Philharmonic", count: 1204, href: "https://music.htunteza.com/artist/1", image: "https://example.org/artist.jpg" },
      ...["QWER", "HANRORO", "Creepy Nuts", "JANNABI"].map((name, i) => ({ name, count: 40 - i, href: `https://music.htunteza.com/artist/${i + 2}` })),
    ],
    month: [{ name: "Ado", count: 45, href: "https://music.htunteza.com/artist/21" }],
    year: [] } },
};
/** Tiles B at their longest: a long race and paper title, big numbers, the longest AQI band. */
const LIVE_B = (now: any) => {
  now.f1.data.race = "Formula 1 Heineken Silver Las Vegas Grand Prix Presented by a Very Long Sponsor";
  now.f1.data.next = { ...now.f1.data.next, k: "sq", in_n: 59, in_u: "m" };
  now.research.data.title = "Perinatal Depression as a Distinct Genetic Entity: exploration of genetic architecture, pathways and polygenic prediction independent of major depression in females";
  now.research.data.source = "PubMed · Migraine registry and a long feed name";
  now.air.data["Asia/Bangkok"] = { aqi: 169, band: "sensitive", pol: "PM2.5", at: "2026-12-04T11:00:00+07:00" };
  now.bots.data = { week: 1234567, days: 7, more: true };
  now.photo_reach.data.views_s = "123.5M";
  now.photo_reach.data.downloads_s = "999.9K";
  now.mlb.data.teams.SF.last = { opp: "ATH", us: 12, them: 10, home: true, date: "2026-09-27", res: "W" };
  now.mlb.data.teams.SF.div = "AL Central";
};
/** Reading items at their longest: books and audiobooks (with and without a cover) ahead of the manga. */
const LIVE2_BOOKS = [
  { source: "audiobook", href: "", image: "/duck_mascot.svg", alt: "Cover: The Hitchhiker's Guide", title: "The Hitchhiker's Guide to the Galaxy: The Complete Radio Series, Primary to Quintessential Phase", meta: "45 % listened · Douglas Adams, Dirk Maggs and a very long list of narrators", at: "2026-12-04T04:30:00Z" },
  { source: "audiobook", href: "", image: "", alt: "Cover: Dead Lions", title: "Dead Lions", meta: "3 % listened · Mick Herron", at: "2026-12-04T04:10:00Z" },
  { source: "book", href: "", image: "", alt: "Cover: Tokyo Dreaming", title: "Tokyo Dreaming: A Novel With a Rather Long Subtitle", meta: "35 % · Emiko Jean", at: "2026-12-04T04:00:00Z" },
  { source: "book", href: "https://hardcover.app/books/mickey7", image: "/duck_mascot.svg", alt: "Cover: Mickey7", title: "Mickey7", meta: "1 % · Edward Ashton", at: "2026-11-27T11:35:01Z" },
];

let tmp = "";
let out = "";
const rec = (rid: string, type: string, desktop: any, phone: any, settings: Record<string, any>, labelMm = "") => {
  const fields = { type, size: desktop.size, position: desktop.position, layout: { desktop, phone }, settings, label_mm: "", ...(labelMm ? { i18n: { mm: { label: labelMm } } } : {}), show_from: null, show_until: null, successor: "" };
  return { id: rid, collectionId: "pbc_tiles", collectionName: "tiles", published: fields, ...fields, pending: false, unpublish: false };
};

function board() {
  const tiles: any[] = [];
  let pos = 0;
  for (const [tag, type, settings] of VARIANTS) {
    const sizes = (registry as any)[type].sizes as string[];
    for (const size of SIZES) {
      if (!sizes.includes(size)) continue;
      pos += 1;
      tiles.push(rec(id(tag, size[0]), type, { position: pos, size }, { position: pos, size }, settings, type === "Clock" ? "အချိန်" : ""));
    }
    for (const [shape, d, p] of type === "WorkHours" ? [...FREE, ...OWNER_SPANS] : FREE) {
      pos += 1;
      tiles.push(rec(id(tag, shape), type, { position: pos, size: sizes[0], span: d }, { position: pos, size: sizes[0], span: p }, settings));
    }
  }
  // defaults written out: the same tile as one without the new keys
  tiles.push(rec(id("d0", "s"), "Clock", { position: ++pos, size: "small" }, { position: pos, size: "small" },
    { zone: "bangkok", city: "BANGKOK", view: "flap", show_label: true, hours: "24", date: false, offset_from: "", label: "" }));
  tiles.push(rec(id("d1", "w"), "Listening", { position: ++pos, size: "wide" }, { position: pos, size: "wide" }, { artist: true, status_line: true, live_dot: true }));
  tiles.push(rec(id("d2", "l"), "Watching", { position: ++pos, size: "large" }, { position: pos, size: "large" }, { view: "list", meta: true }));
  tiles.push(rec(id("d3", "l"), "Watching", { position: ++pos, size: "large" }, { position: pos, size: "large" }, {}));
  tiles.push(rec(id("d4", "w"), "Listening", { position: ++pos, size: "wide" }, { position: pos, size: "wide" }, {}));
  return tiles;
}

beforeAll(() => {
  const base = join(WEB, "node_modules", ".htb-test");
  mkdirSync(base, { recursive: true });
  tmp = mkdtempSync(join(base, "tile-views-"));
  const fx = join(tmp, "fixtures");
  cpSync(FIXTURES_DIR, fx, { recursive: true, filter: (src) => !src.startsWith(join(FIXTURES_DIR, "files")) });
  symlinkSync(join(FIXTURES_DIR, "files"), join(fx, "files"));
  writeFileSync(join(fx, "tiles.json"), JSON.stringify(board()));
  addTilesAData(fx);
  addContactData(fx, CONTACT_MORE.tile, CONTACT_MORE.extra); // six items: the ct0 rows show "+2 more"
  // a Burmese post for the Posts "my" view (the fixtures have none)
  const posts = JSON.parse(readFileSync(join(fx, "posts.json"), "utf-8"));
  const mm = structuredClone(posts.find((p: any) => p.published?.lang === "en" && !p.published?.private));
  mm.id = "tvmmpost000001";
  Object.assign(mm.published, { lang: "mm", url: "/mm/posts/tv_mm_post/", slug: "tv_mm_post", title: "မြန်မာ ပို့စ် စမ်းသပ်ချက်", short_title: "",
    body: "စမ်းသပ်ချက်", images: [], image_names: {}, cover: "" });
  writeFileSync(join(fx, "posts.json"), JSON.stringify([...posts, mm]));
  // citation counts (an openalex.json of its own): 7l2jr8q1smmr09j is the most cited
  const cache = join(tmp, "openalex.json");
  const pw = (doi: string, n: number) => ({ id: "W" + n, doi, cited_by_count: n, by_year: {} });
  writeFileSync(cache, JSON.stringify({ version: 1, updated_at: new Date().toISOString(), author_id: "A5065083669",
    years_all: JSON.parse(readFileSync(join(WEB, "test", "fixtures", "openalex.json"), "utf-8")).years_all,
    per_work: { "10.1093/ajh/hpaf149": pw("10.1093/ajh/hpaf149", 900), "10.2196/48351": pw("10.2196/48351", 12) } }));
  const now = JSON.parse(readFileSync(join(WEB, "test", "fixtures", "now.json"), "utf-8"));
  now.listening.data = { track: "The End of the World", artist: "Skeeter Davis", now_playing: true };
  now.listening.fetched_at = new Date().toISOString().slice(0, 19) + "Z";
  Object.assign(now, LIVE2);
  LIVE_B(now);
  // the Working hours day plan (2026-12-07): the default week, Fri 4 Dec 12:00 in Bangkok (py/tests/test_now_dayplan.py writes it)
  now.work = { ok: true, fetched_at: "2026-12-04T05:00:00Z", tried_at: "2026-12-04T05:00:00Z",
    data: JSON.parse(readFileSync(join(WEB, "test", "fixtures", "work-plans.json"), "utf-8")).friday.plan };
  now.reading = { ...now.reading, data: { ...now.reading.data, items: [...LIVE2_BOOKS, ...(now.reading.data?.items ?? [])] } };
  // Watching as an older feed (items without `at`): no red dot
  if (now.watching?.data?.items) now.watching.data.items = now.watching.data.items.map(({ at, ...it }: any) => it);
  const nowFile = join(tmp, "now.json");
  writeFileSync(nowFile, JSON.stringify(now));
  out = join(tmp, "dist");
  const env: Record<string, string | undefined> = {
    ...process.env, HTB_SOURCE: "fixtures", HTB_FIXTURES_DIR: fx, HTB_OPENALEX_FILE: cache,
    ASTRO_TELEMETRY_DISABLED: "1", HTB_NOW_FILE: nowFile, HTB_NOW_URL: "/now.json", HTB_NOW: "2026-12-04T05:00:00Z",
  };
  execFileSync(join(WEB, "node_modules/.bin/astro"), ["build", "--outDir", out], { cwd: WEB, env, stdio: "pipe", timeout: 300_000 });
  cpSync(nowFile, join(out, "now.json"));
}, 360_000);

afterAll(() => {
  if (tmp && !process.env.HTB_KEEP_STRESS) rmSync(tmp, { recursive: true, force: true });
});

describe("every view, built", () => {
  const page = () => parse(readFileSync(join(out, "index.html"), "utf-8"));
  const tile = (doc: ReturnType<typeof parse>, rid: string, grid = "d") => doc.querySelector(`.tiles-${grid} [data-tile-id="${rid}"]`)!;
  /** The label as a screen reader hears it: a hidden red dot wrapper (and its "Live now: ") is left out. */
  const kText = (t: any): string => t.querySelector(".k")!.childNodes.filter((n: any) => !n.hasAttribute?.("hidden")).map((n: any) => n.text).join("");

  it("Clock: split-flap and plain views, 12 h, date and difference lines, label off, an invalid zone shows UTC", () => {
    const doc = page();
    const c1 = tile(doc, id("c1", "w"));
    expect(c1.querySelector(".clock.v-flap")).toBeTruthy();
    expect(c1.querySelector(".flap")!.getAttribute("aria-label")).toBe("06:00 AM");
    expect(c1.querySelector(".clock-date")!.text).toBe("Fri 4 Dec");
    expect(c1.querySelector(".clock-off")!.text).toBe("−6 h from Bangkok");
    expect(c1.querySelector("[data-clock]")!.getAttribute("data-off-tz")).toBe("Asia/Bangkok");
    expect(kText(c1)).toBe("Time in Trondheim");
    const c2 = tile(doc, id("c2", "s"));
    expect(c2.querySelector(".clock.v-plain .clock-t")!.text).toBe("11:30");
    expect(c2.querySelector(".flap")).toBeNull();
    const c3 = tile(doc, id("c3", "s"));
    expect(c3.querySelector(".k")).toBeNull();
    expect(c3.querySelector("[data-clock]")!.getAttribute("data-h12")).toBe("1");
    const c4 = tile(doc, id("c4", "s"));
    expect(c4.querySelector("[data-clock]")!.getAttribute("data-tz")).toBe("UTC");
    expect(kText(c4)).toBe("Time in UTC");
    expect(tile(doc, id("c5", "s")).querySelector(".k")!.text).toBe("Home time, Oslo");
    const c6 = tile(doc, id("c6", "w"));
    expect(kText(c6)).toBe("Time in Buenos Aires");
    expect(c6.querySelector("[data-clock]")!.getAttribute("data-tz")).toBe("America/Argentina/Buenos_Aires");
    expect(c6.querySelector(".clock-off")!.text).toBe("−4 h from Trondheim");
    // Burmese home: the Burmese label and the city, as before step 3
    const mm = parse(readFileSync(join(out, "mm", "index.html"), "utf-8"));
    expect(tile(mm, id("c0", "s")).querySelector(".k")!.text.replace(/\u200b/g, "")).toBe("အချိန် BANGKOK");
  });

  it("Next stop: the date in its format, the countdown kept current in the browser, label and live dot", () => {
    const doc = page();
    const n1 = tile(doc, id("n1", "w"));
    expect(n1.querySelectorAll(".flap")[1].getAttribute("aria-label")).toBe("18 JAN 2027");
    expect(kText(n1)).toBe("Then");
    const n2 = tile(doc, id("n2", "w"));
    const cd = n2.querySelectorAll(".flap")[1];
    expect(cd.getAttribute("aria-label")).toBe("IN 45 DAYS");
    expect(cd.getAttribute("data-countdown")).toBe("2027-01-18");
    expect(n2.querySelector(".live")).toBeNull();
    expect(tile(doc, id("n0", "w")).querySelectorAll(".flap")[1].getAttribute("aria-label")).toBe("JAN 2027");
  });

  it("Working on: split-flap and plain views, label override", () => {
    const doc = page();
    expect(tile(doc, id("w0", "w")).querySelector(".flap")).toBeTruthy();
    const w1 = tile(doc, id("w1", "w"));
    expect(w1.querySelector(".wo-plain")!.text).toBe("TRONDHEIM");
    expect(w1.querySelector(".flap")).toBeNull();
    expect(kText(w1)).toBe("Now");
  });

  it("Listening: artist off and no status line", () => {
    const l1 = tile(page(), id("l1", "w"));
    expect(l1.querySelector("[data-listening]")!.getAttribute("data-artist")).toBe("0");
    expect(l1.querySelector("[data-song-status]")).toBeNull();
    expect(l1.querySelector(".live")).toBeNull();
    expect(kText(l1)).toBe("On repeat");
  });

  it("covers: list, grid, single big and strip views, meta off", () => {
    const doc = page();
    const cls = (tag: string) => tile(doc, id(tag, "l")).querySelector(".cov")!.classList;
    expect(cls("v0").contains("cov-posters")).toBe(true);
    expect(cls("g0").contains("cov-big")).toBe(true);
    expect(cls("g2").contains("cov-photos")).toBe(true);
    expect(cls("v2").contains("cov-posters")).toBe(true);
    for (const t of ["s0", "s1", "s2"]) {
      expect(cls(t).contains("cov-single"), t).toBe(true);
      expect(tile(doc, id(t, "l")).querySelector("[data-covers]")!.getAttribute("data-limit"), t).toBe("1");
    }
    for (const t of ["t0", "t1", "t2"]) expect(cls(t).contains("cov-strip"), t).toBe(true);
    expect(cls("m0").contains("no-meta")).toBe(true);
    // each layout record has its own view: the phone grid holds its own copy with the same settings
    expect(tile(doc, id("t1", "l"), "p").querySelector(".cov")!.classList.contains("cov-strip")).toBe(true);
  });

  it("Works: no meta line; most cited first. Posts: no date line; Burmese posts", () => {
    const doc = page();
    expect(tile(doc, id("k0", "l")).querySelector(".e-meta")).toBeNull();
    const k1 = tile(doc, id("k1", "l"));
    expect(k1.querySelector("li a")!.getAttribute("href")).toMatch(/new-onset|atrial|7l2jr8q1smmr09j|factors/i);
    expect(k1.querySelector("h2")!.text).toBe("Cited");
    expect(tile(doc, id("p0", "l")).querySelector(".e-meta")).toBeNull();
    const p1 = tile(doc, id("p1", "l"));
    expect(p1.querySelector("a.stretch")!.getAttribute("href")).toBe("/mm/posts/");
    expect(p1.querySelector("li a")!.getAttribute("href")).toBe("/mm/posts/tv_mm_post/");
    expect(p1.querySelector("ul")!.getAttribute("lang")).toBe("my");
  });

  it("Featured paper: cited-by on tall when shown; facts off; label override", () => {
    const doc = page();
    expect(tile(doc, id("f0", "t")).querySelector(".fp-cited")!.text).toMatch(/Cited by 12 works/);
    expect(tile(doc, id("f0", "w")).querySelector(".fp-cited")).toBeNull(); // wide: no room
    const f1 = tile(doc, id("f1", "l"));
    expect(f1.querySelector(".fp-facts")).toBeNull();
    expect(f1.querySelector(".fp-cited")).toBeNull();
    expect(kText(f1)).toBe("Read this");
  });

  it("Text: title size and alignment", () => {
    const doc = page();
    expect(tile(doc, id("x0", "w")).querySelector(".tx")!.classList.contains("tx-h-small")).toBe(true);
    const x1 = tile(doc, id("x1", "w")).querySelector(".tx")!.classList;
    expect(x1.contains("tx-h-big") && x1.contains("tx-centre")).toBe(true);
  });

  it("Three cities: three rows by default (Yangon, Bangkok, Trondheim), each a live clock; plain, 12 h, UTC offsets, none", () => {
    const doc = page();
    const y0 = tile(doc, id("y0", "w"));
    expect(kText(y0)).toBe("Three cities");
    const rows = y0.querySelectorAll("li.ct-row[data-clock]");
    expect(rows.map((r) => r.getAttribute("data-tz"))).toEqual(["Asia/Yangon", "Asia/Bangkok", "Europe/Oslo"]);
    expect(rows.map((r) => r.querySelector(".ct-name")!.text)).toEqual(["Yangon", "Bangkok", "Trondheim"]);
    expect(rows.map((r) => r.querySelector(".flap")!.getAttribute("aria-label"))).toEqual(["11:30", "12:00", "06:00"]);
    expect(y0.querySelector(".ct-utc")).toBeNull();
    const y1 = tile(doc, id("y1", "w"));
    expect(y1.querySelectorAll("li.ct-row").length).toBe(2);
    expect(y1.querySelector(".ct-t")!.text).toBe("11:30 AM");
    expect(y1.querySelector("li.ct-row")!.getAttribute("data-h12")).toBe("1");
    expect(y1.querySelectorAll(".ct-utc").map((u) => u.text)).toEqual(["UTC+6:30", "UTC+7"]);
    const y2 = tile(doc, id("y2", "w")).querySelectorAll("li.ct-row");
    expect(y2.map((r) => [r.getAttribute("data-tz"), r.querySelector(".ct-name")!.text])).toEqual([
      ["America/New_York", "New York"], ["UTC", "UTC"], ["UTC", "UTC"],
    ]);
  });

  it("Countdown: the day count, the text on the day and after it, the date, no date, hidden after its day", () => {
    const doc = page();
    const o0 = tile(doc, id("o0", "w"));
    expect(kText(o0)).toBe("Days to Trondheim");
    expect(o0.querySelector(".flap")!.getAttribute("aria-label")).toBe("45");
    expect(o0.querySelector(".flap")!.getAttribute("data-days")).toBe("2027-01-18");
    expect(o0.querySelector(".cd-sub")!.text).toBe("days to 18 JAN 2027");
    expect(tile(doc, id("o1", "w")).querySelector(".flap")!.getAttribute("aria-label")).toBe("TODAY");
    expect(tile(doc, id("o1", "w")).querySelector(".cd-sub")).toBeNull();
    expect(tile(doc, id("o2", "w")).querySelector(".flap")!.getAttribute("aria-label")).toBe("1 NOV 2026");
    expect(tile(doc, id("o3", "w")).querySelector(".flap")!.getAttribute("aria-label")).toBe("ARRIVED");
    expect(tile(doc, id("o4", "w")).querySelector(".cd-none")!.text).toBe("No date yet.");
    expect(doc.querySelector(`[data-tile-id="${id("o5", "w")}"]`)).toBeNull();
    const o6 = tile(doc, id("o6", "s"));
    expect(o6.querySelector(".flap")!.getAttribute("aria-label")).toBe("1,123");
    expect(o6.hasAttribute("data-show-until")).toBe(false);
  });

  it("Daylight: day length, sunrise and sunset in the place's zone; the bar; polar night and midnight sun in plain words", () => {
    const doc = page();
    const a0 = tile(doc, id("a0", "w"));
    expect(kText(a0)).toBe("Daylight in Trondheim");
    expect(a0.querySelector("[data-sun]")!.getAttribute("data-tz")).toBe("Europe/Oslo");
    expect(a0.querySelector(".dl-len .flap")!.getAttribute("aria-label")).toMatch(/^5H \d\dM$/);
    expect(a0.querySelector("[data-sun-rise]")!.text).toMatch(/^09:\d\d$/);
    expect(a0.querySelector("[data-sun-set]")!.text).toMatch(/^14:\d\d$/);
    expect(a0.querySelector(".dl-bar")).toBeNull();
    expect(a0.querySelector("[data-sun-polar]")!.hasAttribute("hidden")).toBe(true);
    expect(tile(doc, id("a1", "w")).querySelectorAll(".dl-bar .dl-seg").length).toBe(1);
    const a2 = tile(doc, id("a2", "w"));
    expect(a2.querySelector("[data-sun-polar]")!.text).toBe("Sun: not today.");
    expect(a2.querySelector(".dl-len")!.hasAttribute("hidden")).toBe(true);
    expect(a2.querySelectorAll(".dl-seg").length).toBe(0);
    expect(tile(doc, id("a3", "w")).querySelector("[data-sun-polar]")!.text).toBe("Sun: not setting.");
    expect(tile(doc, id("a4", "w")).querySelector("[data-sun-rise]")!.text).toMatch(/^06:\d\d$/);
  });

  it("Cited by: the OpenAlex total on split-flaps, all works or first-author works, the OpenAlex page or the owner's link", () => {
    const doc = page();
    const b0 = tile(doc, id("b0", "w"));
    // default: the owner's OpenAlex author page (author_id of the openalex.json)
    const a0 = b0.querySelector("a.stretch")!;
    expect(a0.getAttribute("href")).toBe("https://openalex.org/authors/A5065083669");
    expect(a0.getAttribute("rel")).toBe("noopener");
    expect(b0.querySelector(".flap")!.getAttribute("aria-label")).toBe("912");
    expect(b0.querySelector(".cb-sub")!.text).toBe("across 2 works, OpenAlex");
    expect(a0.text).toBe("Cited by 912, across 2 works. Open OpenAlex profile (opens in a new tab)");
    const b2 = tile(doc, id("b2", "w")).querySelector("a.stretch")!;
    expect(b2.getAttribute("href")).toBe("https://scholar.google.com/citations?user=abc");
    expect(b2.getAttribute("rel")).toBe("noopener");
    expect(b2.text).toMatch(/\. Open scholar\.google\.com \(opens in a new tab\)$/);
    const b3 = tile(doc, id("b3", "w")).querySelector("a.stretch")!;
    expect([b3.getAttribute("href"), b3.getAttribute("rel"), b3.text]).toEqual(["/works/", undefined, "Cited by 912, across 2 works. Open All works"]);
    const b1 = tile(doc, id("b1", "w"));
    expect(b1.querySelector("a.stretch")!.text).toMatch(/^Citations/);
    expect(b1.querySelector(".flap")!.getAttribute("aria-label")).toBe("12");
    expect(b1.querySelector(".cb-sub")!.text).toBe("across 1 first-author work, OpenAlex");
    const mm = parse(readFileSync(join(out, "mm", "index.html"), "utf-8"));
    expect(tile(mm, id("b0", "w")).querySelector("a.stretch")!.getAttribute("href")).toBe("https://openalex.org/authors/A5065083669");
  });

  it("Working hours: the build writes the state, the bar, the labels and the screen-reader line from the day plan (no script needed)", () => {
    const doc = page();
    const h0 = tile(doc, id("h0", "w"));
    expect(kText(h0)).toBe("Live now: Working hours in Bangkok"); // at work: the dot and its screen-reader text
    expect(h0.querySelector(".k [data-live-dot]")!.hasAttribute("hidden")).toBe(false);
    expect(h0.querySelector("[data-work-status]")!.text).toBe("At work.");
    expect(h0.querySelector("[data-work-time]")!.text).toBe("12:00");
    expect(h0.querySelector("[data-work-sr]")!.text).toBe("Working hours 09:00 to 17:00, Bangkok time. Now 12:00: at work.");
    expect(h0.querySelector("[data-work-bar]")!.getAttribute("aria-hidden")).toBe("true");
    expect(h0.querySelectorAll(".wh-win").length).toBe(1);
    expect(h0.querySelectorAll(".wh-mark").length).toBe(2);
    expect(h0.querySelector(".wh-now")!.getAttribute("style")).toBe("left:50%");
    expect(h0.querySelectorAll(".wh-l").map((l) => l.text)).toEqual(["09:00", "17:00"]);
    // the browser's first copy of the plan; no schedule of the tile's own any more
    expect(JSON.parse(h0.querySelector("[data-work]")!.getAttribute("data-work-plan")!).days[1].date).toBe("2026-12-04");
    expect(h0.querySelector("[data-work]")!.hasAttribute("data-work-days")).toBe(false);
    expect(tile(doc, id("h1", "w")).querySelector(".wh.v-compact")).toBeTruthy();
    // ticks; the old `hours: "12"` is not read (the hours are in the plan)
    expect(tile(doc, id("h2", "w")).querySelectorAll(".wh-l").map((l) => l.text)).toEqual(["00", "06", "09:00", "12", "17:00"]);
    // a tile text overrides the global one only in its own state
    expect(tile(doc, id("h4", "w")).querySelector("[data-work-status]")!.text).toBe("At work.");
    expect(JSON.parse(tile(doc, id("h4", "w")).querySelector("[data-work]")!.getAttribute("data-work-texts")!)).toEqual({ break: "Lunch, probably." });
    const h5 = tile(doc, id("h5", "w"));
    expect(kText(h5)).toBe("Live now: Office hours, Yangon, Myanmar"); // a pinned zone keeps its clock and city
    expect(h5.querySelector("[data-work-time]")!.text).toBe("11:30");
    const h7 = tile(doc, id("h7", "w"));
    expect(h7.querySelector("[data-work-status]")!.text).toBe("At work.");
    expect(h7.querySelector(".live")).toBeNull(); // live_dot off
  });

  it("Working hours, clock view: the title on top, the time on split-flaps, the status beside it", () => {
    const doc = page();
    const q0 = tile(doc, id("q0", "o"));
    const root = q0.querySelector(".wh.v-clock")!;
    expect(root.hasAttribute("data-clock")).toBe(true); // the Clock tick keeps the flaps current
    expect(root.getAttribute("data-tz")).toBe("Asia/Bangkok");
    expect(root.getAttribute("style")).toBe("--whc-n:5;--whc-em:5.43");
    expect(kText(root)).toBe("Live now: Bangkok (usually)");
    const kids = root.childNodes.filter((n: any) => n.tagName).map((n: any) => n.getAttribute("class"));
    expect(kids).toEqual(["k", "whc-main", "wh-drum", "sr-only"]); // the drum since 2026-12-07 (was the thin wh-bar)
    const flap = root.querySelector(".whc-main > .flap")!;
    expect(flap.getAttribute("aria-label")).toBe("12:00");
    expect(flap.getAttribute("aria-hidden")).toBe("true"); // the sr-only line says it once
    expect(flap.querySelectorAll(".c").length).toBe(5);
    expect(root.querySelector(".whc-side [data-work-status]")!.text).toBe("Office hours"); // the tile's own text
    expect(root.querySelector(".whc-side [data-work-next]")!.text).toBe("5 h to go.");
    expect(root.querySelector("[data-work-time]")).toBeNull();
    expect(root.querySelector(".wh-labels")).toBeNull();
    expect(root.querySelectorAll(".wh-drum .dr-c").length).toBeGreaterThan(5);
    expect(root.querySelector("[data-work-sr]")!.text).toBe("Working hours 09:00 to 17:00, Bangkok time. Now 12:00: office hours.");
    // the old `hours: "12"` is not read: 24 h from the plan
    expect(tile(doc, id("q2", "w")).querySelector(".flap")!.getAttribute("aria-label")).toBe("12:00");
    const q3 = tile(doc, id("q3", "w"));
    expect(q3.querySelector("[data-work-status]")!.text).toBe("At work.");
    expect(q3.querySelector(".wh-drum, .wh-bar")).toBeNull(); // day_bar off: no drum
    expect(q3.querySelector(".flap")!.getAttribute("aria-label")).toBe("06:00"); // a pinned zone keeps its clock
    expect(tile(doc, id("q5", "s")).querySelector(".live")).toBeNull();
  });

  it("Working hours, clock view in a browser: the time is the largest; short tiles hide the drum, then the hint, then the status", async () => {
    const { serve } = req(join(WEB, "..", "ops", "serve_static.js"));
    const srv = await serve(out);
    const browser = await testBrowser(srv.url);
    try {
      const pg = await browser.newPage();
      // the day plan covers 3 to 5 December: the page runs at the build clock (Fri 4 Dec 12:00 in Bangkok)
      await pg.evaluateOnNewDocument(() => {
        const T = Date.parse("2026-12-04T05:00:00Z"), R = Date.now(), D = Date;
        class F extends D { constructor(...a: any[]) { super(...((a.length ? a : [T + (D.now() - R)]) as [])); } static now() { return T + (D.now() - R); } }
        (globalThis as any).Date = F;
      });
      for (const [w, h] of [[390, 844], [744, 1133], [1024, 1366], [1440, 900], [1920, 1080]]) {
        await pg.setViewport({ width: w, height: h });
        await pg.goto(`${srv.url}/`, { waitUntil: "load" });
        const rows: any[] = await pg.evaluate(() => {
          const grid = [...document.querySelectorAll(".tiles")].find((g) => getComputedStyle(g).display !== "none")!;
          const vis = (e: Element | null) => !!e && e.getClientRects().length > 0 && getComputedStyle(e).display !== "none";
          const fs = (e: Element | null) => (e ? parseFloat(getComputedStyle(e).fontSize) : 0);
          return [...grid.querySelectorAll(".wh.v-clock")].map((r) => {
            const hint = r.querySelector(".wh-next")!;
            return {
              id: r.closest("[data-tile-id]")!.getAttribute("data-tile-id"), n: Number(getComputedStyle(r).getPropertyValue("--whc-n")),
              cw: r.getBoundingClientRect().width,
              k: vis(r.querySelector(".k")), flap: vis(r.querySelector(".flap")), st: vis(r.querySelector(".wh-st")),
              hint: hint.hasAttribute("hidden") ? null : vis(hint), bar: r.querySelector(".wh-drum") ? vis(r.querySelector(".wh-drum")) : null,
              fFlap: fs(r.querySelector(".flap")), fSt: fs(r.querySelector(".wh-st")), fK: fs(r.querySelector(".k")), fHint: fs(hint),
            };
          });
        });
        expect(rows.length, `${w}`).toBeGreaterThan(10);
        for (const r of rows) {
          const at = `${w}px ${r.id}`;
          expect([r.k, r.flap], at).toEqual([true, true]); // never the title or the time
          // 12 h (8 cells) in a tile under 180 px wide: the cells cannot outgrow the title
          if (r.n < 8 || r.cw >= 180) expect(r.fFlap, at).toBeGreaterThan(r.fK);
          if (r.st) expect(r.fFlap, at).toBeGreaterThan(r.fSt);
          if (r.hint) expect(r.st, at).toBe(true); // the hint goes before the status
          if (r.bar) expect([r.st, r.hint !== false], at).toEqual([true, true]); // the drum goes first
        }
        // the owner's shapes (desktop 5 x 1, phone 2 x 1): the status shows beside the time
        for (const tag of ["q0", "q1", "q2", "q3"]) {
          const r = rows.find((x) => x.id === id(tag, "o"))!;
          expect(r?.st, `${w}px ${tag}`).toBe(true);
          expect(r.fFlap, `${w}px ${tag}`).toBeGreaterThanOrEqual(w <= 760 ? 22 : 28);
        }
      }
    } finally {
      await browser.close();
      await srv.close();
    }
  }, 120_000);

  it("word cuts of the whole stress board in one pass: well under 2 s (one layout per word and element took about 7 s), the same texts again and as the per-word loop", async () => {
    const { serve } = req(join(WEB, "..", "ops", "serve_static.js"));
    const srv = await serve(out);
    const browser = await testBrowser(srv.url);
    try {
      const pg = await browser.newPage();
      await pg.setViewport({ width: 390, height: 844 });
      await pg.goto(`${srv.url}/`, { waitUntil: "load" });
      const r: any = await pg.evaluate(`(async () => {
        await document.fonts.ready;
        await (await import("/js/tiles-runtime.js")).ready; // the first now.json read is done
        const m = await import("/js/tiles-covers.js");
        const els = [...document.querySelectorAll("[data-fit]")];
        const texts = () => els.map((e) => e.textContent).join("\\n");
        m.fitAll(document);
        const first = texts();
        const t0 = performance.now();
        m.fitAll(document);
        const ms = performance.now() - t0;
        // the old cut, one element and one word at a time, gives the same texts
        const over = (el) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + (parseFloat(getComputedStyle(el).fontSize) || 16) / 2;
        for (const el of els) {
          const full = el.dataset.full;
          el.textContent = full;
          if (!el.getClientRects().length || !over(el)) continue;
          const words = full.replace(/\\s+/g, " ").trim().split(" ");
          for (let k = words.length - 1; k >= 1; k--) {
            el.textContent = m.cutAtWord(full, words.slice(0, k).join(" ").length + 2);
            if (!over(el)) break;
          }
        }
        return { ms, n: els.length, cut: els.filter((e) => e.textContent.endsWith("…")).length, same: texts() === first, old: texts() === first };
      })()`);
      expect(r.n).toBeGreaterThan(500);
      expect(r.cut).toBeGreaterThan(10);
      expect(r.same).toBe(true);
      expect(r.old, "the per-word loop cuts differently").toBe(true);
      expect(r.ms).toBeLessThan(2000);
    } finally {
      await browser.close();
      await srv.close();
    }
  }, 120_000);

  it("the red dot (decisions \"Red dot\"): shown only while the tile's rule says \"now\", with \"Live now: \" for screen readers", () => {
    const doc = page();
    const dot = (rid: string) => tile(doc, rid).querySelector(".k [data-live-dot]");
    const shows = (rid: string) => { const d = dot(rid); return d ? !d.hasAttribute("hidden") : null; };
    // never: Next stop, Featured paper, Photos (no dot element at all; an older live_dot key does nothing)
    for (const rid of [id("n0", "w"), id("n1", "w"), id("f0", "l"), id("f2", "l"), id("v2", "w"), id("g2", "w")]) expect(shows(rid), rid).toBeNull();
    expect(tile(doc, id("f0", "l")).querySelector(".live")).toBeNull(); // not before the cited-by line either
    // a song plays (the test now.json): Listening and Top artist (played today); the off switch
    expect([shows(id("l0", "w")), shows(id("l1", "w")), shows(id("r0", "w"))]).toEqual([true, null, true]);
    // Watching: the test now.json items have no `at` (an older feed): no dot; Reading: an audiobook at 04:30 UTC
    expect([shows(id("v0", "w")), shows(id("v1", "w")), shows(id("e3", "l"))]).toEqual([false, true, true]);
    // Countdown on the day itself only; Working hours at work (the day plan), none with the switch off
    expect([shows(id("o0", "w")), shows(id("o1", "w")), shows(id("o2", "w"))]).toEqual([false, true, false]);
    expect([shows(id("h0", "w")), shows(id("h7", "w"))]).toEqual([true, null]);
    // the markup: the dot is aria-hidden, the text is visually hidden, the wrapper carries the rule
    const d = dot(id("l0", "w"))!;
    expect(d.getAttribute("data-live-dot")).toBe("listening");
    expect(d.querySelector(".live")!.getAttribute("aria-hidden")).toBe("true");
    expect(d.querySelector(".sr-only")!.text).toBe("Live now: ");
    expect(dot(id("o1", "w"))!.getAttribute("data-live-date")).toBe("2026-12-04");
  });

  it("Top artist: the big name or the list from now.json at build time; photo, split-flap, count off, empty period", () => {
    const doc = page();
    const r0 = tile(doc, id("r0", "w"));
    expect(kText(r0)).toBe("Live now: Most played this week"); // a song plays (the test now.json): played today
    expect(r0.querySelector("[data-ta-name]")!.text).toBe("Wolfgang Amadeus Mozart and the Vienna Philharmonic");
    expect(r0.querySelector("[data-ta-plays]")!.text).toBe("1,204 plays");
    expect(r0.querySelector("img.ta-img")!.getAttribute("alt")).toBe("");
    expect(tile(doc, id("r0", "s")).querySelector("img")).toBeNull(); // small: no photo
    const r1 = tile(doc, id("r1", "l"));
    expect(r1.querySelectorAll("[data-ta-list] li").length).toBe(5);
    expect(r1.querySelector("[data-ta-list] a")!.getAttribute("href")).toBe("https://music.htunteza.com/artist/1");
    const r2 = tile(doc, id("r2", "w"));
    expect(r2.querySelector("[data-ta-flap]")!.getAttribute("aria-label")).toBe("Ado");
    expect(r2.querySelector("img")).toBeNull(); // Ado has no photo: no image element
    const r3 = tile(doc, id("r3", "l"));
    expect(kText(r3)).toBe("My year, year"); // an empty period: no dot
    expect(r3.querySelector(".ta-plays")).toBeNull();
    const r4 = tile(doc, id("r4", "w"));
    expect(r4.querySelector("[data-ta-quiet]")!.hasAttribute("hidden")).toBe(false);
    expect(r4.querySelector(".ta")!.classList.contains("is-empty")).toBe(true);
  });

  it("Reading sources: the picked kinds are marked for the browser; all three is the default (no attribute)", () => {
    const doc = page();
    const root = (tag: string) => tile(doc, id(tag, "l")).querySelector("[data-covers]")!;
    expect(root("e0").getAttribute("data-sources")).toBe("books");
    expect(tile(doc, id("e0", "l")).querySelector("[data-covers-list]")!.getAttribute("aria-label")).toBe("Books I read");
    expect(root("e1").getAttribute("data-sources")).toBe("manga");
    expect(root("e2").hasAttribute("data-sources")).toBe(false);
    expect(tile(doc, id("e2", "l")).querySelector("[data-covers-list]")!.getAttribute("aria-label")).toBe("Manga, books and audiobooks, newest first");
    expect(tile(doc, id("e2", "l")).querySelector("[data-covers-fallback]")!.text).toBe("Manga I read, on AniList (opens in a new tab)");
    expect(root("e3").getAttribute("data-sources")).toBe("audiobooks");
    expect(tile(doc, id("e3", "l")).querySelector("[data-covers-fallback]")!.text).toBe("Audiobooks in progress");
    expect(root("e4").getAttribute("data-sources")).toBe("books,audiobooks");
    // the label follows the kind with one item, unless the owner set one
    expect(root("e3").getAttribute("data-kind-label")).toBe("1");
    expect(root("e5").hasAttribute("data-kind-label")).toBe(false);
    expect(tile(doc, id("e5", "l")).querySelector("[data-k-text]")!.text).toBe("On the shelf");
    expect(tile(doc, id("e2", "l")).querySelector(".k [data-k-text]")!.text).toBe("Reading");
  });

  it("defaults written out draw the same tile as a record without the new keys", () => {
    const doc = page();
    // the type's CSS goes out once per page, inside the first tile of that type (InlineCss): left out here
    const inner = (rid: string) => tile(doc, rid).querySelector(".lay")!.innerHTML.replace(/<style>[\s\S]*?<\/style>/g, "");
    expect(inner(id("d0", "s"))).toBe(inner(id("c0", "s")));
    expect(inner(id("d1", "w"))).toBe(inner(id("d4", "w")));
    expect(inner(id("d2", "l"))).toBe(inner(id("d3", "l")));
  });

  it("no overflow and no hole at 390, 744, 820, 1024, 1366, 1440 and 1920 px, on / and /mm/ (ops/check_layout.js)", () => {
    let text = "";
    try {
      text = execFileSync(process.execPath, [join(WEB, "..", "ops", "check_layout.js"), out], { encoding: "utf-8", timeout: 600_000, stdio: "pipe" });
    } catch (e: any) {
      text = `${e.stdout ?? ""}${e.stderr ?? ""}`;
    }
    expect(text.split("\n").filter((l) => /overflow|hole\(s\)|crashed|returned/.test(l)).join("\n")).toBe("");
    expect(text).toMatch(/layout ok/);
  }, 650_000);
});
