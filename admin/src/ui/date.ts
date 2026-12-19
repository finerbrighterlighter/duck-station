/**
 * Dates as the owner reads them: "3 Dec 2026" everywhere (Round A, item 6).
 * PocketBase stores "2026-12-03 00:00:00.000Z"; date inputs use "2026-12-03".
 * Day values are UTC (a stored date is UTC midnight), so the day never shifts.
 */
const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const DAY_TIME = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const LOCAL_DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });
const TIME = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });

function parse(v: string | number | Date | null | undefined): Date | null {
  if (v === null || v === undefined || v === "") return null;
  const d = v instanceof Date ? v : new Date(typeof v === "number" ? v : String(v).trim().replace(" ", "T"));
  return Number.isNaN(d.getTime()) ? null : d;
}

/** "3 Dec 2026", or "" for no date. A bad value comes back as it is. */
export function fmtDay(v: string | number | Date | null | undefined): string {
  const d = parse(v);
  return d ? DAY.format(d) : v ? String(v) : "";
}

/** "3 Dec 2026, 14:05" in local time. */
export function fmtDayTime(v: string | number | Date | null | undefined): string {
  const d = parse(v);
  return d ? DAY_TIME.format(d) : v ? String(v) : "";
}

/** "14:05, 3 Dec 2026" in local time (the restore-draft prompt). */
export function fmtTimeDay(v: string | number | Date | null | undefined): string {
  const d = parse(v);
  return d ? `${TIME.format(d)}, ${LOCAL_DAY.format(d)}` : "";
}

/**
 * Bangkok time (UTC+7, no summer time) for "Publish at" (UX redesign Q8). PocketBase
 * stores the moment in UTC; the owner reads and types it in Bangkok time.
 */
export const BANGKOK = "Asia/Bangkok";
const BKK_DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: BANGKOK });
const BKK_TIME = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: BANGKOK });
const BKK_PARTS = new Intl.DateTimeFormat("en-CA", {
  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: BANGKOK,
});

/** "14:05, 5 Dec 2026" in Bangkok time, or "" for no date. */
export function fmtBangkok(v: string | number | Date | null | undefined): string {
  const d = parse(v);
  return d ? `${BKK_TIME.format(d)}, ${BKK_DAY.format(d)}` : "";
}

/** A stored moment as the Bangkok day and time for the inputs: {day: "2026-12-05", time: "14:05"}. */
export function bangkokParts(v: string | number | Date | null | undefined): { day: string; time: string } {
  const d = parse(v);
  if (!d) return { day: "", time: "" };
  const p = Object.fromEntries(BKK_PARTS.formatToParts(d).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

/** Bangkok day "2026-12-05" and time "14:05" -> UTC as PocketBase stores it, or null for bad input. */
export function bangkokToUtc(day: string, time: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^\d{2}:\d{2}$/.test(time)) return null;
  const d = new Date(`${day}T${time}:00+07:00`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().replace("T", " ");
}
