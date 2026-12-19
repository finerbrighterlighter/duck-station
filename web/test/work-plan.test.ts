/**
 * Working hours: the site draws the day plan (2026-12-07, docs/plans/done/2026-12-07-work-dayplan.md).
 * Unit tests of public/js/work-plan.js (through lib/work-plan.ts) on the plans that py/htb/now.py writes
 * (web/test/fixtures/work-plans.json; py/tests/test_now_dayplan.py keeps it equal to the producer), and of
 * tiles-runtime.js updateWork, which draws a built tile again. One module: no parity tests.
 */
import { describe, expect, it } from "vitest";
import { JSDOM } from "jsdom";
import scenes from "./fixtures/work-plans.json";
import {
  activePlan, aheadText, drumHours, drumParts, holidayFit, lightSteps, todayIndex, workState, type WorkPlan,
} from "../src/lib/work-plan";
import { workModel } from "../src/lib/tile-options";
import { liveNow } from "../src/lib/live-dot";
// @ts-ignore plain JS module (the browser runtime)
import * as runtime from "../public/js/tiles-runtime.js";

type Scene = keyof typeof scenes;
const plan = (s: Scene) => (scenes as any)[s].plan as WorkPlan;
const bkk = (date: string, hhmm: string) => new Date(`${date}T${hhmm}:00+07:00`);
/** The scene's plan at another minute of the same day (Bangkok). */
const at = (s: Scene, hhmm: string) => workState(plan(s), bkk(plan(s).days[1].date, hhmm))!;
const doc = (s: Scene) => ({ work: { ok: true, data: plan(s) } });

describe("the state from the plan", () => {
  it("a working day: before, work, break, after; the hints", () => {
    expect([at("workday", "07:00").state, at("workday", "07:00").hint]).toEqual(["before", "Back 08:30."]);
    expect([at("workday", "10:00").status, at("workday", "10:00").hint]).toEqual(["At work.", "7 h 30 min to go."]);
    expect([at("workday", "12:20").state, at("workday", "12:20").hint]).toEqual(["break", "Back 13:00."]);
    expect([at("workday", "15:10").hint, at("workday", "20:00").state, at("workday", "20:00").hint]).toEqual(["2 h 20 min to go.", "after", "Back tomorrow 08:30."]);
    expect(at("workday", "20:00").next).toBe("Back tomorrow 08:30.");
    expect(at("workday", "10:00").next).toBe(""); // the bar's line names only the next day
    expect(at("workday", "13:42").sr).toBe("Working hours 08:30 to 17:30, break 12:00 to 13:00, Bangkok time. Now 13:42: at work.");
    expect(workState(plan("workday"), bkk("2026-12-08", "20:00"), { next: false })!.hint).toBe("");
  });

  it("a public holiday, a day off, the evening before a holiday", () => {
    const h = at("holiday", "12:00");
    expect([h.state, h.status, h.hint, h.label]).toEqual(["holiday", "Public holiday.", "Back tomorrow 08:30.", "King Bhumibol's Birthday observed"]);
    expect(h.sr).toBe("No working hours today, Bangkok time. Now 12:00: public holiday (King Bhumibol's Birthday observed). Back tomorrow 08:30.");
    expect([at("saturday", "12:00").state, at("saturday", "12:00").hint]).toEqual(["off", "Back Monday 08:30."]);
    const e = at("before-holiday", "20:00");
    expect([e.state, e.hint, e.drum.ahead]).toEqual(["after", "Holiday tomorrow. Back Friday 08:30.", "tomorrow"]);
  });

  it("Away: the label, the return, away beats a holiday, a return more than a week on", () => {
    const a = at("away", "12:30");
    expect([a.state, a.status, a.hint, a.label]).toEqual(["away", "Away.", "Back 15:00.", "Conference in Oslo"]);
    expect([at("away", "09:00").state, at("away", "16:00").hint]).toEqual(["work", "1 h 30 min to go."]);
    expect(at("away-holiday", "12:00")).toMatchObject({ state: "away", label: "Family trip", hint: "Back tomorrow 08:30.", holiday: "" });
    expect(at("away-long", "12:00")).toMatchObject({ state: "away", label: "Leave", hint: "Back 4 January 08:30." });
    expect(liveNow({ type: "WorkHours", settings: {} } as any, doc("away"), bkk("2026-12-08", "12:30"))).toBe(false);
    expect(liveNow({ type: "WorkHours", settings: {} } as any, doc("away"), bkk("2026-12-08", "09:00"))).toBe(true);
  });

  it("texts: the tile's own, then the plan's (Settings), then the page language's; 12 h", () => {
    const p = plan("texts-12h");
    const now = bkk("2026-12-08", "10:00");
    expect(workState(p, now)!.status).toBe("Office hours");
    expect(workState(p, now, { own: { work: "Busy." } })!.status).toBe("Busy.");
    expect(workState(p, bkk("2026-12-08", "07:00"))!.hint).toBe("Back 8:30 AM.");
    expect(workState(plan("workday"), now, { def: { work: "Am Arbeiten." } })!.status).toBe("Am Arbeiten.");
    expect(workState(p, now)!.time).toBe("10:00 AM");
  });

  it("no plan for today: null (the tile shows the clock, the city and the offset only)", () => {
    expect(workState(null, new Date())).toBeNull();
    expect(workState(plan("workday"), bkk("2026-12-11", "10:00"))).toBeNull(); // two days after the plan
    expect(todayIndex(plan("workday"), bkk("2026-12-09", "10:00"))).toBe(2); // a day late: tomorrow is today
    const m = workModel({}, bkk("2026-12-20", "10:00"), "en", "", undefined, doc("workday"));
    expect([m.w, m.time, m.label]).toEqual([null, "10:00", "Working hours in Bangkok"]);
  });
});

