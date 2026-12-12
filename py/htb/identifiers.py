"""Work identifiers (decisions.md "Work identifiers"): DOI and PubMed ID are plain,
optional fields on a work. Same rules as web/src/lib/identifiers.ts.

    normalise_doi(" https://doi.org/10.5646/CH.2026.32.E5 ") -> "10.5646/ch.2026.32.e5"
    doi_error("10.5646")   -> "A DOI looks like 10.1234/abcd."   ("" when empty or valid)
    normalise_pmid("https://pubmed.ncbi.nlm.nih.gov/41660672/") -> "41660672"
    pmid_error("4166x")    -> "A PubMed ID is digits only, like 41660672."
"""

from __future__ import annotations

import re
from urllib.parse import unquote

DOI_RE = re.compile(r"^10\.\d{4,9}/\S+$")
PMID_RE = re.compile(r"^\d{1,9}$")
_DOI_PREFIX = re.compile(r"^(?:https?://)?(?:dx\.)?doi\.org/", re.I)
_PMID_FORMS = (
    re.compile(r"^(?:https?://)?(?:www\.)?pubmed\.ncbi\.nlm\.nih\.gov/(\d+)/?(?:[?#].*)?$", re.I),
    re.compile(r"^(?:https?://)?(?:www\.)?ncbi\.nlm\.nih\.gov/pubmed/(\d+)/?(?:[?#].*)?$", re.I),
    re.compile(r"^pmid:?\s*(\d+)$", re.I),
)


def normalise_doi(raw: str | None) -> str:
    s = str(raw or "").strip()
    s = _DOI_PREFIX.sub("", s)
    s = re.sub(r"^doi:\s*", "", s, flags=re.I)
    if re.search(r"%[0-9a-fA-F]{2}", s):
        s = unquote(s)
    return s.lower() if DOI_RE.match(s) else s


def doi_error(raw: str | None) -> str:
    s = normalise_doi(raw)
    return "" if not s or DOI_RE.match(s) else "A DOI looks like 10.1234/abcd."


def normalise_pmid(raw: str | None) -> str:
    s = str(raw or "").strip()
    for rx in _PMID_FORMS:
        m = rx.match(s)
        if m:
            return m.group(1)
    return s


def pmid_error(raw: str | None) -> str:
    s = normalise_pmid(raw)
    return "" if not s or PMID_RE.match(s) else "A PubMed ID is digits only, like 41660672."

