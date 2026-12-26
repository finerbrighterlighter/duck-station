// @pb
/**
 * Working hours tile (`WorkHours`, 2026-12-04) in the admin:
 *   - fit.ts: the Live group, the one-line description, the fit rule (a whole board row; small,
 *     wide and large); the "Fill this hole" picker lists it only for holes it fits
 *   - starterSettings / choiceTile: the preview starts from the defaults (Bangkok)
 *   - TileView: the site's markup and classes from the same model (workModel), drawn from the day plan of
 *     the live now.json (`work`, 2026-12-07; the fixture of web/test/fixtures/work-plans.json)
 *   - Settings › Profile › Working hours (2026-12-07): the week table (ScheduleField) row by row, with the
 *     Off toggle, the break, per-row errors and the two copy helpers; the Away checks; the holiday countries
 *   - SchemaForm: the tile's own options (the text overrides show the global text as placeholder)
 */
import { cleanup, render, screen, within } from "@testing-library/preact";
import userEvent from "@testing-library/user-event";
import { useState } from "preact/hooks";
import { afterEach, describe, expect, test } from "vitest";
import { REGISTRY } from "@site/lib/tiles";
import { DEFAULT_DAYS, type DayKey, type DayRow } from "@site/lib/tile-options";
import scenes from "@site/../test/fixtures/work-plans.json";
import type { TileRec } from "../src/records";
import { CATEGORIES, WHAT, categoryOf, fits, starterSettings } from "../src/screens/Home/fit";
import { HolePicker, choiceTile } from "../src/screens/Home/Picker";
import { ScheduleField, SchemaForm } from "../src/screens/Home/SchemaForm";
import { cleanWork, holidayPlaces, workErrors } from "../src/screens/Settings/WorkHours";
import { TileView, type SiteData } from "../src/screens/Home/TileView";
import { dotOn, kText } from "./live-dot-kit";

const NOW = new Date("2026-12-08T06:42:00Z"); // Tuesday 13:42 in Bangkok
// the day plan of the live now.json: 08:30 to 17:30, break 12:00 to 13:00 (py/htb/now.py)
const LIVE = { work: { ok: true, data: (scenes as any).workday.plan } } as any;
const SITE: SiteData = { works: [], posts: [], files: [], unsplash: [], live: LIVE, now: NOW, seed: 1, tiles: [] };
const tile = (settings: Record<string, unknown>, size = "wide") =>
  ({ id: "wh", type: "WorkHours", size, position: 1, layout_name: "desktop", layout: { desktop: { position: 1, size } }, settings, label_mm: "", unpublish: false }) as unknown as TileRec;

function view(t: TileRec, data: SiteData = SITE): HTMLElement {
  const { container } = render(<TileView t={t} pl={{ row: 0, col: 0, w: 6, h: 2 } as any} which="desktop" rows={2} cols={12} data={data} />);
  return container.querySelector(".tile") as HTMLElement;
}

afterEach(cleanup);

describe("fit rule, group and picker", () => {
  test("Working hours is in Live with a line; it needs a whole row and fits small, wide and large", () => {
    expect(REGISTRY.WorkHours.label).toBe("Working hours");
    expect(categoryOf("WorkHours")).toBe("live");
    expect(CATEGORIES.find((c) => c.id === "live")!.types).toContain("WorkHours");
    expect(WHAT.WorkHours).toBeTruthy();
    expect(fits("WorkHours", { cols: 3, rows: 1 }, "desktop")).toBe(true); // small
    expect(fits("WorkHours", { cols: 6, rows: 1 }, "desktop")).toBe(true); // wide
    expect(fits("WorkHours", { cols: 6, rows: 2 }, "desktop")).toBe(true); // large
    expect(fits("WorkHours", { cols: 3, rows: 2 }, "desktop")).toBe(false); // no tall size
    expect(fits("WorkHours", { cols: 6, rows: 0.5 }, "desktop")).toBe(false); // a half row
    expect(fits("WorkHours", { cols: 1, rows: 1 }, "phone")).toBe(true);
    expect(fits("WorkHours", { cols: 1, rows: 2 }, "phone")).toBe(false);
  });

  test("the hole picker shows it for a hole it fits, previewed with the default schedule, and not for one it does not fit", async () => {
    const picks: string[] = [];
    const props = { which: "desktop" as const, can: new Set(Object.keys(REGISTRY)), presets: [], data: SITE, busy: false, phone: false,
      onPick: (c: { type: string }) => picks.push(c.type), onClose: () => {} };
    render(<HolePicker {...props} shape={{ cols: 6, rows: 1 }} />);
    const card = screen.getByRole("button", { name: /Add Working hours here/ });
    expect(card).toBeTruthy();
    await userEvent.click(card);
    expect(picks).toEqual(["WorkHours"]);
    cleanup();
    render(<HolePicker {...props} shape={{ cols: 3, rows: 2 }} />);
    expect(screen.queryByRole("button", { name: /Add Working hours here/ })).toBeNull();
  });

  test("the preview starts from the defaults: Bangkok, the live plan", () => {
    expect(starterSettings("WorkHours", SITE)).toEqual({});
    const el = view(choiceTile({ type: "WorkHours" }, "desktop", { cols: 6, rows: 1 }, SITE));
    expect(kText(el)).toBe("Live now: Working hours in Bangkok");
    expect(el.querySelector(".wh-st")!.textContent).toBe("At work.");
    expect(el.querySelector(".wh.v-clock .flap")!.getAttribute("aria-label")).toBe("13:42"); // the clock view is the default
  });
});

