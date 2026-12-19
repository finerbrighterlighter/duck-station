/**
 * Station health panel (streamline 2026-12-08, audit C T8): the age and state of each loop that feeds
 * the site, from GET /api/station `health` (pb_hooks/station.pb.js) and the rest of that answer.
 * Pure: healthRows(info, now) gives one row per loop, worst first is not needed: the order is fixed.
 *
 *   Live data         now.json (the 5-minute mirror of the data server): the file, then each part by its own limit
 *   Citations         openalex.json (the 6-hour oslo collector)
 *   GitHub            github.json (the 6-hour oslo collector)
 *   Working hours     the work.json copy to oslo at the last publish that wrote one
 *   Place file        data/place.json in the release the main site shows
 *   Schedule          the 5-minute timer of "Publish at" and the items that failed
 *   Backups           the nightly backup log
 *   Synced sources    the stamps warnings of the last publish
 *   Beta and main     the release each site shows
 */
import type { StationInfo } from "./station";
import { parseBackup } from "./station";
import { fmtDayTime } from "./ui/date";

export type Health = {
  now?: { found: boolean; updated_at: string; sections: Record<string, { ok: boolean; fetched_at: string }> };
  openalex?: { found: boolean; updated_at: string };
  github?: { found: boolean; updated_at: string };
  work?: { written: number; line: { time: string; text: string } | null };
  place?: { release: string; at: number };
  schedule?: { active: string; last: number; next: number; failed: string[] };
  stamps?: string[];
};
export type HealthState = "ok" | "warn" | "unknown";
export type HealthRow = { name: string; state: HealthState; text: string };

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
/** The age after which a now.json part counts as old (the site's own limits: live 3 h, daily 1 day, ...). */
export const PART_LIMIT: Record<string, number> = {
  listening: 3 * HOUR, place: 3 * HOUR, weather: 3 * HOUR, work: 3 * HOUR, air: 3 * HOUR,
  watching: DAY, reading: DAY, photos: DAY, top_artists: DAY, photo_reach: DAY, bots: DAY, fx: DAY, f1: DAY, mlb: DAY, climate: DAY,
  research: 2 * DAY, holidays: 4 * DAY,
};
const DEFAULT_LIMIT = DAY;

/** "4 min", "3 h", "2 days" */
export function age(ms: number): string {
  if (ms < HOUR) return `${Math.max(0, Math.round(ms / MIN))} min`;
  if (ms < 2 * DAY) return `${Math.round(ms / HOUR)} h`;
  return `${Math.round(ms / DAY)} days`;
}
const since = (iso: string | number, now: Date) => now.getTime() - new Date(iso).getTime();
const valid = (iso: string | number) => !!iso && !Number.isNaN(new Date(iso).getTime());