describe("the drum", () => {
  it("n hours either side by the width; the centre cell is about 40 px; positions are symmetric", () => {
    expect([100, 163, 195, 260, 350, 612, 1000].map(drumHours)).toEqual([3, 3, 4, 5, 7, 12, 12]);
    for (const W of [163, 260, 350, 500, 612]) {
      const p = drumParts(at("workday", "12:30").drum, W);
      const mid = p.cells.find((c) => c.x < 50 && c.x + c.w > 50)!;
      const px = (mid.w / 100) * W;
      expect(px, `${W}`).toBeGreaterThan(33);
      expect(px, `${W}`).toBeLessThan(44);
      expect(Math.abs(mid.x + mid.w / 2 - 50)).toBeLessThan(0.02);
      for (let i = 0; i < p.cells.length; i++) {
        const a = p.cells[i];
        const b = p.cells[p.cells.length - 1 - i];
        expect(Math.abs(a.x - (100 - b.x - b.w)), `${W} ${i}`).toBeLessThan(0.02);
      }
    }
  });

  it("work strength is the share of the hour; the break is a gap; light in 3 steps per day", () => {
    const p = drumParts(at("workday", "12:30").drum, 612); // n = 12: 00:30 to 24:30
    const mid = p.cells.findIndex((c) => c.x < 50 && c.x + c.w > 50);
    const hour = (h: number) => p.cells[mid + (h - 12)];
    expect([hour(7).s, hour(8).s, hour(9).s, hour(11).s, hour(12).s, hour(13).s, hour(17).s, hour(18).s]).toEqual([0, 0.5, 1, 1, 0, 1, 0.5, 0]);
    expect(p.cells.slice(mid - 6, mid + 7).map((c) => c.l)).toEqual([1, 1, 2, 3, 3, 3, 3, 3, 3, 2, 1, 1, 0]);
    expect(lightSteps([100, 66, 65, 33, 32, 1, 0, ...Array(17).fill(0)]).slice(0, 7)).toEqual([3, 3, 2, 2, 1, 1, 0]);
    expect(lightSteps(null)).toEqual(Array(24).fill(0));
    // the light of yesterday and tomorrow comes from their own days (a drum at 01:00 reaches yesterday)
    expect(at("workday", "01:00").drum.light.length).toBe(72);
  });

  it("labels: work start and end first, the break as one label when it fits, 8 px apart, the edge hint, the centre label", () => {
    const p = drumParts(at("workday", "15:10").drum, 350);
    expect(p.labels.filter((l) => l.row === "w").sort((a, b) => a.x - b.x).map((l) => l.text)).toEqual(["12–13", "17:30"]);
    expect(p.labels.filter((l) => l.row === "s").map((l) => l.text)).toEqual(["↓17:49"]);
    expect(drumParts(at("workday", "15:10").drum, 612).labels.filter((l) => l.row === "w").sort((a, b) => a.x - b.x).map((l) => l.text)).toEqual(["08:30", "12–13", "17:30"]);
    // night: no work event in view, the next start at the right end
    expect(drumParts(at("workday", "00:00").drum, 163).labels.map((l) => l.text)).toContain("08:30 →");
    // a holiday: its name in the centre, the short word on a small drum
    const h = drumParts(at("holiday", "12:00").drum, 350);
    expect(h.labels.map((l) => l.text)).toEqual(["↑06:28", "↓17:49", "King Bhumibol's Birthday observed"]);
    expect(drumParts(at("holiday", "12:00").drum, 200).labels.at(-1)!.text).toBe("Holiday");
    // Away: the label in the centre, no work labels; "Away" on a small drum
    const a = drumParts(at("away", "12:30").drum, 400);
    expect(a.labels.filter((l) => l.row === "w").map((l) => l.text)).toEqual(["Conference in Oslo"]);
    expect(drumParts(at("away", "12:30").drum, 200).labels.at(-1)!.text).toBe("Away");
    // the evening before a holiday
    expect(drumParts(at("before-holiday", "21:00").drum, 358).labels.at(-1)).toMatchObject({ text: "Holiday tomorrow →", end: true });
  });

  it("holidayFit shortens long names step by step (owner 2026-12-07)", () => {
    const room = (n: number) => n * 7;
    expect(holidayFit("King Bhumibol's Birthday observed", room(30))).toBe("King Bhumibol's Birthday");
    expect(holidayFit("17 May Constitution Day (1814)", room(25))).toBe("17 May Constitution Day");
    expect(holidayFit("Royal Cremation Ceremony of Queen Sirikit", room(17))).toBe("Royal Cremation…");
    expect(holidayFit("Royal Cremation Ceremony of Queen Sirikit", room(5), "Holiday")).toBe("Holiday");
  });
});

