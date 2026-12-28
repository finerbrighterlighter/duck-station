"""Task 8: CV PDF and Markdown build (port of hugo_between scripts/build_cv.py).

Input is the web fixtures (same record shape as PocketBase); no network.
"""

from __future__ import annotations

from datetime import date
from pathlib import Path

import pytest
from pypdf import PdfReader

from htb.cvpdf import build

ROOT = Path(__file__).resolve().parents[2]
FIXTURES = ROOT / "web" / "test" / "fixtures"


def _text(pdf: Path) -> str:
    return "\n".join(page.extract_text() or "" for page in PdfReader(pdf).pages)


@pytest.fixture(scope="module")
def built(tmp_path_factory):
    out = tmp_path_factory.mktemp("cv")
    paths = build(FIXTURES, out, today=date(2026, 12, 3), fetch=False)
    return out, paths


def test_outputs_exist(built):
    out, paths = built
    names = {p.relative_to(out).as_posix() for p in paths}
    assert {
        "cv/cv_htunteza.pdf",
        "cv/cv_htunteza_20261203.pdf",
        "cv_short/cv_short_htunteza.pdf",
        "cv_short/cv_short_htunteza_20261203.pdf",
        "cv/cv_htunteza.md",
    } <= names
    for p in paths:
        assert p.exists() and p.stat().st_size > 0


def test_same_input_gives_the_same_bytes(built, tmp_path):
    """Plan A8: a second build of the same input (a second later) writes byte-identical
    PDFs, so a publish with no CV change uploads no new PDF. Font subsets carry
    SOURCE_DATE_EPOCH (00:00 UTC of `today`) instead of the current second."""
    import os
    import time

    out, _ = built
    time.sleep(1.1)
    build(FIXTURES, tmp_path, today=date(2026, 12, 3), fetch=False)
    for name in ("cv/cv_htunteza.pdf", "cv_short/cv_short_htunteza.pdf", "cv/cv_htunteza.md"):
        assert (tmp_path / name).read_bytes() == (out / name).read_bytes(), name
    assert "SOURCE_DATE_EPOCH" not in os.environ  # restored after the build


def test_pdf_has_name_and_ntnu(built):
    out, _ = built
    full = _text(out / "cv" / "cv_htunteza.pdf")
    assert "Htun Teza" in full
    assert "NTNU" in full
    assert "Incidence and Prognosis" in " ".join(full.split())  # a 2026 journal article
    short = _text(out / "cv_short" / "cv_short_htunteza.pdf")
    assert "Htun Teza" in short and "NTNU" in short
    md = (out / "cv" / "cv_htunteza.md").read_text(encoding="utf-8")
    assert md.startswith("# Htun Teza\n") and "NTNU" in md  # house_style ch. 9 name form


def test_short_cv_is_one_page(built):
    out, _ = built
    assert len(PdfReader(out / "cv_short" / "cv_short_htunteza.pdf").pages) == 1


def test_keeps_last_three_dated(tmp_path):
    cv = tmp_path / "cv"
    short = tmp_path / "cv_short"
    cv.mkdir()
    short.mkdir()
    for d in ("20260101", "20260201", "20260301", "20260401"):
        (cv / f"cv_htunteza_{d}.pdf").write_bytes(b"%PDF old")
        (short / f"cv_short_htunteza_{d}.pdf").write_bytes(b"%PDF old")
    build(FIXTURES, tmp_path, today=date(2026, 12, 3), fetch=False)
    assert sorted(p.name for p in cv.glob("cv_htunteza_2*.pdf")) == [
        "cv_htunteza_20260301.pdf", "cv_htunteza_20260401.pdf", "cv_htunteza_20261203.pdf",
    ]
    assert sorted(p.name for p in short.glob("cv_short_htunteza_2*.pdf")) == [
        "cv_short_htunteza_20260301.pdf", "cv_short_htunteza_20260401.pdf", "cv_short_htunteza_20261203.pdf",
    ]


