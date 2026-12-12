/**
 * CV entry forms (Round C): the fields of each CV section, read from the stored
 * cv_entries (hugo_between data/cv.yml shapes) and from what web/src/pages/cv.astro
 * and py/htb/cvpdf/build.py show.
 *
 *   SECTIONS                       section keys in CV order
 *   FIELDS[section]                [{key, label, kind, hint}]
 *   formOf(rec | null, section)    the form: section, order, values (bullets as {text, links})
 *   fieldsOf(form, rec)            {section, order, fields} to save (unknown keys kept; a bullet
 *                                  without links goes back to plain text)
 *   validateCv(form)               {key: message}
 *   when(time)                     "2021 - Present" → "2021 to now" (as cv.astro)
 */
import { CV_SECTION } from "../../data";
import type { CvRec } from "../../records";

export const SECTIONS = ["interests", "education", "experience", "projects", "skills", "awards", "additional"] as const;
export type Section = (typeof SECTIONS)[number];

export type Kind = "text" | "long" | "time" | "year" | "url" | "date" | "bool" | "bullets" | "items";
export type FieldSpec = { key: string; label: string; kind: Kind; hint?: string; links?: boolean };

export const FIELDS: Record<Section, FieldSpec[]> = {
  interests: [{ key: "text", label: "Interest", kind: "text" }],
  education: [
    { key: "degree", label: "Degree or subject", kind: "text", hint: "For example “Data Science for Healthcare”." },
    { key: "field", label: "Degree type or programme", kind: "text", hint: "For example “Master of Science” or “6-year program”." },
    { key: "university", label: "University", kind: "text" },
    { key: "time", label: "Time", kind: "time" },
    { key: "thesis", label: "Thesis", kind: "long" },
    { key: "ranking", label: "Ranking", kind: "text", hint: "The PDF shows it when the profile turns on QS rankings." },
    { key: "note", label: "Note", kind: "text" },
    { key: "proof", label: "Proof page", kind: "url", hint: "A PIN document page, for example /general/msc-transcript/." },
    { key: "proof_label", label: "Proof link text", kind: "text", hint: "For example Transcript or Certificate. Shows after the row." },
  ],
  experience: [
    { key: "role", label: "Role", kind: "text" },
    { key: "institution", label: "Institution", kind: "text" },
    { key: "country", label: "Country", kind: "text", hint: "Empty: from your education or profile." },
    { key: "time", label: "Time", kind: "time" },
    { key: "place", label: "Department or unit", kind: "text", hint: "For example “Department of Clinical Epidemiology and Biostatistics”." },
    { key: "summary", label: "Summary", kind: "long" },
    { key: "bullets", label: "Bullets", kind: "bullets", links: true },
    { key: "next", label: "Next position", kind: "bool", hint: "Yellow row on the CV page." },
    { key: "until", label: "Red dot until", kind: "date", hint: "Empty: no dot." },
    { key: "proof", label: "Proof page", kind: "url", hint: "A PIN document page, for example /general/msc-transcript/." },
    { key: "proof_label", label: "Proof link text", kind: "text", hint: "For example Transcript or Certificate. Shows after the row." },
  ],
  projects: [
    { key: "title", label: "Project", kind: "text" },
    { key: "role", label: "Role", kind: "text" },
    { key: "tagline", label: "Funding or partners", kind: "long" },
    { key: "link", label: "Link", kind: "url" },
    { key: "time", label: "Time (optional)", kind: "time", hint: "Empty: the role shows in the left column." },
  ],
  skills: [
    { key: "area", label: "Area", kind: "text" },
    { key: "items", label: "Skills", kind: "items" },
  ],
  awards: [
    { key: "year", label: "Year", kind: "year" },
    { key: "title", label: "Award", kind: "text" },
    { key: "institution", label: "Given by", kind: "text" },
  ],
  additional: [
    { key: "title", label: "Title", kind: "text" },
    { key: "institution", label: "Institution", kind: "text" },
    { key: "country", label: "Country", kind: "text", hint: "Empty: from your education or profile." },
    { key: "time", label: "Time (optional)", kind: "time" },
    { key: "bullets", label: "Bullets", kind: "bullets", links: false },
  ],
};

/** The field a CV entry needs (its name in lists). */
export const MAIN: Record<Section, string> = {
  interests: "text", education: "degree", experience: "role", projects: "title", skills: "area", awards: "title", additional: "title",
};

export type Link = { label: string; url: string };
export type Bullet = { text: string; links: Link[] };
export type CvForm = { section: Section; order: number; values: Record<string, any> };

export const sectionName = (s: string) => CV_SECTION[s] ?? s;
export const isSection = (s: unknown): s is Section => SECTIONS.includes(s as Section);

export function bulletsIn(v: unknown): Bullet[] {
  return ([] as unknown[]).concat(v ?? []).map((b: any) =>
    typeof b === "string" ? { text: b, links: [] } : { text: String(b?.text ?? ""), links: ([] as any[]).concat(b?.links ?? []).map((l) => ({ label: String(l?.label ?? ""), url: String(l?.url ?? "") })) },
  );
}