describe("TileView: the site's markup", () => {
  test("bar view: status, time, the window, the passed part, the now marker; the live dot only at work", () => {
    let el = view(tile({ view: "bar" }));
    expect(el.classList.contains("t-WorkHours")).toBe(true);
    expect(el.querySelector(".wh.v-bar.s-work")).toBeTruthy();
    expect(el.querySelector(".wh-time")!.textContent).toBe("13:42");
    expect(el.querySelectorAll(".wh-win").length).toBe(1);
    expect((el.querySelector(".wh-now") as HTMLElement).style.left).toBe("57.08%");
    expect(!dotOn(el)).toBe(false);
    cleanup();
    el = view(tile({ view: "compact", text_after: "Done, of sorts." }), { ...SITE, now: new Date("2026-12-08T12:00:00Z") });
    expect(el.querySelector(".wh.v-compact.s-after")).toBeTruthy();
    expect(el.querySelector(".wh-st")!.textContent).toBe("Done, of sorts.");
    expect(el.querySelector(".wh-next")!.textContent).toBe("Back tomorrow 08:30.");
    expect(!dotOn(el)).toBe(true);
    cleanup();
    // no plan for today: the clock only, no status and no bar
    el = view(tile({ view: "bar" }), { ...SITE, live: {} as any });
    expect(el.querySelector(".wh.no-plan.s-none")).toBeTruthy();
    expect(el.querySelector(".wh-bar")).toBeNull();
  });
});

