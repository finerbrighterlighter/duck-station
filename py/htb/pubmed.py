"""Work metadata from a PubMed ID: NCBI E-utilities efetch (XML).

    w, doi = lookup("41660672")
    w.title, w.venue, w.date ("YYYY-MM-DD"), w.authors [{given, family, orcid, affiliations}], w.abstract
    doi: PubMed's DOI, else OpenAlex's ("" when neither has one)

- date: the electronic publication date (ArticleDate Electronic) when PubMed has one, else the issue date.
- abstract: one paragraph per AbstractText; a labelled one reads "**Background:** text".
- venue: the journal as Crossref names it when the DOI is known, else PubMed's title, title-cased.

Same mapping as admin/src/screens/Works/pubmed.ts (Fill from PubMed ID).
"""

from __future__ import annotations

import re
import xml.etree.ElementTree as ET

import httpx

from htb.crossref import CROSSREF, HEADERS, LookupError_, WorkDraft, _clean, _first, _get_json
from htb.identifiers import DOI_RE, PMID_RE, normalise_doi, normalise_pmid

EFETCH = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pubmed&id={pmid}&retmode=xml"
OPENALEX_PMID = "https://api.openalex.org/works/pmid:{pmid}?select=doi"
_SMALL = {"a", "an", "and", "as", "at", "by", "for", "in", "of", "on", "or", "the", "to", "&"}
_MONTHS = {m: i for i, m in enumerate(
    ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"], 1)}


def journal_name(name: str) -> str:
    """PubMed gives sentence case ("Clinical hypertension"): title-case it; mixed case stays."""
    name = (name or "").strip()
    if not name or name[1:] != name[1:].lower():
        return name
    words = name.split(" ")
    return " ".join(w if (i and w in _SMALL) else w[:1].upper() + w[1:] for i, w in enumerate(words))


def _text(el) -> str:
    return re.sub(r"\s+", " ", "".join(el.itertext())).strip() if el is not None else ""


def _ymd(el) -> str:
    """<Year/><Month>Apr|04</Month><Day/> or <MedlineDate>2020 Jan-Feb</MedlineDate> -> "2020-04-30"."""
    if el is None:
        return ""
    y, mo, d = _text(el.find("Year")), _text(el.find("Month")), _text(el.find("Day"))
    if not y:
        m = re.match(r"^(\d{4})(?:\s+([A-Za-z]{3}))?", _text(el.find("MedlineDate")))
        if not m:
            return ""
        y, mo, d = m.group(1), m.group(2) or "", ""
    month = int(mo) if mo.isdigit() else _MONTHS.get(mo[:3].lower(), 1)
    return f"{y}-{month:02d}-{int(d or 1):02d}"


def _label(s: str) -> str:
    return s[:1] + s[1:].lower() if s == s.upper() else s


def _abstract(article) -> str | None:
    parts = []
    for a in article.findall("Abstract/AbstractText"):
        body, label = _text(a), (a.get("Label") or "").strip()
        if body:
            parts.append(f"**{_label(label)}:** {body}" if label else body)
    return "\n\n".join(parts) or None


def _author(a) -> dict:
    collective = _text(a.find("CollectiveName"))
    orcid = next((_text(i) for i in a.findall("Identifier") if i.get("Source") == "ORCID"), "")
    orcid = re.sub(r"^(\d{4})(\d{4})(\d{4})(\d{3}[\dX])$", r"\1-\2-\3-\4", re.sub(r"^https?://orcid\.org/", "", orcid))
    return {
        "given": "" if collective else (_text(a.find("ForeName")) or " ".join(_text(a.find("Initials")))),
        "family": collective or _text(a.find("LastName")),
        "orcid": orcid,
        "affiliations": [t for t in (_text(x) for x in a.findall("AffiliationInfo/Affiliation")) if t],
    }


def from_efetch(xml: str | bytes, pmid: str) -> tuple[WorkDraft, str]:
    """Map an efetch XML body to (WorkDraft, doi). Raises LookupError_ when the id is unknown."""
    root = ET.fromstring(xml)
    rec = next((p for p in root.iter("PubmedArticle") if _text(p.find("MedlineCitation/PMID")) == pmid), None)
    article = rec.find("MedlineCitation/Article") if rec is not None else None
    title = re.sub(r"^\[(.*)\]\.?$", r"\1", _text(article.find("ArticleTitle"))) if article is not None else ""
    if not title:
        raise LookupError_(f"PubMed has no record for {pmid}")
    if title.endswith(".") and not title.endswith(".."):
        title = title[:-1]
    electronic = next((d for d in article.findall("ArticleDate") if d.get("DateType") == "Electronic"), None)
    date = _ymd(electronic) or _ymd(article.find("Journal/JournalIssue/PubDate"))
    raw = next((_text(x) for x in rec.findall("PubmedData/ArticleIdList/ArticleId") if x.get("IdType") == "doi"), "") \
        or next((_text(x) for x in article.findall("ELocationID") if x.get("EIdType") == "doi"), "")
    doi = normalise_doi(raw)
    venue = journal_name(_text(article.find("Journal/Title")) or _text(article.find("Journal/ISOAbbreviation")))
    authors = [a for a in (_author(x) for x in article.findall("AuthorList/Author")) if a["family"]]
    return WorkDraft(title=title, venue=venue, date=date, authors=authors, abstract=_abstract(article)), \
        (doi if DOI_RE.match(doi) else "")


def lookup(pmid: str, timeout: float = 30) -> tuple[WorkDraft, str]:
    pmid = normalise_pmid(pmid)
    if not PMID_RE.match(pmid):
        raise LookupError_(f"not a PubMed ID: {pmid!r}")
    with httpx.Client(timeout=timeout, headers=HEADERS, follow_redirects=True) as http:
        r = http.get(EFETCH.format(pmid=pmid))
        if r.status_code != 200:
            raise LookupError_(f"PubMed lookup failed for {pmid} (HTTP {r.status_code})")
        draft, doi = from_efetch(r.content, pmid)
        # best effort from here: the DOI from OpenAlex, the journal name from Crossref
        if not doi:
            found = normalise_doi(str((_get_json(http, OPENALEX_PMID.format(pmid=pmid)) or {}).get("doi") or ""))
            doi = found if DOI_RE.match(found) else ""
        if doi:
            cr = (_get_json(http, CROSSREF.format(doi=doi)) or {}).get("message") or {}
            draft.venue = _clean(_first(cr.get("container-title")) or "") or draft.venue
    return draft, doi
