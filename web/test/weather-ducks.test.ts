// @vitest-environment jsdom
/**
 * Weather ducks (2026-12-06, docs/plans/done/2026-12-06-weather-ducks.md): the weather tier of the Name
 * tile duck rules (lib/name-rules.ts) and its runtime copy (public/js/tiles-runtime.js
 * nameRuleDuck), which must agree. After every date rule and the rare duck, before the blueprint.
 * The default list uses the kit's weather ducks; the ducks the kit does not have yet are left out
 * at build (FULL below stands for the kit after the next duck sync).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  DEFAULT_COORDS, SEED, WEATHER_SEED, fillLink, packRules, packText, rulePick, storedRules, storedWeather, weatherLinkError, weatherMatch, weatherProblem, weatherTests,
  type DuckRules, type WeatherRule,
} from "../src/lib/name-rules";
import { BASED_SEED } from "../src/lib/based-in";
import { KIT_DUCKS } from "../src/lib/tile-options";
import { DUCK_LABEL_MAX, labelTooLong, weatherLabel } from "../src/lib/name-rules";
// @ts-ignore plain CommonJS
import { BUBBLE_LABELS } from "../../ops/check_layout.js";
// @ts-ignore plain JS module
import * as rt from "../public/js/tiles-runtime.js";

const NEW = ["storm", "haze", "heat", "icy", "sleet", "fog", "windy", "hot", "cloudy", "partly-cloudy", "sunny", "clear-night"];
const FULL: ReadonlySet<string> = new Set([...KIT_DUCKS, ...NEW]);
const NOON = new Date("2026-12-10T05:00:00Z"); // 12:00 in Bangkok, no date rule
const AFTER = new Date("2027-02-10T12:00:00Z"); // based in Trondheim
const seedRules = (): DuckRules => storedRules({ based_in: BASED_SEED });
/** The default weather rules without their links (the tests from before the links). */
const NOLINK = { rules: WEATHER_SEED.rules.map(({ link: _l, ...r }) => r) };
const nowJson = (data: Record<string, any>, at = NOON, extra: Record<string, any> = {}) => ({
  weather: { ok: true, fetched_at: new Date(at.getTime() - 10 * 6e4).toISOString(), data: { city: "Bangkok", day: true, wind: 2, ...data } },
  ...extra,
});
const air = (aqi: number, ok = true, zone = "Asia/Bangkok") => ({ air: { ok, data: { [zone]: { aqi } } } });
/** The pick of the build-side function and of the runtime copy, which must agree. */
function both(p: ReturnType<typeof packRules>["packed"], d: Date, now: any, roll = 1, au = false): [string, string, string] {
  const a = rulePick(p, d, roll, au, now);
  expect(rt.nameRuleDuck(packText(p!), d, roll, au, now)).toEqual(a);
  return a;
}

