/**
 * Works helpers without UI: DOI lookup, the work address, thousands commas,
 * author matching. Mirrors py/htb/crossref.py and py/htb/cli/works.py, so a work
 * added in the admin looks like one added with `site work add`.
 *
 *   await lookupDoi("10.5646/ch.2026.32.e5")  → {title, venue, date: "2026-01-01", authors, abstract, pmid: "41660672"}
 *   workUrl("journal", title, "2026-02-01")    → "/works/journal/2026_<first 8 words>/"
 *   commas("114364")                           → "114,364"
 */
import { TYPE_LABEL as SITE_TYPE_LABEL, WORK_TYPES } from "@site/lib/work-types";

export type DoiWork = {
  title: string;
  venue: string;
  date: string; // YYYY-MM-DD ("" when unknown)
  /** orcid without the https://orcid.org/ prefix; affiliations = Crossref `affiliation[].name` */
  authors: { given: string; family: string; orcid?: string; affiliations?: string[] }[];
  abstract?: string;
  /** PubMed ID found for the DOI (NCBI esearch, else OpenAlex); absent when none was found */
  pmid?: string;
  source: "Crossref" | "OpenAlex";
};

/** Work type ids and labels: web/src/lib/work-types.ts. */
export { WORK_TYPES };
export const TYPE_LABEL: Readonly<Record<string, string>> = SITE_TYPE_LABEL;
/** Types that get no page of their own by default (same rule as `site work add`). */
export const NO_RENDER = ["conference", "report"];

export const CROSSREF = "https://api.crossref.org/works/";
const OPENALEX = "https://api.openalex.org/works/doi:";
export const OPENALEX_PMID = "https://api.openalex.org/works/pmid:";
/** NCBI esearch for a DOI. (NCBI idconv has no CORS header, so a browser cannot read it.) */
export const esearchDoiUrl = (doi: string) =>
  `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&retmode=json&term=${encodeURIComponent(`${doi}[doi]`)}`;
/** Lookups of a second id or the journal name give up after this; the fill goes on without them. */
export const EXTRA_MS = 5000;

/** Bare lower-case DOI; one rule for the site, the admin and the CLI (web/src/lib/identifiers.ts). */
export { normaliseDoi } from "@site/lib/identifiers";
import { normaliseDoi } from "@site/lib/identifiers";

