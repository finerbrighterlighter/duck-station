"""Work identifiers: normalising, the sources migration, the PubMed efetch mapping, the CLI."""

from __future__ import annotations

import json
import re
from pathlib import Path

import httpx
import pytest
import respx

from htb.cli.__main__ import main
from htb.identifiers import doi_error, normalise_doi, normalise_pmid, pmid_error
from htb.pubmed import EFETCH, OPENALEX_PMID, from_efetch, journal_name, lookup as pubmed_lookup

FIX = Path(__file__).parent / "fixtures"
PMID = "41660672"
DOI = "10.5646/ch.2026.32.e5"
XML = (FIX / f"efetch_{PMID}.xml").read_text()
CROSSREF = json.loads((FIX / "crossref_ch.2026.32.e5.json").read_text())


def test_normalise_doi():
    assert normalise_doi(" https://doi.org/10.5646/CH.2026.32.E5 ") == DOI
    assert normalise_doi("http://dx.doi.org/10.1093/ajh/hpaf149") == "10.1093/ajh/hpaf149"
    assert normalise_doi("doi:10.2196/48351") == "10.2196/48351"
    assert normalise_doi("doi.org/10.1000/a%2Fb") == "10.1000/a/b"
    assert normalise_doi("") == ""
    assert doi_error("") == "" and doi_error("https://doi.org/10.2196/48351") == ""
    assert doi_error("10.5646") and doi_error("11.1234/x") and doi_error("10.12/x")


def test_normalise_pmid():
    for raw in (PMID, f" {PMID} ", f"https://pubmed.ncbi.nlm.nih.gov/{PMID}/", f"pubmed.ncbi.nlm.nih.gov/{PMID}",
                f"https://www.ncbi.nlm.nih.gov/pubmed/{PMID}", f"PMID: {PMID}"):
        assert normalise_pmid(raw) == PMID, raw
    assert pmid_error("") == "" and pmid_error(f"https://pubmed.ncbi.nlm.nih.gov/{PMID}/") == ""
    assert pmid_error("4166x") and pmid_error("https://example.org/123")


def test_initials_match_one_person():
    from htb.cli.works import _by_initials

    people = [{"name": "Htun Teza"}, {"name": "Gareth J. McKay"}, {"name": "Amarit Tansawet"}, {"name": "Anna Tansawet"}]
    assert _by_initials(people, "h", "teza")["name"] == "Htun Teza"
    assert _by_initials(people, "g j", "mckay")["name"] == "Gareth J. McKay"
    assert _by_initials(people, "g", "mckay")["name"] == "Gareth J. McKay"
    assert _by_initials(people, "a", "tansawet") is None  # two people: ambiguous
    assert _by_initials(people, "x", "teza") is None


def test_efetch_mapping():
    w, doi = from_efetch(XML, PMID)
    assert w.title == ("Incidence and prognosis of apparent-treatment resistant hypertension: "
                       "a multi-state analysis using real world evidence")
    assert w.venue == "Clinical Hypertension"
    assert w.date == "2026-02-01"
    assert doi == DOI
    assert w.authors[0]["given"] == "Htun" and w.authors[0]["family"] == "Teza"
    assert w.authors[0]["orcid"] == "0000-0002-1076-9513"
    assert w.authors[0]["affiliations"][0].startswith("Department of Clinical Epidemiology")
    assert w.authors[6]["family"] == "McKay"
    paras = w.abstract.split("\n\n")
    assert [p.split(":**")[0] for p in paras] == ["**Background", "**Methods", "**Results", "**Conclusions"]
    assert "≥ 3 antihypertensive" in w.abstract
    assert len(w.authors) == 9
    assert journal_name("BMJ Open") == "BMJ Open"
    assert journal_name("journal of big data") == "Journal of Big Data"
    with pytest.raises(Exception, match="no record"):
        from_efetch("<PubmedArticleSet></PubmedArticleSet>", "9")


def test_efetch_dates():
    # print date when there is no electronic date; MedlineDate ranges
    xml = re.sub(r"<ArticleDate.*?</ArticleDate>", "", XML, flags=re.S)
    assert from_efetch(xml, PMID)[0].date == "2026-01-01"
    xml = re.sub(r"<PubDate>.*?</PubDate>", "<PubDate><MedlineDate>2019 Nov-Dec</MedlineDate></PubDate>", xml, flags=re.S)
    assert from_efetch(xml, PMID)[0].date == "2019-11-01"