describe("the weather rules", () => {
  it("the defaults: sixteen rows in the owner's order, valid once the kit has the ducks", () => {
    expect(WEATHER_SEED.rules.map((r) => r.duck)).toEqual([
      "storm", "haze", "heat", "icy", "sleet", "snow", "rain", "fog", "windy", "aurora", "cold", "hot", "cloudy", "partly-cloudy", "sunny", "clear-night"]);
    for (const r of WEATHER_SEED.rules) {
      expect(weatherProblem(r, FULL), r.duck).toBe("");
      expect(r.label ?? "", r.duck).not.toMatch(/!/);
    }
    expect(SEED.weather).toBe(WEATHER_SEED);
  });

  it("ducks the kit does not have yet: left out at build with no warning; the ducks it has stay", () => {
    const { packed, warnings } = packRules(seedRules(), undefined, NOON);
    expect(warnings).toEqual([]);
    // off rows (owner 2026-12-06, option B: the 4 everyday rows ship off) are never packed either
    const have = WEATHER_SEED.rules.filter((r) => !r.off).map((r) => r.duck).filter((d) => KIT_DUCKS.has(d));
    expect(packed!.w!.map((e) => e[0])).toEqual(have);
    expect(have).toEqual(expect.arrayContaining(["snow", "rain", "cold", "hot"]));
    // the admin still names them
    expect(weatherProblem({ duck: "not-drawn-yet" })).toMatch(/kit duck/);
    // other problems still warn
    expect(packRules({ rules: [], weather: { rules: [{ duck: "rain", t_min: 5, t_max: 1 }] } }).warnings)
      .toEqual([expect.stringMatching(/weather rule 1: .*above the highest.* Dropped/)]);
  });

  it("no weather key: the code defaults; a stored list is used as it is; junk keys read as defaults", () => {
    expect(storedRules({}).weather).toBe(WEATHER_SEED);
    expect(storedRules({ duck_rules: { rules: [] } }).weather).toBe(WEATHER_SEED);
    const own = { off: true, rules: [{ cond: ["fog"], duck: "sleep" }] };
    expect(storedRules({ duck_rules: { rules: [], weather: own } }).weather).toEqual(own);
    expect(storedWeather({ weather: { rules: "x" } })).toBe(WEATHER_SEED);
    expect(storedWeather({ weather: { rules: [null, { duck: "rain" }] } })).toEqual({ rules: [{ duck: "rain" }] });
  });

  it("checks: duck, words, ranges, min ≤ max, label, aurora", () => {
    const ok: WeatherRule = { duck: "rain" };
    expect(weatherProblem(ok)).toBe("");
    expect(weatherProblem({ ...ok, cond: ["drizzle" as any] })).toMatch(/weather words/);
    expect(weatherProblem({ ...ok, t_min: -61 })).toMatch(/temperature/);
    expect(weatherProblem({ ...ok, t_min: 5, t_max: 1 })).toMatch(/above the highest/);
    expect(weatherProblem({ ...ok, wind_min: 101 })).toMatch(/m\/s/);
    expect(weatherProblem({ ...ok, aqi_min: -1 })).toMatch(/air quality/);
    expect(weatherProblem({ ...ok, aurora: "yes" as any })).toMatch(/Northern lights/);
    expect(weatherProblem({ ...ok, label: "a|b" })).toMatch(/\| or ~/);
  });

  it("packed tests: fixed places, unset places as _", () => {
    expect(weatherTests({ duck: "x" })).toBe("");
    expect(weatherTests({ duck: "x", cond: ["rain", "snow"], t_min: -4, t_max: 5, day: false, wind_min: 10.8, aqi_min: 151, aurora: true }))
      .toBe("rain/snow:-4:5:0:10.8:151:1");
    expect(weatherTests({ duck: "x", t_max: -5 })).toBe(":_:-5");
    expect(weatherTests({ duck: "x", cond: ["clear"], day: true })).toBe("clear:_:_:1");
    expect(weatherTests({ duck: "x", aurora: true })).toBe(":_:_:_:_:_:1");
    expect(weatherMatch("", { city: "B", t: 1, cond: "clear", day: true })).toBe(true);
    expect(weatherMatch(":_:_:_:_:50", { city: "B", t: 1, cond: "clear", day: true })).toBe(false); // AQI test, no AQI
  });

  it("the build packs them after the rare duck, and the zones carry the cities", () => {
    const { packed } = packRules({ ...seedRules(), weather: NOLINK, rare: { duck: "sceptic", one_in: 20 } }, FULL, NOON);
    expect(packed!.z).toEqual([["", "Asia/Bangkok", "Bangkok"], ["2027-01-19", "Europe/Oslo", "Trondheim"]]);
    const text = packText(packed!);
    expect(text.startsWith("z~~Asia/Bangkok~~Bangkok|z~~Europe/Oslo~2027-01-19~Trondheim|")).toBe(true);
    expect(text).toContain("|x~20~sceptic|w~~storm~Thunderstorm.~storm|w~~haze~Hazy air. AQI {aqi}.~:_:_:_:_:151|");
    // the 4 everyday rows ship off (owner 2026-12-06, option B): not packed; "hot" is the last row
    expect(text.endsWith("|w~~hot~{t}°. Hot.~:32")).toBe(true);
    for (const d of ["cloudy", "partly-cloudy", "sunny", "clear-night"]) expect(text).not.toContain(`|w~~${d}~`);
    // off: the group or a row; nothing left: no "w" entries, no cities
    const off = packRules({ ...seedRules(), weather: { off: true, rules: WEATHER_SEED.rules } }, FULL, NOON).packed!;
    expect(off.w).toBeUndefined();
    expect(off.z).toEqual([["", "Asia/Bangkok"], ["2027-01-19", "Europe/Oslo"]]);
    const one = packRules({ rules: [], weather: { rules: [{ duck: "rain", off: true }, { duck: "snow" }] } }, undefined, NOON).packed!;
    expect(one.w).toEqual([["snow", "", ""]]);
    expect(one.z).toBeUndefined(); // the default place: the runtime's default is Bangkok
  });
});

