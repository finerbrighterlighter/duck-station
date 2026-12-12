"""The last data of the Hugo site (audit B 2026-12-08, docs/plans/done/audit-2026-12-08/b-leftover-data.md).

    site cv from-profile [--dry-run | --write]
    site profile drop-legacy [--dry-run | --write] [--force]

Owner decision (2026-12-08): every leftover with no place on the site goes. Two parts of the old
home page data (`profile.data.homepage`) move first, by `site cv from-profile`:

  - two experience rows that only the old home page had ("Graduate Student Researcher 2019 - 2021",
    "House Officer 2018") become new `cv_entries` rows (section experience);
  - the PIN document links (`homepage.education.info[].diploma`, `homepage.experiences.info[].evidence`)
    go onto the matching `cv_entries` rows as `fields.proof` (the page address) and
    `fields.proof_label` ("Transcript" or "Certificate"). /cv/ and the CV PDFs show the link after the row.

Then `site profile drop-legacy` removes the rest:

  profile.data.homepage            whole (the old Hugo home page data)
  profile.data.homepage_mm         whole; the /mm/ page title keeps its spelling unless --mm-name NAME
                                   gives another (the owner picks; homepage_mm.sidebar.name is printed)
  settings.data.themes             the 10 Hugo colour themes
  pages /works/, /posts/ data.cascade and /general/ data.outputs (Hugo build keys)
  files records of generated files /general/hteza.vcf, the current CV PDF and Markdown, and the
                                   unused /docs/home/leaf.webp (each publish writes the generated files)

The schema fields works.render, works.scholar, blood_centres.city and blood_centres.country go by the
migration pb/pb_migrations/1700000043_drop_legacy_fields.js; the dry run lists what they still hold.

--dry-run (the default) only reads and prints exactly what goes. --write saves each change as a pending
edit (htb.cli.common.write; a files record: unpublish at the next publish). Nothing changes on the site
before the next publish. drop-legacy refuses while `site cv from-profile` still has work to do
(--force skips that check).
"""

from __future__ import annotations

import copy
import json
import re
from typing import Any, TextIO

from .common import CLIError, write

# ------------------------------------------------------------------ cv from-profile

# The two old home page rows the owner put on the CV (2026-12-08). The wording comes from the old
# row's prose, cut into bullets like the other experience rows (titles and names unchanged).
NEW_ROLES: dict[str, list[str]] = {
    "Graduate Student Researcher": [
        "Studied severe periodontitis in the Thai population under the supervision of Ammarin Thakkinstian"
        " and Anuchate Pattanateepapon",
        "Examined the factors associated with the disease and developed screening models with statistical"
        " and machine-learning classifiers",
    ],
    "House Officer": [
        "Completed a one-year clinical training program at the university-affiliated hospital",
        "Rotated through orthodontics, periodontology, prosthodontics, oral medicine and community dentistry",
    ],
}


def _norm(s: Any) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[^\w\s]", " ", str(s or "").lower())).strip()


def proof_label(url: str) -> str:
    """The link text: a transcript page says "Transcript", any other PIN page "Certificate"."""
    return "Transcript" if url.rstrip("/").endswith("transcript") else "Certificate"


def _live(r: dict) -> bool:
    return not r.get("unpublish")