def test_people_migration_leaves_the_cv_unchanged(tmp_path):
    """Works migrated to {person, affiliations} name the same authors as the old {id} shape."""
    import shutil

    from htb.cvpdf.build import _Bib, _Cite, _load_site as load_site

    pre = tmp_path / "pre"
    shutil.copytree(FIXTURES, pre, ignore=shutil.ignore_patterns("pre-migration", "files"))
    for name in ("works.json", "researchers.json"):
        shutil.copy(FIXTURES / "pre-migration" / name, pre / name)
    old, new = load_site(pre), load_site(FIXTURES)
    assert any(a.get("id") for w in old["works"] for a in w["authors"])
    assert all("person" in a for w in new["works"] for a in w["authors"])
    co, cn = _Cite(old, _Bib(fetch=False)), _Cite(new, _Bib(fetch=False))
    by_id = {w["url"]: w for w in new["works"]}
    for w in old["works"]:
        assert cn._record_names(by_id[w["url"]]) == co._record_names(w)
        assert cn.full(by_id[w["url"]]) == co.full(w)
    a, b = tmp_path / "a", tmp_path / "b"
    build(pre, a, today=date(2026, 12, 3), fetch=False)
    build(FIXTURES, b, today=date(2026, 12, 3), fetch=False)
    assert (b / "cv" / "cv_htunteza.md").read_text() == (a / "cv" / "cv_htunteza.md").read_text()


# ------------------------------------------------------------------ layout fixes (2026-12-04)

import importlib
import json
import re

from htb.cvdates import when

B = importlib.import_module("htb.cvpdf.build")  # the package exports build() under the same name
NAVY = (0.0, 0.12549, 0.356863)


def _parts(site_dir=FIXTURES):
    site = B._load_site(site_dir)
    cv = B._cv_dict(site)
    return cv, site, B._Cite(site, B._Bib(False))


def _dash_colours(html: str) -> set:
    """Colours of every bullet dash (li::before) in the laid-out document."""
    from weasyprint import HTML

    out = set()

    def walk(box):
        if getattr(box, "element_tag", "") == "li::before" and getattr(box, "text", None):
            c = box.style["color"]
            out.add(tuple(round(x, 4) for x in c.to("srgb").coordinates))
        for child in getattr(box, "children", None) or []:
            walk(child)

    for page in HTML(string=html, base_url=str(B.ROOT)).render().pages:
        walk(page._page_box)
    return out


@pytest.mark.parametrize("which", ["full", "short"])
def test_bullet_dashes_are_one_colour_navy(which):
    cv, site, cite = _parts()
    html = (B.build_html if which == "full" else B.build_html_short)(cv, site, cite)
    assert _dash_colours(html) == {tuple(round(x, 4) for x in NAVY)}


@pytest.mark.parametrize("css_name", ["CSS", "CSS_SHORT"])
def test_no_red_bar_one_navy_header_rule(css_name):
    """House style (2026-12-07): red is a ground only, so the PDFs have no red. One navy rule
    under the header replaces the red bar under the name (decision of 2026-12-04)."""
    css = getattr(B, css_name)
    assert "#BA0C2F" not in css.upper() and "h1" not in css
    assert "header {" in css and "border-bottom: 1pt solid #00205B" in css  # the header rule
    assert "border-bottom: 0.5pt solid #00205B" in css  # navy hairline under each heading
    assert "text-decoration-color: #00205B" in css  # navy link underline
    assert "#bbb" not in css.lower()  # no light-grey separators


@pytest.mark.parametrize("css_name", ["CSS", "CSS_SHORT"])
def test_headings_are_sentence_case_bold_navy(css_name):
    css = getattr(B, css_name)
    h2 = re.search(r"\nh2 \{([^}]*)\}", css).group(1)
    assert "text-transform" not in h2 and "letter-spacing" not in h2
    assert "font-weight: 700" in h2 and "color: #00205B" in h2


@pytest.mark.parametrize("css_name", ["CSS", "CSS_SHORT"])
def test_one_typeface_with_the_house_fallback(css_name):
    css = getattr(B, css_name)
    assert '"Atkinson Hyperlegible Next", Verdana, sans-serif' in css
    assert "Mono" not in css and "monospace" not in css and "Mono" not in B._fonts_css()
    assert "tabular-nums" in css
    assert "line-height: 1.4" in css.split("body {")[1].split("}")[0]  # house_style ch. 5


