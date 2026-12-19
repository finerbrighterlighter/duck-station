/**
 * Tile templates step 5 (2026-12-04, decision R2-Q7): the new templates Three cities (Cities),
 * Countdown, Daylight and Cited by (CitedBy). Unit tests of lib/tile-options.ts (the models the
 * site, the admin board and the tests share), the NOAA sunrise formula against reference values,
 * the "hide after the day" end (lib/tiles.ts untilOf, resolve, standIns). The browser runtime
 * (tiles-runtime.js) holds the clock and sun rules; lib/tile-options.ts re-exports them.
 * The built tiles, their overflow check and their colours are on the boards of tile-views.test.ts
 * and a11y-colours.test.ts.
 */
import { describe, expect, it } from "vitest";
import registry from "../src/components/tiles/registry.json";
import { OWNER_OPENALEX, citedLink, linkOf,
  citedTotal, citiesModel, countdownEnd, countdownModel, daylightModel, dayLength, optionErrors, optionOf, schemaOf,
  countdownSub, daysUntil, sunBar, sunDay, utcText,
} from "../src/lib/tile-options";
import { resolve, standIns, untilOf } from "../src/lib/tiles";

const DEC = new Date("2026-12-04T05:00:00Z"); // 11:30 in Yangon, 12:00 in Bangkok, 06:00 in Trondheim
const JUL = new Date("2026-07-04T05:00:00Z");
const NEW = ["Cities", "Countdown", "Daylight", "CitedBy"];
const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

describe("registry", () => {
  it("each new template has sizes, a category, a label and a default label", () => {
    const reg = registry as Record<string, any>;
    expect(reg.Cities.sizes).toEqual(["wide", "tall", "large"]);
    expect(reg.Countdown.sizes).toEqual(["small", "wide"]);
    expect(reg.Daylight.sizes).toEqual(["small", "wide", "tall"]);
    expect(reg.CitedBy.sizes).toEqual(["small", "wide"]);
    for (const t of NEW) {
      expect(reg[t].label, t).toBeTruthy();
      expect(reg[t].defaultLabel, t).toBeTruthy();
      expect(["fun", "professional", "personal"], t).toContain(reg[t].category);
    }
    expect(schemaOf("Cities")[0].key).toBe("view");
    expect(schemaOf("Daylight")[0].key).toBe("view");
    expect(schemaOf("Daylight").find((o) => o.key === "label")!.help).toBe("Empty: “Daylight in <place>”.");
  });

  it("number options: a number in its range, else the default and an error", () => {
    expect(optionOf("Daylight", {}, "lat")).toBe(63.43);
    expect(optionOf("Daylight", { lat: 59.91 }, "lat")).toBe(59.91);
    expect(optionOf("Daylight", { lat: 91 }, "lat")).toBe(63.43);
    expect(optionOf("Daylight", { lat: "abc" }, "lat")).toBe(63.43);
    expect(optionErrors("Daylight", { lat: 91 })[0]).toMatch(/Latitude: “91” is not a number from -90 to 90/);
    expect(optionErrors("Daylight", { lat: -33.9, lon: 151.2 })).toEqual([]);
  });

  it("a zone is an IANA name (2026-12-04); an unknown one shows UTC and names the field; older 'other' values read as before", () => {
    expect(optionErrors("Daylight", { zone: "Mars/Base" })).toEqual(["Time zone: “Mars/Base” is not a time zone, so the site shows UTC"]);
    expect(optionErrors("Cities", { zone2: "Nowhere" })[0]).toMatch(/^City 2: “Nowhere” is not a time zone/);
    expect(optionErrors("Cities", { zone2: "Europe/Paris" })).toEqual([]);
    expect(optionErrors("Cities", { zone2: "other", timezone2: "Europe/Paris" })).toEqual([]);
    expect(optionErrors("Cities", { zone3: "none" })).toEqual([]);
  });
});