def plan_cv(profile_data: dict, entries: list[dict]) -> tuple[list[dict], list[dict], list[str]]:
    """(new rows [{section, order, fields}], proofs [{id, section, name, fields}], notes) from the old
    home page lists and the CV entries (editable fields). An entry that has its proof or a role that is
    on the CV already is left alone, so a second run finds nothing."""
    home = (profile_data or {}).get("homepage") or {}
    edu_old = [e for e in ((home.get("education") or {}).get("info") or []) if isinstance(e, dict)]
    exp_old = [e for e in ((home.get("experiences") or {}).get("info") or []) if isinstance(e, dict)]
    rows = [r for r in entries if _live(r)]
    edu = [r for r in rows if r.get("section") == "education"]
    exp = [r for r in rows if r.get("section") == "experience"]
    notes: list[str] = []
    proofs: dict[str, dict] = {}

    def want(rec: dict, url: str) -> None:
        f = dict(rec.get("fields") or {})
        if f.get("proof") == url:
            return
        if f.get("proof") and f.get("proof") != url:
            notes.append(f"{rec['id']} has another proof link ({f['proof']}): left as it is, not {url}")
            return
        f["proof"], f["proof_label"] = url, proof_label(url)
        name = f.get("degree") or f.get("role") or rec["id"]
        proofs[rec["id"]] = {"id": rec["id"], "section": rec.get("section"), "name": name, "fields": f}

    for e in edu_old:
        url = str(e.get("diploma") or "").strip()
        if not url:
            continue
        match = [r for r in edu if _norm((r.get("fields") or {}).get("degree")) and
                 _norm((r.get("fields") or {}).get("degree")) in _norm(e.get("degree")) and
                 _norm((r.get("fields") or {}).get("time")) == _norm(e.get("time"))]
        if len(match) != 1:
            notes.append(f"education {e.get('degree')!r} ({e.get('time')}): {len(match)} CV rows match; link {url} not moved")
            continue
        want(match[0], url)

    new: list[dict] = []
    order = max((int(r.get("order") or 0) for r in exp), default=-1)
    for e in exp_old:
        role = str(e.get("role") or "").strip()
        url = str(e.get("evidence") or "").strip()
        company = (e.get("company") or {}) if isinstance(e.get("company"), dict) else {}
        match = [r for r in exp if _norm((r.get("fields") or {}).get("role")) == _norm(role)]
        if len(match) > 1:
            match = [r for r in match if _norm(company.get("name")) and
                     _norm(company.get("name")) in _norm((r.get("fields") or {}).get("institution"))]
        if len(match) == 1:
            if url:
                want(match[0], url)
            continue
        if role not in NEW_ROLES:
            notes.append(f"experience {role!r} ({e.get('time')}): no experience row of that role on the CV; not moved (owner, 2026-12-08: only two roles move); "
                         "drop-legacy removes it")
            continue
        order += 1
        fields: dict[str, Any] = {
            "role": role,
            "institution": str(company.get("name") or ""),
            "country": str(company.get("country") or ""),
            "time": str(e.get("time") or ""),
            "bullets": list(NEW_ROLES[role]),
        }
        if url:
            fields["proof"], fields["proof_label"] = url, proof_label(url)
        new.append({"section": "experience", "order": order, "fields": fields})
    return new, list(proofs.values()), notes


def cmd_cv_from_profile(pb, args, out: TextIO) -> None:
    recs = pb.list("profile")
    if not recs:
        raise CLIError("no profile record")
    entries = pb.list("cv_entries")
    new, proofs, notes = plan_cv(recs[0].get("data") or {}, entries)
    for n in new:
        out.write(f"new cv entry ({n['section']}, order {n['order']}): {json.dumps(n['fields'], ensure_ascii=False)}\n")
    for p in proofs:
        out.write(f"proof link on cv entry {p['id']} ({p['section']} {p['name']!r}): "
                  f"{p['fields']['proof_label']} -> {p['fields']['proof']}\n")
    for n in notes:
        out.write(f"note: {n}\n")
    if not new and not proofs:
        out.write("nothing to move: the CV has the rows and the links\n")
        return
    if not args.write:
        out.write("dry run: nothing saved (--write saves it as pending edits)\n")
        return
    for n in new:
        rec = write(pb, "cv_entries", None, n)
        out.write(f"pending cv entry {rec['id']} ({n['fields']['role']})\n")
    for p in proofs:
        write(pb, "cv_entries", p["id"], {"fields": p["fields"]})
        out.write(f"pending cv entry {p['id']}: fields.proof, fields.proof_label\n")
    out.write("publish to apply\n")


# ------------------------------------------------------------------ profile drop-legacy

PAGE_KEYS = {"/works/": ["cascade"], "/posts/": ["cascade"], "/general/": ["outputs"]}
# generated at each publish (htb.publish.run build_cv, build_vcard): the stored copy is only a stale fallback
GENERATED_FILES = ["/general/hteza.vcf", "/general/cv/cv_htunteza.pdf", "/general/cv/cv_htunteza.md",
                   "/general/cv_short/cv_short_htunteza.pdf"]
