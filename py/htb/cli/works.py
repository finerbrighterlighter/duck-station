"""site work add --doi DOI [--pmid N] [--pdf PATH] [--type journal]
site work add --pmid N [--pdf PATH]          (no DOI yet: metadata from PubMed)
site work edit URL --set key=value ...      (doi= and pmid= are checked and normalised)"""

from __future__ import annotations

import re
import unicodedata
from pathlib import Path

from htb import crossref, pubmed
from htb.identifiers import doi_error, normalise_doi, normalise_pmid, pmid_error
from htb.people import aff_key, affiliations_of, match_affiliation

from .common import CLIError, apply_sets, by_url, mark_remove, pb_date, q, table, write
from .files import add_file

TYPES = ["journal", "conference", "dissertation", "preprint", "report", "review"]


def register(sub) -> None:
    p = sub.add_parser("work", help="works (papers, theses, reports)")
    s = p.add_subparsers(dest="action", required=True)
    a = s.add_parser("add", help="new work draft from a DOI or a PubMed ID")
    a.add_argument("--doi", default="", help="DOI or https://doi.org/ URL")
    a.add_argument("--pmid", default="", help="PubMed ID or PubMed URL")
    a.add_argument("--pdf", type=Path)
    a.add_argument("--type", default="journal", choices=TYPES)
    a.set_defaults(func=cmd_add)
    e = s.add_parser("edit", help="change fields of a work")
    e.add_argument("url")
    e.add_argument("--set", action="append", metavar="KEY=VALUE", default=[])
    e.set_defaults(func=cmd_edit)
    ls = s.add_parser("list", help="list works")
    ls.set_defaults(func=cmd_list)
    rm = s.add_parser("remove", help="mark a live work for removal (or delete a draft)")
    rm.add_argument("url")
    rm.set_defaults(func=cmd_remove)


def slugify(date: str, title: str, max_words: int = 8) -> str:
    plain = unicodedata.normalize("NFKD", title).encode("ascii", "ignore").decode().lower()
    words = re.findall(r"[a-z0-9]+", plain)[:max_words]
    return "_".join([date[:4] or "0000", *words])


def _norm(s: str) -> str:
    plain = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    return " ".join(re.findall(r"[a-z0-9]+", plain))


def _new_key(name: str, taken: set[str]) -> str:
    """Unique researcher `key` from a name: slug, then -2, -3, ... on clashes."""
    base = _norm(name).replace(" ", "-") or "researcher"
    key, n = base, 2
    while key in taken:
        key, n = f"{base}-{n}", n + 1
    taken.add(key)
    return key


def _by_initials(people: list[dict], initials: str, family: str) -> dict | None:
    """PubMed gives initials only ("H Teza", "G J McKay"): the one person whose own
    initials (all, or the first) and family name match; None when none or several match."""
    hits = []
    for r in people:
        parts = _norm(r.get("name") or "").split()
        if len(parts) < 2 or parts[-1] != family:
            continue
        mine = [w[0] for w in parts[:-1]]
        if " ".join(mine) == initials or mine[0] == initials:
            hits.append(r)
    return hits[0] if len(hits) == 1 else None


def resolve_authors(pb, authors: list[dict]) -> list[dict]:
    """Match Crossref authors to `researchers` (one record per person); create pending
    researchers for new people. Returns `{person, affiliations, highlight}` entries.

    Person: ORCID first, then the name. Affiliations: each Crossref affiliation text
    picks the person's best matching affiliation (htb.people.match_affiliation); a
    text with no match is added to the person as a new affiliation (pending)."""
    people = pb.list("researchers")
    taken = {r["key"] for r in people if r.get("key")}
    by_name: dict[str, dict] = {}
    by_orcid: dict[str, dict] = {}

    def index(r: dict) -> None:
        for name in (r.get("name") or "", r.get("short_name") or ""):
            if name:
                by_name.setdefault(_norm(name), r)
        if r.get("orcid"):
            by_orcid.setdefault(r["orcid"].strip().upper(), r)

    for r in people:
        index(r)
    out = []
    for a in authors:
        given, family = a.get("given", ""), a.get("family", "")
        full = f"{given} {family}".strip()
        cand = by_orcid.get((a.get("orcid") or "").strip().upper()) if a.get("orcid") else None
        cand = cand or by_name.get(_norm(full))
        if cand is None and given and family:
            # "G Family" / "G. J. Family" forms
            initials = " ".join(w[0] for w in _norm(given).split())
            cand = by_name.get(_norm(f"{initials} {family}")) or by_name.get(_norm(f"{given[0]} {family}"))
            if cand is None:
                cand = _by_initials(people, initials, _norm(family))
        if cand is None:
            cand = write(pb, "researchers", None, {"name": full, "key": _new_key(full, taken),
                                                   "orcid": a.get("orcid") or "", "affiliations": []})
            index(cand)
        elif not cand.get("key"):
            # older record without a key: give it one so works can join on it
            cand = write(pb, "researchers", cand["id"], {"key": _new_key(cand.get("name") or full, taken)})
            for d in (by_name, by_orcid):
                for k, v in list(d.items()):
                    if v["id"] == cand["id"]:
                        d[k] = cand
        affs = affiliations_of(cand)
        chosen: list[str] = []
        added = False
        for text in a.get("affiliations") or []:
            key, _exact = match_affiliation(text, affs)
            if key is None:
                key = aff_key(text, (x["key"] for x in affs))
                affs.append({"key": key, "text": text.strip().rstrip(".")})
                added = True
            if key not in chosen:
                chosen.append(key)
        if added or any(isinstance(x, str) for x in cand.get("affiliations") or []):
            updated = write(pb, "researchers", cand["id"], {"affiliations": affs})
            cand.clear()
            cand.update(updated)
        out.append({"person": cand["key"], "affiliations": chosen, "highlight": bool(cand.get("self"))})
    return out