describe("the label bubble fits (owner: no clipping on the home screen)", () => {
  it("every default label fits DUCK_LABEL_MAX, has no city, and ops/check_layout.js opens the longest", () => {
    for (const r of WEATHER_SEED.rules) expect(r.label, r.duck).not.toContain("{city}");
    const filled = WEATHER_SEED.rules.map((r) => [
      weatherLabel(r.label ?? "", { city: "Trondheim", t: -12, cond: "clear", day: true, q: 162 }),
      weatherLabel(r.label ?? "", { city: "Trondheim", t: 35, cond: "clear", day: true, q: 162 }),
    ]).flat();
    const all = [...filled, ...SEED.rules.map((r) => r.label ?? "")];
    for (const l of all) expect(labelTooLong(l), l).toBe("");
    const longest = Math.max(...filled.map((l) => l.length));
    expect(Math.max(...(BUBBLE_LABELS as string[]).map((l) => l.length))).toBeGreaterThanOrEqual(longest);
    expect((BUBBLE_LABELS as string[]).some((l) => l.length === Math.max(...SEED.rules.map((r) => (r.label ?? "").length)))).toBe(true);
    expect(labelTooLong("x".repeat(DUCK_LABEL_MAX + 1))).toMatch(/61 of 60/);
  });
});