def test_pubmed_lookup_best_effort():
    no_doi = re.sub(r'<ArticleId IdType="doi">[^<]*</ArticleId>|<ELocationID EIdType="doi"[^>]*>[^<]*</ELocationID>', "", XML)
    with respx.mock(assert_all_called=False) as mock:
        mock.get(EFETCH.format(pmid=PMID)).mock(return_value=httpx.Response(200, text=no_doi))
        mock.get(OPENALEX_PMID.format(pmid=PMID)).mock(return_value=httpx.Response(200, json={"doi": f"https://doi.org/{DOI}"}))
        mock.get(f"https://api.crossref.org/works/{DOI}").mock(side_effect=httpx.ConnectError("down"))
        w, doi = pubmed_lookup(PMID)
    assert doi == DOI and w.venue == "Clinical Hypertension" and w.abstract
    with respx.mock(assert_all_called=False) as mock:  # nothing but PubMed answers
        mock.get(EFETCH.format(pmid=PMID)).mock(return_value=httpx.Response(200, text=no_doi))
        w, doi = pubmed_lookup(PMID)
    assert doi == "" and w.title.startswith("Incidence")


# ------------------------------------------------------------------ CLI (throwaway PocketBase)

CONTENT = ["works", "researchers"]


@pytest.fixture
def ed(pb_test):
    pb = pb_test["client"]("editor")
    before = {c: {r["id"] for r in pb.list(c)} for c in CONTENT}
    yield pb
    for c in reversed(CONTENT):
        for r in pb.list(c):
            if r["id"] not in before[c]:
                pb.delete(c, r["id"])


@pytest.fixture
def ncbi():
    with respx.mock(assert_all_called=False) as mock:
        mock.get(EFETCH.format(pmid=PMID)).mock(return_value=httpx.Response(200, text=XML))
        mock.get(f"https://api.crossref.org/works/{DOI}").mock(return_value=httpx.Response(200, json=CROSSREF))
        mock.route(host="127.0.0.1").pass_through()
        yield mock


def test_cli_add_from_pmid(ed, ncbi, capsys):
    assert main(["work", "add", "--pmid", f"https://pubmed.ncbi.nlm.nih.gov/{PMID}/"], pb=ed) == 0
    rec = ed.find_one("works", f'pmid = "{PMID}"')
    assert rec["doi"] == DOI and rec["pending"] is True and rec["published"] is None
    assert rec["title"].startswith("Incidence and prognosis") and rec["venue"] == "Clinical Hypertension"
    assert len(rec["authors"]) == 9
    assert main(["work", "add", "--pmid", PMID], pb=ed) != 0  # already there
    assert "already exists" in capsys.readouterr().err


def test_cli_add_needs_an_identifier_and_validates(ed, capsys):
    assert main(["work", "add"], pb=ed) != 0
    assert main(["work", "add", "--pmid", "12ab"], pb=ed) != 0
    assert main(["work", "add", "--doi", "10.12/x"], pb=ed) != 0
    err = capsys.readouterr().err
    assert "give --doi or --pmid" in err and "digits only" in err and "A DOI looks like" in err


def test_cli_edit_normalises_and_refuses_bad_values(ed, capsys):
    w = ed.create("works", {"url": "/works/journal/cli_ids/", "title": "T", "type": "journal"})
    assert main(["work", "edit", "/works/journal/cli_ids/", "--set", "doi=https://doi.org/10.1093/AJH/hpaf149",
                 "--set", "pmid=https://pubmed.ncbi.nlm.nih.gov/40796195/"], pb=ed) == 0
    rec = ed.get("works", w["id"])
    assert (rec["doi"], rec["pmid"], rec["pending"]) == ("10.1093/ajh/hpaf149", "40796195", True)
    assert main(["work", "edit", "/works/journal/cli_ids/", "--set", "pmid=40796x"], pb=ed) != 0
    assert main(["work", "edit", "/works/journal/cli_ids/", "--set", "doi=not a doi"], pb=ed) != 0
    assert ed.get("works", w["id"])["pmid"] == "40796195"
    # clearing is fine: a paper can wait for its DOI
    assert main(["work", "edit", "/works/journal/cli_ids/", "--set", "doi=", "--set", "pmid="], pb=ed) == 0
    rec = ed.get("works", w["id"])
    assert rec["doi"] == "" and rec["pmid"] == ""
