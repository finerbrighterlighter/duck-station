// @vitest-environment jsdom
/**
 * Tiles B (plan docs/plans/done/2026-12-05-tiles-b.md): the HTML of the eight tiles from now.json
 * sections (src/lib/feed-tiles.ts), their no-data and stale lines, and the browser module
 * (public/js/tiles-feeds.js, tiles-f1.js; the rules feed-tiles.ts re-exports): the fill rules, the F1 pick, and a live redraw in jsdom.
 * The built tiles, their overflow and colours: feed-tiles-build.test.ts, tile-views.test.ts and
 * a11y-colours.test.ts.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import registry from "../src/components/tiles/registry.json";
import {
  MLB_TEAMS, airHtml, botsHtml, climatesHtml, f1In, f1Next, f1Texts, fill, kronerHtml, lightsOutHtml, mlbHtml,
  newPaperHtml, photoReachHtml, section, type NowDoc,
} from "../src/lib/feed-tiles";
import { optionErrors, optionOf } from "../src/lib/tile-options";
// @ts-ignore plain JS module served from /js/
import * as fb from "../public/js/tiles-feeds.js";
// @ts-ignore
import * as f1js from "../public/js/tiles-f1.js";

/** tiles-feeds.js draws from `now = lastNow` (null at load), so TS infers a null-only `now`. */
const draw = fb.draw as (root: Document, now: NowDoc, at: number) => void;

const NOW = JSON.parse(readFileSync(join(__dirname, "fixtures", "now.json"), "utf-8"));
const AT = new Date("2026-12-04T05:00:00Z");
const BKK = { zone: "Asia/Bangkok", city: "Bangkok" };
const o = (label: string) => ({ label, at: AT });
const doc = (html: string) => { const d = document.createElement("div"); d.innerHTML = html; return d; };
const shown = (root: Element, sel: string) => { const e = root.querySelector(sel) as HTMLElement | null; return e && !e.hidden ? e.textContent : null; };

// fill, fresh (section), f1Next and f1In are one implementation each (public/js/tiles-feeds.js and
// tiles-f1.js; lib/feed-tiles.ts re-exports them with types): no parity checks
describe("fill and section", () => {
  const d = { n: 1, m: 2, big: 2134567, s: "x", a: { b: 3.5 }, t: true };
  it("values", () => {
    expect(fill("{n} items|{n} item", d)).toBe("1 item");
    expect(fill("{m} items|{m} item", d)).toBe("2 items");
    expect(fill("{big} views", d)).toBe("2,134,567 views");
    expect(fill("{nope} gone", d)).toBe("");
    expect(fill("{s} {n}|{s} one", d)).toBe("x 1"); // the first value decides, and it is not a number
    expect([fill("{a.b} THB", d), fill("{s} and {m}", d), fill("{t}", d)]).toEqual(["3.5 THB", "x and 2", "true"]);
  });
  it("section: ok and fresh only", () => {
    expect(section(NOW, "climate", AT)?.gap).toBe(39);
    expect(section(NOW, "climate", new Date(AT.getTime() + 3.5 * 3_600_000))).toBeNull();
    expect(section({ climate: { ...NOW.climate, ok: false } }, "climate", AT)).toBeNull();
    expect(section({ climate: { ...NOW.climate, data: "text" } }, "climate", AT)).toBeNull(); // data must be an object
    expect(fb.fresh(NOW.climate, 3, AT.getTime() + 3.5 * 3_600_000)).toBeNull();
  });
});

describe("F1 pick", () => {
  const S = NOW.f1.data.sessions;
  const tx = f1Texts("en");
  it("texts", () => {
    expect(f1Next(S, AT)).toMatchObject({ k: "fp1" });
    expect(f1Next(S, new Date("2026-12-06T13:00:01Z"))).toBeUndefined();
    expect(f1Next(S, new Date("2026-11-15T00:00:00Z"))?.k).toBe("fp1");
    for (const [ms, want] of [[30_000, "starting now"], [60_000, "in 1 min"], [40 * 60_000, "in 40 min"], [5 * 3_600_000, "in 5 h"],
      [47 * 3_600_000, "in 47 h"], [49 * 3_600_000, "in 2 days"], [26.1 * 86_400_000, "in 26 days"]] as const) {
      expect(f1In(ms, tx)).toBe(want);
    }
  });
});