describe("the weather pick (build side and runtime agree)", () => {
  const p = packRules(seedRules(), FULL, NOON).packed!;

  it("each default row in order", () => {
    for (const [data, extra, want] of [
      [{ cond: "storm", t: 36 }, air(200), ["storm", "Thunderstorm.", ""]],
      [{ cond: "rain", t: 36 }, air(160), ["haze", "Hazy air. AQI 160.", ""]],
      [{ cond: "clear", t: 35 }, air(151, false), ["heat", "35°. Too hot.", ""]],
      [{ cond: "rain", t: 0 }, {}, ["icy", "Freezing rain.", ""]],
      [{ cond: "sleet", t: -2 }, {}, ["icy", "Freezing rain.", ""]],
      [{ cond: "sleet", t: 1 }, {}, ["sleet", "Sleet.", ""]],
      [{ cond: "snow", t: -10 }, {}, ["snow", "Snowing.", ""]],
      [{ cond: "rain", t: 27 }, air(150), ["rain", "Raining.", ""]],
      [{ cond: "fog", t: 8 }, {}, ["fog", "Foggy. Nothing to see.", ""]],
      [{ cond: "clear", t: 8, wind: 10.8 }, {}, ["windy", "Windy.", ""]],
      [{ cond: "cloudy", t: -5 }, {}, ["cold", "−5°. Cold.", ""]],
      [{ cond: "clear", t: 32 }, {}, ["hot", "32°. Hot.", ""]],
      // the 4 everyday rows ship off (owner 2026-12-06, option B): no weather duck, the blueprint stays
      [{ cond: "cloudy", t: 6 }, {}, ["", "", ""]],
      [{ cond: "partly", t: 6 }, {}, ["", "", ""]],
      [{ cond: "clear", t: 31 }, {}, ["", "", ""]],
      [{ cond: "clear", t: 20, day: false }, {}, ["", "", ""]],
    ] as const) {
      const link = !want[0] ? "" : want[0] === "haze" ? "https://aqicn.org/city/bangkok/" : "https://www.yr.no/en/forecast/daily-table/13.775,100.524";
      expect([data, both(p, NOON, nowJson(data, NOON, extra))]).toEqual([data, [want[0], want[1], link]]);
    }
  });

  it("no wind in the feed: no windy duck; the aurora row needs the aurora and a base in Norway", () => {
    const { wind: _w, ...noWind } = nowJson({ cond: "clear", t: 8 }).weather.data;
    expect(both(p, NOON, { weather: { ...nowJson({}).weather, data: noWind } })[0]).toBe(""); // sunny ships off: the blueprint
    const night = nowJson({ cond: "partly", t: 2, day: false, city: "Trondheim" }, AFTER);
    // the aurora tier of the date rules wins first; this list alone: the aurora row
    const only = packRules({ rules: [], base: BASED_SEED as any, weather: WEATHER_SEED }, FULL, NOON).packed!;
    expect(both(only, AFTER, night, 1, true)[0]).toBe("aurora");
    expect(both(only, AFTER, night, 1, false)[0]).toBe(""); // partly-cloudy ships off: the blueprint
    expect(both(only, NOON, nowJson({ cond: "partly", t: 30 }), 1, true)[0]).toBe(""); // Bangkok: no aurora
  });

  it("labels: a sentence with a missing value is left out; a test on a missing value never matches", () => {
    const own = packRules({ rules: [], weather: { rules: [
      { cond: ["clear"], duck: "duck", label: "Hazy air in {city}. AQI {aqi}." },
      { cond: ["rain"], duck: "rain", label: "{t}° in {city}. Wet." },
      { cond: ["snow"], duck: "snow", label: "AQI {aqi}. {t}°." },
      { cond: ["fog"], duck: "cold", label: "Fog {nope}." },
      { t_max: 5, duck: "winter" },
      { duck: "sleep", label: "Fallback in {city}." },
    ] } }, undefined, NOON).packed!;
    const w = (data: Record<string, any>, extra = {}) => nowJson(data, NOON, extra);
    // normal case, then missing AQI
    expect(both(own, NOON, w({ cond: "clear", t: 20 }, air(160)))).toEqual(["duck", "Hazy air in Bangkok. AQI 160.", ""]);
    expect(both(own, NOON, w({ cond: "clear", t: 20 }))).toEqual(["duck", "Hazy air in Bangkok.", ""]);
    expect(both(own, NOON, w({ cond: "clear", t: 20 }, air(160, false)))).toEqual(["duck", "Hazy air in Bangkok.", ""]);
    // missing t: its sentence goes; every sentence gone: the duck with no label
    expect(both(own, NOON, w({ cond: "rain", t: undefined }))).toEqual(["rain", "Wet.", ""]);
    expect(both(own, NOON, w({ cond: "snow", t: undefined }))).toEqual(["snow", "", ""]);
    expect(both(own, NOON, w({ cond: "fog", t: 3 }))).toEqual(["cold", "", ""]); // an unknown placeholder is missing too
    // a temperature test with no temperature never matches: the next row wins
    expect(both(own, NOON, w({ cond: "partly", t: undefined }))).toEqual(["sleep", "Fallback in Bangkok.", ""]);
    expect(both(own, NOON, w({ cond: "partly", t: 2 }))).toEqual(["winter", "", ""]);
    // a day test with no day flag never matches
    const night = packRules({ rules: [], weather: { rules: [{ day: false, duck: "sleep" }] } }, undefined, NOON).packed!;
    expect(both(night, NOON, w({ cond: "clear", t: 1, day: undefined }))[0]).toBe("");
    expect(both(night, NOON, w({ cond: "clear", t: 1, day: false }))[0]).toBe("sleep");
  });

  it("no weather duck: stale (2 h), not ok, another city, no now.json", () => {
    const rain = { cond: "rain", t: 27 };
    const old = { weather: { ok: true, fetched_at: new Date(NOON.getTime() - 2 * 36e5).toISOString(), data: { city: "Bangkok", ...rain } } };
    expect(both(p, NOON, old)[0]).toBe("");
    expect(both(p, NOON, { weather: { ...nowJson(rain).weather, ok: false } })[0]).toBe("");
    expect(both(p, NOON, nowJson({ ...rain, city: "Trondheim" }))[0]).toBe("");
    expect(both(p, NOON, null)[0]).toBe("");
    expect(both(p, NOON, { weather: { ...nowJson(rain).weather, fetched_at: new Date(NOON.getTime() + 2 * 36e5).toISOString() } })[0]).toBe("");
  });

  it("after the move the current city is Trondheim (the zone entry's city)", () => {
    const snow = { cond: "snow", t: -3 };
    expect(both(p, AFTER, nowJson({ ...snow, city: "Trondheim" }, AFTER))).toEqual(["snow", "Snowing.", "https://www.yr.no/en/forecast/daily-table/63.421,10.391"]);
    // {city} still works in an own label
    const own = packRules({ rules: [], base: BASED_SEED as any, weather: { rules: [{ duck: "snow", label: "Snow in {city}." }] } }, undefined, NOON).packed!;
    expect(both(own, AFTER, nowJson({ ...snow, city: "Trondheim" }, AFTER))[1]).toBe("Snow in Trondheim.");
    expect(both(p, AFTER, nowJson(snow, AFTER))[0]).toBe("");
    // the AQI of the current base zone
    const haze = nowJson({ cond: "clear", t: 1, city: "Trondheim" }, AFTER, air(170, true, "Europe/Oslo"));
    expect(both(p, AFTER, haze)[0]).toBe("haze");
  });

  it("date rules and the rare duck win over the weather", () => {
    const rain = nowJson({ cond: "rain", t: 25 }, new Date("2026-12-24T05:00:00Z"));
    expect(both(p, new Date("2026-12-24T05:00:00Z"), rain)[0]).toBe("santa");
    const rare = packRules({ ...seedRules(), rare: { duck: "sceptic", one_in: 2 } }, FULL, NOON).packed!;
    expect(both(rare, NOON, nowJson({ cond: "rain", t: 25 }), 0.1)[0]).toBe("sceptic");
    expect(both(rare, NOON, nowJson({ cond: "rain", t: 25 }), 0.9)[0]).toBe("rain");
  });

  it("an older cached runtime never matches a weather entry or a zone entry with a city", () => {
    const oldRt = readFileSync(join(__dirname, "fixtures", "name-rule-duck-v1.js"), "utf8");
    const oldPick = new Function(`${oldRt}; return nameRuleDuck;`)();
    const only = packText(packRules({ rules: [], base: BASED_SEED as any, weather: WEATHER_SEED }, FULL, NOON).packed!);
    for (const d of ["2026-12-05", "2027-01-05", "2027-12-31"]) expect(oldPick(only, new Date(`${d}T12:00:00`), 1, false)[0]).toBe("");
  });
});