@pytest.mark.parametrize("which", ["full", "short"])
def test_header_has_the_lockup_and_the_name_as_text(which):
    cv, site, cite = _parts()
    html = (B.build_html if which == "full" else B.build_html_short)(cv, site, cite)
    header = html.split("<header>")[1].split("</header>")[0]
    assert B.LOCKUP.is_file() and B.LOCKUP.parts[-4:] == ("public", "house-style", "lockup", "lockup-single-navy.svg")
    assert f'<img class="lockup" src="{B.LOCKUP.as_uri()}" alt="">' in header  # the name line names him
    # option A (owner, 2026-12-07): the name is invisible text over the lockup; the visible
    # line under the lockup is the position only
    assert header.startswith('<p class="name-mark">Htun Teza</p>') and "<h1" not in html
    pos = re.search(r'<p class="pos">([^<]*)</p>', header).group(1)
    assert pos == B._position(cv) and "Htun Teza" not in pos
    assert header.count("Htun Teza") == 1
    assert ">htunteza.com<" in header and "https://htunteza.com/<" not in header
    assert "Bangkok, Thailand" in header and "Sukhothai" not in html  # city and country, no address
    css = B.CSS if which == "full" else B.CSS_SHORT
    assert ".lockup { display: block; width: 50mm;" in css  # house_style ch. 6: 50 mm on A4


def test_pdfs_start_with_the_name_and_have_no_address(built):
    """The name line is the first text in both PDFs (ATS readers); the lockup is drawn as
    vector paths, not text; the postal address is gone (owner, 2026-12-07)."""
    out, _ = built
    for name, pages in (("cv/cv_htunteza.pdf", 3), ("cv_short/cv_short_htunteza.pdf", 1)):
        reader = PdfReader(out / name)
        assert len(reader.pages) == pages, name
        text = _text(out / name)
        assert text.split("\n")[0] == "Htun Teza", text[:80]  # first extracted line
        assert text.split("\n")[1].startswith("Graduate Research Assistant")  # the position line
        assert "htun teza" not in text  # the mark is outlines only
        page1 = reader.pages[0]
        # page 1: the invisible name and the footer; the lockup itself is no text
        assert page1.extract_text().count("Htun Teza") == 2
        # the lockup is drawn on page 1: its yellow beak (#FFDC00) is the only yellow fill in the PDF
        assert "1 0.862745 0 rg" in page1.get_contents().get_data().decode("latin1")
        assert all("1 0.862745 0 rg" not in p.get_contents().get_data().decode("latin1") for p in reader.pages[1:])
        assert "Sukhothai" not in text and "10300" not in text
        assert "Research interests" in text and "RESEARCH INTERESTS" not in text
        assert "ORCID 0000-0002-1076-9513" in text and "https://htunteza.com/" not in text
    md = (out / "cv" / "cv_htunteza.md").read_text(encoding="utf-8")
    # the site shows as "htunteza.com"; the only full site address is the fixture's PIN document link
    assert "Sukhothai" not in md and "Bangkok, Thailand" in md
    assert "https://htunteza.com/" not in md.replace("[Transcript](https://htunteza.com/general/msc-transcript/)", "")


def test_pdf_metadata_and_running_footer(built):
    """Title and author in the PDF; a footer on every page so loose pages group together."""
    out, _ = built
    for name, title, pages in (("cv/cv_htunteza.pdf", "Htun Teza – CV", 3),
                               ("cv_short/cv_short_htunteza.pdf", "Htun Teza – CV (one page)", 1)):
        reader = PdfReader(out / name)
        assert reader.metadata.title == title and reader.metadata.author == "Htun Teza"
        assert len(reader.pages) == pages
        for n, page in enumerate(reader.pages, 1):
            last = page.extract_text().rstrip().split("\n")[-1]
            want = f"Htun Teza · CV · page {n} of {pages}" if pages > 1 else "Htun Teza · CV"
            assert last == want, (name, n, last)


def test_lockup_file_is_outlines_only():
    svg = B.LOCKUP.read_text(encoding="utf-8")
    assert "<text" not in svg and "<path" in svg and 'fill="#FFDC00"' in svg


