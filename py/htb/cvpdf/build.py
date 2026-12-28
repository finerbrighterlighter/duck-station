"""CV PDFs and Markdown from site data (Task 8).

Port of hugo_between `scripts/build_cv.py`. The data comes from the site
records (cv_entries, works, researchers, profile) instead of YAML files.

    build(site_json, out_dir) -> list[Path]

`site_json` is either
  - a JSON file: an object with keys `cv` (or `cv_entries`), `works`,
    `researchers`, `profile`, and (optional) `settings` and `institutions`
    (records, either flat or PocketBase-shaped with a `published` snapshot), or
  - a directory of `<collection>.json` files (web/test/fixtures layout).

Outputs under `out_dir` (Task 11 passes web/public/general/):
  cv/cv_htunteza.pdf, cv/cv_htunteza_YYYYMMDD.pdf,
  cv_short/cv_short_htunteza.pdf, cv_short/cv_short_htunteza_YYYYMMDD.pdf,
  cv/cv_htunteza.md
The 3 newest dated PDFs in each folder are kept; older ones are deleted.

Publications use NLM citations built from doi.org BibTeX. `bibtex_cache.json`
next to this file holds the responses (seeded from hugo_between); with
`fetch=False` a DOI missing from the cache falls back to the record's authors.
"""

from __future__ import annotations

import contextlib
import json
import os
import re
import shutil
import string
import sys
import tempfile
import urllib.request
from datetime import date, datetime, timezone
from html import escape
from pathlib import Path
from typing import Any

from htb.contacts import identity_of, is_web_address, link_href, shown_value, surface, tel_href
from htb.dated import profile_at
from htb.cvdates import when, when_text
from htb.identifiers import normalise_doi
from htb.now_common import place_at

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
FONTS = ROOT / "web" / "public" / "fonts"
# The house-style mark, the copy ops/sync_house_style.py syncs into the site (not ~/Sandbox/house_style).
LOCKUP = ROOT / "web" / "public" / "house-style" / "lockup" / "lockup-single-navy.svg"
BIBTEX_CACHE = HERE / "bibtex_cache.json"
# zone -> {country (ISO), name, calendar}: the one zone table of the site (admin phones, now.py holidays, CV place)
ZONE_COUNTRIES: dict[str, dict] = json.loads((ROOT / "web" / "src" / "lib" / "holiday-calendars.json").read_text(encoding="utf-8"))

NLM_AUTHOR_LIMIT = 10
SHORT_AUTHOR_LIMIT = 3
SHORT_PUB_LIMIT = 3
SHORT_JOB_LIMIT = 2  # the one-page CV shows the two newest jobs (future + now, or now + last); owner 2026-12-08
KEEP_SECTION_ROWS = 3  # a section with this many rows or fewer never splits over a page

# The one-page CV must fit on one A4 page. When it does not, the builder applies
# these trims in this order, one more each round, until it fits:
SHORT_TRIMS = (
    "at most 2 bullets per job",
    "at most 1 bullet per job",
    "additional experience left out",
    "2 selected publications instead of 3",
)
# Still more than one page after every trim: ShortCvTooLong stops the build (and the publish).


class ShortCvTooLong(RuntimeError):
    """The one-page CV runs past one page even with every trim in SHORT_TRIMS."""
KEEP_DATED = 3


# ------------------------------------------------------------------ data


def _flat(rec: dict) -> dict:
    """Snapshot fields of a record (PocketBase-shaped or already flat)."""
    if "published" in rec:
        snap = rec.get("published")
        return dict(snap) if isinstance(snap, dict) else {}
    return dict(rec)


def _load_site(site_json: Path) -> dict[str, Any]:
    site_json = Path(site_json)
    if site_json.is_dir():
        def coll(name: str) -> list[dict]:
            p = site_json / f"{name}.json"
            return json.loads(p.read_text(encoding="utf-8")) if p.exists() else []
        raw = {
            "cv": coll("cv_entries"),
            "works": coll("works"),
            "researchers": coll("researchers"),
            "profile": coll("profile"),
            "settings": coll("settings"),
            "institutions": coll("institutions"),
        }
    else:
        raw = json.loads(site_json.read_text(encoding="utf-8"))
        raw["cv"] = raw.get("cv") or raw.get("cv_entries") or []

    cv = [f for f in (_flat(r) for r in raw.get("cv", [])) if f]
    works = [f for f in (_flat(r) for r in raw.get("works", [])) if f]
    researchers = [f for f in (_flat(r) for r in raw.get("researchers", [])) if f]
    institutions = [f for f in (_flat(r) for r in raw.get("institutions") or []) if f]
    return {"cv": cv, "works": works, "researchers": researchers, "profile": _single(raw.get("profile")),
            "settings": _single(raw.get("settings")), "institutions": institutions}


def _single(rec: Any) -> dict:
    """The `data` of a singleton (profile, settings): a list of one record, one record, or the data itself."""
    rec = rec or {}
    if isinstance(rec, list):  # collection form: one singleton record
        rec = _flat(rec[0]) if rec else {}
        return rec.get("data", rec)
    if "published" in rec or "data" in rec:
        return _flat(rec).get("data", rec.get("data", {}))
    return rec


