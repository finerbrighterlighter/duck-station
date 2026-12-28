/**
 * Reading a typed phone number (kit/phone.ts), without imports: the admin and
 * `admin/scripts/read-phones.ts` (the data move `site profile migrate-ui`) share it, so both read a
 * number by the same rules. `l` is libphonenumber-js (its `max` metadata: the number type).
 */

/** The part of libphonenumber-js that readPhone uses. */
export type PhoneLib = {
  parsePhoneNumberFromString: (text: string, country?: any) => {
    number: string; country?: string; isValid: () => boolean; getType: () => string | undefined; formatInternational: () => string;
  } | undefined;
};

export type PhoneRead =
  | { ok: true; value: string; display: string; country: string; type: string }
  | { ok: false; problem: string };

const TYPES: Record<string, string> = {
  FIXED_LINE: "landline", MOBILE: "mobile", FIXED_LINE_OR_MOBILE: "landline or mobile", TOLL_FREE: "toll-free",
  PREMIUM_RATE: "premium rate", SHARED_COST: "shared cost", VOIP: "internet phone", PERSONAL_NUMBER: "personal number",
  PAGER: "pager", UAN: "company number", VOICEMAIL: "voicemail",
};

/** "Thailand" for "TH" (the browser's names); the code itself when the browser has none. */
export function countryName(code: string): string {
  try { return new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code; } catch { return code; }
}

/** Read one typed number. `country`: ISO code for a number without a country code. */
export function readPhone(l: PhoneLib, text: string, country?: string): PhoneRead {
  const t = text.trim();
  if (!t) return { ok: false, problem: "Write the number." };
  if (!/\d/.test(t)) return { ok: false, problem: "Write the number with digits." };
  // "(+66) 0-2201-0833": the brackets and the trunk 0 after the country code are common on Thai cards
  const plus = t.replace(/^\(\s*(\+\d{1,3})\s*\)/, "$1");
  const n = l.parsePhoneNumberFromString(plus, country || undefined);
  if (!n) return { ok: false, problem: t.startsWith("+") || !country ? "Not a phone number. Start with + and the country code." : "Not a phone number." };
  if (!n.isValid()) return { ok: false, problem: `Not a valid number${n.country ? ` in ${countryName(n.country)}` : ""}. Check the digits.` };
  const type = n.getType();
  return { ok: true, value: n.number, display: n.formatInternational(), country: n.country ?? "", type: type ? (TYPES[type] ?? type.toLowerCase()) : "" };
}

/** The line under the field: "+66 2 201 0833 · Thailand · landline · dials as +6622010833". */
export const readLine = (r: PhoneRead & { ok: true }): string =>
  [r.display, r.country ? countryName(r.country) : "", r.type, `dials as ${r.value}`].filter(Boolean).join(" · ");