export const clean = (s: string) =>
  decodeEntities(s.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();

function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

const first = (v: unknown): string => (Array.isArray(v) ? (v[0] ?? "") : typeof v === "string" ? v : "");

function crossrefDate(m: any): string {
  // the electronic date first, as the PubMed fill does
  for (const k of ["published-online", "published-print", "published", "issued"]) {
    const parts: number[] | undefined = m?.[k]?.["date-parts"]?.[0];
    if (parts && parts[0]) return parts.map((p, i) => (i ? String(p).padStart(2, "0") : String(p))).join("-");
  }
  return "";
}

function stripJats(s: string): string {
  s = s.replace(/<jats:title>[\s\S]*?<\/jats:title>/g, "").replace(/<\/jats:p>\s*<jats:p>/g, "\n\n");
  return s.split("\n\n").map(clean).filter(Boolean).join("\n\n");
}

function inverted(index: Record<string, number[]> | null | undefined): string | undefined {
  if (!index) return undefined;
  const words: [number, string][] = [];
  for (const [w, ps] of Object.entries(index)) for (const p of ps) words.push([p, w]);
  return words.sort((a, b) => a[0] - b[0]).map((x) => x[1]).join(" ") || undefined;
}

const fullDate = (d: string) => (d && d.split("-").length < 3 ? [...d.split("-"), "01", "01"].slice(0, 3).join("-") : d);

/** JSON body, or null for any failure (no record, network error, `ms` passed). */
export async function getJson(f: typeof fetch, url: string, ms?: number): Promise<any | null> {
  const ctl = ms ? new AbortController() : undefined;
  const timer = ms ? setTimeout(() => ctl!.abort(), ms) : undefined;
  try {
    const r = await f(url, ctl ? { signal: ctl.signal } : undefined);
    return r.status === 200 ? await r.json() : null;
  } catch {
    return null; // network error: treat as "no record"
  } finally {
    clearTimeout(timer);
  }
}

/** The PubMed ID of a DOI, "" when NCBI finds none or one is not unique. Best effort. */
export async function pmidForDoi(doi: string, f: typeof fetch = fetch, ms = EXTRA_MS): Promise<string> {
  const r = await getJson(f, esearchDoiUrl(doi), ms);
  const ids: unknown = r?.esearchresult?.idlist;
  return Array.isArray(ids) && ids.length === 1 && /^\d+$/.test(String(ids[0])) ? String(ids[0]) : "";
}

const pmidOf = (oa: any) => /(\d+)\/?$/.exec(String(oa?.ids?.pmid ?? ""))?.[1] ?? "";

/** Crossref first; OpenAlex fills what Crossref lacks, or replaces it when Crossref has no record. */
export async function lookupDoi(doi: string, f: typeof fetch = fetch): Promise<DoiWork> {
  const id = normaliseDoi(doi);
  if (!id) throw new Error("Type a DOI first.");
  const enc = encodeURI(id);
  const [cr, oa, esearch] = await Promise.all([getJson(f, CROSSREF + enc), getJson(f, OPENALEX + enc), pmidForDoi(id, f)]);
  const m = cr?.message;
  if (!m && !oa) throw new Error(`Crossref and OpenAlex have no work for ${id}. Make sure the DOI is correct.`);
  const pmid = esearch || pmidOf(oa);

  const oaVenue = oa?.primary_location?.source?.display_name ?? "";
  const oaDate: string = oa?.publication_date ?? "";
  if (!m) {
    return {
      title: clean(oa.title ?? oa.display_name ?? ""),
      venue: oaVenue,
      date: fullDate(oaDate),
      authors: (oa.authorships ?? []).map((a: any) => ({
        ...splitName(a?.author?.display_name ?? ""),
        orcid: String(a?.author?.orcid ?? "").replace(/^https?:\/\/orcid\.org\//, ""),
        affiliations: (a?.raw_affiliation_strings ?? []).map((x: any) => clean(String(x))).filter(Boolean),
      })),
      abstract: inverted(oa.abstract_inverted_index),
      ...(pmid ? { pmid } : {}),
      source: "OpenAlex",
    };
  }
  let date = crossrefDate(m);
  // Crossref often gives only a year; OpenAlex may know the full date.
  if (oaDate && date.split("-").length < 3 && oaDate.slice(0, 4) === (date || oaDate).slice(0, 4)) date = oaDate;
  return {
    title: clean(first(m.title) || oa?.title || ""),
    venue: clean(first(m["container-title"])) || oaVenue,
    date: fullDate(date),
    authors: (m.author ?? []).map((a: any) => ({
      given: a.given ?? "",
      family: a.family || a.name || "",
      orcid: String(a.ORCID ?? "").replace(/^https?:\/\/orcid\.org\//, ""),
      affiliations: (a.affiliation ?? []).map((x: any) => clean(String(x?.name ?? ""))).filter(Boolean),
    })),
    abstract: m.abstract ? stripJats(m.abstract) : inverted(oa?.abstract_inverted_index),
    ...(pmid ? { pmid } : {}),
    source: "Crossref",
  };
}

function splitName(name: string): { given: string; family: string } {
  const parts = name.trim().split(/\s+/);
  const family = parts.pop() ?? "";
  return { given: parts.join(" "), family };
}

// ------------------------------------------------------------------ address

/** ASCII lowercase words of a title (accents dropped), as in py `slugify`. */
export function words(title: string): string[] {
  const plain = title.normalize("NFKD").replace(/[^\x00-\x7f]/g, "").toLowerCase();
  return plain.match(/[a-z0-9]+/g) ?? [];
}

/** `<YYYY>_<snake first 8 words>`, the works `slug`. */
export function workSlug(title: string, date: string): string {
  return [date.slice(0, 4) || "0000", ...words(title).slice(0, 8)].join("_");
}

export function workUrl(type: string, title: string, date: string): string {
  return `/works/${type}/${workSlug(title, date)}/`;
}

/** The slug part of an address: "/works/journal/2026_x/" → "2026_x". */
export function slugOfUrl(url: string): string {
  return url.replace(/\/+$/, "").split("/").pop() ?? "";
}

// ------------------------------------------------------------------ numbers

/**
 * Thousands commas for a value that is one integer of 4+ digits, alone or
 * followed by words without digits: "114364" → "114,364", "114364 adults" →
 * "114,364 adults". Decimals ("2.61", "12345.6"), ranges ("2010 to 2024") and
 * text that already has commas stay as they are.
 */
export function commas(v: string): string {
  const m = /^(\s*)(\d{4,})(\s+\D*)?$/.exec(v);
  if (!m) return v;
  return m[1] + Number(m[2]).toLocaleString("en-US") + (m[3] ?? "");
}

// ------------------------------------------------------------------ authors

export type Researcher = { id: string; key?: string; name?: string; short_name?: string; self?: boolean; orcid?: string; affiliations?: unknown[] };

export function normName(s: string): string {
  return words(s).join(" ");
}

/** Unique researcher `key` from a name: slug, then -2, -3, … on clashes. */
export function newKey(name: string, taken: Set<string>): string {
  const base = words(name).join("-") || "researcher";
  let key = base;
  for (let n = 2; taken.has(key); n++) key = `${base}-${n}`;
  taken.add(key);
  return key;
}

/**
 * Find the researcher for a name ("Htun Teza", "H Teza", "H. J. Teza").
 * Returns undefined when nobody matches.
 */
export function matchResearcher(full: string, people: Researcher[]): Researcher | undefined {
  const byName = new Map<string, Researcher>();
  for (const r of people) for (const n of [r.name ?? "", r.short_name ?? ""]) if (n && !byName.has(normName(n))) byName.set(normName(n), r);
  const hit = byName.get(normName(full));
  if (hit) return hit;
  const parts = normName(full).split(" ");
  if (parts.length < 2) return undefined;
  const family = parts[parts.length - 1];
  const given = parts.slice(0, -1);
  const direct = byName.get(`${given.map((w) => w[0]).join(" ")} ${family}`) ?? byName.get(`${given[0][0]} ${family}`);
  if (direct) return direct;
  // PubMed gives initials only ("H Teza", "G J McKay"): compare with each person's own
  // initials and family name; a match must be unique.
  const inits = given.map((w) => w[0]).join(" ");
  const hits = people.filter((r) => {
    const p = normName(r.name ?? "").split(" ");
    if (p.length < 2 || p[p.length - 1] !== family) return false;
    const mine = p.slice(0, -1).map((w) => w[0]);
    return mine.join(" ") === inits || mine[0] === inits;
  });
  return hits.length === 1 ? hits[0] : undefined;
}
