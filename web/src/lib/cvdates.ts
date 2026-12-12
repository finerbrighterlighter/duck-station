/**
 * One rule for CV date text, shared with the PDF CVs (`py/htb/cvdates.py` is the
 * same rule in Python; keep both in step).
 *   "2021 - 2027" -> "2021–2027"; "2027 - Present" -> "2027–now"; "2027 -" -> "2027";
 *   "From 2027" stays; "2027 - 2030 (expected)" -> main "2027–2030", note "(expected)".
 * A range takes an en dash with no spaces; "(expected)" is a second line.
 * The page keeps each line on one line (`white-space: nowrap`).
 */
const HYPHENS = "(?:-|\\u2010|\\u2011|\\u2012|\\u2013|\\u2014)";
const DASH = `(?:${HYPHENS}|\\bto\\b)`;
const OPEN_END = "(?:present|now|today|current)";

export function cvWhen(t: unknown): { main: string; note: string } {
  let s = String(t ?? "").replace(/\s+/g, " ").trim();
  let note = "";
  if (/\bexpected\b/i.test(s)) {
    note = "(expected)";
    s = s.replace(/\(?\s*\bexpected\b\s*\)?/gi, "").replace(/^[\s,;]+|[\s,;]+$/g, "");
  }
  s = s
    .replace(new RegExp(`\\s*${DASH}\\s*${OPEN_END}$`, "i"), "–now")
    .replace(new RegExp(`\\s*${HYPHENS}\\s*$`), "")
    .replace(new RegExp(`(\\w)\\s*${HYPHENS}\\s*(\\w)`, "g"), "$1–$2")
    .replace(/(\d) to (\d)/g, "$1–$2");
  return { main: s.trim(), note };
}
