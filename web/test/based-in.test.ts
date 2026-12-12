// @vitest-environment jsdom
/**
 * Based in (owner 2026-12-05: one site-wide setting; lib/based-in.ts): the resolver before and
 * after a move (zone and city, at midnight in the zone before it), the Working hours and Clock models (Automatic follows,
 * pinned stays), the Name rules reading based_in (same behaviour), and tiles-runtime.js switching
 * Automatic tiles at the move under a fake clock (placeOf, the label from data-label-t).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BASED_SEED, DEFAULT_BASED, basedIn, basedProblems, basedShort, basedSummary, packMoves, placeAt, settleBasedIn, storedBasedIn,
} from "../src/lib/based-in";
import { clockModel, followsBase, optionErrors, schemaOf, workModel } from "../src/lib/tile-options";
import { autoDuck } from "../src/lib/tile-duck";
import { BASE_SEED, SEED, packRules, rulePick, storedRules } from "../src/lib/name-rules";
// @ts-ignore plain JS module served from /js/
import * as rt from "../public/js/tiles-runtime.js";

const BEFORE = new Date("2027-01-18T16:59:00Z"); // 23:59 on 18 January in Bangkok
const AFTER = new Date("2027-01-18T17:00:00Z"); // 00:00 on 19 January in Bangkok (18:00 in Oslo)
const seeded = { based_in: BASED_SEED };

describe("the resolver", () => {
  it("before and after the move: zone and city switch at midnight in the zone before it", () => {
    expect(basedIn(seeded, BEFORE)).toEqual({ zone: "Asia/Bangkok", city: "Bangkok" });
    expect(basedIn(seeded, AFTER)).toEqual({ zone: "Europe/Oslo", city: "Trondheim" });
    expect(basedIn(seeded, new Date("2030-06-01T12:00:00Z"))).toEqual({ zone: "Europe/Oslo", city: "Trondheim" });
    // nothing stored: Bangkok, no move (what the site did before)
    expect(basedIn({}, AFTER)).toEqual({ zone: "Asia/Bangkok", city: "Bangkok" });
    expect(basedIn(undefined, AFTER)).toEqual({ zone: "Asia/Bangkok", city: "Bangkok" });
    // an empty city is the zone's last part; moves are taken in date order
    const two = { zone: "Asia/Bangkok", moves: [{ from: "2028-01-01", zone: "Asia/Yangon" }, { from: "2027-01-19", zone: "Europe/Oslo", city: "Trondheim" }] };
    expect(placeAt(two, new Date("2027-06-01T12:00:00Z"))).toEqual({ zone: "Europe/Oslo", city: "Trondheim" });
    expect(placeAt(two, new Date("2028-06-01T12:00:00Z"))).toEqual({ zone: "Asia/Yangon", city: "Yangon" });
    // the next move counts at midnight in the zone before it (Oslo): 23:00 UTC on 31 December
    expect(placeAt(two, new Date("2027-12-31T22:59:00Z")).zone).toBe("Europe/Oslo");
    expect(placeAt(two, new Date("2027-12-31T23:00:00Z")).zone).toBe("Asia/Yangon");
  });

  it("bad values: a bad zone reads as Bangkok, a bad move is left out, a bad city is the zone's name", () => {
    expect(basedProblems(BASED_SEED)).toEqual({});
    const bad = { zone: "Mars/Base", city: "a|b", moves: [{ from: "2027-13-01", zone: "UTC" }, { from: "2027-01-19", zone: "Nowhere" }, { from: "2027-02-01", zone: "UTC", city: "x~y" }] };
    expect(Object.keys(basedProblems(bad))).toEqual(["zone", "city", "moves.0", "moves.1", "moves.2"]);
    expect(placeAt(bad, AFTER)).toEqual({ zone: "Asia/Bangkok", city: "Bangkok" });
    expect(placeAt({ zone: "Europe/Oslo", city: "a|b" }, AFTER)).toEqual({ zone: "Europe/Oslo", city: "Oslo" });
  });

  it("based_in is the stored value; the older duck_rules.base has no reader (2026-12-08)", () => {
    const old = { duck_rules: { rules: [], base: { zone: "Europe/Oslo" } } };
    expect(storedBasedIn(old)).toBeNull();
    expect(storedBasedIn({ ...old, based_in: BASED_SEED })).toBe(BASED_SEED);
    expect(storedBasedIn({})).toBeNull();
  });

  it("settle, pack and the admin lines", () => {
    expect(settleBasedIn(BASED_SEED, BEFORE)).toBe(BASED_SEED);
    expect(settleBasedIn(BASED_SEED, AFTER)).toEqual({ zone: "Europe/Oslo", city: "Trondheim", lat: 63.421, lon: 10.391, moves: [] });
    expect(packMoves(seeded, BEFORE)).toBe("2027-01-19~Europe/Oslo~Trondheim");
    expect(packMoves(seeded, AFTER)).toBe("");
    expect(packMoves({}, BEFORE)).toBe("");
    expect(basedSummary(BASED_SEED, BEFORE)).toBe("Bangkok (Asia/Bangkok), moving to Trondheim on 19 Jan 2027");
    expect(basedSummary(BASED_SEED, AFTER)).toBe("Trondheim (Europe/Oslo)");
    expect(basedSummary(null, AFTER)).toBe("Bangkok (Asia/Bangkok)");
    expect(basedShort(BASED_SEED, BEFORE)).toBe("Bangkok → Trondheim on 19 Jan 2027");
    expect(DEFAULT_BASED).toEqual({ zone: "Asia/Bangkok", city: "Bangkok" });
  });
});

describe("the tiles", () => {
  const bkk = basedIn(seeded, BEFORE);
  const trd = basedIn(seeded, AFTER);

  it("Working hours always follows Based in; its label names {city}; an older stored zone stays pinned", () => {
    expect(schemaOf("WorkHours").map((o) => o.key)).not.toContain("zone");
    expect(schemaOf("WorkHours").map((o) => o.key)).not.toContain("city");
    const s = { label: "{city} (usually)" };
    const a = workModel(s, BEFORE, "en", "", bkk);
    const b = workModel(s, AFTER, "en", "", trd);
    expect([a.tz, a.city, a.label, a.auto, a.labelT]).toEqual(["Asia/Bangkok", "Bangkok", "Bangkok (usually)", true, "{city} (usually)"]);
    expect([b.tz, b.city, b.label]).toEqual(["Europe/Oslo", "Trondheim", "Trondheim (usually)"]);
    expect(b.w).toBeNull(); // no day plan in this test: the clock, the city and the offset only
    // the default label too
    expect(workModel({}, AFTER, "en", "", trd).label).toBe("Working hours in Trondheim");
    // a label without the city never changes (no template)
    expect(workModel({ label: "Office" }, AFTER, "en", "", trd).labelT).toBe("");
    // pinned (stored before 2026-12-05): its own zone and city, whatever Based in says
    const pin = workModel({ zone: "America/New_York", city: "NYC" }, AFTER, "en", "", trd);
    expect([pin.tz, pin.city, pin.auto, pin.labelT]).toEqual(["America/New_York", "NYC", false, ""]);
    expect(followsBase("WorkHours", { zone: "bangkok" })).toBe(false); // an older preset is a stored zone
  });

  it("Clock: Automatic (empty zone) follows Based in and ignores the city option; a stored zone pins it", () => {
    const auto = clockModel({ city: "Ignored" }, AFTER, "en", "", trd);
    expect([auto.tz, auto.city, auto.label, auto.auto, auto.labelT, auto.time]).toEqual(["Europe/Oslo", "Trondheim", "Time in Trondheim", true, "Time in {city}", "18:00"]);
    expect(clockModel({}, BEFORE, "en", "", bkk).label).toBe("Time in Bangkok");
    const pin = clockModel({ zone: "Europe/Oslo", city: "Oslo" }, BEFORE, "en", "", bkk);
    expect([pin.tz, pin.label, pin.auto, pin.labelT]).toEqual(["Europe/Oslo", "Time in Oslo", false, ""]);
    // the city option shows only for a pinned clock; an empty zone is no error
    const city = schemaOf("Clock").find((o) => o.key === "city")!;
    expect(city.when).toEqual({ zone: "*" });
    expect(optionErrors("Clock", {})).toEqual([]);
    // the automatic duck: the country of where the owner is based
    expect(autoDuck("Clock", {}, bkk)).toBe("thai");
    expect(autoDuck("Clock", {}, trd)).toBe("norway");
    expect(autoDuck("Clock", { zone: "Asia/Yangon" }, trd)).toBe("burmese");
  });

  it("the Name rules read the zones of based_in; their behaviour is unchanged", () => {
    expect(storedRules({}).base).toBeUndefined(); // nothing stored: the seed, no zone entry
    // the zones, and the stored cities (weather ducks, 2026-12-06: the weather tier compares the city) and coordinates (weather links)
    expect(storedRules(seeded)).toEqual({ ...SEED, base: { ...BASE_SEED, city: "Bangkok", lat: 13.775, lon: 100.524,
      moves: [{ ...BASE_SEED.moves![0], city: "Trondheim", lat: 63.421, lon: 10.391 }] } });
    const now = new Date("2026-12-05T12:00:00Z");
    // the aurora: off before the move, on after it
    const p = packRules(storedRules(seeded), undefined, now).packed;
    expect(rulePick(p, new Date("2027-01-18T12:00:00Z"), 1, true)[0]).toBe("");
    expect(rulePick(p, new Date("2027-01-19T12:00:00Z"), 1, true)[0]).toBe("aurora");
  });
});

describe("the browser switches Automatic tiles at the move (fake clock)", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 503, json: async () => ({}) })));
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }));
    vi.stubGlobal("localStorage", { getItem: () => null, setItem() {}, removeItem() {} });
  });
  afterEach(() => {
    rt.stop();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.body.innerHTML = "";
  });

  const flap = (v: string) => `<span class="flap" role="img" aria-label="${v}" data-flap data-flap-max="8">${[...v].map((c) => `<span class="c">${c}</span>`).join("")}</span>`;

  it("placeOf: the built zone and city, then each move from its date", () => {
    document.body.innerHTML = `<div data-tz="Asia/Bangkok" data-city="Bangkok" data-moves="2027-01-19~Europe/Oslo~Trondheim"></div>`;
    const el = document.querySelector("div")!;
    expect(rt.placeOf(el, BEFORE)).toEqual(["Asia/Bangkok", "Bangkok"]);
    expect(rt.placeOf(el, AFTER)).toEqual(["Europe/Oslo", "Trondheim"]);
    el.removeAttribute("data-moves");
    expect(rt.placeOf(el, AFTER)).toEqual(["Asia/Bangkok", "Bangkok"]);
  });

  it("Working hours and an Automatic Clock switch zone, city and label; a pinned Clock does not", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2027-01-18T16:58:30Z"));
    const w = workModel({ label: "{city} (usually)" }, BEFORE, "en", "", basedIn(seeded, BEFORE));
    const moves = packMoves(seeded, BEFORE);
    document.body.innerHTML = `
      <div data-tiles>
        <div id="auto" class="clock" data-clock data-tz="Asia/Bangkok" data-moves="${moves}" data-city="Bangkok" data-label-t="Time in {city}">
          <span class="k">Time in Bangkok</span>${flap("23:58")}</div>
        <div id="pin" class="clock" data-clock data-tz="Asia/Bangkok"><span class="k">Time in Bangkok</span>${flap("23:58")}</div>
        <div id="wh" class="wh v-clock" data-work data-clock data-tz="${w.tz}" data-city="${w.city}" data-moves="${moves}" data-label-t="${w.labelT}"
          data-work-texts='${JSON.stringify(w.own)}' data-next="1">
          <span class="k"><span class="live-now" data-live-dot="work" hidden></span>${w.label}</span>${flap("23:58")}
          <span class="sr-only" data-work-sr>${w.city} time. Now ${w.time}.</span></div>
      </div>`;
    rt.init(document);
    const q = (id: string, s: string) => document.querySelector(`#${id} ${s}`)!;
    expect(q("auto", "[data-flap]").getAttribute("aria-label")).toBe("23:58");
    expect(q("wh", ".k").textContent).toBe("Bangkok (usually)");
    vi.advanceTimersByTime(120_000); // 17:00:30 UTC: 00:00 on 19 January in Bangkok, 18:00 in Oslo
    expect(q("auto", "[data-flap]").getAttribute("aria-label")).toBe("18:00");
    expect(q("auto", ".k").textContent).toBe("Time in Trondheim");
    expect(q("pin", "[data-flap]").getAttribute("aria-label")).toBe("00:00");
    expect(q("pin", ".k").textContent).toBe("Time in Bangkok");
    expect(q("wh", "[data-flap]").getAttribute("aria-label")).toBe("18:00");
    expect(q("wh", ".k").textContent).toBe("Trondheim (usually)");
    expect(q("wh", ".live-now")).not.toBeNull(); // the dot stays in the label
    expect(q("wh", "[data-work-sr]").textContent).toMatch(/Trondheim time\. Now 18:00/);
  });
});