export function healthRows(info: StationInfo | null | undefined, now = new Date()): HealthRow[] {
  const h: Health = (info as any)?.health ?? {};
  const rows: HealthRow[] = [];
  const row = (name: string, state: HealthState, text: string) => rows.push({ name, state, text });

  // live data
  if (!h.now?.found) row("Live data", "unknown", "No copy of the live data yet. The mirror job runs every 5 minutes.");
  else {
    const fileAge = valid(h.now.updated_at) ? since(h.now.updated_at, now) : Infinity;
    const old = Object.entries(h.now.sections ?? {})
      .filter(([k, v]) => !v.ok || !valid(v.fetched_at) || since(v.fetched_at, now) > (PART_LIMIT[k] ?? DEFAULT_LIMIT))
      .map(([k, v]) => `${k.replace(/_/g, " ")} (${!v.ok ? "failed" : valid(v.fetched_at) ? age(since(v.fetched_at, now)) : "no time"})`);
    const n = Object.keys(h.now.sections ?? {}).length;
    if (fileAge > 30 * MIN) row("Live data", "warn", `The copy is ${fileAge === Infinity ? "of unknown age" : `${age(fileAge)} old`}. The tiles show old values. Check the data server and the mirror job.`);
    else if (old.length) row("Live data", "warn", `Updated ${age(fileAge)} ago. ${old.length} of ${n} parts are old: ${old.join(", ")}.`);
    else row("Live data", "ok", `Updated ${age(fileAge)} ago. All ${n} parts are fresh.`);
  }

  // the 6-hour collectors
  for (const [name, key, what] of [["Citations", "openalex", "citation counts"], ["GitHub", "github", "repositories"]] as const) {
    const f = h[key];
    if (!f?.found) row(name, "unknown", `No copy of the ${what} yet.`);
    else if (!valid(f.updated_at)) row(name, "warn", `The ${what} have no update time.`);
    else {
      const a = since(f.updated_at, now);
      row(name, a > 13 * HOUR ? "warn" : "ok", `${what.charAt(0).toUpperCase()}${what.slice(1)} updated ${age(a)} ago${a > 13 * HOUR ? ". The collector runs every 6 hours: check the data server." : "."} The site shows new values after you publish.`);
    }
  }

  // the work.json copy to oslo
  const line = h.work?.line;
  if (!h.work?.written && !line) row("Working hours", "unknown", "No working hours copy yet. Publish writes one.");
  else if (line && /not (copied|written)/.test(line.text)) row("Working hours", "warn", `${line.text} (${fmtDayTime(line.time)}). Publish again to copy it.`);
  else row("Working hours", "ok", `Copied to the data server ${fmtDayTime(line?.time || h.work!.written)}. The tile reads it within 10 minutes.`);

  // place.json in the main (else beta) release
  if (!h.place?.release) row("Place file", "unknown", "No release yet.");
  else if (!h.place.at) row("Place file", "warn", `Release ${h.place.release} has no place file. Publish once.`);
  else row("Place file", "ok", `In release ${h.place.release}, written ${fmtDayTime(h.place.at)}.`);

  // the schedule timer
  const s = h.schedule;
  if (!s || (!s.active && !s.last)) row("Schedule", "unknown", "The schedule timer state is not known.");
  else if (s.active !== "active" || !s.last || since(s.last, now) > 15 * MIN) {
    row("Schedule", "warn", `The schedule timer ${s.active === "active" ? `last ran ${s.last ? `${age(since(s.last, now))} ago` : "never"}` : "is off"}. Scheduled items wait until it runs. Is the laptop on?`);
  } else row("Schedule", s.failed?.length ? "warn" : "ok",
    `Ran ${age(since(s.last, now))} ago.${s.failed?.length ? ` ${s.failed.length} scheduled ${s.failed.length === 1 ? "item" : "items"} failed; the timer tries again after one hour.` : ""}`);

  // backups
  const runs = info?.backup ? parseBackup(info.backup.lines) : [];
  const good = [...runs].reverse().find((r) => r.ok);
  if (!info?.backup?.found) row("Backups", "unknown", "No backup log.");
  else if (!good) row("Backups", "warn", "No backup worked.");
  else {
    const a = since(good.at, now);
    row("Backups", a > 2 * DAY || !runs[runs.length - 1].ok ? "warn" : "ok", `Last good backup ${age(a)} ago${runs[runs.length - 1].ok ? "." : `; the last run failed (${runs[runs.length - 1].result}).`}`);
  }

  // synced sources
  const stamps = h.stamps ?? [];
  row("Synced sources", stamps.length ? "warn" : "ok", stamps.length
    ? `${stamps.length} ${stamps.length === 1 ? "copy is" : "copies are"} behind their source at the last release. An agent runs the sync script.`
    : "In step at the last release.");

  // beta and main
  if (!info) row("Beta and main", "unknown", "Not known.");
  else if (!info.main_enabled) row("Beta and main", "ok", `The main site is off. Beta shows ${info.current_beta || info.current || "no release"}.`);
  else if (info.current_beta && info.current_beta === info.current_main) row("Beta and main", "ok", `Both show release ${info.current_main}.`);
  else row("Beta and main", "warn", `Beta shows ${info.current_beta || "no release"}, main shows ${info.current_main || "no release"}. Use Send to main site, or publish.`);
  return rows;
}