export function bulletsOut(bs: Bullet[]): (string | { text: string; links: Link[] })[] {
  return bs
    .filter((b) => b.text.trim() || b.links.length)
    .map((b) => {
      const links = b.links.filter((l) => l.label.trim() || l.url.trim()).map((l) => ({ label: l.label.trim(), url: l.url.trim() }));
      return links.length ? { text: b.text, links } : b.text;
    });
}

export function formOf(r: CvRec | null, section: Section = "interests"): CvForm {
  const sec = isSection(r?.section) ? r!.section : section;
  const stored: Record<string, any> = { ...(r?.fields ?? {}) };
  const values: Record<string, any> = { ...stored };
  for (const f of FIELDS[sec]) {
    const v = stored[f.key];
    if (f.kind === "bullets") values[f.key] = bulletsIn(v);
    else if (f.kind === "items") values[f.key] = ([] as unknown[]).concat(v ?? []).map(String);
    else if (f.kind === "bool") values[f.key] = Boolean(v);
    else if (f.kind === "year") values[f.key] = v == null || v === "" ? "" : String(v);
    else values[f.key] = v == null ? "" : String(v);
  }
  return { section: sec, order: Number(r?.order ?? 0) || 0, values };
}

const isEmpty = (v: unknown) => v === "" || v == null || (Array.isArray(v) && !v.length) || v === false;

/** {section, order, fields}: known fields from the form, unknown keys as stored. */
export function fieldsOf(form: CvForm, r: CvRec | null): Record<string, unknown> {
  const stored: Record<string, any> = r?.fields ?? {};
  const out: Record<string, unknown> = {};
  const known = new Set(FIELDS[form.section].map((f) => f.key));
  for (const [k, v] of Object.entries(form.values)) if (!known.has(k)) out[k] = v; // unknown keys: kept
  for (const f of FIELDS[form.section]) {
    let v: unknown = form.values[f.key];
    if (f.kind === "bullets") v = bulletsOut(v as Bullet[]);
    else if (f.kind === "items") v = (v as string[]).map((x) => x.trim()).filter(Boolean);
    else if (f.kind === "year") v = String(v ?? "").trim() === "" ? "" : Number(v);
    else if (typeof v === "string") v = f.kind === "long" ? v.replace(/\s+$/, "") : v.trim();
    if (isEmpty(v)) {
      // an empty optional field: keep the stored empty value (null, "") so nothing changes; else leave it out
      if (f.key in stored && isEmpty(stored[f.key])) out[f.key] = stored[f.key];
      continue;
    }
    out[f.key] = v;
  }
  return { section: form.section, order: form.order, fields: out };
}

const URL_RE = /^(https?:\/\/[^\s]+|\/[^\s]*)$/;

export function validateCv(form: CvForm): Record<string, string> {
  const e: Record<string, string> = {};
  const v = form.values;
  const main = MAIN[form.section];
  const spec = FIELDS[form.section].find((f) => f.key === main)!;
  if (spec.kind === "items" ? !(v[main] ?? []).length : !String(v[main] ?? "").trim()) e[main] = `Write the ${spec.label.toLowerCase()}.`;
  for (const f of FIELDS[form.section]) {
    const x = v[f.key];
    if (f.kind === "year" && String(x ?? "").trim() && !/^\d{4}$/.test(String(x).trim())) e[f.key] = "Write a year, for example 2019.";
    if (f.kind === "url" && String(x ?? "").trim() && !URL_RE.test(String(x).trim())) e[f.key] = "Use a full link (https://…) or an address (/…).";
    if (f.kind === "date" && String(x ?? "").trim() && !/^\d{4}-\d{2}-\d{2}$/.test(String(x))) e[f.key] = "Pick a day.";
    if (f.kind === "bullets") {
      (x as Bullet[]).forEach((b, i) => b.links.forEach((l, j) => {
        if ((l.label.trim() || l.url.trim()) && !URL_RE.test(l.url.trim())) e[`${f.key}.${i}.${j}`] = "Use a full link (https://…) or an address (/…).";
        else if (l.url.trim() && !l.label.trim()) e[`${f.key}.${i}.${j}`] = "Write the link text.";
      }));
    }
  }
  return e;
}

/** "2021 - Present" → "2021 to now"; "2027 -" → "2027" (web/src/pages/cv.astro). */
export function when(t: unknown): string {
  return String(t ?? "")
    .replace(/\s*-\s*Present$/i, " to now")
    .replace(/\s*-\s*$/, "")
    .replace(/\s+-\s+/, " to ")
    .trim();
}

/** Entries of one section in CV order (order, then created). */
export function sortEntries(recs: CvRec[]): CvRec[] {
  return recs.slice().sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0) || String(a.created).localeCompare(String(b.created)));
}

/** {id: order} for the records whose place changed: positions 0, 1, 2, … in list order. */
export function newOrders(list: CvRec[]): Record<string, number> {
  const out: Record<string, number> = {};
  list.forEach((r, i) => { if (Number(r.order) !== i) out[r.id] = i; });
  return out;
}