describe("clock view (the default for new tiles)", () => {
  const OWNER = { label: "Bangkok (usually)", text_work: "Office hours", text_before: "Coffee first" };
  const H12 = { work: { ok: true, data: { ...(scenes as any).workday.plan, hours: "12" } } } as any;

  test("TileView: the title on top, the time on split-flaps, the status and the hint beside or under it, a thin bar", () => {
    let el = view(tile(OWNER, "small"));
    const wh = el.querySelector(".wh.v-clock.s-work") as HTMLElement;
    expect(wh).toBeTruthy();
    expect([...wh.children].map((c) => c.className)).toEqual(["k", "whc-main", "wh-bar"]);
    expect(kText(wh)).toBe("Live now: Bangkok (usually)");
    expect(!dotOn(wh)).toBe(false);
    const flap = wh.querySelector(".whc-main > .flap")!;
    expect([flap.getAttribute("aria-label"), flap.getAttribute("aria-hidden"), flap.querySelectorAll(".c").length]).toEqual(["13:42", "true", 5]);
    expect(wh.style.getPropertyValue("--whc-n")).toBe("5");
    expect(wh.querySelector(".whc-side .wh-st")!.textContent).toBe("Office hours");
    expect((wh.querySelector(".whc-side .wh-next") as HTMLElement).hidden).toBe(true);
    expect(wh.querySelector(".wh-labels")).toBeNull();
    expect(wh.querySelector(".wh-time")).toBeNull();
    cleanup();
    el = view(tile({ ...OWNER, day_bar: false }, "small"), { ...SITE, live: H12, now: new Date("2026-12-08T12:00:00Z") });
    expect(el.querySelector(".wh.v-clock.s-after .flap")!.getAttribute("aria-label")).toBe("07:00 PM");
    expect(el.querySelector(".wh-st")!.textContent).toBe("Done for the day.");
    expect(el.querySelector(".wh-next")!.textContent).toBe("Back tomorrow 8:30 AM.");
    expect(el.querySelector(".wh-bar")).toBeNull();
    cleanup();
    el = view(tile(OWNER, "small"), { ...SITE, now: new Date("2026-12-08T05:15:00Z") });
    expect(el.querySelector(".wh.v-clock.s-break .wh-st")!.textContent).toBe("On a break.");
    cleanup();
    el = view(tile(OWNER, "small"), { ...SITE, now: new Date("2026-12-08T01:00:00Z") });
    expect(el.querySelector(".wh.v-clock.s-before .wh-st")!.textContent).toBe("Coffee first");
  });

  test("the View select lists Clock first and shows it for a tile without a stored view; Day drum shows only in that view", async () => {
    function Host({ out }: { out: { s: Record<string, unknown> } }) {
      const [s, set] = useState<Record<string, unknown>>({});
      out.s = s;
      return (<>
        <SchemaForm type="WorkHours" settings={s} onChange={(fn) => set((x) => fn(x))} burmese={false} part="view" />
        <SchemaForm type="WorkHours" settings={s} onChange={(fn) => set((x) => fn(x))} burmese={false} part="options" />
      </>);
    }
    const out = { s: {} as Record<string, unknown> };
    render(<Host out={out} />);
    const sel = screen.getByLabelText("View") as HTMLSelectElement;
    expect([...sel.options].map((o) => o.value)).toEqual(["clock", "bar", "compact"]);
    expect(sel.value).toBe("clock");
    expect((screen.getByLabelText("Day drum") as HTMLInputElement).checked).toBe(true);
    await userEvent.click(screen.getByLabelText("Day drum"));
    expect(out.s).toEqual({ day_bar: false });
    await userEvent.selectOptions(sel, "compact");
    expect(out.s.view).toBe("compact");
    expect(screen.queryByLabelText("Day drum")).toBeNull();
    // an existing record keeps its stored view
    await userEvent.selectOptions(sel, "clock");
    expect(out.s.view).toBeUndefined(); // the default is not stored
  });
});

