/**
 * "Fill from PubMed ID": NCBI E-utilities efetch (XML). Same mapping as py/htb/pubmed.py.
 *
 *   await lookupPmid("41660672")
 *     → { work: {title, venue, date, authors, abstract, source: "PubMed"}, doi: "10.5646/ch.2026.32.e5", doiFrom: "PubMed" }
 *
 * - date: the electronic publication date (ArticleDate Electronic) when PubMed has one, else the issue date.
 * - abstract: one paragraph per AbstractText; a labelled one reads "**Background:** text".
 * - authors: full given names, ORCID and affiliations when PubMed lists them.
 * - venue: the journal as Crossref names it ("New England Journal of Medicine"); without a DOI
 *   or an answer from Crossref, PubMed's journal title, title-cased.
 * - DOI: PubMed's own; when PubMed has none, OpenAlex's (best effort).
 */
import { DOI_RE, PMID_RE, normaliseDoi, normalisePmid } from "@site/lib/identifiers";
import { CROSSREF, EXTRA_MS, OPENALEX_PMID, clean, getJson, type DoiWork } from "./doi";

export const efetchUrl = (pmid: string) =>
  `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pubmed&id=${pmid}&retmode=xml`;

export type PmidWork = Omit<DoiWork, "source" | "pmid"> & { source: "PubMed" };
export type PmidResult = {
  work: PmidWork;
  /** "" when neither PubMed nor OpenAlex knows a DOI */
  doi: string;
  /** where the DOI came from ("" when there is none) */
  doiFrom: "PubMed" | "OpenAlex" | "";
};

