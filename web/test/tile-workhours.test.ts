/**
 * Working hours tile (`WorkHours`, 2026-12-04; since 2026-12-07 it draws the day plan of now.json `work`,
 * docs/plans/done/2026-12-07-work-dayplan.md): the tile's own options (lib/tile-options.ts workModel), the
 * schedule checks the admin uses (dayRowError, scheduleError, normSchedule), and the bar and compact views
 * drawn from the plan (build and browser, public/js/work-plan.js). The drum: work-plan.test.ts.
 * The built tile, its overflow check and its colours are on the boards of tile-views.test.ts and a11y-colours.test.ts.
 */
import { describe, expect, it } from "vitest";
import { JSDOM } from "jsdom";
import registry from "../src/components/tiles/registry.json";
import scenes from "./fixtures/work-plans.json";
import {
  DEFAULT_DAYS, dayRowError, normSchedule, optionErrors, scheduleError, schemaOf, workModel, type Schedule,
} from "../src/lib/tile-options";
// @ts-ignore plain JS module (the browser runtime)
import * as runtime from "../public/js/tiles-runtime.js";

const bkk = (date: string, hhmm: string) => new Date(`${date}T${hhmm}:00+07:00`);
const doc = { work: { ok: true, data: (scenes as any).workday.plan } };
const TUE = "2026-12-08";
const model = (s: Record<string, any>, hhmm: string) => workModel(s, bkk(TUE, hhmm), "en", "", undefined, doc);

describe("registry and schedule", () => {
  it("WorkHours: sizes, a live dot, the tile options (the schedule, the hours and the texts are in Settings)", () => {
    const reg = (registry as Record<string, any>).WorkHours;
    expect(reg.sizes).toEqual(["small", "wide", "large"]);
    expect([reg.live, reg.liveDot, reg.label, reg.defaultLabel]).toEqual([true, true, "Working hours", "Working hours in {city}"]);
    expect(schemaOf("WorkHours").map((o) => o.key)).toEqual([
      "view", "day_bar", "ticks", "next", "text_work", "text_break", "text_before", "text_after", "text_off", "text_holiday", "text_away",
      "label", "live_dot", "duck", "duck_variant",
    ]);
    // the text overrides are empty by default; the placeholder is the default text
    expect(schemaOf("WorkHours").filter((o) => o.key.startsWith("text_")).every((o) => o.default === "" && !!o.placeholder)).toBe(true);
    expect(optionErrors("WorkHours", { text_work: "Office hours" })).toEqual([]);
  });

  it("the schedule checks (Settings → Working hours)", () => {
    expect(DEFAULT_DAYS.mon).toEqual({ start: "09:00", end: "17:00" });
    expect(dayRowError({ off: true, start: "nonsense" })).toBe("");
    expect(dayRowError({ start: "22:00", end: "06:00", break_start: "02:00", break_end: "02:30" })).toBe("");
    expect(dayRowError({ start: "9:00", end: "17:00" })).toMatch(/start “9:00” is not a time/);
    expect(dayRowError({ start: "09:00", end: "09:00" })).toBe("the end is the same as the start");
    expect(dayRowError({ start: "09:00", end: "17:00", break_start: "18:00", break_end: "19:00" })).toBe("the break is not inside the working hours");
    expect(scheduleError({ mon: { start: "09:00", end: "25:00" }, xyz: {} })).toBe("Monday: end “25:00” is not a time (HH:MM); “xyz” is not a day (mon to sun)");
    expect(normSchedule({ mon: { start: " 09:00 ", end: "17:00", break_start: "", break_end: "" } }).mon).toEqual({ start: "09:00", end: "17:00" });
  });
});

