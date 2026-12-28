/**
 * The one entry into libphonenumber-js (kit/phone.ts loads this file on demand), so the bundler
 * keeps only the parser and its `max` metadata (the number types: landline, mobile).
 */
export { parsePhoneNumberFromString } from "libphonenumber-js/max";
