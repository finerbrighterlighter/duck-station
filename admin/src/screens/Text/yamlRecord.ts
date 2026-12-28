/**
 * Records as YAML text (Task 7).
 *
 *   toYaml(rec, {omit})   -> editable fields only, in schema order, JSON fields as
 *                            nested YAML, multi-line text as literal blocks (`|`)
 *   fromYaml(text, rec)   -> {fields} or {error, line}; refuses protected, file and
 *                            unknown keys and values of the wrong type
 *   changedKeys(a, b)     -> keys whose values differ (deep; "", null and a missing
 *                            key count as the same empty value)
 *
 * Editors cannot read the collection schema, so the field order and types are
 * listed here (from pb/pb_migrations). Keep SCHEMA in step with the migrations.
 */
import { isMap, isScalar, LineCounter, parseDocument, Document, type Pair, type Node as YNode } from "yaml";
import { fieldsOf, type CollName, type Rec } from "../../records";
import { WORK_TYPES } from "@site/lib/work-types";

export const EDITABLE_EXCLUDE = [
  "id", "collectionId", "collectionName", "created", "updated", "pending", "published", "published_at", "unpublish", "publish_at",
];
/** Never editable as text: the bookkeeping fields plus the SDK's `expand`. */
const PROTECTED = [...EDITABLE_EXCLUDE, "expand"];

type FieldType = "text" | "bool" | "number" | "json" | "date" | "relation" | "file" | { select: string[] };
type Schema = [name: string, type: FieldType][];

const sel = (...values: string[]): FieldType => ({ select: values });

/** Editable fields per collection, in schema order (pb/pb_migrations). */
export const SCHEMA: Record<string, Schema> = {
  pages: [
    ["slug", "text"], ["url", "text"], ["lang", sel("en", "mm")], ["title", "text"], ["body", "text"], ["data", "json"],
    ["images", "file"], ["gallery", "json"],
  ],
  cv_entries: [
    ["section", sel("interests", "education", "experience", "projects", "skills", "awards", "additional")],
    ["order", "number"], ["fields", "json"],
  ],
  profile: [["data", "json"]],
  settings: [["data", "json"]],
  blood_centres: [["name", "text"], ["url", "text"], ["order", "number"], ["data", "json"]],
  institutions: [
    ["name", "text"], ["short_name", "text"], ["url", "text"], ["country", "text"], ["key", "text"], ["data", "json"],
  ],
  researchers: [
    ["name", "text"], ["short_name", "text"], ["url", "text"], ["orcid", "text"], ["self", "bool"],
    ["key", "text"], ["affiliations", "json"],
  ],
  redirects: [["from", "text"], ["to", "text"], ["code", "number"]],
  tiles: [
    ["type", "text"], ["layout_name", sel("desktop", "phone")], ["size", sel("small", "wide", "tall", "large")],
    ["position", "number"], ["layout", "json"], ["pair", "text"], ["settings", "json"],
    ["i18n", "json"], ["show_from", "date"], ["show_until", "date"], ["successor", "relation"],
  ],
  works: [
    ["type", sel(...WORK_TYPES)],
    ["slug", "text"], ["url", "text"], ["url_locked", "bool"], ["title", "text"], ["short_title", "text"], ["exhibition_label", "text"],
    ["venue", "text"], ["date", "date"], ["doi", "text"], ["pmid", "text"], ["institution", "relation"], ["authors", "json"],
    ["abstract", "text"], ["sources", "json"], ["pdf_path", "text"], ["conditions", "json"], ["datasource", "json"],
    ["methods", "json"], ["facts", "json"], ["steps", "json"],
    ["subtype", "text"],
  ],
  posts: [
    ["slug", "text"], ["url", "text"], ["url_locked", "bool"], ["title", "text"], ["short_title", "text"],
    ["kind", sel("essay", "conference", "journal_club", "tool", "paper", "life")], ["date", "date"], ["body", "text"],
    ["lang", sel("en", "mm")], ["images", "file"], ["private", "bool"], ["math", "bool"], ["summary", "text"],
    ["translation_of", "relation"], ["cover", "text"], ["cover_alt", "text"], ["image_names", "json"],
    ["company", "text"], ["mermaid", "bool"], ["archive", "bool"],
    ["hide_duck", "bool"], ["duck", "text"],
  ],
  files: [["path", "text"], ["file", "file"]],
};

