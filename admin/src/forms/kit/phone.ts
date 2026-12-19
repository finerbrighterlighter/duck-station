/**
 * Phone and fax numbers (docs/plans/done/2026-12-07-settings-ui.md, "Phone numbers"). The owner types a
 * number in any form ("(+66) 0-2201-0833", "02-201-0833", "+66 2 201 0833"); libphonenumber-js reads
 * it, with the country of Based in for a number without a country code. The contact stores
 * `value` (E.164, "+6622010833", the tel: link) and `display` ("+66 2 201 0833", what readers show).
 *
 * The library loads only in the admin, when a phone field opens (`loadPhoneLib`): the `max`
 * metadata, because the field names the number type ("landline", "mobile"). The site and the
 * publish read the stored fields only.
 */
import calendars from "@site/lib/holiday-calendars.json";
import { placeAt, storedBasedIn } from "@site/lib/based-in";
import type { PhoneLib } from "./phone-read";

export { countryName, readLine, readPhone, type PhoneLib, type PhoneRead } from "./phone-read";

let lib: Promise<PhoneLib> | null = null;
export const loadPhoneLib = (): Promise<PhoneLib> => (lib ??= import("./phone-lib") as unknown as Promise<PhoneLib>);

/** The default country: the country of where the owner is based now (settings.data.based_in). */
export function defaultCountry(settings: Record<string, any> | null | undefined, now = new Date()): string {
  const zone = placeAt(storedBasedIn(settings), now).zone;
  return (calendars as Record<string, { country?: string }>)[zone]?.country ?? "";
}
