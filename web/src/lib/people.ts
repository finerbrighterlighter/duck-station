/**
 * People model: one researcher record per person, a list of affiliations, and
 * per-work affiliation choices. Mirrors py/htb/people.py (keep the two in step).
 *
 *   researcher   {key, name, ..., affiliations: [{key: "rama", text: "Department of ..."}]}
 *   work author  {person: <researcher key>, affiliations: [<affiliation key>...], highlight}
 *
 * The old shape is still read: researcher affiliations as plain strings (keys from
 * affKey), and work authors as {id, highlight} (all affiliations of that record).
 *
 *   affKey(text, taken)           "rama", "chula", "khon-kaen"
 *   affiliationsOf(researcher)    [{key, text}] for either shape
 *   authorParts(author, byKey)    {person, affiliations, highlight}
 *   matchAffiliation(text, affs)  {key, exact} of the best token match, or null
 */

export type Affiliation = { key: string; text: string };
/** A work author in either shape. */
export type AuthorEntry = { person?: string; id?: string; affiliations?: string[]; highlight?: boolean; corresponding?: boolean };
type PersonLike = { key?: string; affiliations?: unknown[] | null };

const KNOWN: [string, string][] = [
  ["king chulalongkorn memorial", "kcmh"],
  ["chulalongkorn", "chula"],
  ["ramathibodi", "rama"],
  ["vajira", "vajira"],
];
const ORG = [
  /\buniversity\b/,
  /\b(hospital|institute|academy|college)\b/,
  /\b(unit|centre|center|school|department|faculty|ministry)\b/,
];
const KEY_STOP = new Set([
  "of", "the", "and", "for", "in", "at", "university", "hospital", "institute", "academy", "college",
  "faculty", "department", "school", "centre", "center", "unit", "research", "ministry",
]);
const MATCH_STOP = new Set([
  ...KEY_STOP, "medicine", "medical", "health", "sciences", "science", "division", "program", "programme",
  "bangkok", "thailand", "myanmar", "australia", "uk", "usa", "a", "an", "on", "to", "with",
]);

const ascii = (s: string) =>
  (s ?? "").normalize("NFKD").replace(/[^\x00-\x7f]/g, "").toLowerCase().replace(/'/g, "");

export function words(s: string): string[] {
  return ascii(s).match(/[a-z0-9]+/g) ?? [];
}

/** Short stable key for an affiliation text, unique among `taken` (-2, -3, ...). */
export function affKey(text: string, taken: Iterable<string> = []): string {
  const plain = words(text).join(" ");
  let base = KNOWN.find(([name]) => plain.includes(name))?.[1] ?? "";
  if (!base) {
    const parts = (text ?? "").split(",").map((p) => p.trim()).filter(Boolean);
    let seg = parts[0] ?? "";
    outer: for (const rx of ORG) for (const p of parts) if (rx.test(ascii(p))) { seg = p; break outer; }
    base = words(seg).filter((w) => !KEY_STOP.has(w)).slice(0, 2).join("-") || "aff";
  }
  const used = new Set(taken);
  let key = base;
  for (let n = 2; used.has(key); n++) key = `${base}-${n}`;
  return key;
}

/** A researcher's affiliations as [{key, text}], for the new and the old (string) shape. */
export function affiliationsOf(r: PersonLike | null | undefined): Affiliation[] {
  const out: Affiliation[] = [];
  for (const a of r?.affiliations ?? []) {
    const text = typeof a === "object" && a !== null ? String((a as any).text ?? "") : String(a);
    const given = typeof a === "object" && a !== null ? String((a as any).key ?? "") : "";
    out.push({ key: given || affKey(text, out.map((x) => x.key)), text });
  }
  return out;
}

export const personOf = (a: AuthorEntry): string => String(a.person ?? a.id ?? "");

/** {person, affiliations, highlight, corresponding} of a work author in either shape (corresponding:
 *  2026-12-05, optional, the Authorship tile; true only when the entry has it). */
export function authorParts(a: AuthorEntry, byKey: Map<string, PersonLike>): { person: string; affiliations: string[]; highlight: boolean; corresponding?: true } {
  const person = personOf(a);
  const affiliations = "person" in a && a.person !== undefined
    ? (a.affiliations ?? []).map(String)
    : affiliationsOf(byKey.get(person)).map((x) => x.key);
  return { person, affiliations, highlight: Boolean(a.highlight), ...(a.corresponding ? { corresponding: true as const } : {}) };
}

/** The affiliation texts a work author chose, in the author's order. */
export function authorAffiliationTexts(a: AuthorEntry, byKey: Map<string, PersonLike>): string[] {
  const { person, affiliations } = authorParts(a, byKey);
  const texts = new Map(affiliationsOf(byKey.get(person)).map((x) => [x.key, x.text]));
  return affiliations.flatMap((k) => (texts.has(k) ? [texts.get(k)!] : []));
}

const tokens = (t: string) => new Set(words(t).filter((w) => !MATCH_STOP.has(w) && w.length > 1));

/** Best affiliation for `text`: exact (same words) first, then most shared distinctive words. */
export function matchAffiliation(text: string, affs: Affiliation[]): { key: string; exact: boolean } | null {
  const norm = words(text).join(" ");
  const same = affs.find((a) => words(a.text).join(" ") === norm);
  if (same) return { key: same.key, exact: true };
  const want = tokens(text);
  let best: string | null = null;
  let score = 0;
  for (const a of affs) {
    const have = tokens(a.text);
    if (!want.size || !have.size) continue;
    const inter = [...want].filter((w) => have.has(w)).length;
    const s = inter / new Set([...want, ...have]).size;
    if (s > score) { best = a.key; score = s; }
  }
  return best && score >= 0.2 ? { key: best, exact: false } : null;
}
