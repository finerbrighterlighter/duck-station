/**
 * Author picker logic without UI (one row per PERSON, never one per affiliation).
 *
 *   peopleFrom(records)            researchers → Person[] (affiliations as [{key, text}])
 *   rowsFrom(authors, people)      stored authors (new or old shape) → rows
 *   rowsFromDoi(doiAuthors, people) Crossref authors → rows (+ new people / affiliations, marked)
 *   authorsForSave(rows)           rows → [{person, affiliations, highlight}]
 *   searchPeople(query, people)    people whose name matches every typed word
 *   addAffiliation(person, text, key?)  a new {key, text} on a person (key from the text)
 *   moveRow(rows, from, to)        reorder
 */
import { affiliationsOf, affKey, authorParts, matchAffiliation, type Affiliation, type AuthorEntry } from "@site/lib/people";
import { matchResearcher, newKey, normName } from "./doi";

export type Person = {
  id: string; // "" for a person made in this editor (created on save)
  key: string;
  name: string;
  orcid: string;
  self: boolean;
  affiliations: Affiliation[];
  /** affiliations changed here: saved to the researcher on Save */
  dirty?: boolean;
};

/** "check": matched by similarity or new from Crossref; "choose": Crossref gave no affiliation. */
export type RowNote = "check" | "choose" | "";

/** corresponding (2026-12-05, optional): the corresponding author of this work (the Authorship tile) */
export type Row = { uid: string; person: string; affiliations: string[]; highlight: boolean; corresponding?: boolean; note: RowNote };

export type DoiAuthor = { given: string; family: string; orcid?: string; affiliations?: string[] };

let seq = 0;
const uid = () => `r${++seq}`;

export function peopleFrom(recs: any[]): Person[] {
  return recs.map((r) => ({
    id: String(r.id ?? ""),
    key: String(r.key ?? ""),
    name: String(r.name ?? ""),
    orcid: String(r.orcid ?? ""),
    self: Boolean(r.self),
    affiliations: affiliationsOf(r),
    // old string affiliations get keys here; Save writes them back in the new shape
    dirty: (r.affiliations ?? []).some((a: unknown) => typeof a === "string"),
  }));
}

export function rowsFrom(authors: AuthorEntry[] | null | undefined, people: Person[]): Row[] {
  const byKey = new Map(people.map((p) => [p.key, p]));
  return (authors ?? []).map((a) => {
    const parts = authorParts(a, byKey);
    return { uid: uid(), person: parts.person, affiliations: parts.affiliations, highlight: parts.highlight, ...(parts.corresponding ? { corresponding: true } : {}), note: "" };
  });
}

/** The key `corresponding` is written only when true, so a work saved without it keeps its old JSON. */
export function authorsForSave(rows: Row[]): { person: string; affiliations: string[]; highlight: boolean; corresponding?: true }[] {
  return rows.filter((r) => r.person).map((r) => ({ person: r.person, affiliations: [...r.affiliations], highlight: r.highlight, ...(r.corresponding ? { corresponding: true as const } : {}) }));
}

export function searchPeople(query: string, people: Person[]): Person[] {
  const q = normName(query).split(" ").filter(Boolean);
  if (!q.length) return [];
  return people.filter((p) => {
    const n = normName(p.name);
    return q.every((w) => n.split(" ").some((x) => x.startsWith(w)));
  });
}

export function addAffiliation(p: Person, text: string, key = ""): { person: Person; key: string } {
  const clean = text.trim().replace(/\.$/, "");
  const taken = p.affiliations.map((a) => a.key);
  const k = key.trim() && !taken.includes(key.trim()) ? key.trim() : affKey(clean, taken);
  return { person: { ...p, affiliations: [...p.affiliations, { key: k, text: clean }], dirty: true }, key: k };
}

/** A person made in this editor (saved as a new researcher on Save). */
export function newPerson(name: string, orcid: string, people: Person[]): Person {
  const taken = new Set(people.map((p) => p.key));
  return { id: "", key: newKey(name.trim(), taken), name: name.trim(), orcid: orcid.trim(), self: false, affiliations: [], dirty: true };
}

export function moveRow(rows: Row[], from: number, to: number): Row[] {
  if (from === to || from < 0 || to < 0 || from >= rows.length || to >= rows.length) return rows;
  const next = rows.slice();
  const [r] = next.splice(from, 1);
  next.splice(to, 0, r);
  return next;
}

/**
 * Rows from Crossref authors. Person: ORCID first, then the name; else a new person.
 * Affiliations: each Crossref text ticks the person's best match (exact = no mark,
 * similar = "check"); a text with no match becomes a new affiliation ("check").
 * No Crossref text: nothing ticked, "choose".
 */
export function rowsFromDoi(authors: DoiAuthor[], people: Person[]): { rows: Row[]; people: Person[] } {
  const ppl = people.slice();
  const rows: Row[] = [];
  for (const a of authors) {
    const full = `${a.given ?? ""} ${a.family ?? ""}`.trim();
    if (!full) continue;
    const orcid = (a.orcid ?? "").trim().toUpperCase();
    let p = (orcid && ppl.find((x) => x.orcid.trim().toUpperCase() === orcid))
      || (matchResearcher(full, ppl as any) as Person | undefined);
    let note: RowNote = "";
    if (!p) {
      p = newPerson(full, a.orcid ?? "", ppl);
      ppl.push(p);
      note = "check";
    }
    const chosen: string[] = [];
    const texts = (a.affiliations ?? []).map((t) => t.trim()).filter(Boolean);
    for (const t of texts) {
      const hit = matchAffiliation(t, p.affiliations);
      let key: string;
      if (hit) {
        key = hit.key;
        if (!hit.exact) note = "check";
      } else {
        const made = addAffiliation(p, t);
        ppl.splice(ppl.indexOf(p), 1, made.person);
        p = made.person;
        key = made.key;
        note = "check";
      }
      if (!chosen.includes(key)) chosen.push(key);
    }
    if (!texts.length) note = "choose";
    if (rows.some((r) => r.person === p!.key)) continue; // one row per person
    rows.push({ uid: uid(), person: p.key, affiliations: chosen, highlight: p.self, note });
  }
  return { rows, people: ppl };
}
