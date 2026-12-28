/**
 * Read phone numbers by the admin's rules (src/forms/kit/phone-read.ts, libphonenumber-js `max`),
 * for `site profile migrate-ui` (py/htb/cli/profile.py): the data move re-reads the stored phone
 * and fax entries once, as the Contacts tab reads a typed number.
 *
 *   echo '{"country":"TH","numbers":["(+66) 0-2201-0833"]}' | node admin/scripts/read-phones.ts
 *   → [{"ok":true,"value":"+6622010833","display":"+66 2 201 0833","country":"TH","type":"landline"}]
 */
import { readFileSync } from "node:fs";
import { parsePhoneNumberFromString } from "libphonenumber-js/max";
import { readPhone } from "../src/forms/kit/phone-read.ts";

const input = JSON.parse(readFileSync(0, "utf8")) as { country?: string; numbers: string[] };
const out = input.numbers.map((n) => readPhone({ parsePhoneNumberFromString } as never, n, input.country || undefined));
process.stdout.write(JSON.stringify(out) + "\n");
