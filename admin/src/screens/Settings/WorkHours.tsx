/**
 * Settings, Profile: **Working hours** (2026-12-07, docs/plans/done/2026-12-07-work-dayplan.md and
 * docs/plans/done/2026-12-07-work-settings.md). One global setting for every Working hours tile, next to
 * Based in, stored as `settings.data.work` (its own small form on the settings record, like Based in):
 *
 *   work = { days: {mon: {start, end, break_start?, break_end?} | {off: true}, ...},
 *            texts: {work, break, before, after, off, holiday, away}   ("" or missing: the default text),
 *            holidays: true | false, hours: "24" | "12",
 *            away: [{from, until, label}] }   (from / until: "YYYY-MM-DD" or "YYYY-MM-DDTHH:MM", local
 *                                               time where you are based; a date alone: 00:00 / 24:00)
 *
 * The site does not read it: each publish copies it, with Based in, to the job on the VPS (a private file),
 * and that job writes the day plan the tiles draw. Away ranges stay private until the day before.
 * Public holidays: the country of each place of Based in, from one shared table
 * (web/src/lib/holiday-calendars.json, also read by the job); a place without a calendar gets a warning.
 */
import { useRef } from "preact/hooks";
import { useRecordForm } from "../../forms/record";
import { Card, Section } from "../../forms/kit/parts";
import { useSaveEntry } from "../../forms/kit/SaveBar";
import { ScheduleField } from "../Home/SchemaForm";
import { DEFAULT_DAYS, dayRowError, normSchedule, workTexts, WORK_STATES, type DayKey, type DayRow } from "@site/lib/tile-options";
import { BASED_SEED, storedBasedIn, type BasedIn } from "@site/lib/based-in";
import calendars from "@site/lib/holiday-calendars.json";
import { getRecord } from "../../data";
import { pb } from "../../pb";
import "./settings.css";
import { Help } from "../../ui/Help";

export type AwayRange = { from: string; until: string; label: string };
export type Work = {
  days?: Partial<Record<DayKey, DayRow>>; texts?: Record<string, string>; holidays?: boolean; hours?: "24" | "12"; away?: AwayRange[];
};
type Form = { work: Work };

const TEXT_LABELS: Record<string, string> = {
  work: "At work", break: "On a break", before: "Before work", after: "After work", off: "Day off", holiday: "Public holiday", away: "Away",
};
const COUNTRY: Record<string, string> = { TH: "Thailand", NO: "Norway" };
const AT_RE = /^(\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01]))(T([01]\d|2[0-3]):[0-5]\d)?$/;

/** A local time of an Away range as a number to compare ("2026-12-24" from: 00:00; until: 24:00). */
const stamp = (v: string, until: boolean) => {
  const m = AT_RE.exec(v.trim());
  if (!m) return NaN;
  const t = Date.parse(`${m[1]}T${m[4] ? m[4].slice(1) : "00:00"}:00Z`);
  return until && !m[4] ? t + 86_400_000 : t;
};

/** What is wrong with the Working hours value, by "work.<part>"; {} when fine. */
export function workErrors(w: Work): Record<string, string> {
  const e: Record<string, string> = {};
  for (const [d, row] of Object.entries(w.days ?? {})) if (dayRowError(row)) e[`work.days.${d}`] = dayRowError(row);
  (w.away ?? []).forEach((a, i) => {
    const f = stamp(a.from ?? "", false), u = stamp(a.until ?? "", true);
    if (Number.isNaN(f)) e[`work.away.${i}`] = "Start: a date (2026-12-24) or a date and time (2026-12-24T13:00).";
    else if (Number.isNaN(u)) e[`work.away.${i}`] = "End: a date (2026-12-24) or a date and time (2026-12-24T13:00).";
    else if (u <= f) e[`work.away.${i}`] = "The end is not after the start.";
    else if (/[|~]/.test(a.label ?? "") || (a.label ?? "").length > 80) e[`work.away.${i}`] = "Label: 80 characters or fewer, no | or ~.";
  });
  return e;
}

/** The saved form: the schedule in day order, only the filled texts, Away ranges trimmed. */
export function cleanWork(w: Work): Work {
  const texts = Object.fromEntries(Object.entries(w.texts ?? {}).map(([k, v]) => [k, String(v ?? "").trim()]).filter(([, v]) => v));
  return {
    days: normSchedule({ ...DEFAULT_DAYS, ...(w.days ?? {}) }), texts, holidays: w.holidays !== false, hours: w.hours === "12" ? "12" : "24",
    away: (w.away ?? []).map((a) => ({ from: String(a.from ?? "").trim(), until: String(a.until ?? "").trim(), label: String(a.label ?? "").trim() })),
  };
}

/** The holiday calendar of each place of Based in: [{zone, city, country}] (country "" when the table has none). */
export function holidayPlaces(b: BasedIn | null): { zone: string; country: string }[] {
  const all = [b ?? BASED_SEED, ...((b ?? BASED_SEED).moves ?? [])];
  const out: { zone: string; country: string }[] = [];
  for (const p of all) {
    const zone = String(p.zone ?? "").trim();
    if (zone && !out.some((x) => x.zone === zone)) out.push({ zone, country: (calendars as Record<string, { country: string }>)[zone]?.country ?? "" });
  }
  return out;
}

