/**
 * Search, filter and sort for the Posts and Works lists (Round B, item 2).
 * The filters live in the hash (#/posts?q=…&kind=…, route.ts), so they survive a reload.
 *
 *   filterPosts(recs, {q: "dengue", lang: "mm", sort: "title"})  → records shown
 *   pairTwins(recs)  → rows: an English post with its Burmese twin(s) on one row
 *
 * Search matches every word (case and accents ignored) in the title, short title,
 * abstract, summary, venue, address, DOI and topic tags. The Posts list does not load
 * the post bodies (UX redesign Q1: 624 KB -> 20 KB), so a post search does not look
 * in the body.
 *
 * Each list asks only for the fields it shows and searches (`*_FIELDS`, data.ts `fields`).
 * `STATUS_FIELD` asks for one key of the published snapshot: PocketBase returns `{}` for a
 * live record and null for a record that was never live, so statusOf() and isGone() work
 * without the full snapshot.
 */
import { sortDate } from "@site/lib/posts";
import { statusOf } from "./status";
import { fieldsOf, type PostRec, type Rec, type WorkRec } from "./records";

/** Present when the record has a published snapshot (see above). */
export const STATUS_FIELD = "published.id";
const withStatus = (f: string) => `${f},${STATUS_FIELD}`;

export const POSTS_FIELDS = withStatus("title,short_title,summary,url,tags,kind,lang,date,archive,private,translation_of");
export const WORKS_FIELDS = withStatus("title,short_title,exhibition_label,type,venue,date,doi,pmid,url,abstract,conditions,datasource,methods");
export const PAGES_FIELDS = withStatus("url,title,lang,data.layout");
export const CV_FIELDS = withStatus("section,order,fields");
export const PEOPLE_FIELDS = withStatus("name,key,short_name,orcid,self,affiliations");
/** Works as the People list counts them ("Used in N works") and the person editor lists and merges them. */
export const WORK_AUTHORS_FIELDS = "authors,title,short_title,url,date";
export const REDIRECT_FIELDS = withStatus("from,to,code");

export type ListQuery = Record<string, string>;
export type SortKey = "date" | "title" | "updated";
export const SORTS: { key: SortKey; label: string }[] = [
  { key: "date", label: "Date, newest first" },
  { key: "title", label: "Title, A to Z" },
  { key: "updated", label: "Last edited first" },
];

const fold = (s: string) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Words of the search box; every one must match. */
export function words(q: string | undefined): string[] {
  return fold(q ?? "").split(/\s+/).filter(Boolean);
}

const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);

function haystack(rec: Rec): string {
  const r = fieldsOf(rec);
  return fold([
    r.title, r.short_title, r.exhibition_label, r.body, r.abstract, r.summary, r.venue, r.url, r.doi, r.pmid,
    ...strs(r.conditions), ...strs(r.datasource), ...strs(r.methods), ...strs(r.tags),
  ].filter((x) => typeof x === "string" && x).join("\n"));
}

export function matchesText<T extends Rec>(r: T, q: string | undefined): boolean {
  const ws = words(q);
  if (!ws.length) return true;
  const h = haystack(r);
  return ws.every((w) => h.includes(w));
}

export const yearOf = (r: Rec): string => String(fieldsOf(r).date ?? "").slice(0, 4);

/** Years present in the records, newest first. */
export function yearsOf(recs: Rec[]): string[] {
  return [...new Set(recs.map(yearOf).filter(Boolean))].sort().reverse();
}

const titleKey = (rec: Rec) => { const r = fieldsOf(rec); return fold(String(r.short_title || r.title || "")); };

export function sortRecs<T extends Rec>(recs: T[], key: string | undefined, dateOf: (r: T) => string = (r) => String(fieldsOf(r).date ?? "")): T[] {
  const out = [...recs];
  if (key === "title") out.sort((a, b) => titleKey(a).localeCompare(titleKey(b)));
  else if (key === "updated") out.sort((a, b) => String(b.updated ?? "").localeCompare(String(a.updated ?? "")));
  else out.sort((a, b) => dateOf(b).localeCompare(dateOf(a)) || titleKey(a).localeCompare(titleKey(b)));
  return out;
}

const postDate = (r: PostRec) => sortDate(r);

/** Posts: q, kind, lang, year, status, sort. */
export function filterPosts(recs: PostRec[], q: ListQuery): PostRec[] {
  const shown = recs.filter((r) =>
    (!q.kind || r.kind === q.kind) &&
    (!q.lang || r.lang === q.lang) &&
    (!q.year || yearOf(r) === q.year) &&
    (!q.status || statusOf(r) === q.status) &&
    matchesText(r, q.q));
  return sortRecs(shown, q.sort, postDate);
}

/** Works: q, type, year, status, doi (yes / no), pmid (yes / no), sort. */
export function filterWorks(recs: WorkRec[], q: ListQuery): WorkRec[] {
  const has = (v: unknown) => String(v ?? "").trim() !== "";
  const shown = recs.filter((r) =>
    (!q.type || r.type === q.type) &&
    (!q.year || yearOf(r) === q.year) &&
    (!q.status || statusOf(r) === q.status) &&
    (!q.doi || has(r.doi) === (q.doi === "yes")) &&
    (!q.pmid || has(r.pmid) === (q.pmid === "yes")) &&
    matchesText(r, q.q));
  return sortRecs(shown, q.sort);
}

export type PostRow = { main: PostRec; twins: PostRec[] };

/**
 * One row per English post with its Burmese twins (lang mm, translation_of = its id).
 * `shown` is the filtered and sorted list: a pair is shown when either half matches,
 * at the place of its first match. A Burmese post without its original stays alone.
 */
export function pairTwins(shown: PostRec[], all: PostRec[] = shown): PostRow[] {
  const byId = new Map(all.map((r) => [r.id, r]));
  const twinsOf = (id: string) => all.filter((r) => r.lang === "mm" && r.translation_of === id);
  const rows: PostRow[] = [];
  const used = new Set<string>();
  for (const r of shown) {
    if (used.has(r.id)) continue;
    const original = r.lang === "mm" && r.translation_of ? byId.get(r.translation_of) : undefined;
    const main = original ?? r;
    const twins = twinsOf(main.id);
    for (const x of [main, ...twins]) used.add(x.id);
    rows.push({ main, twins });
  }
  return rows;
}

/** Search and filters that differ from the defaults (sort is not a filter). */
export function activeFilters(q: ListQuery): string[] {
  return Object.keys(q).filter((k) => k !== "sort" && q[k]);
}

/** Filters in use, without the search box: the n of "Filters (n)". */
export function filterCount(q: ListQuery): number {
  return activeFilters(q).filter((k) => k !== "q").length;
}