describe("the runtime page: the weather duck after the first now.json read", () => {
  afterEach(() => { rt.stop(); vi.useRealTimers(); vi.unstubAllGlobals(); document.body.innerHTML = ""; });

  it("swaps in the duck with its label once now.json says rain in the base city", async () => {
    vi.useFakeTimers({ now: NOON, toFake: ["Date"] });
    const body = nowJson({ cond: "rain", t: 27 });
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => body })));
    const rules = packText(packRules({ ...seedRules(), weather: NOLINK }, undefined, NOON).packed!);
    document.body.innerHTML = `<div data-tiles data-now="/now.json"><div data-name-tile><span class="hide-duck"><img src="/ducks/blueprint/duck.svg" alt=""></span><p class="hint">Something</p></div></div>`;
    document.querySelector<HTMLElement>("[data-name-tile]")!.dataset.duckRules = rules; // the labels hold apostrophes
    rt.init(document);
    expect(document.querySelector("img")!.getAttribute("src")).toBe("/ducks/blueprint/duck.svg"); // before the read
    await rt.ready;
    expect(document.querySelector("img")!.getAttribute("src")).toBe("/ducks/rain.svg");
    const d = document.querySelector<HTMLElement>(".hide-duck")!;
    expect([d.tagName, d.dataset.duckLabel]).toEqual(["SPAN", "Raining."]);
    expect(document.querySelector(".hint")!.textContent).toBe("Raining.");
    expect(document.querySelector("[data-name-tile]")!.classList.contains("duck-rule")).toBe(true);
  });
});