describe("the visitor's time difference", () => {
  it("ahead, behind, the same; half hours", () => {
    const t = new Date("2026-12-07T05:00:00Z");
    expect(aheadText("Asia/Bangkok", t, 60)).toBe("6 h ahead of you");
    expect(aheadText("Asia/Bangkok", t, 420)).toBe("same time as you");
    expect(aheadText("Asia/Bangkok", t, 330)).toBe("1 h 30 min ahead of you");
    expect(aheadText("Europe/Oslo", t, 420)).toBe("6 h behind you");
    expect(aheadText("Asia/Bangkok", t, 60, { ahead: "{0} vor dir" })).toBe("6 h vor dir");
  });
});

describe("the browser draws a built tile again (tiles-runtime.js updateWork)", () => {
  const tile = (attrs: string) => new JSDOM(`<div class="wh v-clock s-break" data-work data-tz="Asia/Bangkok" data-city="Bangkok" data-next="1" ${attrs}>
      <span class="k"><span class="live-now" data-live-dot="work"></span>Bangkok<span class="wh-off" data-work-off hidden></span></span>
      <span data-work-status></span><span data-work-next hidden></span>
      <span class="wh-drum" data-work-drum data-dw="350"></span><span data-work-sr></span></div>`);
  const run = (dom: JSDOM, fn: (el: HTMLElement) => void) => {
    const g = globalThis as any;
    const before = g.document;
    g.document = dom.window.document;
    try { fn(dom.window.document.querySelector("[data-work]") as HTMLElement); } finally { g.document = before; }
  };

  it("from the build's copy of the plan: status, hint, dot, drum, offset", () => {
    const p = JSON.stringify(plan("holiday")).replace(/'/g, "&#39;");
    run(tile(`data-work-plan='${p}'`), (el) => {
      runtime.updateWork(el, bkk("2026-12-07", "12:00"));
      expect(el.querySelector("[data-work-status]")!.textContent).toBe("Public holiday.");
      expect(el.classList.contains("s-holiday") && !el.classList.contains("s-break")).toBe(true);
      expect((el.querySelector("[data-live-dot]") as HTMLElement).hidden).toBe(true);
      const next = el.querySelector("[data-work-next]")!;
      expect([next.textContent, next.querySelector(".wh-tmr")?.textContent]).toEqual(["Back tomorrow 08:30.", "tomorrow "]);
      const drum = el.querySelector("[data-work-drum]")!;
      expect([...drum.querySelectorAll(".dr-l")].map((l) => l.textContent)).toEqual(["↑06:28", "↓17:49", "King Bhumibol's Birthday observed"]);
      expect(drum.querySelectorAll(".dr-c.l3").length).toBeGreaterThan(0);
      expect(drum.querySelectorAll(".dr-n").length).toBe(1);
      const off = el.querySelector("[data-work-off]") as HTMLElement;
      expect(off.textContent).toBe(aheadText("Asia/Bangkok", bkk("2026-12-07", "12:00"), -bkk("2026-12-07", "12:00").getTimezoneOffset()));
      // the next day at work: the countdown and the dot
      runtime.updateWork(el, bkk("2026-12-08", "15:10"));
      expect([el.querySelector("[data-work-status]")!.textContent, next.textContent]).toEqual(["At work.", "2 h 20 min to go."]);
      expect((el.querySelector("[data-live-dot]") as HTMLElement).hidden).toBe(false);
      expect(drum.querySelectorAll(".dr-w").length).toBeGreaterThan(0);
      // two days after the plan: no plan, the clock only
      runtime.updateWork(el, bkk("2026-12-10", "10:00"));
      expect(el.classList.contains("no-plan") && el.classList.contains("s-none")).toBe(true);
      expect(drum.querySelectorAll(".dr-c").length).toBe(0);
      expect(el.querySelector("[data-work-sr]")!.textContent).toBe("Bangkok time. Now 10:00.");
    });
  });

  it("the tile's own texts and the plan's 12 h", () => {
    const p = JSON.stringify(plan("texts-12h")).replace(/'/g, "&#39;");
    run(tile(`data-work-plan='${p}' data-work-texts='{"before":"Up soon"}'`), (el) => {
      runtime.updateWork(el, bkk("2026-12-08", "07:00"));
      expect(el.querySelector("[data-work-status]")!.textContent).toBe("Up soon");
      expect(el.querySelector("[data-work-next]")!.textContent).toBe("Back 8:30 AM.");
      expect(el.dataset.h12).toBe("1");
    });
  });
});

describe("a Based in move (owner 2026-12-07: no gap, no publish)", () => {
  // the plan oslo writes at 16:50 UTC on 18 Jan 2027, 10 minutes before the switch to Trondheim
  const bkkDay = (date: string, kind = "work") => ({ date, weekday: "Monday", zone: "Asia/Bangkok", city: "Bangkok", country: "TH", kind,
    work: kind === "work" ? [[510, 720], [780, 1050]] : [], brk: [], away: [], holiday: "", light: null, rise: null, set: null,
    next: { date: "2027-01-19", weekday: "Tuesday", start: 510, ahead: "" } });
  const osloDay = (date: string, kind = "work", away: unknown[] = []) => ({ ...bkkDay(date, kind), zone: "Europe/Oslo", city: "Trondheim", country: "NO",
    away, next: { date: "2027-02-01", weekday: "Monday", start: 510, ahead: "" } });
  const plan = {
    hours: "24", texts: {}, days: [bkkDay("2027-01-17", "off"), bkkDay("2027-01-18"), osloDay("2027-01-19", "away", [[0, 1440, "Career transition"]])],
    soon: { at: "2027-01-18T17:00:00Z", days: [bkkDay("2027-01-17", "off"), osloDay("2027-01-18"), osloDay("2027-01-19", "away", [[0, 1440, "Career transition"]])] },
  };
  it("before the switch: Bangkok; from the switch: Trondheim, with no wait for the next now.json", () => {
    const before = workState(plan as any, new Date("2027-01-18T16:59:00Z"))!;
    expect(before).not.toBeNull();
    expect(before.tz ?? (before as any).zone).toBe("Asia/Bangkok");
    const after = workState(plan as any, new Date("2027-01-18T17:01:00Z"))!;
    expect(after).not.toBeNull();
    expect(after.tz ?? (after as any).zone).toBe("Europe/Oslo");
    expect(after.state).toBe("after"); // 18:01 in Trondheim, after the day's work
    expect(after.hint).toBe("Back 1 February 08:30."); // the Away range from tomorrow to the 31st
    expect(activePlan(plan as any, new Date("2027-01-18T16:59:00Z")).days).toBe(plan.days);
  });
});