def test_header_fails_without_the_lockup(monkeypatch, tmp_path):
    cv, site, cite = _parts()
    monkeypatch.setattr(B, "LOCKUP", tmp_path / "missing.svg")
    with pytest.raises(FileNotFoundError, match="sync_house_style"):
        B.build_html(cv, site, cite)


@pytest.mark.parametrize("css_name", ["CSS", "CSS_SHORT"])
def test_no_background_covers_the_name_line(css_name):
    """The name line has z-index -1 (first text in the PDF). A background on html, body, header
    or section would paint over it."""
    css = getattr(B, css_name)
    assert ".name-mark { position: absolute; z-index: -1;" in css and "color: transparent" in css
    assert ".pos { position: relative; z-index: -1;" in css
    for sel in ("html", "body", "header", "section", "header .top", "*"):
        for block in re.findall(rf"(?:^|\n){re.escape(sel)} \{{([^}}]*)\}}", css):
            assert "background" not in block, (sel, block)


def test_full_cv_left_column_is_one_third():
    assert B.FULL_LEFT_COLUMN == "33.333%"
    assert ".col-l { width: 33.333%; min-width: 33.333%;" in B.CSS
    assert "padding-left: 33.333%" in B.CSS  # the preprints sub-heading lines up with the right column


@pytest.mark.parametrize("css_name", ["CSS", "CSS_SHORT"])
def test_keep_with_next_and_no_split_rows(css_name):
    css = getattr(B, css_name)
    for rule in ("h2, .sub-header { break-after: avoid; }", ".head { break-inside: avoid; }",
                 ".row { break-inside: avoid; }", "orphans: 3; widows: 3;",
                 "section.keep { break-inside: avoid; }", "white-space: nowrap"):
        assert rule in css


def test_heading_sits_in_one_block_with_its_first_row():
    html = B._section("Awards", ["<div class=\"row\">a</div>", "<div class=\"row\">b</div>"])
    assert html.startswith('<section class="keep"><div class="head"><h2>Awards</h2><div class="row">a</div></div>')
    long = B._section("Publications", ["<div class=\"row\">x</div>"] * 5, "flow")
    assert 'class="flow"' in long and "keep" not in long


@pytest.mark.parametrize("raw, main, note", [
    ("2021 - 2027", "2021–2027", ""),
    ("2027 - Present", "2027–now", ""),
    ("2021 to now", "2021–now", ""),
    ("2027 -", "2027", ""),
    ("From 2027", "From 2027", ""),
    ("2027 - 2030 (expected)", "2027–2030", "(expected)"),
    ("2019", "2019", ""),
    (None, "", ""),
])
def test_date_rule(raw, main, note):
    assert when(raw) == (main, note)


@pytest.mark.parametrize("which", ["full", "short"])
def test_date_text_has_no_breakable_hyphen(which):
    cv, site, cite = _parts()
    for e in cv["work_experience"] + cv["education"]:
        e["time"] = {"2021 - Present": "2021 - 2030 (expected)"}.get(e.get("time"), e.get("time"))
    html = (B.build_html if which == "full" else B.build_html_short)(cv, site, cite)
    cls = "date" if which == "full" else "d"
    dates = re.findall(rf'<span class="{cls}">([^<]*)</span>', html)
    assert dates and "(expected)" in dates
    for d in dates:
        assert "-" not in d and " to " not in d, d
    css = B.CSS if which == "full" else B.CSS_SHORT
    nowrap = [r.split("{")[0] for r in css.split("}") if "white-space: nowrap" in r]
    assert any(f".{cls}" in sel.replace(",", " ").split() for sel in nowrap), nowrap