describe("admin helpers (Settings, Ducks, Weather)", () => {
  it("conditions as words", async () => {
    const { weatherWhen } = await import("../src/lib/name-rules");
    expect(weatherWhen({ duck: "icy", cond: ["rain", "sleet"], t_max: 0 })).toBe("Rain or sleet, 0° or colder");
    expect(weatherWhen({ duck: "x", cond: ["clear"], day: false })).toBe("Clear, night");
    expect(weatherWhen({ duck: "x", t_min: -4, t_max: 5, wind_min: 10.8, aqi_min: 151, aurora: true }))
      .toBe("−4° to 5°, wind 10.8 m/s or more, AQI 151 or more, northern lights likely");
    expect(weatherWhen({ duck: "x", cond: ["partly", "cloudy", "fog"] })).toBe("Partly cloudy, cloudy or fog");
    expect(weatherWhen({ duck: "x" })).toBe("Any weather");
  });

  it("warnings: a duck the kit lacks, a rule an earlier one always wins over, a catch-all before others", async () => {
    const { weatherWarnings, weatherCovers, weatherError } = await import("../src/lib/name-rules");
    expect(weatherCovers({ cond: ["rain", "sleet"] }, { cond: ["rain"], t_max: 0 })).toBe(true);
    expect(weatherCovers({ cond: ["rain"], t_max: 0 }, { cond: ["rain"] })).toBe(false);
    expect(weatherCovers({ t_min: 32 }, { t_min: 35 })).toBe(true);
    expect(weatherCovers({ t_min: 35 }, { t_min: 32 })).toBe(false);
    const w = weatherWarnings([
      { cond: ["rain"], duck: "rain" },
      { cond: ["rain"], t_max: 0, duck: "snow" }, // after a wider rain rule: never shows
      { duck: "not-drawn", cond: ["fog"] },
      { cond: ["snow"], duck: "snow", off: true },
      { duck: "cold" }, // catch-all before the last rule
      { cond: ["clear"], duck: "hot" }, // after the catch-all
    ]);
    expect(w[1]).toMatch(/Rule 1 always wins/);
    expect(w[2]).toMatch(/no “not-drawn” duck yet/);
    expect(w[3]).toBeUndefined();
    expect(w[4]).toMatch(/every weather/);
    expect(w[5]).toMatch(/Rule 5 always wins/);
    expect(Object.keys(weatherWarnings(WEATHER_SEED.rules, FULL))).toEqual([]); // the defaults have no warning
    expect(weatherError({ duck: "not-drawn" })).toBe("");
    expect(weatherError({ duck: "" })).toMatch(/Pick a duck/);
    expect(weatherError({ duck: "x", t_min: 9, t_max: 1 })).toMatch(/above/);
  });
});

