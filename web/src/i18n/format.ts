/**
 * Build-time display formats per language (localisation plan L8, R9): dates, years and
 * numbers in the language's Intl locale (`intl` in the registry; Burmese uses Myanmar
 * digits). Display only: the time-zone arithmetic in lib/tile-options.ts and
 * public/js/tiles-runtime.js keeps its fixed locales (formatToParts), and live tiles keep
 * Latin digits.
 */
import type { Language } from "./languages";

const ZONE = "Asia/Bangkok";
const cache = new Map<string, Intl.DateTimeFormat | Intl.NumberFormat>();

function dtf(locale: string, opts: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `d|${locale}|${JSON.stringify(opts)}`;
  let f = cache.get(key) as Intl.DateTimeFormat | undefined;
  if (!f) cache.set(key, (f = new Intl.DateTimeFormat(locale, { timeZone: ZONE, ...opts })));
  return f;
}

type L = Pick<Language, "intl">;

/** ISO date -> long date in the language ("" when empty), e.g. Burmese "၂၀၂၆ ဒီဇင်ဘာ ၄". */
export function formatDate(iso: string | null | undefined, lang: L): string {
  return iso ? dtf(lang.intl, { year: "numeric", month: "long", day: "numeric" }).format(new Date(iso)) : "";
}

/** ISO date -> year in the language's digits ("" when empty). */
export function formatYear(iso: string | null | undefined, lang: L): string {
  return iso ? dtf(lang.intl, { year: "numeric" }).format(new Date(iso)) : "";
}

/** Number with the language's digits and thousands separators. */
export function formatNumber(n: number, lang: L): string {
  const key = `n|${lang.intl}`;
  let f = cache.get(key) as Intl.NumberFormat | undefined;
  if (!f) cache.set(key, (f = new Intl.NumberFormat(lang.intl)));
  return f.format(n);
}

/**
 * The locale the runtime scripts format display dates with on a page in `lang` (<html
 * data-locale>): the language's Intl locale with Latin digits, because live tiles keep Latin
 * digits (L8: the split-flap font has no other digits).
 */
export function liveLocale(lang: L): string {
  return `${lang.intl.replace(/-u-.*$/, "")}-u-nu-latn`;
}