def _cv_dict(site: dict[str, Any], today: date | None = None, at: datetime | None = None) -> dict[str, Any]:
    """Rebuild the shape of hugo_between data/cv.yml from cv_entries + profile.
    The place line (2026-12-08, no more `profile.homepage`): city and country both from where the owner
    is based on `today` (settings.based_in, htb.now_common.place_at; no setting: Bangkok, as the site); the
    country is the zone's country name in web/src/lib/holiday-calendars.json (a zone not there: city only).
    So a move changes both on its date ("Trondheim, Norway"), never "Trondheim, Thailand".
    Identity and contacts: the profile as the site shows it at `at` (htb.dated.profile_at, dated roles,
    2026-12-18; the publish passes its clock), else at 12:00 UTC of `today`."""
    entries = sorted(site["cv"], key=lambda e: int(e.get("order") or 0))

    def sec(name: str) -> list[dict]:
        return [dict(e.get("fields") or {}) for e in entries if e.get("section") == name]

    base = dict(site["profile"].get("cv") or {})
    when = datetime.combine(today or date.today(), datetime.min.time().replace(hour=12), tzinfo=timezone.utc)
    # identity and contacts: one source (htb.contacts, decisions.md 2026-12-07); each CV has its own picks;
    # the dated roles that have started apply (htb.dated)
    profile = profile_at(site["profile"], site.get("settings"), at or when)
    ident = identity_of(profile)
    base["identity"] = ident | {"name": ident["name"] or "Htun Teza"}
    base["contact"] = {k: surface(profile, k) for k in ("cv_full", "cv_short")}
    base["research_interests"] = [f.get("text", "") for f in sec("interests")]
    base["education"] = sec("education")
    base["work_experience"] = sec("experience")
    base["skills"] = sec("skills")
    base["awards"] = sec("awards")
    base["additional_experiences"] = sec("additional")
    place = place_at((site.get("settings") or {}).get("based_in") or {}, when)
    base["city"] = place["city"]
    base["country"] = str((ZONE_COUNTRIES.get(place["zone"]) or {}).get("name") or "")
    base["countries"] = {str(i["name"]).strip(): str(i["country"]).strip() for i in site.get("institutions") or []
                         if str(i.get("name") or "").strip() and str(i.get("country") or "").strip()}
    return base


def _bibtex_cache_path() -> Path:
    """Persistent BibTeX cache under var/ (never dirties git-tracked py/htb/cvpdf/bibtex_cache.json)."""
    root = Path(os.environ.get("HTB_ROOT") or Path(__file__).resolve().parents[3])
    return root / "var" / "bibtex_cache.json"


def _works(site: dict[str, Any], *kinds: str) -> list[dict]:
    want = set(kinds)
    out = [w for w in site["works"] if w.get("type") in want]
    out.sort(key=lambda w: str(w.get("date") or ""), reverse=True)
    return out


def _researchers(site: dict[str, Any]) -> dict[str, dict]:
    return {r["key"]: r for r in site["researchers"] if r.get("key")}


def _name_parts(person: dict) -> tuple[str, str]:
    """(given, family). Researchers store one `name`; the last word is the family name."""
    if person.get("family"):
        return person.get("given", ""), person["family"]
    words = str(person.get("name") or "").split()
    if not words:
        return "", ""
    return " ".join(words[:-1]), words[-1]


def _year(w: dict) -> str:
    return str(w.get("date") or "")[:4]


def _e(s: Any) -> str:
    return escape(str(s if s is not None else ""), quote=True)


# ------------------------------------------------------------------ BibTeX


class _Bib:
    def __init__(self, fetch: bool):
        self.fetch = fetch
        self.path = _bibtex_cache_path()
        src = self.path if self.path.exists() else BIBTEX_CACHE
        self.cache: dict[str, str] = (
            json.loads(src.read_text(encoding="utf-8")) if src.exists() else {}
        )

    def get(self, doi: str | None) -> str | None:
        if not doi:
            return None
        if doi in self.cache:
            return self.cache[doi]
        if not self.fetch:
            return None
        req = urllib.request.Request(
            f"https://doi.org/{doi}",
            headers={"Accept": "application/x-bibtex", "User-Agent": "htb-cvpdf/1.0"},
        )
        try:
            with urllib.request.urlopen(req, timeout=15) as resp:
                text = resp.read().decode("utf-8")
        except Exception as exc:  # network or HTTP error: fall back to record authors
            print(f"  warning: BibTeX fetch failed for {doi}: {exc}", file=sys.stderr)
            return None
        self.cache[doi] = text
        self.path.parent.mkdir(parents=True, exist_ok=True)
        fd, tmp = tempfile.mkstemp(prefix=".bibtex-", suffix=".tmp", dir=self.path.parent)
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as fh:
                json.dump(self.cache, fh, indent=2)
            os.replace(tmp, self.path)
        except BaseException:
            Path(tmp).unlink(missing_ok=True)
            raise
        return text


def _bib_field(bibtex: str, field: str) -> str | None:
    for pat in (
        rf"\b{field}\s*=\s*\{{((?:[^{{}}]|\{{[^{{}}]*\}})*)\}}",
        rf'\b{field}\s*=\s*"([^"]*)"',
        rf"\b{field}\s*=\s*(\w+)",
    ):
        m = re.search(pat, bibtex, re.IGNORECASE | re.DOTALL)
        if m:
            return m.group(1).strip()
    return None


def _bib_authors(bibtex: str) -> list[str]:
    m = re.search(r"\bauthor\s*=\s*\{((?:[^{}]|\{[^{}]*\})*)\}", bibtex, re.IGNORECASE | re.DOTALL)
    if not m:
        m = re.search(r'\bauthor\s*=\s*"([^"]*)"', bibtex, re.IGNORECASE)
    if not m:
        return []
    return [a.strip() for a in re.split(r"\s+and\s+", m.group(1), flags=re.IGNORECASE)]


def _clean_bib(s: str) -> str:
    return re.sub(r"\{([^{}]*)\}", r"\1", s).strip()