export function WorkBox({ id }: { id: string }) {
  const f = useRecordForm<Form, "settings">({
    coll: "settings",
    id,
    key: `form/settings/${id}/work`,
    toForm: (r) => ({ work: (r?.data?.work as Work) ?? {} }),
    // only `work` changes; the other values are read again before each save (another form may have saved)
    toFields: async (form, r) => {
      const fresh = r ? await getRecord("settings", r.id).catch(() => r) : r;
      return { data: { ...(fresh?.data ?? {}), work: cleanWork(form.work) } };
    },
    validate: (form) => workErrors(form.work),
  });
  useSaveEntry(f);
  const add = useRef<HTMLButtonElement>(null);
  if (f.loadError) return <p class="error" role="alert">Could not open Working hours: {f.loadError}</p>;
  if (!f.loaded) return <p class="muted">Loading…</p>;
  const w = f.form.work;
  const put = (x: Partial<Work>) => f.set((s) => ({ ...s, work: { ...s.work, ...x } }));
  const pick = (x: Partial<Work>) => f.setNow((s) => ({ ...s, work: { ...s.work, ...x } }));
  const def = workTexts("en");
  const away = w.away ?? [];
  const setAway = (i: number, a: Partial<AwayRange>) => put({ away: away.map((x, j) => (j === i ? { ...x, ...a } : x)) });
  const places = holidayPlaces(storedBasedIn(f.rec?.data));
  const missing = places.filter((p) => !p.country);
  const err = (k: string) => f.errors[`work.${k}`];
  return (
    <Section id="set-work" title="Working hours" why="Every Working hours tile uses these values." data="work-settings">
      {f.prompt}
      <Card class="dr-base kpad">
        <ScheduleField o={{ key: "days", kind: "schedule", label: "Working days", default: DEFAULT_DAYS as any, help: "Per day: off, or start, end and an optional break (HH:MM)." }}
          raw={w.days ?? DEFAULT_DAYS} onSet={(days) => put({ days })} />
        <div class="field dr-wide">
          <label class="label" for="wk-hours">Hours</label>
          <select id="wk-hours" class="input" value={w.hours === "12" ? "12" : "24"} onChange={(e) => pick({ hours: (e.currentTarget as HTMLSelectElement).value as "24" | "12" })}>
            <option value="24">24 hours (14:05)</option>
            <option value="12">12 hours (02:05 PM)</option>
          </select>
        </div>
        <details class="set-fold dr-wide" data-work-texts>
          <summary>Custom status texts</summary>
          <div class="set-fold-body">
            {WORK_STATES.map((k) => (
              <div class="field">
                <label class="label" for={`wk-text-${k}`}>{TEXT_LABELS[k]}</label>
                <input id={`wk-text-${k}`} class="input" value={w.texts?.[k] ?? ""} placeholder={def[k]}
                  onInput={(e) => put({ texts: { ...(w.texts ?? {}), [k]: (e.currentTarget as HTMLInputElement).value } })} />
              </div>
            ))}
            <p class="hint">Empty: the default text. A tile can use its own text.</p>
          </div>
        </details>
        <div class="field dr-wide" data-work-holidays>
          <label><input type="checkbox" checked={w.holidays !== false} onChange={(e) => pick({ holidays: (e.currentTarget as HTMLInputElement).checked })} /> Public holidays</label>
          <p class="hint">Countries: {places.filter((p) => p.country).map((p) => `${COUNTRY[p.country] ?? p.country} (${p.zone})`).join(", ") || "none"}.</p>
          {w.holidays !== false && missing.map((p) => <p class="warning" data-no-calendar>No public holidays for {p.zone}. The site uses the working days there.</p>)}
        </div>
        <fieldset class="dr-wide" data-work-away>
          <legend>Away</legend>
          {away.map((a, i) => (
            <div class="dr-move" data-away={i}>
              <div class="field">
                <label class="label" for={`wk-away-${i}-from`}>Start</label>
                <input id={`wk-away-${i}-from`} class="input" value={a.from ?? ""} placeholder="2026-12-24" aria-invalid={err(`away.${i}`) ? true : undefined}
                  aria-describedby={err(`away.${i}`) ? `wk-away-${i}-err` : undefined} onInput={(e) => setAway(i, { from: (e.currentTarget as HTMLInputElement).value })} />
              </div>
              <div class="field">
                <label class="label" for={`wk-away-${i}-until`}>End</label>
                <input id={`wk-away-${i}-until`} class="input" value={a.until ?? ""} placeholder="2026-12-26T13:00" aria-invalid={err(`away.${i}`) ? true : undefined}
                  aria-describedby={err(`away.${i}`) ? `wk-away-${i}-err` : undefined} onInput={(e) => setAway(i, { until: (e.currentTarget as HTMLInputElement).value })} />
              </div>
              <div class="field">
                <label class="label" for={`wk-away-${i}-label`}>Label</label>
                <input id={`wk-away-${i}-label`} class="input" value={a.label ?? ""} placeholder="Conference in Oslo" maxLength={80}
                  onInput={(e) => setAway(i, { label: (e.currentTarget as HTMLInputElement).value })} />
              </div>
              <button type="button" class="btn btn-danger" aria-label={`Remove away ${i + 1}`}
                onClick={() => { pick({ away: away.filter((_, j) => j !== i) }); add.current?.focus(); }}>Remove</button>
              {err(`away.${i}`) && <p class="error" id={`wk-away-${i}-err`}>{err(`away.${i}`)}</p>}
            </div>
          ))}
          <div class="row">
            <button type="button" class="btn btn-quiet" ref={add} data-away-add onClick={() => put({ away: [...away, { from: "", until: "", label: "" }] })}>Add away</button>
          </div>
          <p class="hint">Local time where you are based. A date alone: the whole day.</p>
        </fieldset>
        <Help id="work-settings" class="dr-wide">Away beats a public holiday, and a public holiday beats the working days. An Away label is public from the day before.</Help>
      </Card>
      {f.dialog}
    </Section>
  );
}