describe("Three cities", () => {
  it("default: Yangon, Bangkok, Trondheim, 24 h, split-flap, no offsets", () => {
    const c = citiesModel({}, DEC);
    expect(c.label).toBe("Three cities");
    expect([c.view, c.h12, c.offsets]).toEqual(["flap", false, false]);
    expect(c.rows.map((r) => [r.name, r.tz, r.time, r.utc])).toEqual([
      ["Yangon", "Asia/Yangon", "11:30", "UTC+6:30"], ["Bangkok", "Asia/Bangkok", "12:00", "UTC+7"], ["Trondheim", "Europe/Oslo", "06:00", "UTC+1"],
    ]);
  });

  it("two rows, other zones, own names, an unknown zone shows UTC, 12 h, summer time", () => {
    const c = citiesModel({ zone1: "other", timezone1: "America/New_York", city2: "Home", zone3: "none", hours: "12", view: "plain" }, DEC);
    expect(c.rows.map((r) => [r.name, r.time])).toEqual([["New York", "12:00 AM"], ["Home", "12:00 PM"]]);
    expect(c.view).toBe("plain");
    expect(citiesModel({ zone2: "other", timezone2: "Mars/Base" }, DEC).rows[1]).toMatchObject({ name: "UTC", tz: "UTC", fallback: true });
    expect(citiesModel({}, JUL).rows[2].utc).toBe("UTC+2");
    expect(citiesModel({}, DEC, "my", "မြို့ သုံးမြို့").label).toBe("မြို့ သုံးမြို့");
  });

  it("utcText: whole and half hours, west of UTC, UTC itself", () => {
    expect(utcText("Asia/Yangon", DEC)).toBe("UTC+6:30");
    expect(utcText("America/New_York", DEC)).toBe("UTC−5");
    expect(utcText("UTC", DEC)).toBe("UTC");
    expect(utcText("Asia/Kathmandu", DEC)).toBe("UTC+5:45");
  });
});

describe("Countdown", () => {
  it("days before, the text on the day, the text or the date after, no date", () => {
    expect(countdownModel({ date: "2027-01-18" }, DEC)).toMatchObject({ state: "before", value: 45, sub: "days to 18 JAN 2027", label: "Days to go" });
    expect(countdownModel({ date: "2026-12-05" }, DEC)).toMatchObject({ value: 1, sub: "day to 5 DEC 2026" });
    expect(countdownModel({ date: "2026-12-04" }, DEC)).toMatchObject({ state: "today", value: "TODAY", sub: "" });
    expect(countdownModel({ date: "2026-12-04", today: "NOW" }, DEC).value).toBe("NOW");
    expect(countdownModel({ date: "2026-12-01" }, DEC)).toMatchObject({ state: "after", value: "ARRIVED" });
    expect(countdownModel({ date: "2026-12-01", after_text: "LANDED" }, DEC).value).toBe("LANDED");
    expect(countdownModel({ date: "2026-12-01", after: "date" }, DEC).value).toBe("1 DEC 2026");
    expect(countdownModel({ date: "2026-12-01", after: "hide" }, DEC)).toMatchObject({ value: "", hide: true });
    expect(countdownModel({}, DEC)).toMatchObject({ state: "none", value: "" });
    expect(countdownModel({ label: "Days to Trondheim" }, DEC).label).toBe("Days to Trondheim");
  });

  it("hide after the day: the next midnight UTC becomes the tile's end (the earlier end wins)", () => {
    expect(countdownEnd({ date: "2027-01-18", after: "hide" })).toBe("2027-01-19T00:00:00.000Z");
    expect(countdownEnd({ date: "2027-01-18" })).toBe("");
    const t = (id: string, settings: Record<string, any>, show_until: string | null = null, successor = "") => ({
      id, collectionId: "", collectionName: "tiles", published_at: null, type: "Countdown", size: "small", position: 1,
      layout_name: "desktop", layout: { desktop: { position: 1, size: "small" } }, settings, label_mm: "", show_from: null, show_until, successor,
    }) as any;
    expect(untilOf(t("a", { date: "2027-01-18", after: "hide" }))).toBe("2027-01-19T00:00:00.000Z");
    expect(untilOf(t("a", { date: "2027-01-18", after: "hide" }, "2027-01-10 00:00:00.000Z"))).toBe("2027-01-10 00:00:00.000Z");
    expect(untilOf(t("a", { date: "2027-01-18" }))).toBeNull();
    const hide = t("a", { date: "2026-12-01", after: "hide", on_end: "none" });
    const keep = t("b", { date: "2026-12-01" });
    expect(resolve([hide, keep], DEC).map((x) => x.id)).toEqual(["b"]);
    // "When it ends" unset: a blank block holds the place (decisions "When it ends")
    expect(resolve([t("a", { date: "2026-12-01", after: "hide" }), keep], DEC).map((x) => x.id)).toEqual(["end-a", "b"]);
    // before the day it shows, with a stand-in (a Duck) waiting for the end
    const soon = t("c", { date: "2026-12-10", after: "hide" });
    expect(resolve([soon], DEC).map((x) => x.id)).toEqual(["c"]);
    expect(standIns([soon], [soon]).map((s) => [s.for, s.tile.type])).toEqual([["c", "Duck"]]);
  });
});