def _nlm_name(raw: str) -> str:
    raw = _clean_bib(raw)
    if "," in raw:
        last, rest = raw.split(",", 1)
        return f"{last.strip()} {''.join(w[0].upper() for w in rest.split() if w)}".strip()
    parts = raw.split()
    if not parts:
        return raw
    return f"{parts[-1]} {''.join(p[0].upper() for p in parts[:-1] if p)}".strip()


# ------------------------------------------------------------------ citations


class _Cite:
    def __init__(self, site: dict[str, Any], bib: _Bib):
        self.rm = _researchers(site)
        self.bib = bib

    @staticmethod
    def doi(w: dict) -> str | None:
        # the `doi` field only (decisions.md "Work identifiers"); no fallback to `sources`
        return normalise_doi(w.get("doi")) or None

    def _record_names(self, w: dict) -> list[str]:
        names = []
        for a in w.get("authors") or []:
            # `person` (one record per person) or the old `id`
            given, family = _name_parts(self.rm.get(a.get("person") or a.get("id"), a))
            names.append(f"{family} {given[0]}" if given else family)
        return names

    @staticmethod
    def _highlight(w: dict) -> int | None:
        return next((i for i, a in enumerate(w.get("authors") or []) if a.get("highlight")), None)

    def _software(self, w: dict, md: bool) -> str:
        for s in w.get("sources") or []:
            if s.get("text") == "package" and s.get("url"):
                url = s["url"]
                name = url.rstrip("/").rsplit("/", 1)[-1]
                link = f"[{name}]({url})" if md else f'<a href="{_e(url)}">{_e(name)}</a>'
                host = " (PyPI)" if "pypi.org" in url else ""
                brk = "  \n    " if md else "<br>"
                return f"{brk}Software: {link}{host}."
        return ""

    def full(self, w: dict, md: bool = False) -> str:
        """NLM citation. HTML by default, Markdown with md=True."""
        b = (lambda s: f"**{s}**") if md else (lambda s: f"<b>{s}</b>")
        i = (lambda s: f"_{s}_") if md else (lambda s: f"<i>{s}</i>")
        esc = (lambda s: str(s)) if md else _e
        doi = self.doi(w)
        bibtex = self.bib.get(doi)
        hi = self._highlight(w)
        if bibtex:
            names = [_nlm_name(a) for a in _bib_authors(bibtex)]
        else:
            names = self._record_names(w)
        names = [esc(n) for n in names]
        if len(names) > NLM_AUTHOR_LIMIT:
            shown, suffix = names[:NLM_AUTHOR_LIMIT], ", et al."
        else:
            shown, suffix = list(names), "."
        if hi is not None and hi < len(shown):
            shown[hi] = b(shown[hi])
        cite = f"{', '.join(shown)}{suffix} {esc(w.get('title', ''))}. {i(esc(w.get('venue', '')))}. {_year(w)}"
        if bibtex:
            vol, num, pages = (_bib_field(bibtex, f) for f in ("volume", "number", "pages"))
            if vol:
                cite += f";{esc(vol)}"
            if num:
                cite += f"({esc(num)})"
            if pages:
                cite += f":{esc(re.sub(r'--?', '-', pages))}"
        cite += "."
        if doi:
            url = f"https://doi.org/{doi}"
            cite += f" doi: [{doi}]({url})" if md else f' doi: <a href="{_e(url)}">{_e(doi)}</a>'
        return cite + self._software(w, md)

    def short(self, w: dict) -> str:
        doi = self.doi(w)
        bibtex = self.bib.get(doi)
        names = [_nlm_name(a) for a in _bib_authors(bibtex)] if bibtex else self._record_names(w)
        hi = self._highlight(w)
        n = SHORT_AUTHOR_LIMIT if hi is None else max(SHORT_AUTHOR_LIMIT, hi + 1)
        shown = [_e(x) for x in names[:n]]
        if hi is not None and hi < len(shown):
            shown[hi] = f'<span class="me">{shown[hi]}</span>'
        suffix = ", et al." if len(names) > n else "."
        title = _e(str(w.get("title", "")).rstrip("."))
        if doi:
            title = f'<a href="https://doi.org/{_e(doi)}">{title}</a>'
        return f'{", ".join(shown)}{suffix} {title}. <span class="venue">{_e(w.get("venue", ""))}</span>.'


# ------------------------------------------------------------------ shared bits


SITE = "https://htunteza.com"  # the one-page CV links to the site's /works/ and /cv/


def _href(c: dict) -> str:
    """A link's href; a bare host gets the end slash ("https://htunteza.com/")."""
    h = link_href(c)
    return h + "/" if re.fullmatch(r"https?://[^/]+", h) else h


def _place(cv: dict) -> str:
    """City and country only (owner, 2026-12-07: no postal address on the CVs), both from Based in."""
    return ", ".join(x for x in (cv.get("city"), cv.get("country")) if x)


def _position(cv: dict) -> str:
    """Job title, faculty and affiliation from the profile identity."""
    i = cv["identity"]
    work = ", ".join(x for x in (i["faculty"], i["affiliation"]) if x)
    return ", ".join(x for x in (i["job_title"], work) if x)


def _contact_parts(cv: dict, which: str, html: bool) -> list[tuple[str, bool]]:
    """[(text, labelled)] of one CV's picks ("cv_full" or "cv_short"): phone, email, links. A link
    whose value is a web address shows the value ("htunteza.com"); another shows its label first
    ("ORCID 0000-…", labelled)."""
    c = cv["contact"][which]
    parts: list[tuple[str, bool]] = []
    if c["phone"]:
        # the display form, linked tel:+E.164 (2026-12-07); an older entry without display shows its value
        v = shown_value(c["phone"])
        parts.append((f'<a href="{_e(tel_href(c["phone"]))}">{_e(v)}</a>' if html else v, False))
    if c["email"]:
        v = c["email"]["value"]
        parts.append((f'<a href="mailto:{_e(v)}">{_e(v)}</a>' if html else v, False))
    for ln in c["links"]:
        v = ln["value"]
        lead = "" if is_web_address(v) else f'{ln["label"]} '
        parts.append((f'{_e(lead)}<a href="{_e(_href(ln))}">{_e(v)}</a>' if html else f"{lead}{v}", bool(lead)))
    return parts


