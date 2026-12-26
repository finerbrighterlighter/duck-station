/**
 * People and affiliations (Round C), logic without UI.
 *
 *   orcidProblem(s)                    "" when s is empty or a valid ORCID iD (format + check digit)
 *   worksOf(works, personKey)          works whose authors name the person
 *   affUse(works, personKey, affKey)   works that tick this affiliation for this person
 *   defaultKeyMap(source, target)      {source affiliation key → target key, or "" = add to the target}
 *   planMerge(source, target, works, keyMap)
 *        → {affiliations, orcid, self, works: [{id, label, authors}], keyMap}: what "Merge into…" saves
 *
 * A work author is {person: <researcher key>, affiliations: [<keys>], highlight} (web/src/lib/people.ts);
 * the old shape {id, highlight} means every affiliation of that person.
 */
import { affiliationsOf, affKey, authorParts, matchAffiliation, personOf, type Affiliation, type AuthorEntry } from "@site/lib/people";
import { list, markRemove, save } from "../../data";
import { pb } from "../../pb";
import type { ResearcherRec, WorkRec } from "../../records";
import { getRecord } from "../../data";

/** ORCID iD check (ISO 7064 MOD 11-2). Empty is fine. */
export function orcidProblem(s: string): string {
  const v = s.trim();
  if (!v) return "";
  const m = v.replace(/^https?:\/\/orcid\.org\//i, "");
  if (!/^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/i.test(m)) return "Write the ORCID iD as 0000-0002-1825-0097.";
  const digits = m.replace(/-/g, "");
  let total = 0;
  for (const c of digits.slice(0, 15)) total = (total + Number(c)) * 2;
  const r = (12 - (total % 11)) % 11;
  const check = r === 10 ? "X" : String(r);
  return digits[15].toUpperCase() === check ? "" : "This ORCID iD has a wrong check digit. Check for a typo.";
}

/** The bare iD of an ORCID input ("https://orcid.org/…" → "0000-…"). */
export const orcidId = (s: string) => s.trim().replace(/^https?:\/\/orcid\.org\//i, "").toUpperCase();

const authorsOf = (w: WorkRec): AuthorEntry[] => (Array.isArray(w.authors) ? w.authors : []);

export function worksOf(works: WorkRec[], key: string): WorkRec[] {
  if (!key) return [];
  return works.filter((w) => !w.unpublish && authorsOf(w).some((a) => personOf(a) === key));
}

export function affUse(works: WorkRec[], person: { key: string; affiliations?: unknown[] | null }, affKeyName: string): WorkRec[] {
  const byKey = new Map([[person.key, person]]);
  return worksOf(works, person.key).filter((w) =>
    authorsOf(w).some((a) => personOf(a) === person.key && authorParts(a, byKey).affiliations.includes(affKeyName)),
  );
}

const normText = (s: string) => s.toLowerCase().replace(/[.,;]+/g, " ").replace(/\s+/g, " ").trim();

export function defaultKeyMap(source: ResearcherRec, target: ResearcherRec): Record<string, string> {
  const t = affiliationsOf(target);
  const out: Record<string, string> = {};
  for (const a of affiliationsOf(source)) {
    const same = t.find((x) => normText(x.text) === normText(a.text));
    const hit = same ? { key: same.key, exact: true } : matchAffiliation(a.text, t);
    out[a.key] = hit && hit.exact ? hit.key : "";
  }
  return out;
}

export type MergePlan = {
  keyMap: Record<string, string>;
  affiliations: Affiliation[];
  orcid: string;
  self: boolean;
  works: { id: string; label: string; authors: AuthorEntry[] }[];
};

export function planMerge(source: ResearcherRec, target: ResearcherRec, works: WorkRec[], choice: Record<string, string>): MergePlan {
  const tAffs = affiliationsOf(target).map((a) => ({ ...a }));
  const keyMap: Record<string, string> = {};
  for (const a of affiliationsOf(source)) {
    const want = choice[a.key];
    if (want && tAffs.some((x) => x.key === want)) { keyMap[a.key] = want; continue; }
    // add the source affiliation to the target (its own key when free)
    const taken = tAffs.map((x) => x.key);
    const key = a.key && !taken.includes(a.key) ? a.key : affKey(a.text, taken);
    tAffs.push({ key, text: a.text });
    keyMap[a.key] = key;
  }
  const byKey = new Map<string, ResearcherRec>([[source.key, source], [target.key, target]]);
  const out: MergePlan["works"] = [];
  for (const w of worksOf(works, source.key)) {
    const next: AuthorEntry[] = [];
    let targetAt = -1;
    for (const a of authorsOf(w)) {
      const who = personOf(a);
      if (who !== source.key && who !== target.key) { next.push(a); continue; }
      const parts = authorParts(a, byKey);
      const affs = who === source.key ? parts.affiliations.map((k) => keyMap[k] ?? k) : parts.affiliations;
      if (targetAt >= 0) {
        // the person is on this work twice: one row, the affiliations of both
        const row = next[targetAt] as { person: string; affiliations: string[]; highlight: boolean; corresponding?: boolean };
        for (const k of affs) if (!row.affiliations.includes(k)) row.affiliations.push(k);
        row.highlight = row.highlight || parts.highlight;
        if (parts.corresponding) row.corresponding = true;
        continue;
      }
      targetAt = next.length;
      next.push({ person: target.key, affiliations: [...new Set(affs)], highlight: parts.highlight, ...(parts.corresponding ? { corresponding: true } : {}) });
    }
    out.push({ id: w.id, label: String(w.short_title || w.title || w.url || w.id), authors: next });
  }
  return {
    keyMap,
    affiliations: tAffs,
    orcid: String(target.orcid || "") || String(source.orcid || ""),
    self: Boolean(target.self || source.self),
    works: out,
  };
}

/** People whose name or key has every typed word. */
export function searchPeople(q: string, people: ResearcherRec[]): ResearcherRec[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return people;
  return people.filter((p) => {
    const hay = `${p.name ?? ""} ${p.key ?? ""} ${p.short_name ?? ""} ${p.orcid ?? ""}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

/**
 * Save a merge as pending changes: the target person (affiliations, ORCID, self), every
 * affected work (authors), and the source person marked for removal (a draft is deleted).
 * Nothing goes live before Publish. Works are read again here, so the plan uses fresh data.
 */
export async function applyMerge(sourceId: string, targetId: string, choice: Record<string, string>): Promise<MergePlan> {
  const [source, target, works] = await Promise.all([
    getRecord("researchers", sourceId),
    getRecord("researchers", targetId),
    list("works"),
  ]);
  if (source.id === target.id) throw new Error("Pick another person to merge into.");
  const plan = planMerge(source, target, works, choice);
  await save("researchers", target.id, { affiliations: plan.affiliations, orcid: plan.orcid, self: plan.self });
  for (const w of plan.works) await save("works", w.id, { authors: w.authors });
  await markRemove("researchers", source.id);
  return plan;
}