/** Collections the Text screen offers, in menu order. */
export const COLLECTIONS: { coll: CollName; label: string }[] = [
  { coll: "pages", label: "Pages" },
  { coll: "cv_entries", label: "CV entries" },
  { coll: "profile", label: "Profile" },
  { coll: "settings", label: "Settings" },
  { coll: "blood_centres", label: "Blood centres" },
  { coll: "institutions", label: "Institutions" },
  { coll: "researchers", label: "People" },
  { coll: "redirects", label: "Redirects" },
  { coll: "tiles", label: "Tiles" },
  { coll: "works", label: "Works" },
  { coll: "posts", label: "Posts" },
  { coll: "files", label: "Files" },
];

/** One-record collections: no "New record". */
export const SINGLETONS = ["profile", "settings"];

/** The long Markdown field that gets its own tab. */
export const MARKDOWN_FIELD: Record<string, string> = { pages: "body", posts: "body", works: "abstract" };

/** Collections whose `url` is the record's public address (lock + redirect rule). */
export const ADDRESS_COLLS = ["pages", "posts", "works"];

const collOf = (rec: Rec): string => rec.collectionName ?? "";

function typeOf(coll: string, key: string): FieldType | undefined {
  return SCHEMA[coll]?.find(([k]) => k === key)?.[1];
}

export function fileFields(coll: string): string[] {
  return (SCHEMA[coll] ?? []).filter(([, t]) => t === "file").map(([k]) => k);
}

/** A published address is locked until Unlock (plan: Global Constraints). */
export function urlLocked(rec: Rec): boolean {
  return ADDRESS_COLLS.includes(collOf(rec)) && (rec.published != null || fieldsOf(rec).url_locked === true);
}

/** Editable keys of a record, schema order first, then any extra keys the record has. */
export function editableKeys(rec: Rec): string[] {
  const coll = collOf(rec);
  const files = fileFields(coll);
  const fromSchema = (SCHEMA[coll] ?? []).map(([k]) => k).filter((k) => !files.includes(k));
  const extra = Object.keys(rec).filter((k) => !PROTECTED.includes(k) && !files.includes(k) && !fromSchema.includes(k));
  return [...fromSchema, ...extra];
}

/** Editable fields of a record (schema order; schema fields the record lacks are left out). */
export function editableFields(rec: Rec): Record<string, unknown> {
  const all = fieldsOf(rec);
  const out: Record<string, unknown> = {};
  for (const k of editableKeys(rec)) if (k in rec) out[k] = all[k];
  return out;
}

/** An empty record of a collection: every editable field with an empty value of its type. */
export function template(coll: string): Rec {
  const fields: Record<string, unknown> = {};
  for (const [k, t] of SCHEMA[coll] ?? []) {
    if (t === "file") continue;
    fields[k] = t === "bool" ? false : t === "number" ? 0 : t === "json" ? null : typeof t === "object" ? t.select[0] : "";
  }
  if (coll === "redirects") fields.code = 301;
  // people model: one researcher per person, affiliations as {key, text};
  // a work author names a person and the affiliation keys for that work
  if (coll === "researchers") fields.affiliations = [{ key: "", text: "" }];
  if (coll === "works") fields.authors = [{ person: "", affiliations: [], highlight: false }];
  return { id: "", collectionId: "", collectionName: coll, ...fields };
}

export function toYaml(rec: Rec, opts: { omit?: string[] } = {}): string {
  const omit = opts.omit ?? [];
  const all = fieldsOf(rec);
  const obj: Record<string, unknown> = {};
  for (const k of editableKeys(rec)) if (!omit.includes(k) && k in rec) obj[k] = all[k] === undefined ? null : all[k];
  if (Object.keys(obj).length === 0) return "";
  return new Document(obj).toString({ blockQuote: "literal", lineWidth: 0 });
}

// ------------------------------------------------------------------ parsing

type Bad = { error: string; line: number };

const FRIENDLY: Record<string, string> = {
  BAD_INDENT: "the indent does not match the lines above.",
  MULTILINE_IMPLICIT_KEY: "the indent does not match the lines above.",
  BLOCK_AS_IMPLICIT_KEY: "the indent does not match the lines above.",
  DUPLICATE_KEY: "this field is written twice.",
};