def _contact(cv: dict, which: str, html: bool) -> list[str]:
    return [t for t, _ in _contact_parts(cv, which, html)]


def _header(cv: dict, which: str = "cv_full") -> str:
    """The house-style CV header (house_style ch. 6 and 11): the single-line lockup top left,
    50 mm wide; the contact block top right (city and country, email, website; ORCID on the
    second line); one text line with the position under the lockup; one navy rule under the
    header. The lockup is outlines, so an invisible text "Htun Teza" lies over the lockup box
    (owner option A, 2026-12-07): ATS readers and copy-paste get the name as the first text,
    and the page does not show the name twice."""
    if not LOCKUP.is_file():  # no silent fallback to the alt text: run ops/sync_house_style.py
        raise FileNotFoundError(f"CV lockup missing: {LOCKUP} (run ops/sync_house_style.py)")
    place = _place(cv)
    parts = ([(_e(place), False)] if place else []) + _contact_parts(cv, which, True)
    # labelled links (ORCID) go on a second line
    lines = [[t for t, lab in parts if not lab], [t for t, lab in parts if lab]]
    contact = "".join(f'<p>{"".join(f"<span>{x}</span>" for x in ln)}</p>' for ln in lines if ln)
    position = _position(cv)
    return (f'<header><p class="name-mark">{_e(cv["identity"]["name"])}</p>'
            f'<div class="top"><img class="lockup" src="{LOCKUP.as_uri()}" alt="">'
            f'<div class="contact">{contact}</div></div>'
            + (f'<p class="pos">{_e(position)}</p>' if position else "") + "</header>")


def _footer_css(name: str, numbered: bool) -> str:
    """Running footer on every page, so loose printed pages stay together: "Htun Teza · CV ·
    page N of M" (full CV) or "Htun Teza · CV" (one-page CV). It sits in the bottom page
    margin, so it takes no space from the content."""
    text = f'"{name} · CV'
    text += ' · page " counter(page) " of " counter(pages)' if numbered else '"'
    return ("@page { @bottom-right { content: " + text + "; font-family: " + FONT
            + "; font-size: 7pt; color: #4A5568; vertical-align: top; padding-top: 4mm; } }")


def _bullet_html(b: Any, short: bool = False) -> str:
    if isinstance(b, str):
        return f"<li>{_e(b)}</li>"
    links = b.get("links") or []
    if short:
        ls = ", ".join(f'<a href="{_e(l["url"])}">{_e(l["label"])}</a>' for l in links)
        return f"<li>{_e(b.get('text', ''))}{': ' + ls if ls else ''}</li>"
    ls = " &nbsp;·&nbsp; ".join(f'<a href="{_e(l["url"])}">{_e(l["label"])}</a>' for l in links)
    suffix = f'<span class="bullet-links">{ls}</span>' if ls else ""
    return f"<li>{_e(b.get('text', ''))}{suffix}</li>"


def _bullet_md(b: Any) -> str:
    if isinstance(b, str):
        return f"- {b}"
    links = " · ".join(f'[{l["label"]}]({l["url"]})' for l in b.get("links") or [])
    return f"- {b.get('text', '')}" + (f"  \n  {links}" if links else "")


def _proof(e: dict) -> tuple[str, str]:
    """(link text, absolute href) of a row's PIN document page (owner, 2026-12-08; audit B P4), or ("", "")."""
    url = str(e.get("proof") or "").strip()
    if not url:
        return "", ""
    text = str(e.get("proof_label") or "").strip() or ("Transcript" if url.rstrip("/").endswith("transcript") else "Certificate")
    return text, (SITE + url if url.startswith("/") else url)


def _proof_html(e: dict, cls: str = "proof") -> str:
    text, href = _proof(e)
    return f'<span class="{cls}"><a href="{_e(href)}">{_e(text)}</a></span>' if text else ""


def _exp_where(e: dict) -> str:
    return ", ".join(x for x in (e.get("institution"), e.get("place"), e.get("country")) if x)


def _countries(cv: dict) -> dict[str, str]:
    """University name -> country, from the institutions records and the education entries
    ("Mahidol University, Thailand")."""
    out: dict[str, str] = dict(cv.get("countries") or {})
    for e in cv.get("education") or []:
        name, _, country = (e.get("university") or "").rpartition(",")
        if name.strip() and country.strip():
            out.setdefault(name.strip(), country.strip())
    return out


def _uni(institution: str, countries: dict[str, str] | None = None, country: str = "") -> str:
    """The PDFs' left column names only the university and its country (owner, 2026-12-05: the
    full faculty and department chain made the column run long); the web CV and the Markdown keep
    the full text. The first comma part that names a university, with its country: the entry's own
    Country box first, else `_countries`; no university part: the whole text (with the entry's
    country when it has one)."""
    parts = [x.strip() for x in (institution or "").split(",") if x.strip()]
    for x in parts:
        if "universit" in x.lower():
            c = (country or "").strip() or (countries or {}).get(x)
            return f"{x}, {c}" if c and c not in x else x
    own = (country or "").strip()
    return f"{institution}, {own}" if institution and own and own not in institution else (institution or "")