const SMALL = new Set(["a", "an", "and", "as", "at", "by", "for", "in", "of", "on", "or", "the", "to", "&"]);
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** PubMed gives sentence case ("Clinical hypertension"): title-case it; mixed case stays. */
export function journalName(name: string): string {
  const n = (name ?? "").trim();
  if (!n || n.slice(1) !== n.slice(1).toLowerCase()) return n;
  return n.split(" ").map((w, i) => (i && SMALL.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(" ");
}

const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const kids = (el: Element | null | undefined, tag: string) => Array.from(el?.children ?? []).filter((c) => c.tagName === tag);
const kid = (el: Element | null | undefined, tag: string) => kids(el, tag)[0] ?? null;

/** <Year>2020</Year><Month>Apr|04</Month><Day>30</Day> (or <MedlineDate>2020 Jan-Feb</MedlineDate>) → "2020-04-30" */
function ymd(el: Element | null): string {
  if (!el) return "";
  let y = text(kid(el, "Year"));
  let mo = text(kid(el, "Month"));
  let d = text(kid(el, "Day"));
  if (!y) {
    const m = /^(\d{4})(?:\s+([A-Za-z]{3}))?/.exec(text(kid(el, "MedlineDate")));
    if (!m) return "";
    [y, mo, d] = [m[1], m[2] ?? "", ""];
  }
  const month = /^\d+$/.test(mo) ? Number(mo) : Math.max(1, MONTHS.indexOf(mo.slice(0, 3).toLowerCase()) + 1);
  return `${y}-${String(month).padStart(2, "0")}-${String(Number(d || 1)).padStart(2, "0")}`;
}

/** "BACKGROUND" → "Background"; "Methods and Results" stays. */
const label = (s: string) => (s === s.toUpperCase() ? s.charAt(0) + s.slice(1).toLowerCase() : s);

function abstractOf(article: Element | null): string | undefined {
  const parts = kids(kid(article, "Abstract"), "AbstractText")
    .map((a) => {
      const body = text(a);
      const l = (a.getAttribute("Label") ?? "").trim();
      return body && l ? `**${label(l)}:** ${body}` : body;
    })
    .filter(Boolean);
  return parts.join("\n\n") || undefined;
}

function author(a: Element): PmidWork["authors"][number] {
  const collective = text(kid(a, "CollectiveName"));
  const orcid = kids(a, "Identifier").find((i) => i.getAttribute("Source") === "ORCID");
  return {
    given: collective ? "" : text(kid(a, "ForeName")) || text(kid(a, "Initials")).split("").join(" "),
    family: collective || text(kid(a, "LastName")),
    orcid: text(orcid).replace(/^https?:\/\/orcid\.org\//, "").replace(/^(\d{4})(\d{4})(\d{4})(\d{3}[\dX])$/, "$1-$2-$3-$4"),
    affiliations: kids(a, "AffiliationInfo").map((x) => text(kid(x, "Affiliation"))).filter(Boolean),
  };
}

/** Map an efetch XML body. Throws a readable error when PubMed has no record. */
export function fromEfetch(xml: string, pmid: string): { work: PmidWork; doi: string } {
  const doc = new DOMParser().parseFromString(xml, "text/xml");
  const rec = Array.from(doc.getElementsByTagName("PubmedArticle"))
    .find((p) => text(kid(kid(p, "MedlineCitation"), "PMID")) === pmid);
  const article = kid(kid(rec, "MedlineCitation"), "Article");
  let title = text(kid(article, "ArticleTitle")).replace(/^\[(.*)\]\.?$/, "$1"); // "[Translated title]."
  if (!rec || !article || !title) throw new Error(`PubMed has no work for ${pmid}. Make sure the PubMed ID is correct.`);
  if (title.endsWith(".") && !title.endsWith("..")) title = title.slice(0, -1);

  const journal = kid(article, "Journal");
  const electronic = kids(article, "ArticleDate").find((d) => d.getAttribute("DateType") === "Electronic") ?? null;
  // the record's own ids (PubmedData/ArticleIdList), not those of its references
  const ids = kids(kid(kid(rec, "PubmedData"), "ArticleIdList"), "ArticleId");
  const doi = normaliseDoi(
    text(ids.find((x) => x.getAttribute("IdType") === "doi"))
      || text(kids(article, "ELocationID").find((x) => x.getAttribute("EIdType") === "doi")),
  );
  return {
    work: {
      title,
      venue: journalName(text(kid(journal, "Title")) || text(kid(journal, "ISOAbbreviation"))),
      date: ymd(electronic) || ymd(kid(kid(journal, "JournalIssue"), "PubDate")),
      authors: kids(kid(article, "AuthorList"), "Author").map(author).filter((a) => a.family),
      abstract: abstractOf(article),
      source: "PubMed",
    },
    doi: DOI_RE.test(doi) ? doi : "",
  };
}

export async function lookupPmid(raw: string, f: typeof fetch = fetch): Promise<PmidResult> {
  const pmid = normalisePmid(raw);
  if (!pmid) throw new Error("Type a PubMed ID first.");
  if (!PMID_RE.test(pmid)) throw new Error("A PubMed ID is digits only, like 41660672.");
  let xml: string;
  try {
    const r = await f(efetchUrl(pmid));
    if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
    xml = await r.text();
  } catch (e) {
    throw new Error(`PubMed did not answer (${e instanceof Error ? e.message : String(e)}). Try again later.`);
  }
  const { work, doi: pubmedDoi } = fromEfetch(xml, pmid);
  let doi = pubmedDoi;
  let doiFrom: PmidResult["doiFrom"] = doi ? "PubMed" : "";
  if (!doi) {
    // best effort: never makes the fill fail
    const oa = await getJson(f, `${OPENALEX_PMID}${pmid}?select=doi`, EXTRA_MS);
    const found = normaliseDoi(String(oa?.doi ?? ""));
    if (DOI_RE.test(found)) [doi, doiFrom] = [found, "OpenAlex"];
  }
  if (doi) {
    const cr = await getJson(f, CROSSREF + encodeURI(doi), EXTRA_MS);
    const venue = clean(String(cr?.message?.["container-title"]?.[0] ?? ""));
    if (venue) work.venue = venue;
  }
  return { work, doi, doiFrom };
}