describe("Daylight (NOAA)", () => {
  // reference values (NOAA solar calculator, local clock time; within 3 minutes)
  const near = (got: string, want: string) => expect(Math.abs(minutes(got) - minutes(want)), `${got} vs ${want}`).toBeLessThanOrEqual(3);

  it("Trondheim at the winter solstice, Oslo at midsummer, Yangon in December", () => {
    const t = daylightModel({}, new Date("2026-12-21T12:00:00Z"));
    near(t.rise, "10:01"); near(t.set, "14:32");
    expect(t.length).toMatch(/^4H 3\dM$/);
    expect(t.label).toBe("Daylight in Trondheim");
    const o = daylightModel({ lat: 59.91, lon: 10.75, place: "Oslo", zone: "oslo" }, new Date("2026-06-21T12:00:00Z"));
    near(o.rise, "03:54"); near(o.set, "22:44");
    expect(o.length).toMatch(/^18H 4\dM|^18H 5\dM$/);
    const y = daylightModel({ lat: 16.8, lon: 96.15, zone: "yangon", place: "Yangon" }, DEC);
    near(y.rise, "06:19"); near(y.set, "17:30");
  });

  it("polar night and midnight sun: deadpan text, no numbers; the bar empty or full", () => {
    const n = daylightModel({ lat: 69.65, lon: 18.96, place: "Tromsø" }, DEC);
    expect([n.kind, n.polar, n.length, n.rise, n.set, n.bar]).toEqual(["night", "Sun: not today.", "", "", "", []]);
    const d = daylightModel({ lat: 69.65, lon: 18.96 }, new Date("2026-06-21T12:00:00Z"));
    expect([d.kind, d.polar, d.bar]).toEqual(["day", "Sun: not setting.", [{ from: 0, to: 100 }]]);
  });

  it("the zone of the place decides the date and the clock; the bar runs from local midnight", () => {
    const t = daylightModel({ view: "bar" }, DEC);
    expect(t.view).toBe("bar");
    expect(t.bar).toHaveLength(1);
    expect(t.bar[0].from).toBeCloseTo((minutes(t.rise) / 1440) * 100, 1);
    expect(t.bar[0].to).toBeCloseTo((minutes(t.set) / 1440) * 100, 1);
    expect(dayLength(311)).toBe("5H 11M");
    // a day whose sunset falls after local midnight wraps round the bar
    const wrap = sunBar({ kind: "normal", minutes: 1300, rise: new Date("2026-06-01T01:00:00Z"), set: new Date("2026-06-01T22:30:00Z") }, "Europe/Oslo");
    expect(wrap).toEqual([{ from: 0, to: 2.08 }, { from: 12.5, to: 100 }]);
  });

  // sunDay, sunBar, dayLength, utcText, daysTo and countdownSub are one implementation each
  // (public/js/tiles-runtime.js; lib/tile-options.ts re-exports them): no parity check
  it("UTC offsets, day counts and the Countdown line", () => {
    expect([utcText("Asia/Yangon", DEC), utcText("America/New_York", DEC), utcText("UTC", DEC), utcText("Europe/Oslo", DEC), utcText("Europe/Oslo", JUL)])
      .toEqual(["UTC+6:30", "UTC\u22125", "UTC", "UTC+1", "UTC+2"]);
    expect(daysUntil("2027-01-18", DEC)).toBe(45);
    expect(countdownModel({ date: "2027-01-18" }, DEC).sub).toBe("days to 18 JAN 2027");
    expect(countdownSub(1, "2027-01-18")).toBe("day to 18 JAN 2027");
  });
});