def _stress_site(tmp_path, bullets=7, extra=6, edu_notes=False, awards=0):
    """The fixtures with far more content than one page holds."""
    cv, site, _ = _parts()
    entries = []
    for e in site["cv"]:
        e = json.loads(json.dumps(e))
        f = e.get("fields") or {}
        if e.get("section") == "experience":
            f["bullets"] = [f"Long bullet {i} about cohort building, record linkage, quality checks and reports "
                            f"for clinicians and epidemiologists across hospitals" for i in range(bullets)]
        if e.get("section") == "education" and edu_notes:
            f["note"] = "A long note. " * 60
        entries.append(e)
    for i in range(extra):
        entries.append({"section": "additional", "order": 100 + i,
                        "fields": {"title": f"Extra role {i}", "institution": "Some institution, with a long name"}})
    for i in range(awards):
        entries.append({"section": "awards", "order": 200 + i,
                        "fields": {"year": 2000 + i, "title": f"Award {i}", "institution": "A foundation"}})
    path = tmp_path / "stress.json"
    path.write_text(json.dumps({"cv": entries, "works": site["works"], "researchers": site["researchers"],
                                "profile": site["profile"], "settings": site["settings"],
                                "institutions": site["institutions"]}), encoding="utf-8")
    return path


def test_short_cv_trims_in_order_until_it_fits(tmp_path):
    site = B._load_site(_stress_site(tmp_path))
    cv = B._cv_dict(site)
    cite = B._Cite(site, B._Bib(False))
    doc, trim = B.render_short(cv, site, cite)
    assert len(doc.pages) == 1
    assert trim >= 1  # the stress content needed at least one trim
    # the trims follow SHORT_TRIMS in order
    def bullets(html):
        return [len(re.findall(r"<li>", ul)) for ul in re.findall(r"<ul>(.*?)</ul>", html)]
    h = [B.build_html_short(cv, site, cite, k) for k in range(len(B.SHORT_TRIMS) + 1)]
    assert max(bullets(h[0])) == 7
    assert max(bullets(h[1])) == 2
    assert max(bullets(h[2])) == 1
    assert "Additional experience" in h[2] and "Additional experience" not in h[3]
    assert "Selected publications · 3 of" in h[3] and "Selected publications · 2 of" in h[4]


def test_short_cv_build_fails_when_trims_are_not_enough(tmp_path):
    with pytest.raises(B.ShortCvTooLong, match="one page"):
        build(_stress_site(tmp_path, edu_notes=True, awards=30), tmp_path / "out", fetch=False)


def test_short_cv_on_the_fixture_data_needs_no_trim():
    cv, site, cite = _parts()
    doc, trim = B.render_short(cv, site, cite)
    assert len(doc.pages) == 1 and trim == 0


def test_pdf_left_column_names_only_the_university():
    from htb.cvpdf.build import _uni
    assert _uni("Norwegian University of Science and Technology, Faculty of Medicine and Health Sciences, Department of X") == "Norwegian University of Science and Technology"
    assert _uni("Department of Preventive and Community Dentistry, University of Dental Medicine Yangon") == "University of Dental Medicine Yangon"
    assert _uni("Faculty of Medicine Ramathibodi Hospital, Mahidol University") == "Mahidol University"
    assert _uni("Khon Kaen University in conjunction with Massachusetts Institute of Technology (MIT) and Harvard Medical School") == "Khon Kaen University in conjunction with Massachusetts Institute of Technology (MIT) and Harvard Medical School"
    assert _uni("Ministry of Health") == "Ministry of Health"
    assert _uni("") == ""
    from htb.cvpdf.build import _countries
    C = _countries({"education": [{"university": "Mahidol University, Thailand"}], "countries": {"Norwegian University of Science and Technology": "Norway"}})
    assert _uni("Faculty of Medicine Ramathibodi Hospital, Mahidol University", C) == "Mahidol University, Thailand"
    assert _uni("Norwegian University of Science and Technology, Faculty of X", C) == "Norwegian University of Science and Technology, Norway"
    assert _uni("Department of Y, Khon Kaen University", C) == "Khon Kaen University"
    assert _uni("Department of Y, Khon Kaen University", C, "Thailand") == "Khon Kaen University, Thailand"
    assert _uni("Faculty of Z, Mahidol University", C, "Siam") == "Mahidol University, Siam"
    assert _uni("Ministry of Health", C, "Thailand") == "Ministry of Health, Thailand"