describe("tile HTML", () => {
  it("Two climates", () => {
    const r = doc(climatesHtml(NOW, o("Two climates")));
    expect(r.querySelector(".fb")!.getAttribute("data-fb")).toBe("3");
    expect([...r.querySelectorAll(".cl-c")].map((c) => c.textContent)).toEqual(["Bangkok35°cloudy", "Trondheim-4°snow"]);
    expect(shown(r, ".cl-gap")).toBe("39° apart.");
    expect(shown(r, "[data-none]")).toBeNull();
    const none = doc(climatesHtml({}, o("Two climates")));
    expect(shown(none, "[data-none]")).toBe("No weather yet.");
    expect(shown(none, ".cl-gap")).toBeNull();
  });

  it("Lights out: next session, base time; off season; no data", () => {
    const r = doc(lightsOutHtml(NOW, { ...o("Lights out"), base: BKK, local: true }));
    expect(shown(r, ".f1-r")).toBe("Abu Dhabi Grand Prix");
    expect(shown(r, "[data-f1-n]")).toBe("Practice 1");
    expect(shown(r, ".f1-o")).toBeNull();
    expect(shown(r, "[data-f1-w]")).toBe("Fri 16:30");
    expect(shown(r, "[data-f1-in]")).toBe("in 4 h");
    expect(shown(r, "[data-f1-z]")).toBe("Bangkok time");
    expect(r.querySelector("[data-f1]")!.getAttribute("data-local")).toBe("1");
    const oslo = doc(lightsOutHtml(NOW, { ...o("Lights out"), base: { zone: "Europe/Oslo", city: "Trondheim" }, local: false }));
    expect(shown(oslo, "[data-f1-w]")).toBe("Fri 10:30");
    expect(shown(oslo, "[data-f1-z]")).toBe("Trondheim time");
    expect(oslo.querySelector("[data-f1]")).toBeNull(); // base time: no script of its own
    const late = { ...NOW, f1: { ...NOW.f1, data: { ...NOW.f1.data, state: "off", next: null, gap_days: 100 } } };
    const off = doc(lightsOutHtml(late, { ...o("Lights out"), base: BKK, local: false }));
    expect(shown(off, ".f1-o")).toBe("No racing for 100 days.");
    expect(shown(off, "[data-f1-n]")).toBeNull();
    expect(shown(off, "[data-f1-w]")).toBeNull();
    const one = { ...NOW, f1: { ...NOW.f1, data: { ...NOW.f1.data, state: "on", next: { ...NOW.f1.data.next, in_n: 1, in_u: "d" } } } };
    expect(shown(doc(lightsOutHtml(one, { ...o("L"), base: BKK, local: false })), "[data-f1-in]")).toBe("in 1 day");
    expect(shown(doc(lightsOutHtml({}, { ...o("Lights out"), base: BKK, local: true })), "[data-none]")).toBe("No racing for now.");
  });

  it("MLB team: off season, last result, unknown team", () => {
    const lad = doc(mlbHtml(NOW, { ...o("Dodgers"), team: "LAD" }));
    expect(shown(lad, ".mlb-rec")).toBe("97–65");
    expect(shown(lad, ".mlb-div")).toBe("1st, NL West");
    expect(shown(lad, ".mlb-last")).toBeNull();
    expect(shown(lad, ".mlb-off")).toBe("Spring training in 77 days.");
    const sf = doc(mlbHtml(NOW, { ...o("Giants"), team: "SF" }));
    expect(shown(sf, ".mlb-last")).toBe("Last: won 7–3 vs COL");
    expect(shown(sf, ".mlb-div")).toBe("3rd, NL West");
    const nyy = doc(mlbHtml(NOW, { ...o("Yankees"), team: "NYY" }));
    expect(shown(nyy, "[data-none]")).toBe("No standings yet.");
  });

  it("MLB team option: the 30 statsapi teams, default LAD", () => {
    const opt = (registry as any).MlbTeam.schema.find((s: any) => s.key === "team");
    expect(opt.options.map((x: any) => x.value).sort()).toEqual(Object.keys(MLB_TEAMS).sort());
    expect(optionOf("MlbTeam", {}, "team")).toBe("LAD");
    expect(optionErrors("MlbTeam", { team: "XXX" }).length).toBe(1);
    expect(optionErrors("LightsOut", { time: "moon" }).length).toBe(1);
  });

  it("Kroner and baht: rate, week, attribution link", () => {
    const r = doc(kronerHtml(NOW, o("Kroner and baht")));
    expect(shown(r, ".fx-r")).toBe("1 NOK = 3.43 THB");
    expect(shown(r, ".fx-d")).toBe("Down 1.3 % this week.");
    expect(r.querySelector("a.fx-src")!.getAttribute("href")).toBe("https://www.exchangerate-api.com");
    const noWeek = { fx: { ...NOW.fx, data: { ...NOW.fx.data, week: null, pct: null, dir: null } } };
    expect(shown(doc(kronerHtml(noWeek, o("K"))), ".fx-d")).toBeNull();
  });

  it("Air today: the Based in zone; a zone with no station", () => {
    const r = doc(airHtml(NOW, { ...o("Air today"), base: BKK }));
    expect(shown(r, ".aq-n")).toBe("AQI 69");
    expect(shown(r, ".aq-b")).toBe("Moderate.");
    expect(r.querySelector(".aq-p")!.textContent).toBe("PM2.5 · Bangkok");
    expect(r.querySelector("[data-b]")!.getAttribute("data-b")).toBe("air:{z}");
    const trd = doc(airHtml(NOW, { ...o("Air today"), base: { zone: "Europe/Oslo", city: "Trondheim" } }));
    expect(shown(trd, ".aq-b")).toBe("Good.");
    const tokyo = doc(airHtml(NOW, { ...o("Air today"), base: { zone: "Asia/Tokyo", city: "Tokyo" } }));
    expect(shown(tokyo, "[data-none]")).toBe("No station in Tokyo yet.");
  });

  it("Photo reach, New in my field, Bots", () => {
    const pr = doc(photoReachHtml(NOW, o("Photo reach")));
    expect(shown(pr, ".pr-n")).toBe("2.1M");
    expect(shown(pr, ".pr-d")).toBe("14.2K downloads");
    expect(pr.querySelector("a.stretch")!.getAttribute("href")).toBe("https://unsplash.com/@finerbrighterlighter");
    const np = doc(newPaperHtml(NOW, o("New in my field")));
    const a = np.querySelector("a.np-t")!;
    expect(a.getAttribute("href")).toBe("https://arxiv.org/abs/2612.04553v1");
    expect(shown(np, ".np-m")).toBe("arXiv · Causal ML · 2026-12-02");
    expect(shown(np, ".np-q")).toBe("In my feed. Not read yet.");
    const bt = doc(botsHtml(NOW, o("Bots turned away")));
    expect(shown(bt, ".bt-n")).toBe("6,932");
    expect(shown(bt, ".bt-l")).toBe("turned away this week.");
    const more = { bots: { ...NOW.bots, data: { week: 1000, days: 3, more: true } } };
    const b2 = doc(botsHtml(more, o("B")));
    expect(shown(b2, ".bt-n")).toBe("1,000+");
    expect(shown(b2, ".bt-l")).toBe("turned away in 3 days.");
    for (const html of [photoReachHtml({}, o("P")), newPaperHtml({}, o("N")), botsHtml({}, o("B"))]) {
      const r = doc(html);
      expect(shown(r, "[data-none]")).toBeTruthy();
      expect(r.querySelectorAll("[data-some]:not([hidden])").length).toBe(0);
    }
  });

  it("never a station name, host, path or amount in the markup", () => {
    const all = [climatesHtml(NOW, o("a")), airHtml(NOW, { ...o("a"), base: BKK }), botsHtml(NOW, o("a")), kronerHtml(NOW, o("a"))].join("");
    for (const bad of ["EGAT", "htunteza.com", ".git", "5xx", "budget"]) expect(all).not.toContain(bad);
  });
});