def _fonts_css() -> str:
    def face(family: str, file: str, style: str = "normal") -> str:
        return (f'@font-face {{ font-family: "{family}"; font-style: {style}; font-weight: 200 800;'
                f' src: url("{(FONTS / file).as_uri()}") format("woff2"); }}\n')
    return (face("Atkinson Hyperlegible Next", "AtkinsonHyperlegibleNext.woff2")
            + face("Atkinson Hyperlegible Next", "AtkinsonHyperlegibleNext-Italic.woff2", "italic"))


def _row(left: str, right: str) -> str:
    return f'<div class="row"><div class="col-l">{left}</div><div class="col-r">{right}</div></div>'


def _date(t: Any) -> str:
    """Date column text (one rule: htb.cvdates). Each line stays on one line."""
    main, note = when(t)
    out = f'<span class="date">{_e(main)}</span>' if main else ""
    if note:
        out += f'<br><span class="date">{_e(note)}</span>'
    return out


def _section(title: str, rows: list[str] | str, cls: str = "") -> str:
    """A section whose heading never ends a page alone: the heading and the first
    row sit in one unbreakable `.head` block. A short section never splits."""
    rows = [rows] if isinstance(rows, str) else [r for r in rows if r]
    classes = [cls] if cls else []
    if len(rows) <= KEEP_SECTION_ROWS and "flow" not in classes:
        classes.append("keep")
    c = f' class="{" ".join(classes)}"' if classes else ""
    first, rest = (rows[0], rows[1:]) if rows else ("", [])
    return f'<section{c}><div class="head"><h2>{_e(title)}</h2>{first}</div>{"".join(rest)}</section>'


# ------------------------------------------------------------------ full CV


def build_html(cv: dict, site: dict, cite: _Cite) -> str:
    C = _countries(cv)
    header = _header(cv, "cv_full")
    interests = _section("Research interests",
                         f'<p class="interests">{" · ".join(_e(x) for x in cv["research_interests"])}</p>')

    edu = []
    for e in cv["education"]:
        left = f'{_date(e.get("time"))}<br><span class="inst">{_e(e.get("university", ""))}</span>'
        if cv.get("show_qs_rankings", True) and e.get("ranking"):
            left += f'<br><span class="meta">{_e(e["ranking"])}</span>'
        right = f'<span class="role">{_e(e.get("degree", ""))}</span><br><span class="field">{_e(e.get("field", ""))}</span>'
        if e.get("thesis"):
            right += f'<br><span class="detail">Thesis: {_e(e["thesis"])}</span>'
        if e.get("note"):
            right += f'<br><span class="detail">{_e(e["note"])}</span>'
        right += _proof_html(e)
        edu.append(_row(left, right))

    exp = []
    for e in cv["work_experience"]:
        left = f'{_date(e.get("time"))}<br><span class="inst">{_e(_uni(e.get("institution", ""), C, e.get("country", "")))}</span>'
        right = f'<span class="role">{_e(e.get("role", ""))}</span>'
        if e.get("summary"):
            right += f'<br><span class="detail">{_e(e["summary"])}</span>'
        bullets = "".join(_bullet_html(b) for b in e.get("bullets") or [])
        if bullets:
            right += f'<ul class="bullets">{bullets}</ul>'
        right += _proof_html(e)
        exp.append(_row(left, right))

    skills = [
        _row(f'<span class="inst">{_e(s.get("area", ""))}</span>',
             f'<span class="detail">{_e(", ".join(s.get("items") or []))}</span>')
        for s in cv["skills"]
    ]
    awards = [
        _row(_date(a.get("year")),
             f'<span class="role">{_e(a.get("title", ""))}</span><br><span class="inst">{_e(a.get("institution", ""))}</span>')
        for a in cv["awards"]
    ]
    extra = [
        _row((_date(e["time"]) + "<br>" if e.get("time") else "") + f'<span class="inst">{_e(_uni(e.get("institution", ""), C, e.get("country", "")))}</span>',
             f'<span class="role">{_e(e.get("title", ""))}</span><ul class="bullets">'
             + "".join(_bullet_html(b) for b in e.get("bullets") or []) + "</ul>")
        for e in cv["additional_experiences"]
    ]

    pubs = [_row(_date(_year(p)), cite.full(p)) for p in _works(site, "journal")]
    preprints = [_row(_date(_year(p)), cite.full(p)) for p in _works(site, "preprint", "review")]
    if preprints:
        # the sub-heading never ends a page without its first entry
        pubs.append(f'<div class="head"><div class="sub-header">Preprints and under review</div>{preprints[0]}</div>')
        pubs += preprints[1:]

    confs = [
        _row(_date(_year(c)),
             f'<span class="role">{_e(c.get("title", ""))}</span><br><span class="inst">{_e(c.get("venue", ""))}</span>')
        for c in _works(site, "conference")
    ]

    body = (header + interests + _section("Education", edu) + _section("Experience", exp)
            + (_section("Skills", skills) if skills else "") + _section("Awards", awards)
            + _section("Additional experience", extra)
            + _section("Publications", pubs, "flow") + _section("Conferences", confs))
    name = _e(cv["identity"]["name"])
    return (f'<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>{name} – CV</title>'
            f'<meta name="author" content="{name}"><style>{_fonts_css()}{CSS}{_footer_css(name, True)}</style></head><body>{body}</body></html>')


# ------------------------------------------------------------------ one-page CV


def _short_row(time: Any, content: str, indent: bool = False) -> str:
    """A dated row; with no date the content spans the full width, or keeps the
    date column empty with indent=True."""
    main, note = when(time)
    if main or indent:
        date = f'<span class="d">{_e(main)}</span>' + (f'<br><span class="d">{_e(note)}</span>' if note else "")
        return f'<div class="row"><div class="when">{date if main else ""}</div><div class="what">{content}</div></div>'
    return f'<div class="row nodate"><div class="what">{content}</div></div>'


