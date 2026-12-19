"""site status: every pending record and what publishing it would do."""

from __future__ import annotations

from .common import table

COLLECTIONS = ["works", "posts", "pages", "cv_entries", "tiles", "files", "redirects",
               "blood_centres", "institutions", "researchers", "profile", "settings"]


def register(sub) -> None:
    p = sub.add_parser("status", help="list pending records")
    p.set_defaults(func=cmd_status)


def name_of(coll: str, r: dict) -> str:
    for key in ("url", "path"):
        if r.get(key):
            return r[key]
    if coll == "redirects":
        return f"{r.get('from')} -> {r.get('to')}"
    if coll == "tiles":
        return f"{r.get('type')}#{r['id']}"
    if coll == "cv_entries":
        f = r.get("fields") or {}
        label = next((str(v) for v in f.values() if isinstance(v, str) and v), "")
        return f"{r.get('section')}#{r['id']} {label[:40]}".rstrip()
    return r.get("title") or r.get("name") or f"{coll}#{r['id']}"


def kind_of(r: dict) -> str:
    if r.get("unpublish"):
        return "unpublish"
    return "new" if r.get("published") is None else "edited"


def cmd_status(pb, args, out) -> None:
    rows = []
    for coll in COLLECTIONS:
        for r in pb.list(coll, filter="pending = true || unpublish = true", sort="created"):
            rows.append([coll, name_of(coll, r), kind_of(r)])
    if not rows:
        out.write("nothing pending\n")
        return
    table(out, ["collection", "record", "change"], rows)
    out.write(f"{len(rows)} pending\n")