describe("tiles-feeds.js redraws from now.json", () => {
  it("fills a tile built without data, follows Based in, F1 in the visitor's zone", () => {
    document.body.innerHTML =
      airHtml({}, { ...o("Air today"), base: { ...BKK, moves: "2026-12-04~Europe/Oslo~Trondheim" } }) +
      botsHtml({}, o("Bots")) + newPaperHtml({}, o("New")) +
      lightsOutHtml({}, { ...o("Lights out"), base: BKK, local: true });
    draw(document, NOW, AT.getTime());
    f1js.f1(document, NOW, AT.getTime());
    expect(shown(document.body, ".aq-n")).toBe("AQI 12"); // the move to Trondheim is today
    expect(document.querySelector("[data-city-t]")!.textContent).toBe("Trondheim");
    expect(shown(document.body, ".bt-n")).toBe("6,932");
    expect(shown(document.body, ".bt-q")).toBe("Humans: welcome.");
    const t = document.querySelector("a.np-t") as HTMLAnchorElement;
    expect(t.getAttribute("href")).toBe("https://arxiv.org/abs/2612.04553v1");
    expect(t.textContent).toContain("Bayesian Imputation");
    for (const n of document.querySelectorAll("[data-none]")) expect((n as HTMLElement).hidden).toBe(true);
    expect(shown(document.body, "[data-f1-n]")).toBe("Practice 1");
    expect(shown(document.body, "[data-f1-z]")).toBe("your time");
    expect(shown(document.body, "[data-f1-w]")).toMatch(/^Fri \d\d:30$/); // the visitor's zone (the test machine's)
    expect(shown(document.body, "[data-f1-in]")).toBe("in 4 h");
  });

  it("a stale section hides its values and shows the no-data line; a file that did not load changes nothing", () => {
    document.body.innerHTML = botsHtml(NOW, o("Bots")) + lightsOutHtml(NOW, { ...o("L"), base: BKK, local: true });
    draw(document, null, AT.getTime());
    expect(shown(document.body, ".bt-n")).toBe("6,932");
    const late = Date.parse("2026-12-08T00:00:00Z");
    draw(document, NOW, late);
    f1js.f1(document, NOW, late);
    expect(shown(document.body, ".bt-n")).toBeNull();
    expect(shown(document.body, ".bt-q")).toBeNull();
    expect(shown(document.body, ".t-x, .bt .fb-none, [data-none]")).toBe("No count yet.");
    for (const s of ["n", "w", "in", "z"]) expect(shown(document.body, `[data-f1-${s}]`), s).toBeNull();
    draw(document, NOW, AT.getTime()); // fresh again
    expect(shown(document.body, ".bt-n")).toBe("6,932");
    expect(shown(document.body, ".bt-q")).toBe("Humans: welcome.");
    expect((document.querySelector(".bt [data-none]") as HTMLElement).hidden).toBe(true);
  });

  it("Air today: a zone that drops out shows the no-station line with the city of now", () => {
    document.body.innerHTML = airHtml(NOW, { ...o("Air"), base: { ...BKK, moves: "2026-12-04~Asia/Tokyo~Tokyo" } });
    draw(document, NOW, AT.getTime());
    expect(shown(document.body, ".aq-n")).toBeNull();
    expect(shown(document.body, "[data-none]")).toBe("No station in Tokyo yet.");
  });

  it("links: https only, else #", () => {
    document.body.innerHTML = newPaperHtml(NOW, o("N"));
    draw(document, { research: { ...NOW.research, data: { ...NOW.research.data, url: "javascript:alert(1)" } } }, AT.getTime());
    expect(document.querySelector("a.np-t")!.getAttribute("href")).toBe("#");
  });

  it("the module draws on the htb-now event", () => {
    document.body.innerHTML = botsHtml({}, o("Bots"));
    document.dispatchEvent(new CustomEvent("htb-now", { detail: { bots: { ok: true, fetched_at: new Date().toISOString(), data: { week: 12, days: 7, more: false } } } }));
    expect(shown(document.body, ".bt-n")).toBe("12");
  });
});
