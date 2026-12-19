/**
 * Works helpers (Task 6): display text for works and the citation counts.
 *
 * Citations (2026-12-05, plan docs/plans/done/2026-12-05-hugo-tiles.md H9): the build makes no OpenAlex
 * request. The counts come from openalex.json (lib/build-feeds.ts readOpenalex: the feeds collector
 * on oslo writes it every 6 h, fib mirrors it into var/). A missing or broken file gives no counts
 * and a warning: the pages leave the citation text out. It never fails the build.
 */
import { readOpenalex, staleFeed, type CitingWork } from "./build-feeds";
import { authorAffiliationTexts, personOf } from "./people";
import { DOI_RE, PMID_RE, doiUrl, normaliseDoi, normalisePmid, pubmedUrl } from "./identifiers";
import { commas, type Fact, type FactKey, type Researcher, type Site, type Work } from "./pb";
import { CITED_BY_PATH, OWNER_OPENALEX, OWNER_ORCID } from "./tile-options";
import { t as tr, type LangRef } from "../i18n/catalog";

/** Work type labels and the paper rule live in lib/work-types.ts (the admin imports them too). */
import { TYPE_LABEL, TYPE_SHORT, isPaper } from "./work-types";
import { MONTHS_LONG } from "./dates";
export { TYPE_LABEL, TYPE_SHORT, isPaper };

const MONTHS = MONTHS_LONG;

export function year(w: Work): string {
  return w.date ? w.date.slice(0, 4) : "Undated";
}