describe("the tile's options", () => {
  it("views, the day drum, the dot, the label, the text overrides", () => {
    expect(model({}, "08:00").view).toBe("clock");
    expect(model({ view: "bar" }, "08:00").view).toBe("bar");
    expect(model({ view: "pie" }, "08:00").view).toBe("clock");
    expect([model({}, "08:00").dayBar, model({ day_bar: false }, "08:00").dayBar]).toEqual([true, false]);
    expect([model({}, "13:00").dot, model({ live_dot: false }, "13:00").dot]).toEqual([true, false]);
    const m = model({}, "08:00");
    expect([m.w!.status, m.label, m.city, m.tz, m.time]).toEqual(["Not yet at work.", "Working hours in Bangkok", "Bangkok", "Asia/Bangkok", "08:00"]);
    expect(model({ text_work: "Busy.", text_off: "  " }, "13:42").w!.status).toBe("Busy.");
    expect(model({ text_work: "Busy.", text_off: "  " }, "13:42").own).toEqual({ work: "Busy." });
    // the old tile values are not read any more (2026-12-07): days, hours
    expect(model({ days: { tue: { off: true } }, hours: "12" }, "13:42").w!.state).toBe("work");
    expect(model({ next: false }, "20:00").w!.hint).toBe("");
  });

  it("the bar: the working window with its break, the marks and labels; ticks", () => {
    const w = model({ view: "bar" }, "12:30").w!;
    expect(w.bar.win).toEqual([{ from: 35.42, to: 72.92 }]);
    expect(w.bar.brk).toEqual([{ from: 50, to: 54.17 }]);
    expect(w.bar.labels.map((l) => l.text)).toEqual(["08:30", "17:30"]);
    expect(model({ view: "bar", ticks: true }, "12:30").w!.bar.labels.map((l) => l.text)).toEqual(["00", "06", "08:30", "12", "17:30"]);
  });
});

describe("the browser runtime (bar view)", () => {
  it("updateWork redraws a built tile at a later minute: status, time, dot, bar and screen-reader line", () => {
    const p = JSON.stringify((scenes as any).workday.plan).replace(/'/g, "&#39;");
    const dom = new JSDOM(`<div class="wh v-bar s-before" data-work data-tz="Asia/Bangkok" data-city="Bangkok" data-next="1" data-work-plan='${p}'>
      <span class="k"><span class="live-now" data-live-dot="work" hidden></span>Working hours in Bangkok</span>
      <span data-work-status></span><span data-work-time></span><span data-work-next hidden></span>
      <span data-work-bar><span class="wh-track"></span><span class="wh-labels"></span></span><span data-work-sr></span></div>`);
    const g = globalThis as any;
    const before = g.document;
    g.document = dom.window.document;
    try {
      const el = dom.window.document.querySelector("[data-work]") as HTMLElement;
      runtime.updateWork(el, bkk(TUE, "13:42"));
      expect(el.querySelector("[data-work-status]")!.textContent).toBe("At work.");
      expect(el.querySelector("[data-work-time]")!.textContent).toBe("13:42");
      expect((el.querySelector("[data-live-dot=work]") as HTMLElement).hidden).toBe(false);
      expect(el.classList.contains("s-work") && !el.classList.contains("s-before")).toBe(true);
      expect(el.querySelector("[data-work-sr]")!.textContent).toBe("Working hours 08:30 to 17:30, break 12:00 to 13:00, Bangkok time. Now 13:42: at work.");
      expect(el.querySelectorAll(".wh-win").length).toBe(1);
      expect(el.querySelector(".wh-now")!.getAttribute("style")).toBe("left:57.08%");
      expect([...el.querySelectorAll(".wh-l")].map((l) => l.textContent)).toEqual(["08:30", "17:30"]);
      runtime.updateWork(el, bkk(TUE, "18:00"));
      expect(el.querySelector("[data-work-status]")!.textContent).toBe("Done for the day.");
      expect(el.querySelector("[data-work-next]")!.textContent).toBe("Back tomorrow 08:30.");
      expect((el.querySelector("[data-live-dot=work]") as HTMLElement).hidden).toBe(true);
    } finally {
      g.document = before;
    }
  });
});

// the schedule type stays a plain record per weekday (Settings stores it as it is)
const _typecheck: Schedule = DEFAULT_DAYS;