describe("Settings › Profile › Working hours: the week table", () => {
  function Host({ start = {} as Partial<Record<DayKey, DayRow>>, out }: { start?: Partial<Record<DayKey, DayRow>>; out: { days: Record<string, any> } }) {
    const [days, set] = useState<Partial<Record<DayKey, DayRow>>>(start);
    out.days = days;
    return <ScheduleField o={{ key: "days", kind: "schedule", label: "Working days", default: DEFAULT_DAYS as any }} raw={days} onSet={set} />;
  }

  test("seven rows with the defaults; editing a row; the Off toggle keeps the times", async () => {
    const out = { days: {} as Record<string, any> };
    render(<Host out={out} />);
    const table = screen.getByRole("group", { name: "Working days" });
    expect(within(table).getAllByRole("row").length).toBe(8); // the head and 7 days
    expect((screen.getByLabelText("Monday: start") as HTMLInputElement).value).toBe("09:00");
    expect((screen.getByLabelText("Saturday: off") as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText("Saturday: start") as HTMLInputElement).disabled).toBe(true);
    const end = screen.getByLabelText("Friday: end");
    await userEvent.clear(end);
    await userEvent.type(end, "13:00");
    expect(out.days.fri).toEqual({ start: "09:00", end: "13:00" });
    await userEvent.click(screen.getByLabelText("Saturday: off"));
    expect(out.days.sat).toEqual({ start: "09:00", end: "17:00" });
    await userEvent.click(screen.getByLabelText("Wednesday: off"));
    expect(out.days.wed).toEqual({ off: true, start: "09:00", end: "17:00" });
    await userEvent.type(screen.getByLabelText("Monday: break start"), "12:00");
    expect(screen.getByText(/Monday: break end “” is not a time \(HH:MM\)\. The site uses the default\./)).toBeTruthy();
    await userEvent.type(screen.getByLabelText("Monday: break end"), "13:00");
    expect(out.days.mon).toEqual({ start: "09:00", end: "17:00", break_start: "12:00", break_end: "13:00" });
  });

  test("per-row errors; Copy Monday to weekdays and to all", async () => {
    const out = { days: {} as Record<string, any> };
    render(<Host out={out} start={{ mon: { start: "08:00", end: "16:00" }, tue: { start: "9", end: "17:00" } }} />);
    expect(screen.getByText(/Tuesday: start “9” is not a time \(HH:MM\)/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Use Monday for weekdays" }));
    for (const k of ["tue", "wed", "thu", "fri"]) expect(out.days[k]).toEqual({ start: "08:00", end: "16:00" });
    expect(out.days.sat).toEqual({ off: true });
    await userEvent.click(screen.getByRole("button", { name: "Use Monday for all days" }));
    expect(out.days.sun).toEqual({ start: "08:00", end: "16:00" });
  });

  test("the saved value, the Away checks and the holiday countries", () => {
    expect(cleanWork({ texts: { work: " Office hours ", off: "" }, away: [{ from: " 2026-12-24", until: "2026-12-26 ", label: " Leave " }] })).toEqual({
      days: DEFAULT_DAYS, texts: { work: "Office hours" }, holidays: true, hours: "24", away: [{ from: "2026-12-24", until: "2026-12-26", label: "Leave" }],
    });
    expect(workErrors({ away: [{ from: "2026-12-24", until: "2026-12-24", label: "" }] })).toEqual({}); // a date alone: the whole day
    expect(workErrors({ away: [{ from: "2026-12-24T13:00", until: "2026-12-24T09:00", label: "" }] })).toEqual({ "work.away.0": "The end is not after the start." });
    expect(workErrors({ away: [{ from: "24/12", until: "2026-12-24", label: "" }] })["work.away.0"]).toMatch(/^Start: a date/);
    expect(workErrors({ days: { mon: { start: "9", end: "17:00" } } })["work.days.mon"]).toMatch(/is not a time/);
    expect(holidayPlaces({ zone: "Asia/Bangkok", moves: [{ from: "2027-01-19", zone: "Europe/Oslo" }, { from: "2028-01-01", zone: "Asia/Tokyo" }] }))
      .toEqual([{ zone: "Asia/Bangkok", country: "TH" }, { zone: "Europe/Oslo", country: "NO" }, { zone: "Asia/Tokyo", country: "" }]);
  });
});

describe("SchemaForm: the tile's own options", () => {
  function Host({ start = {} as Record<string, unknown>, out, site }: { start?: Record<string, unknown>; out: { s: Record<string, unknown> }; site?: Record<string, any> }) {
    const [s, set] = useState<Record<string, unknown>>(start);
    out.s = s;
    return <SchemaForm type="WorkHours" settings={s} onChange={(fn) => set((x) => fn(x))} burmese={false} part="options" site={site} />;
  }

  test("ticks, next time, the text overrides (placeholder: the global text), label, live dot; no schedule, hours or zone", async () => {
    const out = { s: {} as Record<string, unknown> };
    render(<Host out={out} site={{ work: { texts: { work: "Office hours" } } }} />);
    for (const l of ["Quarter-day ticks", "Next working time", "Text at work", "Text on the break", "Text before work", "Text after work",
      "Text on days off", "Text while away", "Label", "Red dot"]) expect(screen.getByLabelText(l), l).toBeTruthy();
    for (const l of ["Time zone", "City name", "Hours"]) expect(screen.queryByLabelText(l), l).toBeNull();
    expect(screen.queryByRole("group", { name: "Working days" })).toBeNull();
    expect((screen.getByLabelText("Text at work") as HTMLInputElement).placeholder).toBe("Office hours");
    expect((screen.getByLabelText("Text on days off") as HTMLInputElement).placeholder).toBe("Day off.");
    expect(screen.getByRole("link", { name: "Settings › Profile" }).getAttribute("href")).toBe("#/settings/profile");
    await userEvent.type(screen.getByLabelText("Text on days off"), "Weekend.");
    await userEvent.click(screen.getByLabelText("Quarter-day ticks"));
    expect(out.s).toMatchObject({ text_off: "Weekend.", ticks: true });
  });
});
