/**
 * The types of public/js/work-plan.js (the one Working hours drawing module; 2026-12-07,
 * docs/plans/done/2026-12-07-work-dayplan.md). The build, the admin and the tests import it from here; the
 * browser loads the same file as /js/work-plan.js. This file adds types only, no rules.
 */
// @ts-ignore -- a plain browser module without its own types; the declarations below describe it
import * as m from "../../public/js/work-plan.js";

export type WorkStateName = "work" | "break" | "before" | "after" | "off" | "holiday" | "away";
export type Span = [number, number];
/** One date of now.json work.data.days (py/htb/now.py DayPlan). */
export interface PlanDay {
  date: string; weekday: string; zone: string; city: string; country: string;
  kind: "work" | "off" | "holiday" | "away";
  work: Span[]; brk: Span[]; away: [number, number, string][];
  holiday: string; light: number[] | null; rise: string | null; set: string | null;
  next: { date: string; weekday: string; start: number; ahead: string } | null;
}
/** now.json work.data */
export interface WorkPlan { texts?: Partial<Record<WorkStateName, string>>; hours?: "24" | "12"; days: PlanDay[];
  /** a Based in move within 24 h: the days in force from `at` (owner 2026-12-07) */
  soon?: { at: string; days: PlanDay[] } }
export interface WorkOpts {
  own?: Partial<Record<WorkStateName, string>>; def?: Partial<Record<WorkStateName, string>>;
  next?: boolean; ticks?: boolean; city?: string; words?: { holiday?: string; away?: string };
}
export interface WorkSpan { from: number; to: number }
export interface WorkLabel { at: number; text: string; edge?: "start" | "end" }
export interface WorkDrum {
  now: number; work: Span[]; events: { at: number; kind: "w" | "rise" | "set" }[]; light: number[];
  next: number | null; label: string; short: string; ahead: string;
}
export interface WorkView {
  state: WorkStateName; status: string; time: string; next: string; hint: string; holiday: string; label: string;
  sr: string; tz: string; city: string; h12: boolean;
  bar: { now: number; win: WorkSpan[]; brk: WorkSpan[]; marks: number[]; labels: WorkLabel[]; ticks: number[] };
  drum: WorkDrum;
}
export interface DrumCell { x: number; w: number; l: number; s: number }
export interface DrumLabel { x: number; text: string; row: "w" | "s"; tick: number | null; end?: boolean }

export const NAME_MIN: number = m.NAME_MIN;
export const TEXTS: Record<WorkStateName, string> = m.TEXTS;
export const workState = m.workState as (plan: WorkPlan | null | undefined, now: Date, o?: WorkOpts) => WorkView | null;
export const todayIndex: (plan: WorkPlan | null | undefined, now: Date) => number = m.todayIndex;
export const activePlan: <P extends WorkPlan | null | undefined>(plan: P, now: Date) => P = m.activePlan;
export const drumParts = m.drumParts as (d: WorkDrum, width: number, h12?: boolean) => { n: number; cells: DrumCell[]; labels: DrumLabel[] };
export const drumHours: (width: number) => number = m.drumHours;
export const holidayFit: (name: string, room: number, short?: string) => string = m.holidayFit;
export const lightSteps: (light: unknown) => number[] = m.lightSteps;
export const aheadText: (tz: string, now: Date, visitor: number, words?: { same?: string; ahead?: string; behind?: string }) => string = m.aheadText;
export const minuteText: (min: number, h12: boolean) => string = m.minuteText;
export const spanText: (min: number) => string = m.spanText;
export const clockText: (tz: string, date: Date, h12?: boolean) => string = m.clockText;
/** Minutes east of UTC of `tz` at `date`. */
export const zoneOffset: (tz: string, date: Date) => number = m.zoneOffset;

/** now.json `work.data` when it looks like a plan (the build reads var/now.json; the admin /api/now). */
export function planOf(doc: any): WorkPlan | null {
  const d = doc?.work?.data;
  return d && Array.isArray(d.days) ? (d as WorkPlan) : null;
}