# no tile, post or page uses it (audit B section 5); refused while any record names it
UNUSED_FILES = ["/docs/home/leaf.webp"]
FIELD_DROPS = {"works": ["render", "scholar"], "blood_centres": ["city", "country"]}
MIGRATION = "1700000043_drop_legacy_fields.js"


def _short(v: Any, n: int = 100) -> str:
    s = json.dumps(v, ensure_ascii=False)
    return s if len(s) <= n else s[: n - 1] + "…"


def _summary(name: str, v: Any) -> list[str]:
    """One line per top-level key of an old data group: what it holds."""
    if not isinstance(v, dict):
        return [f"  {name}: {_short(v)}"]
    out = []
    for k, x in v.items():
        if isinstance(x, dict) and isinstance(x.get("info"), list):
            out.append(f"  {name}.{k}: {len(x['info'])} rows")
        elif isinstance(x, dict) and isinstance(x.get("assignments"), list):
            out.append(f"  {name}.{k}: {len(x['assignments'])} rows")
        elif isinstance(x, dict):
            out.append(f"  {name}.{k}: {', '.join(x) or '(empty)'}")
        else:
            out.append(f"  {name}.{k}: {_short(x)}")
    return out


def cmd_drop_legacy(pb, args, out: TextIO) -> None:
    w = out.write
    edits: list[tuple[str, str, dict, str]] = []  # (collection, id, patch, what)
    removals: list[tuple[str, str]] = []  # (files id, path)

    prof = (pb.list("profile") or [None])[0]
    if prof is None:
        raise CLIError("no profile record")
    data = copy.deepcopy(prof.get("data") or {})
    if not args.force:
        new, proofs, _ = plan_cv(data, pb.list("cv_entries"))
        if new or proofs:
            raise CLIError("the CV does not have the old rows and links yet: run `site cv from-profile --write` "
                           "first (publish is not needed), or give --force")

    w("== profile\n")
    old_mm_name = str((((data.get("homepage_mm") or {}).get("sidebar") or {}).get("name")) or "").strip()
    mm_name = (args.mm_name or "").strip()
    gone = [k for k in ("homepage", "homepage_mm") if k in data]
    for k in gone:
        w(f"profile.data.{k} (whole):\n")
        for line in _summary(k, data[k]):
            w(line + "\n")
        data.pop(k)
    if gone:
        edits.append(("profile", prof["id"], {"data": data}, "profile.data: " + ", ".join(gone)))
    else:
        w("profile: nothing old\n")

    w("== pages\n")
    pages = {p.get("url"): p for p in pb.list("pages") if _live(p)}
    mm = pages.get("/mm/")
    if old_mm_name and mm is not None and str(mm.get("title") or "") != old_mm_name and not mm_name:
        w(f"/mm/ title stays {mm.get('title')!r}; homepage_mm.sidebar.name spells it {old_mm_name!r} "
          f"(--mm-name NAME sets the title)\n")
    if mm_name and mm is not None and str(mm.get("title") or "") != mm_name:
        w(f"/mm/ title: {mm.get('title')!r} -> {mm_name!r} (--mm-name)\n")
        edits.append(("pages", mm["id"], {"title": mm_name}, "/mm/ title"))
    elif mm_name and mm is None:
        raise CLIError("no /mm/ page record for --mm-name")
    for url, keys in PAGE_KEYS.items():
        p = pages.get(url)
        pdata = copy.deepcopy((p or {}).get("data") or {})
        drop = [k for k in keys if k in pdata]
        if not drop:
            continue
        for k in drop:
            w(f"{url} data.{k}: {json.dumps(pdata[k], ensure_ascii=False)}\n")
            if url == "/posts/" and k == "cascade":
                for c in pdata[k] if isinstance(pdata[k], list) else []:
                    d = ((c or {}).get("target") or {}).get("description") if isinstance(c, dict) else None
                    if d:
                        w(f"  the old /posts/ description: {d}\n")
            pdata.pop(k)
        edits.append(("pages", p["id"], {"data": pdata}, f"{url} data: " + ", ".join(drop)))

    w("== settings\n")
    st = (pb.list("settings") or [None])[0]
    sdata = copy.deepcopy((st or {}).get("data") or {})
    if "themes" in sdata:
        themes = sdata.pop("themes")
        names = list(themes) if isinstance(themes, dict) else [
            str(next((t[k] for k in ("id", "name", "label") if t.get(k)), t)) if isinstance(t, dict) else str(t) for t in themes or []]
        w(f"settings.data.themes: {len(names)} themes: {', '.join(names)}\n")
        edits.append(("settings", st["id"], {"data": sdata}, "settings.data: themes"))
    else:
        w("settings: nothing old\n")

    w("== files\n")
    files = {f.get("path"): f for f in pb.list("files") if _live(f)}
    for path in GENERATED_FILES + UNUSED_FILES:
        f = files.get(path)
        if f is None:
            continue
        if path in UNUSED_FILES:
            users = _users_of(pb, path)
            if users:
                w(f"keep {path}: named by {', '.join(users)}\n")
                continue
            w(f"remove {path} (no tile, post or page names it)\n")
        else:
            w(f"remove {path} (each publish writes the file; the stored copy is a stale fallback)\n")
        removals.append((f["id"], path))

    w(f"== schema fields (migration {MIGRATION}, at the PocketBase restart)\n")
    for coll, fields in FIELD_DROPS.items():
        recs = pb.list(coll)
        for fld in fields:
            if not recs or fld not in recs[0]:
                w(f"{coll}.{fld}: gone (the migration ran)\n")
                continue
            vals = [r.get(fld) for r in recs if r.get(fld) not in (None, "", False)]
            shown = sorted({str(v) for v in vals})
            w(f"{coll}.{fld}: {len(vals)} of {len(recs)} records hold a value" + (f": {', '.join(shown)}" if shown else "") + "\n")

    if not edits and not removals:
        w("nothing to drop\n")
        return
    if not args.write:
        w(f"dry run: nothing saved ({len(edits)} edit(s), {len(removals)} file removal(s); --write saves them as pending edits)\n")
        return
    for coll, rid, patch, what in edits:
        write(pb, coll, rid, patch)
        w(f"pending {coll} {rid}: {what}\n")
    for fid, path in removals:
        pb.update("files", fid, {"unpublish": True, "pending": True})
        w(f"files {fid} {path}: removed at the next publish\n")
    w("publish to apply\n")