def build_html_short(cv: dict, site: dict, cite: _Cite, trim: int = 0) -> str:
    """The one-page CV. `trim` applies the first `trim` steps of SHORT_TRIMS."""
    C = _countries(cv)
    max_bullets = 1 if trim >= 2 else 2 if trim >= 1 else None
    show_extra = trim < 3
    pub_limit = SHORT_PUB_LIMIT - 1 if trim >= 4 else SHORT_PUB_LIMIT

    url, bare = SITE, re.sub(r"^https?://", "", SITE)
    header = _header(cv, "cv_short")

    interests = _section("Research interests",
                         f'<p class="interests">{" · ".join(_e(x) for x in cv["research_interests"])}</p>')

    exp = []
    for e in cv["work_experience"][:SHORT_JOB_LIMIT]:
        content = (f'<p><span class="t">{_e(e.get("role", ""))}</span>, <span class="org">{_e(_uni(e.get("institution", ""), C, e.get("country", "")))}</span>'
                   + (f' · {_proof_html(e)}' if e.get("proof") else "") + "</p>")
        if e.get("summary") and not e.get("bullets"):
            content += f"<p>{_e(e['summary'])}</p>"
        shown = (e.get("bullets") or [])[:max_bullets]
        bullets = "".join(_bullet_html(b, short=True) for b in shown)
        if bullets:
            content += f"<ul>{bullets}</ul>"
        exp.append(_short_row(e.get("time"), content))

    skill_items = [i for s in cv["skills"][:2] for i in s.get("items") or []]
    skills = (_section("Skills", f'<p class="interests">{" · ".join(_e(x) for x in skill_items)}</p>')
              if skill_items else "")

    extra = [
        _short_row(e.get("time"), f'<p><span class="t">{_e(e.get("title", ""))}</span>, '
                                  f'<span class="org">{_e(_uni(e.get("institution", ""), C, e.get("country", "")))}</span></p>')
        for e in cv["additional_experiences"]
    ] if show_extra else []
    edu = []
    for e in cv["education"]:
        content = (f'<p><span class="t">{_e(e.get("degree", ""))}</span> ({_e(e.get("field", ""))}), '
                   f'<span class="org">{_e(e.get("university", ""))}</span>'
                   + (f' · {_proof_html(e)}' if e.get("proof") else "") + "</p>")
        if e.get("thesis"):
            content += f"<p>Thesis: {_e(e['thesis'])}</p>"
        if e.get("note"):
            content += f"<p>{_e(e['note'])}</p>"
        edu.append(_short_row(e.get("time"), content))

    journals = _works(site, "journal")
    first = [p for p in journals if ((p.get("authors") or [{}])[0]).get("highlight")][:pub_limit]
    pubs = [_short_row(_year(p), f"<p>{cite.short(p)}</p>") for p in first]
    pubs.append(_short_row("", indent=True, content=f'<p class="note">All publications: <a href="{_e(url)}/works/">{_e(bare)}/works</a>'
                               f' · Full CV: <a href="{_e(url)}/cv/">{_e(bare)}/cv</a></p>'))
    awards = [
        _short_row(a.get("year"), f'<p>{_e(a.get("title", ""))}, <span class="org">{_e(a.get("institution", ""))}</span></p>')
        for a in cv["awards"]
    ]
    body = (header + interests + _section("Experience", exp) + skills
            + (_section("Additional experience", extra) if extra else "") + _section("Education", edu)
            + _section(f"Selected publications · {len(first)} of {len(journals)}", pubs)
            + _section("Awards", awards))
    name = _e(cv["identity"]["name"])
    return (f'<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>{name} – CV (one page)</title>'
            f'<meta name="author" content="{name}"><style>{_fonts_css()}{CSS_SHORT}{_footer_css(name, False)}</style></head><body>{body}</body></html>')

# ------------------------------------------------------------------ Markdown


def _proof_md(e: dict) -> list[str]:
    text, href = _proof(e)
    return [f"[{text}]({href})"] if text else []


def build_markdown(cv: dict, site: dict, cite: _Cite, generated: str) -> str:
    L: list[str] = [
        f"# {cv['identity']['name']}", "", _place(cv), "",
        " · ".join(_contact(cv, "cv_full", False)), "", f"Generated: {generated}", "", "---", "",
        "## Research interests", "", "; ".join(cv["research_interests"]), "", "---", "",
        "## Education", "",
    ]
    for e in cv["education"]:
        L.append(f"**{when_text(e.get('time'))}** | {e.get('university', '')}")
        if cv.get("show_qs_rankings", True) and e.get("ranking"):
            L.append(f"_{e['ranking']}_")
        L.append(f"**{e.get('degree', '')}** — {e.get('field', '')}")
        if e.get("thesis"):
            L.append(f"Thesis: {e['thesis']}")
        if e.get("note"):
            L.append(e["note"])
        L += _proof_md(e)
        L.append("")
    L += ["---", "", "## Experience", ""]
    for e in cv["work_experience"]:
        L.append(f"**{when_text(e.get('time'))}** | {_exp_where(e)}")
        L.append(f"**{e.get('role', '')}**")
        if e.get("summary"):
            L.append(e["summary"])
        L += [_bullet_md(b) for b in e.get("bullets") or []]
        L += _proof_md(e)
        L.append("")
    L += ["---", ""]
    if cv["skills"]:
        L += ["## Skills", ""]
        L += [f"**{s.get('area', '')}:** {', '.join(s.get('items') or [])}  " for s in cv["skills"]]
        L += ["", "---", ""]
    L += ["## Awards", ""]
    for a in cv["awards"]:
        L += [f"**{a.get('year', '')}** | {a.get('title', '')}  ", f"_{a.get('institution', '')}_", ""]
    L += ["---", "", "## Additional experience", ""]
    for e in cv["additional_experiences"]:
        L += [f"**{', '.join(x for x in (e.get('institution'), e.get('country')) if x)}**", f"_{e.get('title', '')}_"]
        L += [f"- {b}" for b in e.get("bullets") or []]
        L.append("")
    L += ["---", "", "## Publications", ""]
    L += [f"{i}. {cite.full(p, md=True)}" for i, p in enumerate(_works(site, "journal"), 1)]
    preprints = _works(site, "preprint", "review")
    if preprints:
        L += ["", "### Preprints and under review", ""]
        L += [f"{i}. {cite.full(p, md=True)}" for i, p in enumerate(preprints, 1)]
    L += ["", "---", "", "## Conferences", ""]
    for c in _works(site, "conference"):
        L += [f"**{_year(c)}**  ", f"{c.get('title', '')}  ", f"_{c.get('venue', '')}_", ""]
    return "\n".join(L)