export function monthYear(w: Work): string {
  if (!w.date) return "";
  const d = new Date(w.date);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** Route params from the record url `/works/<type>/<slug>/`. Throws on any other shape. */
export function routeParams(w: Work): { type: string; slug: string } {
  const m = w.url.match(/^\/works\/([^/]+)\/([^/]+)\/$/);
  if (!m) throw new Error(`work ${w.id}: url must be /works/<type>/<slug>/, got ${w.url}`);
  return { type: m[1], slug: m[2] };
}

/**
 * The work's DOI (bare, lower case) or "". The `doi` field only: since the identifier
 * migration (decisions.md "Work identifiers") no DOI is read from `sources`.
 * No DOI means no Cite panel, no "Cited by", no citation count and no doi meta.
 */
export function doiOf(w: Work): string {
  const d = normaliseDoi(w.doi);
  return DOI_RE.test(d) ? d : "";
}

/** The work's PubMed ID (digits) or "". */
export function pmidOf(w: Work): string {
  const p = normalisePmid(w.pmid);
  return PMID_RE.test(p) ? p : "";
}

export function source(w: Work, text: string): string {
  return (w.sources ?? []).find((s) => s.text === text)?.url ?? "";
}

/** "Read at the publisher" is the DOI link only (owner, 2026-12-03). Any other full-text
 *  link (e.g. ResearchGate, a thesis page) is an ordinary "other" button. */
export function publisherHref(w: Work): string {
  const doi = doiOf(w);
  return doi ? doiUrl(doi) : "";
}

/** Button label for an "other" link: a known host name, else the stored label capitalised. */
export function otherLabel(text: string, url: string): string {
  let host = "";
  try { host = new URL(url, "https://htunteza.com").hostname.replace(/^www\./, ""); } catch { /* relative or odd */ }
  if (host.endsWith("researchgate.net")) return "ResearchGate";
  if (text === "fulltext") return host.endsWith("mahidol.ac.th") ? "Thesis at Mahidol" : "Full text";
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function pubmedHref(w: Work): string {
  const pmid = pmidOf(w);
  return pmid ? pubmedUrl(pmid) : "";
}

/**
 * The link for a list entry: always the work's own page (decisions.md "Every work has a page";
 * the old `render` flag is retired). Download PDF stays a separate button.
 */
export function entryHref(w: Work): { href: string; internal: boolean } {
  return { href: w.url, internal: true };
}

export function pdfHref(w: Work): string {
  return w.pdf_path ? encodeURI(w.pdf_path) : "";
}

export interface AuthorName { name: string; highlight: boolean; person: string; affiliations: string[] }

/** Author names in order, with the affiliation texts each author chose for this work. */
export function authorNames(w: Work, researchers: Researcher[]): AuthorName[] {
  const byKey = new Map(researchers.map((r) => [r.key, r]));
  return (w.authors ?? []).map((a) => {
    const person = personOf(a);
    return {
      name: byKey.get(person)?.name ?? person,
      highlight: Boolean(a.highlight),
      person,
      affiliations: authorAffiliationTexts(a, byKey),
    };
  });
}

export interface InstitutionMark { name: string; src: string }

/**
 * The mark of the institution where the work was done (decisions.md "Institution marks on
 * work pages"): the work's `institution` record, its `data.logo` path, and a `files` record
 * at that path, or null. A missing piece gives no mark, never a broken image.
 */
export function institutionMark(w: Work, site: Pick<Site, "institutions" | "files">): InstitutionMark | null {
  const inst = w.institution ? site.institutions.find((i) => i.id === w.institution) : undefined;
  const logo = String(inst?.data?.logo ?? "").replace(/^\/*/, "/");
  if (!inst || logo === "/" || !site.files.some((f) => f.path === logo && f.file)) return null;
  return { name: inst.name, src: encodeURI(logo) };
}

export function isFirstAuthor(w: Work): boolean {
  return Boolean(w.authors?.[0]?.highlight);
}

/** Exactly the slots named in `facts.show` (max 2), in that order, numbers with commas (not in the period). */
export function shownFacts(w: Work): (Fact & { key: FactKey })[] {
  const f = w.facts;
  if (!f || !Array.isArray(f.show)) return [];
  return f.show.slice(0, 2).flatMap((k) => {
    const v = f[k];
    // a study period holds years ("2010 to 2023"): never add thousands commas to it
    return v && v.value ? [{ key: k, value: k === "period" ? String(v.value) : commas(v.value), label: v.label ?? "" }] : [];
  });
}

export function tagsOf(w: Work): string[] {
  return [...(w.conditions ?? []), ...(w.datasource ?? []), ...(w.methods ?? [])];
}

/** Filter tags for the list: settings.work_filters first, then every other tag by use; the first 6 are visible. */
export function filterTags(site: Site): { tag: string; n: number; extra: boolean }[] {
  const counts = new Map<string, { label: string; n: number }>();
  for (const w of site.works) {
    for (const t of new Set(tagsOf(w).map((x) => x.trim()).filter(Boolean))) {
      const k = t.toLowerCase();
      const c = counts.get(k) ?? { label: t, n: 0 };
      c.n += 1;
      counts.set(k, c);
    }
  }
  const prio: string[] = Object.values(site.settings.work_filters ?? {}).flat().map((t: any) => String(t));
  const first = prio.map((t) => t.toLowerCase()).filter((k, i, a) => counts.has(k) && a.indexOf(k) === i);
  const rest = [...counts.keys()].filter((k) => !first.includes(k))
    .sort((a, b) => counts.get(b)!.n - counts.get(a)!.n || a.localeCompare(b));
  // Priority tags first, then the rest by use; only the first VISIBLE_TAGS show before "N more".
  return [...first, ...rest].map((k, i) => ({ tag: counts.get(k)!.label, n: counts.get(k)!.n, extra: i >= VISIBLE_TAGS }));
}

/** Topics shown per group before that group's "N more" button. */
export const VISIBLE_TAGS = 6;

export type TagGroup = { key: "conditions" | "datasource" | "methods"; label: string; tags: { tag: string; n: number; extra: boolean }[] };

/**
 * Filter tags grouped as on hugo_between: Conditions, Data, Methods. Each group lists
 * settings.work_filters[group] first, then the rest alphabetically; 6 are visible per group.
 */
export function filterGroups(site: Site, lang: LangRef = "en"): TagGroup[] {
  const groups: [TagGroup["key"], string][] = (["conditions", "datasource", "methods"] as const).map((k) => [k, tr(lang, `works.group.${k}`)]);
  return groups.map(([key, label]) => {
    const counts = new Map<string, { label: string; n: number }>();
    for (const w of site.works) {
      for (const t of new Set(((w as any)[key] ?? []).map((x: string) => String(x).trim()).filter(Boolean))) {
        const k = (t as string).toLowerCase();
        const c = counts.get(k) ?? { label: t as string, n: 0 };
        c.n += 1;
        counts.set(k, c);
      }
    }
    const prio = ((site.settings.work_filters ?? {})[key] ?? []).map((t: any) => String(t).toLowerCase());
    const first = prio.filter((k: string, i: number, a: string[]) => counts.has(k) && a.indexOf(k) === i);
    const rest = [...counts.keys()].filter((k) => !first.includes(k)).sort((a, b) => a.localeCompare(b));
    const tags = [...first, ...rest].map((k, i) => ({ tag: counts.get(k)!.label, n: counts.get(k)!.n, extra: i >= VISIBLE_TAGS }));
    return { key, label, tags };
  }).filter((g) => g.tags.length);
}

/** Fixed order of the Type filter on /works/ (owner request 2026-12-04): papers first,
 *  then talks, preprints, reviews, reports and the dissertation. */
export const TYPE_ORDER: Work["type"][] = ["journal", "conference", "preprint", "review", "report", "dissertation"];

/**
 * Type filter chips for /works/: one per type that has works, in TYPE_ORDER (an unknown
 * type goes last, alphabetically), with the TYPE_SHORT label and the number of works.
 */
export function filterTypes(works: Pick<Work, "type">[]): { type: string; label: string; n: number }[] {
  const counts = new Map<string, number>();
  for (const w of works) if (w.type) counts.set(w.type, (counts.get(w.type) ?? 0) + 1);
  const rank = (t: string) => { const i = TYPE_ORDER.indexOf(t as Work["type"]); return i < 0 ? TYPE_ORDER.length : i; };
  return [...counts.keys()].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
    .map((type) => ({ type, label: (TYPE_SHORT as Record<string, string>)[type] ?? type, n: counts.get(type)! }));
}

export function citationText(n: number): string {
  return n === 1 ? "1 citation" : `${commas(n)} citations`;
}

/** Abstract Markdown subset: paragraphs and **bold**. Escapes everything else. */
export function abstractHtml(md: string): string {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return (md ?? "")
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${esc(p).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/\n/g, " ")}</p>`)
    .join("\n");
}

export function plainSummary(md: string, max = 158): string {
  const t = (md ?? "").replace(/\*\*[^*]+:\*\*\s*/g, "").replace(/[*_#>`]/g, "").replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1).replace(/\s+\S*$/, "")}…` : t;
}

// ------------------------------------------------------------------ OpenAlex (from openalex.json)

let memo: Promise<Record<string, number>> | null = null;

/** DOI (lower case) -> citation count. Memoised per build. */
export function citationCounts(site: Site): Promise<Record<string, number>> {
  memo ??= Promise.resolve(loadCounts(site));
  return memo;
}

/**
 * One work's citation count (decisions.md "Citation count", 2026-12-18): `citing_count`, the works
 * that OpenAlex lists as citing it now (the `cites:` filter, the list the Cited by link opens).
 * OpenAlex's `cited_by_count` is precomputed: it can lag new citations and it counts the expansion
 * corpus, so it is only the fallback for a feed without `citing_count`.
 */
export function workCount(w: { cited_by_count?: number; citing_count?: number } | undefined): number {
  return typeof w?.citing_count === "number" ? w.citing_count : Number(w?.cited_by_count) || 0;
}

/** Counts by DOI from the feed: per_work entries with a DOI (the key of a work with a DOI), workCount each. */
export function countsOf(feed: ReturnType<typeof readOpenalex>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const w of Object.values(feed?.per_work ?? {})) {
    const n = workCount(w);
    if (w?.doi) out[w.doi.toLowerCase()] = Math.max(out[w.doi.toLowerCase()] ?? 0, n);
  }
  return out;
}

function loadCounts(site: Site): Record<string, number> {
  const feed = readOpenalex();
  if (!feed) {
    console.warn("openalex: no openalex.json (ops/now_mirror.sh); no counts");
    return {};
  }
  if (staleFeed(feed, process.env.HTB_NOW ? new Date(process.env.HTB_NOW) : new Date())) console.warn(`openalex: openalex.json is from ${feed.updated_at} (the collector on oslo failed?)`);
  const counts = countsOf(feed);
  const missing = site.works.map(doiOf).filter((d) => d && !(d in counts));
  if (missing.length) console.warn(`openalex: ${missing.length} site DOI(s) not in openalex.json: ${missing.join(", ")}`);
  return counts;
}

// ------------------------------------------------------------------ OpenAlex link (Cited by tile)

/** Test hook: forget the memoised counts. */
export function resetOpenAlexMemo(): void {
  memo = null;
}

/** openalex.json `citing_url` when the profile's ORCID is the owner's and the URL is an OpenAlex works list, else "". */
export function citingUrl(site: Pick<Site, "researchers">): string {
  const orcid = site.researchers.find((r) => r.self && r.orcid)?.orcid?.trim();
  const url = orcid === OWNER_ORCID ? readOpenalex()?.citing_url ?? "" : "";
  return /^https:\/\/openalex\.org\/works\?\S+$/.test(url) ? url : "";
}

/**
 * The Cited by tile's default link when the profile's ORCID is the owner's (no request, 2026-12-05):
 * CITED_BY_PATH when openalex.json has `citing_url` (2026-12-18: the build writes the redirect
 * /cited-by -> citing_url, the OpenAlex list of the works that cite any own work; the collector
 * rebuilds it from the ORCID, so a new paper joins it); else the author page from `author_id`;
 * else the known page of the owner's ORCID (tile-options.ts OWNER_OPENALEX).
 * Other or no ORCID: "" (the tile links to /works/).
 */
export async function openalexLink(site: Site): Promise<string> {
  const orcid = site.researchers.find((r) => r.self && r.orcid)?.orcid?.trim();
  if (!orcid) return "";
  if (orcid !== OWNER_ORCID) return "";
  if (citingUrl(site)) return CITED_BY_PATH;
  const feed = readOpenalex();
  const id = feed?.author_id ?? "";
  return /^A\d+$/.test(id) ? `https://openalex.org/authors/${id}` : OWNER_OPENALEX;
}

/**
 * The citing works of one own work, by DOI, from openalex.json (2026-12-18; the browser no longer
 * calls OpenAlex). `count`: workCount (at least the works listed). `more`: the
 * OpenAlex list of all its citing works, newest first. null: no entry or no citing works.
 */
export function citingOf(doi: string): { count: number; works: CitingWork[]; more: string } | null {
  const key = (doi ?? "").toLowerCase();
  const w = key ? Object.values(readOpenalex()?.per_work ?? {}).find((e) => e?.doi?.toLowerCase() === key) : undefined;
  const works = w?.citing ?? [];
  if (!w || !works.length) return null;
  const count = Math.max(workCount(w), works.length);
  const more = /^W\d+$/.test(w.id) ? `https://openalex.org/works?filter=cites:${w.id}&sort=publication_date:desc` : "";
  return { count, works, more };
}