describe("weather duck links (owner, 2026-12-06)", () => {
  const YR = "https://www.yr.no/en/forecast/daily-table/{lat},{lon}";
  const place = (city: string, lat: number | null, lon: number | null, ok = true) => ({ place: { ok, data: { city, zone: "Asia/Bangkok", lat, lon } } });

  it("the defaults: Yr by coordinates, the haze duck WAQI by city", () => {
    for (const r of WEATHER_SEED.rules) expect([r.duck, r.link]).toEqual([r.duck, r.duck === "haze" ? "https://aqicn.org/city/{city}/" : YR]);
    for (const r of WEATHER_SEED.rules) expect(weatherProblem(r, FULL), r.duck).toBe("");
  });

  it("fillLink: {lat}, {lon} and {city} fill in; a missing value gives no link", () => {
    expect(fillLink(YR, { lat: 13.775, lon: 100.524 })).toBe("https://www.yr.no/en/forecast/daily-table/13.775,100.524");
    expect(fillLink("https://aqicn.org/city/{city}/", { city: "Chiang Mai" })).toBe("https://aqicn.org/city/chiang-mai/");
    expect(fillLink(YR, { lat: 63.421, lon: null })).toBe("");
    expect(fillLink(YR, {})).toBe("");
    expect(fillLink("https://aqicn.org/city/{city}/", { city: " " })).toBe("");
    expect(fillLink("https://x.org/{nope}", { lat: 1, lon: 2, city: "B" })).toBe("");
    expect(fillLink("https://x.org/plain", {})).toBe("https://x.org/plain");
    expect(fillLink("", { lat: 1, lon: 2 })).toBe("");
  });

  it("checks: https only, known placeholders only", () => {
    expect(weatherLinkError("")).toBe("");
    expect(weatherLinkError(YR)).toBe("");
    expect(weatherLinkError("http://x.org/{lat}")).toMatch(/https/);
    expect(weatherLinkError("https://x.org/{zone}")).toMatch(/\{lat\}, \{lon\} and \{city\}/);
    expect(weatherLinkError("https://x.org/{ lat }")).toMatch(/\{lat\}/);
    expect(weatherLinkError("https://x.org/{lat")).toMatch(/\{lat\}/);
    // no inherited names fill in (build and runtime)
    expect(fillLink("https://x.org/{constructor}", { lat: 1, lon: 2, city: "B" })).toBe("");
    expect(rt.nameRuleDuck("w~~rain~~~https://x.org/{toString}", NOON, 1, false, nowJson({ cond: "rain", t: 1 }))).toEqual(["rain", "", ""]);
    expect(weatherProblem({ duck: "rain", link: "javascript:alert(1)" })).not.toBe("");
    expect(weatherProblem({ duck: "rain", link: "https://x.org/{town}" })).toMatch(/\{lat\}/);
  });

  it("the build packs the link last and the zones carry the coordinates only when a link needs them", () => {
    const { packed } = packRules(seedRules(), FULL, NOON);
    expect(packed!.z).toEqual([["", "Asia/Bangkok", "Bangkok", "13.775,100.524"], ["2027-01-19", "Europe/Oslo", "Trondheim", "63.421,10.391"]]);
    const text = packText(packed!);
    expect(text.startsWith("z~~Asia/Bangkok~~Bangkok~13.775,100.524|z~~Europe/Oslo~2027-01-19~Trondheim~63.421,10.391|")).toBe(true);
    expect(text).toContain(`|w~~haze~Hazy air. AQI {aqi}.~:_:_:_:_:151~https://aqicn.org/city/{city}/|`);
    expect(text.endsWith(`|w~~hot~{t}°. Hot.~:32~${YR}`)).toBe(true); // the 4 everyday rows ship off (option B)
    // no link: no coordinates, and no fifth field
    const plain = packRules({ ...seedRules(), weather: { rules: WEATHER_SEED.rules.map(({ link: _l, ...r }) => r) } }, FULL, NOON).packed!;
    expect(plain.z).toEqual([["", "Asia/Bangkok", "Bangkok"], ["2027-01-19", "Europe/Oslo", "Trondheim"]]);
    expect(packText(plain).endsWith("|w~~hot~{t}°. Hot.~:32")).toBe(true);
    // a city with no stored coordinates and none known: no coordinates
    const far = packRules({ rules: [], base: { zone: "Asia/Tokyo", city: "Tokyo" }, weather: { rules: [{ duck: "rain", link: YR }] } }, undefined, NOON).packed!;
    expect(far.z).toEqual([["", "Asia/Tokyo", "Tokyo"]]);
    // stored coordinates win over the known ones; | and ~ in a link are encoded
    const own = packRules({ rules: [], base: { zone: "Asia/Bangkok", city: "Bangkok", lat: 1.5, lon: -2 }, weather: { rules: [{ duck: "rain", link: "https://x.org/a|b~{lat}" }] } }, undefined, NOON).packed!;
    expect(own.z).toEqual([["", "Asia/Bangkok", "Bangkok", "1.5,-2"]]);
    expect(own.w).toEqual([["rain", "", "", "https://x.org/a%7Cb%7E{lat}"]]);
  });

  it("the pick fills the link from now.json place, else the build's coordinates, else no link", () => {
    const p = packRules(seedRules(), FULL, NOON).packed!;
    const rain = { cond: "rain", t: 27 };
    const yr = (ll: string) => `https://www.yr.no/en/forecast/daily-table/${ll}`;
    expect(both(p, NOON, nowJson(rain, NOON, place("Bangkok", 13.75, 100.5)))).toEqual(["rain", "Raining.", yr("13.75,100.5")]);
    // no place in now.json, place not ok, or for another city: the build's coordinates
    expect(both(p, NOON, nowJson(rain))).toEqual(["rain", "Raining.", yr("13.775,100.524")]);
    expect(both(p, NOON, nowJson(rain, NOON, place("Bangkok", 1, 2, false)))[2]).toBe(yr("13.775,100.524"));
    expect(both(p, NOON, nowJson(rain, NOON, place("Trondheim", 63, 10)))[2]).toBe(yr("13.775,100.524"));
    // after the move: Trondheim
    expect(both(p, AFTER, nowJson({ cond: "snow", t: -3, city: "Trondheim" }, AFTER))[2]).toBe(yr("63.421,10.391"));
    // haze: the WAQI page of the current city
    expect(both(p, NOON, nowJson({ cond: "clear", t: 30 }, NOON, air(170)))).toEqual(["haze", "Hazy air. AQI 170.", "https://aqicn.org/city/bangkok/"]);
    // no coordinates anywhere: the duck shows, with no link
    const far = packRules({ rules: [], base: { zone: "Asia/Bangkok", city: "Nowhere" }, weather: { rules: [{ duck: "rain", link: YR }] } }, undefined, NOON).packed!;
    expect(both(far, NOON, nowJson({ ...rain, city: "Nowhere" }))).toEqual(["rain", "", ""]);
    expect(both(far, NOON, nowJson({ ...rain, city: "Nowhere" }, NOON, place("Nowhere", null, null)))).toEqual(["rain", "", ""]);
    expect(both(far, NOON, nowJson({ ...rain, city: "Nowhere" }, NOON, place("Nowhere", 5, 6)))).toEqual(["rain", "", yr("5,6")]);
    // Bangkok alone packs no zone: the default coordinates (the runtime has the same)
    const bkk = packRules({ rules: [], base: { zone: "Asia/Bangkok", moves: [] }, weather: { rules: [{ duck: "rain", link: YR }] } }, undefined, NOON).packed!;
    expect(bkk.z).toBeUndefined();
    expect(both(bkk, NOON, nowJson(rain))[2]).toBe(yr(DEFAULT_COORDS));
    // the runtime refuses a link that is not https
    expect(rt.nameRuleDuck("w~~rain~~~javascript:{lat}", NOON, 1, false, nowJson(rain, NOON, place("Bangkok", 1, 2)))).toEqual(["rain", "", ""]);
  });

  it("the runtime page: the weather duck is a link that opens in a new tab", async () => {
    vi.useFakeTimers({ now: NOON, toFake: ["Date"] });
    const body = nowJson({ cond: "rain", t: 27 }, NOON, place("Bangkok", 13.775, 100.524));
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => body })));
    document.body.innerHTML = `<div data-tiles data-now="/now.json"><div data-name-tile><span class="hide-duck"><img src="/ducks/blueprint/duck.svg" alt=""></span><p class="hint">Something</p></div></div>`;
    document.querySelector<HTMLElement>("[data-name-tile]")!.dataset.duckRules = packText(packRules(seedRules(), undefined, NOON).packed!);
    rt.init(document);
    await rt.ready;
    const a = document.querySelector<HTMLAnchorElement>(".hide-duck")!;
    expect([a.tagName, a.getAttribute("href"), a.target, a.rel]).toEqual(["A", "https://www.yr.no/en/forecast/daily-table/13.775,100.524", "_blank", "noopener"]);
    expect(a.getAttribute("aria-label")).toBe("Raining. — about this day (opens in a new tab)");
    rt.stop(); vi.useRealTimers(); vi.unstubAllGlobals(); document.body.innerHTML = "";
  });
});