# ------------------------------------------------------------------ build


def _prune(folder: Path, prefix: str) -> None:
    dated = sorted(folder.glob(f"{prefix}_2*.pdf"), reverse=True)
    for old in dated[KEEP_DATED:]:
        old.unlink()


def render_short(cv: dict, site: dict, cite: _Cite):
    """(rendered one-page CV, trims applied). Applies SHORT_TRIMS in order until the
    CV fits on one page; raises ShortCvTooLong when it never does."""
    from weasyprint import HTML

    pages = 0
    for trim in range(len(SHORT_TRIMS) + 1):
        doc = HTML(string=build_html_short(cv, site, cite, trim), base_url=str(ROOT)).render()
        pages = len(doc.pages)
        if pages == 1:
            return doc, trim
    raise ShortCvTooLong(
        f"The short CV needs {pages} pages even after every trim ({'; '.join(SHORT_TRIMS)}). "
        "It must fit on one page: shorten the CV entries (job bullets, education notes, "
        "awards) in the admin and publish again.")


@contextlib.contextmanager
def _source_date(today: date):
    """SOURCE_DATE_EPOCH = 00:00 UTC of `today` while the PDFs render. fontTools stamps each
    embedded font subset's `head.modified` with it instead of the current second, so two
    builds of the same input give the same PDF bytes (owner-efficiency plan A8)."""
    old = os.environ.get("SOURCE_DATE_EPOCH")
    os.environ["SOURCE_DATE_EPOCH"] = str(int(datetime(today.year, today.month, today.day, tzinfo=timezone.utc).timestamp()))
    try:
        yield
    finally:
        if old is None:
            os.environ.pop("SOURCE_DATE_EPOCH", None)
        else:
            os.environ["SOURCE_DATE_EPOCH"] = old


def build(site_json: Path, out_dir: Path, today: date | None = None, fetch: bool = True, at: datetime | None = None) -> list[Path]:
    """Write the CV PDFs and Markdown under out_dir. Returns the files written.
    The same input and `today` give the same bytes (_source_date). `at`: the instant for the dated
    roles (the publish clock); none: 12:00 UTC of `today`."""
    today = today or date.today()
    with _source_date(today):
        return _build(site_json, out_dir, today, fetch, at)


def _build(site_json: Path, out_dir: Path, today: date, fetch: bool, at: datetime | None = None) -> list[Path]:
    from weasyprint import HTML  # heavy import: only when building

    stamp = today.strftime("%Y%m%d")
    site = _load_site(Path(site_json))
    cv = _cv_dict(site, today, at)
    cite = _Cite(site, _Bib(fetch))

    out_dir = Path(out_dir)
    cv_dir, short_dir = out_dir / "cv", out_dir / "cv_short"
    cv_dir.mkdir(parents=True, exist_ok=True)
    short_dir.mkdir(parents=True, exist_ok=True)

    dated = cv_dir / f"cv_htunteza_{stamp}.pdf"
    HTML(string=build_html(cv, site, cite), base_url=str(ROOT)).write_pdf(dated)
    current = cv_dir / "cv_htunteza.pdf"
    shutil.copy2(dated, current)
    _prune(cv_dir, "cv_htunteza")

    short_dated = short_dir / f"cv_short_htunteza_{stamp}.pdf"
    doc, trim = render_short(cv, site, cite)
    if trim:
        print(f"  note: the one-page CV fits after trims: {'; '.join(SHORT_TRIMS[:trim])}", file=sys.stderr)
    doc.write_pdf(short_dated)
    short_current = short_dir / "cv_short_htunteza.pdf"
    shutil.copy2(short_dated, short_current)
    _prune(short_dir, "cv_short_htunteza")

    md = cv_dir / "cv_htunteza.md"
    md.write_text(build_markdown(cv, site, cite, today.isoformat()), encoding="utf-8")
    return [current, dated, short_current, short_dated, md]


# ------------------------------------------------------------------ styles
# House style (decisions.md "CV house style (2026-12-07)"): the lockup header with one navy
# rule, sentence-case bold navy headings over a navy hairline, navy bullet dashes and link
# underlines, no red. One typeface: Atkinson Hyperlegible Next (dates with tabular figures).
# Page breaks: a heading keeps its first row (`.head`), a row never splits, a short section
# never splits, no orphan or widow lines.

FONT = '"Atkinson Hyperlegible Next", Verdana, sans-serif'
SHORT_LINE_HEIGHT = "1.4"  # house_style ch. 5: body line height 1.4 or more
FULL_LEFT_COLUMN = "33.333%"  # house_style ch. 6 grid: the left third

