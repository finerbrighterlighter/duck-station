/**
 * Computed holiday dates for the Name tile duck rules (docs/plans/done/2026-12-05-name-duck-holidays.md).
 * Pure; no library. lib/name-rules.ts expands each `{kind: "holiday", id}` rule into concrete
 * date ranges with holidayRange(), for the build year and the next year.
 *
 *   Easter         the Gregorian computus (anonymous algorithm)
 *   Sundays        weekday arithmetic (2nd Sunday of May, ...)
 *   New moons      true new moons by Meeus, Astronomical Algorithms ch. 49 (mean
 *                  lunation plus the main periodic terms; error a few minutes)
 *   Lunar New Year the new moon in China time (UTC+8) from 21 January to 20 February
 *
 * The Myanmar full-moon festivals (Thadingyut, Tazaungdaing, Htamane) are not computed (owner,
 * 2026-12-05): they are fixed every-year rules with the 2027 dates (lib/name-rules.ts SEED);
 * the owner accepts the drift and corrects a year with a one-off rule above them.
 */

export type Range = [string, string]; // [YYYY-MM-DD, YYYY-MM-DD]

const DAY = 864e5;
const ymd = (ms: number) => new Date(ms).toISOString().slice(0, 10);
/** UTC midnight of a calendar day (ms). */
const utc = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d);
/** The calendar day of instant `ms` in a zone `h` hours east of UTC, as UTC midnight (ms). */
const dayIn = (ms: number, h: number) => Math.floor((ms + h * 36e5) / DAY) * DAY;

/** Easter Sunday of year y (UTC midnight, ms). */
export function easter(y: number): number {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return utc(y, month, day);
}

/** The n-th Sunday of a month (UTC midnight, ms). */
export function nthSunday(y: number, month: number, n: number): number {
  const first = utc(y, month, 1);
  const dow = new Date(first).getUTCDay();
  return first + (((7 - dow) % 7) + 7 * (n - 1)) * DAY;
}

const rad = Math.PI / 180;
const sin = (deg: number) => Math.sin(deg * rad);

/** The true new moon of lunation k (k = 0: January 2000), ms UTC. */
export function newMoon(kk: number): number {
  const T = kk / 1236.85;
  let jde = 2451550.09766 + 29.530588861 * kk + 0.00015437 * T * T - 0.00000015 * T ** 3 + 0.00000000073 * T ** 4;
  const E = 1 - 0.002516 * T - 0.0000074 * T * T;
  const M = 2.5534 + 29.1053567 * kk - 0.0000014 * T * T - 0.00000011 * T ** 3;
  const Mp = 201.5643 + 385.81693528 * kk + 0.0107582 * T * T + 0.00001238 * T ** 3 - 0.000000058 * T ** 4;
  const F = 160.7108 + 390.67050284 * kk - 0.0016118 * T * T - 0.00000227 * T ** 3 + 0.000000011 * T ** 4;
  const O = 124.7746 - 1.56375588 * kk + 0.0020672 * T * T + 0.00000215 * T ** 3;
  jde += -0.4072 * sin(Mp) + 0.17241 * E * sin(M) + 0.01608 * sin(2 * Mp) + 0.01039 * sin(2 * F) + 0.00739 * E * sin(Mp - M)
    - 0.00514 * E * sin(Mp + M) + 0.00208 * E * E * sin(2 * M) - 0.00111 * sin(Mp - 2 * F) - 0.00057 * sin(Mp + 2 * F)
    + 0.00056 * E * sin(2 * Mp + M) - 0.00042 * sin(3 * Mp) + 0.00042 * E * sin(M + 2 * F)
    + 0.00038 * E * sin(M - 2 * F) - 0.00024 * E * sin(2 * Mp - M) - 0.00017 * sin(O);
  return (jde - 2440587.5) * DAY - 69e3; // TT to UT: about 69 s
}

/** The new moons whose day in zone `h` lies from `from` to `until` (UTC-midnight ms), as those days. */
function newMoonDays(from: number, until: number, h: number): number[] {
  const k0 = Math.floor((from - Date.UTC(2000, 0, 6)) / (29.530588861 * DAY)) - 1;
  const out: number[] = [];
  for (let k = k0; k < k0 + 4 + (until - from) / (29 * DAY); k++) {
    const d = dayIn(newMoon(k), h);
    if (d >= from && d <= until) out.push(d);
  }
  return out;
}

/** The holiday ids a `{kind: "holiday"}` rule can name. */
export const HOLIDAYS = [
  "paaske", "morsdag", "farsdag", "lunar-new-year", "easter", "mothers-day", "fathers-day",
] as const;
export type HolidayId = (typeof HOLIDAYS)[number];

/** The days of holiday `id` in year y (the year of its first day), or null for an unknown id. */
export function holidayRange(id: string, y: number): Range | null {
  const r = (a: number, b = a): Range => [ymd(a), ymd(b)];
  switch (id) {
    case "paaske": { const e = easter(y); return r(e - 7 * DAY, e + DAY); }
    case "easter": return r(easter(y));
    case "morsdag": return r(nthSunday(y, 2, 2));
    case "farsdag": return r(nthSunday(y, 11, 2));
    case "mothers-day": return r(nthSunday(y, 5, 2));
    case "fathers-day": return r(nthSunday(y, 6, 3));
    case "lunar-new-year": { const d = newMoonDays(utc(y, 1, 21), utc(y, 2, 20), 8)[0]; return r(d, d + DAY); }
    default: return null;
  }
}

/** The ranges of holiday `id` that end on or after `from` (YYYY-MM-DD), for years y0 .. y0 + n - 1. */
export function holidayRanges(id: string, y0: number, n: number, from = ""): Range[] {
  const out: Range[] = [];
  for (let y = y0; y < y0 + n; y++) {
    const got = holidayRange(id, y);
    if (got && got[1] >= from) out.push(got);
  }
  return out;
}