def identifiers(doi: str, pmid: str) -> tuple[str, str]:
    """Normalised (doi, pmid); CLIError for a malformed value. Empty values are fine."""
    doi, pmid = normalise_doi(doi), normalise_pmid(pmid)
    if doi_error(doi):
        raise CLIError(f"doi {doi!r}: {doi_error(doi)}")
    if pmid_error(pmid):
        raise CLIError(f"pmid {pmid!r}: {pmid_error(pmid)}")
    return doi, pmid


def cmd_add(pb, args, out) -> None:
    doi, pmid = identifiers(args.doi, args.pmid)
    if not doi and not pmid:
        raise CLIError("give --doi or --pmid (or both)")
    try:
        if doi:
            draft = crossref.lookup(doi)
            pmid = pmid or draft.pmid
        else:
            draft, found = pubmed.lookup(pmid)
            doi = found
    except crossref.LookupError_ as exc:
        raise CLIError(str(exc)) from None
    if doi and pb.find_one("works", f"doi = {q(doi)}"):
        raise CLIError(f"a work with DOI {doi} already exists; use `site work edit`")
    if pmid and pb.find_one("works", f"pmid = {q(pmid)}"):
        raise CLIError(f"a work with PubMed ID {pmid} already exists; use `site work edit`")
    if not draft.title:
        raise CLIError(f"no title found for {doi or pmid}")
    slug = slugify(draft.date, draft.title)
    url = f"/works/{args.type}/{slug}/"
    if pb.find_one("works", f"url = {q(url)}"):
        raise CLIError(f"{url} is already used by another work")
    data = {
        "type": args.type,
        "slug": slug,
        "url": url,
        "title": draft.title,
        "venue": draft.venue,
        "doi": doi,
        "pmid": pmid,
        "abstract": draft.abstract or "",
        "authors": resolve_authors(pb, draft.authors),
    }
    if draft.date:
        data["date"] = pb_date(draft.date)
    if args.pdf:
        path = f"/docs/{slug}.pdf"
        add_file(pb, args.pdf, path)
        data["pdf_path"] = path
    rec = write(pb, "works", None, data)
    out.write(f"pending work {rec['id']}: {draft.title}\n")
    out.write(f"url: {url}\n")


def cmd_edit(pb, args, out) -> None:
    rec = by_url(pb, "works", args.url)
    patch = apply_sets("works", rec, args.set)
    if not patch:
        raise CLIError("nothing to change; give --set key=value")
    if "type" in patch and patch["type"] not in TYPES:
        raise CLIError(f"type must be one of {', '.join(TYPES)}")
    if "doi" in patch or "pmid" in patch:
        doi, pmid = identifiers(str(patch.get("doi", "")), str(patch.get("pmid", "")))
        for k, v in (("doi", doi), ("pmid", pmid)):
            if k in patch:
                patch[k] = v
    write(pb, "works", rec["id"], patch)
    out.write(f"pending work {args.url}: {', '.join(sorted(patch))}\n")


def cmd_list(pb, args, out) -> None:
    rows = []
    for r in pb.list("works", sort="-date,title"):
        st = "leaving" if r.get("unpublish") else ("new" if r.get("published") is None else ("changed" if r.get("pending") else "live"))
        rows.append([r.get("type", ""), (r.get("date") or "")[:10], r.get("url", ""), st, r.get("title", "")])
    table(out, ["type", "date", "url", "status", "title"], rows)


def cmd_remove(pb, args, out) -> None:
    rec = by_url(pb, "works", args.url)
    what = mark_remove(pb, "works", rec)
    out.write(f"{what} work {args.url}\n")