describe("Cited by", () => {
  const works = [
    { doi: "10.1000/a", authors: [{ highlight: true }] },
    { doi: "https://doi.org/10.1000/B", authors: [{ highlight: false }, { highlight: true }] },
    { doi: "10.1000/a", authors: [{ highlight: true }] }, // the same DOI twice counts once
    { doi: "", authors: [{ highlight: true }] },
    { doi: "10.1000/c", authors: [] }, // no count for it
  ];
  const counts = { "10.1000/a": 1200, "10.1000/b": 34 };

  it("the link: the owner's link when valid, else the OpenAlex page, else the works list", () => {
    const oa = "https://openalex.org/authors/A5065083669";
    expect(citedLink({}, oa)).toEqual({ href: oa, external: true, dest: "OpenAlex profile" });
    // the redirect to all citing works (openalex.json citing_url, 2026-12-18)
    expect(citedLink({}, "/cited-by")).toEqual({ href: "/cited-by", external: true, dest: "citing works on OpenAlex" });
    expect(citedLink({ href: "/works/" }, "/cited-by").href).toBe("/works/");
    expect(citedLink({ href: " https://www.example.org/me " }, oa)).toEqual({ href: "https://www.example.org/me", external: true, dest: "example.org" });
    expect(citedLink({ href: "/works/" }, oa)).toEqual({ href: "/works/", external: false, dest: "All works" });
    expect(citedLink({ href: "/cv/" }, oa)).toEqual({ href: "/cv/", external: false, dest: "/cv/" });
    for (const bad of ["http://example.org", "javascript:alert(1)", "//evil.example", "example.org", "https://", "mailto:a@b.c"]) {
      expect(citedLink({ href: bad }, oa).href, bad).toBe(oa);
      expect(optionErrors("CitedBy", { href: bad })[0], bad).toMatch(/Link: .* is not an https:\/\/ link or an address/);
    }
    expect(optionErrors("CitedBy", { href: "https://example.org/x" })).toEqual([]);
    expect(citedLink({}, "")).toEqual({ href: "/works/", external: false, dest: "All works" });
    expect(citedLink({}, "", "my").href).toBe("/mm/works/");
    expect([linkOf("/a b"), linkOf(42), linkOf("https://a.org/x?y=1")]).toEqual(["", "", "https://a.org/x?y=1"]);
    expect(OWNER_OPENALEX).toBe(oa);
  });

  it("all works or first-author works, each DOI once; no counts at all is unknown", () => {
    expect(citedTotal(works, counts)).toEqual({ total: 1234, works: 2, known: true });
    expect(citedTotal(works, counts, "first")).toEqual({ total: 1200, works: 1, known: true });
    expect(citedTotal(works, {})).toEqual({ total: 0, works: 0, known: false });
  });
});
