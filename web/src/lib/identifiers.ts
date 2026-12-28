/**
 * Work identifiers (decisions.md "Work identifiers"): DOI and PubMed ID are plain,
 * optional fields on a work. One copy of the rules for the site, the admin
 * (via the "@site" alias) and, in Python, py/htb/identifiers.py.
 *
 *   normaliseDoi(" https://doi.org/10.5646/CH.2026.32.E5 ") → "10.5646/ch.2026.32.e5"
 *   doiError("10.5646")                                   → "A DOI looks like 10.1234/abcd."
 *   normalisePmid("https://pubmed.ncbi.nlm.nih.gov/41660672/") → "41660672"
 *   pmidError("4166x")                                    → "A PubMed ID is digits only, like 41660672."
 *   doiUrl("10.1/x") → "https://doi.org/10.1/x"; pubmedUrl("1") → "https://pubmed.ncbi.nlm.nih.gov/1/"
 *
 * Empty values are valid: the owner may add a paper before its DOI is live.
 */

export const DOI_RE = /^10\.\d{4,9}\/\S+$/;
export const PMID_RE = /^\d{1,9}$/;

/** Bare lower-case DOI. Strips https://doi.org/, dx.doi.org, "doi:" and URL escapes. Invalid input stays as typed (trimmed). */
export function normaliseDoi(raw: string | null | undefined): string {
  let s = String(raw ?? "").trim();
  s = s.replace(/^(?:https?:\/\/)?(?:dx\.)?doi\.org\//i, "").replace(/^doi:\s*/i, "");
  try {
    if (/%[0-9a-f]{2}/i.test(s)) s = decodeURIComponent(s);
  } catch {
    /* keep as typed */
  }
  return DOI_RE.test(s) ? s.toLowerCase() : s;
}

/** "" when empty or valid, else a short message for the field. */
export function doiError(raw: string | null | undefined): string {
  const s = normaliseDoi(raw);
  return !s || DOI_RE.test(s) ? "" : "A DOI looks like 10.1234/abcd.";
}

/** Digits of a PubMed ID from the ID, "PMID: 123", or a PubMed URL. Other input stays as typed (trimmed). */
export function normalisePmid(raw: string | null | undefined): string {
  const s = String(raw ?? "").trim();
  const m =
    /^(?:https?:\/\/)?(?:www\.)?pubmed\.ncbi\.nlm\.nih\.gov\/(\d+)\/?(?:[?#].*)?$/i.exec(s) ??
    /^(?:https?:\/\/)?(?:www\.)?ncbi\.nlm\.nih\.gov\/pubmed\/(\d+)\/?(?:[?#].*)?$/i.exec(s) ??
    /^pmid:?\s*(\d+)$/i.exec(s);
  return m ? m[1] : s;
}

export function pmidError(raw: string | null | undefined): string {
  const s = normalisePmid(raw);
  return !s || PMID_RE.test(s) ? "" : "A PubMed ID is digits only, like 41660672.";
}

export const doiUrl = (doi: string): string => `https://doi.org/${doi}`;
export const pubmedUrl = (pmid: string): string => `https://pubmed.ncbi.nlm.nih.gov/${pmid}/`;