def _users_of(pb, path: str) -> list[str]:
    """Records whose editable fields or tile settings name `path` (posts, pages, tiles, works)."""
    out = []
    for coll in ("posts", "pages", "tiles", "works", "profile", "settings"):
        for r in pb.list(coll):
            if not _live(r):
                continue
            body = {k: v for k, v in r.items() if k not in ("published", "expand")}
            if path in json.dumps(body, ensure_ascii=False) or path in json.dumps(r.get("published") or {}, ensure_ascii=False):
                out.append(f"{coll} {r.get('url') or r.get('type') or r['id']}")
    return out


def register_cv(s) -> None:
    m = s.add_parser("from-profile", help="move the two old home page roles and the PIN document links onto the CV (2026-12-08)")
    g = m.add_mutually_exclusive_group()
    g.add_argument("--dry-run", action="store_true", help="print what moves (the default)")
    g.add_argument("--write", action="store_true", help="save it as pending edits")
    m.set_defaults(func=cmd_cv_from_profile)


def register_profile(s) -> None:
    m = s.add_parser("drop-legacy", help="remove the old Hugo data: homepage, homepage_mm, themes, page keys, stale files (2026-12-08)")
    g = m.add_mutually_exclusive_group()
    g.add_argument("--dry-run", action="store_true", help="print exactly what goes (the default)")
    g.add_argument("--write", action="store_true", help="save it as pending edits")
    m.add_argument("--force", action="store_true", help="skip the check that `site cv from-profile` ran")
    m.add_argument("--mm-name", metavar="NAME", help="new /mm/ page title (default: the title keeps its spelling)")
    m.set_defaults(func=cmd_drop_legacy)