def test_place_line_takes_city_and_country_from_based_in():
    """2026-12-08 (no more profile.homepage): city and country both from Based in on the build day, so a
    move changes both on its date; never "Trondheim, Thailand"."""
    site = B._load_site(FIXTURES)
    assert B._place(B._cv_dict(site)) == "Bangkok, Thailand"  # no Based in: Bangkok, as the site
    site["settings"] = {"based_in": {"zone": "Asia/Bangkok", "city": "Bangkok",
                                     "moves": [{"from": "2027-01-19", "zone": "Europe/Oslo", "city": "Trondheim"}]}}
    assert B._place(B._cv_dict(site, B.date(2027, 1, 18))) == "Bangkok, Thailand"
    assert B._place(B._cv_dict(site, B.date(2027, 1, 19))) == "Trondheim, Norway"
    site["settings"]["based_in"]["moves"][0]["zone"] = "Asia/Tokyo"  # a zone without a country name: city only
    assert B._place(B._cv_dict(site, B.date(2027, 2, 1))) == "Trondheim"


def test_proof_link_follows_its_row_in_both_pdfs_and_the_markdown():
    """The PIN document link after its row (owner, 2026-12-08; audit B P4): text only, absolute href."""
    site = B._load_site(FIXTURES)
    edu = next(e for e in site["cv"] if e.get("section") == "education" and "Healthcare" in str(e["fields"].get("degree")))
    edu["fields"].update(proof="/general/msc-transcript/", proof_label="Transcript")
    exp = next(e for e in site["cv"] if e.get("section") == "experience" and "Mahidol" in str(e["fields"].get("institution")))
    exp["fields"].update(proof="/general/mahidol-employment/")  # no label: "Certificate"
    cv, cite = B._cv_dict(site), B._Cite(site, B._Bib(False))
    full, short = B.build_html(cv, site, cite), B.build_html_short(cv, site, cite)
    md = B.build_markdown(cv, site, cite, "2026-12-08")
    for html in (full, short):
        assert '<a href="https://htunteza.com/general/msc-transcript/">Transcript</a>' in html
        assert '<a href="https://htunteza.com/general/mahidol-employment/">Certificate</a>' in html
    assert "[Transcript](https://htunteza.com/general/msc-transcript/)" in md
    assert "[Certificate](https://htunteza.com/general/mahidol-employment/)" in md
    doc, trim = B.render_short(cv, site, cite)
    assert len(doc.pages) == 1 and trim == 0


def test_short_cv_shows_only_the_two_newest_jobs():
    """Owner 2026-12-08: the one-page CV lists the first two experience rows in CV order
    (future + now, or now + last after a move); the full CV keeps them all."""
    cv, site, cite = _parts()
    cv = dict(cv)
    cv["work_experience"] = [{"role": f"Role {i}", "institution": "Somewhere", "time": f"{2030 - i}"} for i in range(4)]
    html = B.build_html_short(cv, site, cite)
    assert "Role 0" in html and "Role 1" in html
    assert "Role 2" not in html and "Role 3" not in html
    assert all(f"Role {i}" in B.build_html(cv, site, cite) for i in range(4))


def test_review_works_appear_under_preprints_and_under_review():
    """Owner 2026-12-27: review works appear in CV PDF and Markdown alongside preprints (matching /cv/)."""
    site = B._load_site(FIXTURES)
    site["works"] = list(site["works"]) + [{
        "type": "review",
        "title": "Under Review Clinical Study",
        "venue": "Journal of Examples",
        "date": "2026-11-01",
        "authors": [{"person": "htun", "affiliations": [], "highlight": True}],
    }]
    cv, cite = B._cv_dict(site), B._Cite(site, B._Bib(False))
    assert "Under Review Clinical Study" in B.build_html(cv, site, cite)
    assert "Under Review Clinical Study" in B.build_markdown(cv, site, cite, "2026-12-27")


def test_bibtex_cache_path_uses_htb_root(monkeypatch, tmp_path):
    """During a committed-code export publish ($HTB_ROOT), BibTeX cache writes under var/ so git stays clean."""
    monkeypatch.setenv("HTB_ROOT", str(tmp_path))
    assert B._bibtex_cache_path() == tmp_path / "var" / "bibtex_cache.json"