# The lockup is 50 mm wide (house_style ch. 6): its x-height is about 5 mm, the clear space
# on every side. The page margins (13 mm or more) keep it 2 x-heights from the page edge.
HEADER = """
header { position: relative; padding-bottom: 2.4mm; border-bottom: 1pt solid #00205B; }
header .top { display: flex; justify-content: space-between; align-items: flex-start; }
.lockup { display: block; width: 50mm; height: auto; }
.contact { padding-left: 5mm; text-align: right; font-size: 8pt; line-height: 1.4; color: #4A5568; }
.contact span + span::before { content: " · "; color: #00205B; }
/* The invisible name: real, selectable text "Htun Teza" in the lockup box (50 mm x 8.7 mm),
   drawn transparent. z-index -1 paints it first, so it is the first text in the PDF (ATS
   readers, pdftotext). The position line also has z-index -1, so it comes second. A negative
   z-index paints under the in-flow boxes: html, body, header and section must keep no
   background (test_no_background_covers_the_name_line). */
.name-mark { position: absolute; z-index: -1; top: 0; left: 0; width: 50mm; height: 8.7mm;
  font-size: 24pt; line-height: 8.7mm; font-weight: 700; white-space: nowrap; color: transparent; }
.pos { position: relative; z-index: -1; margin-top: 5mm; }
"""

PAGINATION = """
h2, .sub-header { break-after: avoid; }
.head { break-inside: avoid; }
section.keep { break-inside: avoid; }
.row { break-inside: avoid; }
p, li { orphans: 3; widows: 3; }
.date, .d { white-space: nowrap; }
"""

CSS_SHORT = string.Template("""
@page { size: A4; margin: 14mm 16mm 13mm; }
* { box-sizing: border-box; margin: 0; padding: 0; }
body { font-family: $font; font-size: 9.2pt; line-height: $line_height; color: #111; }
a { color: inherit; text-decoration: underline; text-decoration-color: #00205B; }
.pos { font-size: 9.6pt; }
section { margin-top: 7pt; }
h2 { margin-bottom: 1.6mm; padding-bottom: 0.8mm; border-bottom: 0.5pt solid #00205B;
  font-weight: 700; font-size: 10pt; line-height: 1.2; color: #00205B; }
.interests { font-size: 8.3pt; line-height: 1.4; }
.row { display: flex; margin-top: 3.5pt; }
h2 + .row { margin-top: 0; }
.when { width: 21mm; min-width: 21mm; margin-right: 4mm; padding-top: 0.6pt;
  font-size: 7.8pt; font-variant-numeric: tabular-nums; color: #00205B; }
.what { flex: 1; }
.t, .me { font-weight: 700; }
.org, .venue { font-style: italic; }
.note { margin-top: 1.2mm; font-size: 7.8pt; color: #555; }
ul { list-style: none; margin-top: 0.5mm; }
li { padding-left: 3.5mm; text-indent: -3.5mm; }
li::before { content: "–"; display: inline-block; width: 3.5mm; text-indent: 0; color: #00205B; }
""").substitute(font=FONT, line_height=SHORT_LINE_HEIGHT) + HEADER + PAGINATION

CSS = string.Template("""
@page { size: A4; margin: 18mm 20mm 17mm; }
* { box-sizing: border-box; margin: 0; padding: 0; }
body { font-family: $font; font-size: 9.6pt; line-height: 1.4; color: #111; }
a { color: inherit; text-decoration: underline; text-decoration-color: #00205B; }
b { font-weight: 700; }
.pos { font-size: 10pt; }
section { margin-top: 12pt; }
h2 { margin-bottom: 2.6mm; padding-bottom: 0.8mm; border-bottom: 0.5pt solid #00205B;
  font-weight: 700; font-size: 11pt; line-height: 1.2; color: #00205B; }
.interests { font-size: 8.5pt; line-height: 1.5; }
.sub-header { margin: 8pt 0 4pt; padding-left: $left; font-size: 8pt; font-style: italic; color: #555; }
.row { display: flex; margin-top: 6pt; }
h2 + .row, .sub-header + .row { margin-top: 0; }
.col-l { width: $left; min-width: $left; padding-right: 14pt; padding-top: 1pt; font-size: 8pt; line-height: 1.4; color: #555; }
.col-r { flex: 1; line-height: 1.4; }
.date { font-variant-numeric: tabular-nums; color: #00205B; }
.inst { font-style: italic; }
.meta { font-size: 7.5pt; }
.role { font-weight: 700; }
.field { font-style: italic; }
.detail { font-size: 9.2pt; }
.bullets { list-style: none; margin-top: 1mm; font-size: 9.2pt; }
.bullets li { padding-left: 3.5mm; text-indent: -3.5mm; }
.bullets li + li { margin-top: 0.8pt; }
.bullets li::before { content: "–"; display: inline-block; width: 3.5mm; text-indent: 0; color: #00205B; }
.bullet-links { display: block; text-indent: 0; margin-top: 0.5pt; font-size: 7.5pt; color: #555; }
.proof { display: block; margin-top: 1mm; font-size: 8pt; color: #555; }
""").substitute(font=FONT, left=FULL_LEFT_COLUMN) + HEADER + PAGINATION


def main(argv: list[str] | None = None) -> int:
    import argparse

    ap = argparse.ArgumentParser(prog="python -m htb.cvpdf", description=__doc__.split("\n\n")[0])
    ap.add_argument("site_json", type=Path, help="site JSON file or fixtures directory")
    ap.add_argument("out_dir", type=Path, help="e.g. web/public/general")
    ap.add_argument("--no-fetch", action="store_true", help="do not ask doi.org for missing BibTeX")
    a = ap.parse_args(argv)
    for p in build(a.site_json, a.out_dir, fetch=not a.no_fetch):
        print(p)
    return 0