function describe(t: FieldType): string {
  if (typeof t === "object") return `one of: ${t.select.join(", ")}`;
  return { text: "text", bool: "true or false", number: "a number", json: "any value", date: "a date as text", relation: "a record id", file: "a file" }[t];
}

/** null when `v` fits the field type, otherwise what the field needs. */
function typeProblem(t: FieldType, v: unknown): string | null {
  if (t === "json" || v === null) return null;
  if (typeof t === "object") return v === "" || (typeof v === "string" && t.select.includes(v)) ? null : describe(t);
  if (t === "bool") return typeof v === "boolean" ? null : describe(t);
  if (t === "number") return typeof v === "number" ? null : describe(t);
  return typeof v === "string" ? null : `${describe(t)} (put the value in quotes)`;
}

export function fromYaml(text: string, rec: Rec): { fields: Record<string, unknown> } | Bad {
  const lc = new LineCounter();
  const doc = parseDocument(text, { lineCounter: lc, prettyErrors: true, uniqueKeys: true });
  if (doc.errors.length) {
    // a wrongly indented line shows up as a "multi-line key" that ends on that line
    const multi = doc.errors.find((e) => e.code === "MULTILINE_IMPLICIT_KEY");
    const e = multi ?? doc.errors[0];
    const line = multi ? (e.linePos?.[1]?.line ?? e.linePos?.[0]?.line ?? 1) : (e.linePos?.[0]?.line ?? 1);
    const msg = FRIENDLY[e.code] ?? e.message.split(" at line")[0].split("\n")[0];
    return { error: `Line ${line}: ${msg}`, line };
  }
  const lineAt = (n: YNode | Pair | null | undefined): number => {
    const r = (n as any)?.range ?? (n as any)?.key?.range;
    return r ? lc.linePos(r[0]).line : 1;
  };
  const contents = doc.contents;
  if (contents == null || (isScalar(contents) && contents.value == null)) return { fields: {} };
  if (!isMap(contents)) return { error: "Line 1: write the item as `field: value` lines.", line: 1 };

  const coll = collOf(rec);
  const files = fileFields(coll);
  const allowed = new Set(editableKeys(rec));
  const js = (doc.toJS() ?? {}) as Record<string, unknown>;
  const fields: Record<string, unknown> = {};
  for (const pair of contents.items) {
    const key = isScalar(pair.key) ? String(pair.key.value) : String(pair.key);
    const line = lineAt(pair.key as YNode);
    if (PROTECTED.includes(key)) return { error: `Line ${line}: \`${key}\` is set by the app. You cannot edit it.`, line };
    if (files.includes(key)) return { error: `Line ${line}: \`${key}\` holds files. Upload them in Posts or Works.`, line };
    if (!allowed.has(key)) return { error: `Line ${line}: \`${key}\` is not a field of this item.`, line };
    const value = js[key] === undefined ? null : js[key];
    const t = typeOf(coll, key);
    const problem = t ? typeProblem(t, value) : null;
    if (problem) return { error: `Line ${line}: \`${key}\` must be ${problem}.`, line };
    fields[key] = value;
  }
  return { fields };
}

// ------------------------------------------------------------------ compare

const empty = (v: unknown) => v === undefined || v === null || v === "";

function same(a: unknown, b: unknown): boolean {
  if (empty(a) && empty(b)) return true;
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    const bb = b as unknown[];
    return a.length === bb.length && a.every((v, i) => same(v, bb[i]));
  }
  const ao = a as Record<string, unknown>;
  const bo = b as Record<string, unknown>;
  const keys = new Set([...Object.keys(ao), ...Object.keys(bo)]);
  for (const k of keys) if (!same(ao[k], bo[k])) return false;
  return true;
}

export function changedKeys(a: Record<string, unknown>, b: Record<string, unknown>): string[] {
  const keys = [...Object.keys(a), ...Object.keys(b).filter((k) => !(k in a))];
  return keys.filter((k) => !same(a[k], b[k]));
}

/** "old → new" for scalars, "changed" for lists and objects. */
export function describeChange(oldV: unknown, newV: unknown): string {
  const show = (v: unknown) => (empty(v) ? "(empty)" : typeof v === "object" ? null : String(v));
  const o = show(oldV);
  const n = show(newV);
  if (o === null || n === null) return "changed";
  const clip = (s: string) => (s.length > 60 ? s.slice(0, 57) + "…" : s);
  return `${clip(o)} → ${clip(n)}`;
}
