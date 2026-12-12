"""Work metadata from a DOI: Crossref first, OpenAlex for what Crossref lacks.

    w = lookup("10.5646/ch.2026.32.e5")
    w.title, w.venue, w.date ("YYYY-MM-DD"), w.authors [{given, family, orcid, affiliations}], w.abstract
    w.pmid: the PubMed ID (NCBI esearch, else OpenAlex; "" when none is found)

Same mapping as admin/src/screens/Works/doi.ts (Fill from DOI).
"""

from __future__ import annotations

import html
import re
from dataclasses import dataclass, field

import httpx

CROSSREF = "https://api.crossref.org/works/{doi}"
OPENALEX = "https://api.openalex.org/works/doi:{doi}"
ESEARCH = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi"
HEADERS = {"User-Agent": "htb-site-cli/0.1"}
EXTRA_TIMEOUT = 5.0  # lookups of a second id or the journal name; the fill goes on without them


class LookupError_(RuntimeError):
    pass


@dataclass
class WorkDraft:
    title: str
    venue: str
    date: str
    authors: list[dict] = field(default_factory=list)
    abstract: str | None = None
    crossref_type: str = ""
    pmid: str = ""


def _get_json(http: httpx.Client, url: str, params: dict | None = None, timeout: float = EXTRA_TIMEOUT) -> dict | None:
    """Best effort: the JSON body, or None for any failure."""
    try:
        r = http.get(url, params=params, timeout=timeout)
        return r.json() if r.status_code == 200 else None
    except Exception:  # network error, bad JSON, or an unmocked route in tests
        return None


def pmid_for_doi(http: httpx.Client, doi: str) -> str:
    """The PubMed ID of a DOI via NCBI esearch; "" when none or not unique."""
    body = _get_json(http, ESEARCH, {"db": "pubmed", "retmode": "json", "term": f"{doi}[doi]"}) or {}
    ids = (body.get("esearchresult") or {}).get("idlist") or []
    return str(ids[0]) if len(ids) == 1 and str(ids[0]).isdigit() else ""


def normalise_doi(doi: str) -> str:
    doi = doi.strip()
    doi = re.sub(r"^(https?://(dx\.)?doi\.org/|doi:)", "", doi, flags=re.I)
    return doi


def lookup(doi: str, timeout: float = 30) -> WorkDraft:
    doi = normalise_doi(doi)
    with httpx.Client(timeout=timeout, headers=HEADERS, follow_redirects=True) as http:
        r = http.get(CROSSREF.format(doi=doi))
        if r.status_code != 200:
            raise LookupError_(f"Crossref has no record for {doi} (HTTP {r.status_code})")
        cr = r.json()["message"]
        try:
            oa_r = http.get(OPENALEX.format(doi=doi))
            oa = oa_r.json() if oa_r.status_code == 200 else {}
        except httpx.HTTPError:
            oa = {}
        m = re.search(r"(\d+)/?$", str((oa.get("ids") or {}).get("pmid") or ""))
        pmid = pmid_for_doi(http, doi) or (m.group(1) if m else "")

    title = _clean(_first(cr.get("title")) or oa.get("title") or "")
    venue = _clean(_first(cr.get("container-title")) or "")
    if not venue:
        venue = ((oa.get("primary_location") or {}).get("source") or {}).get("display_name") or ""
    date = _crossref_date(cr)
    oa_date = oa.get("publication_date") or ""
    # Crossref often gives only a year; OpenAlex may know the full date.
    if oa_date and len(date.split("-")) < 3 and oa_date[:4] == (date or oa_date)[:4]:
        date = oa_date
    if date and len(date.split("-")) < 3:
        parts = date.split("-") + ["01", "01"]
        date = "-".join(parts[:3])
    authors = [
        {
            "given": a.get("given", ""),
            "family": a.get("family") or a.get("name", ""),
            "orcid": re.sub(r"^https?://orcid\.org/", "", a.get("ORCID") or ""),
            "affiliations": [x["name"] for x in a.get("affiliation") or [] if x.get("name")],
        }
        for a in cr.get("author", [])
    ]
    abstract = _strip_jats(cr["abstract"]) if cr.get("abstract") else _inverted(oa.get("abstract_inverted_index"))
    return WorkDraft(title=title, venue=venue, date=date, authors=authors, abstract=abstract or None,
                     crossref_type=cr.get("type", ""), pmid=pmid)


def _first(v):
    if isinstance(v, list):
        return v[0] if v else None
    return v


def _clean(s: str) -> str:
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", s))).strip()


def _crossref_date(cr: dict) -> str:
    for key in ("published-online", "published-print", "published", "issued"):  # electronic date first
        parts = ((cr.get(key) or {}).get("date-parts") or [[None]])[0]
        if parts and parts[0]:
            return "-".join(f"{p:02d}" if i else str(p) for i, p in enumerate(parts))
    return ""


def _strip_jats(s: str) -> str:
    s = re.sub(r"<jats:title>.*?</jats:title>", "", s, flags=re.S)
    s = re.sub(r"</jats:p>\s*<jats:p>", "\n\n", s)
    return _clean_keep_paragraphs(s)


def _clean_keep_paragraphs(s: str) -> str:
    paras = [_clean(p) for p in s.split("\n\n")]
    return "\n\n".join(p for p in paras if p)


def _inverted(index: dict | None) -> str | None:
    if not index:
        return None
    words: list[tuple[int, str]] = [(pos, w) for w, positions in index.items() for pos in positions]
    return " ".join(w for _, w in sorted(words)) or None
