"""Which pending changes must be published (or discarded) together.

    closure(pb, ids)     -> ids plus every pending record they need (sorted)
    dependents(pb, ids)  -> ids plus every pending record that needs them (sorted)
    refusals(pb, ids)    -> [(removing_id, [referrer ids not in ids])]: a selection
                            that removes a record while a pending record left out
                            still references it

"A needs B" (publish A only together with B). Only pending records count: a
published record with no pending change is served from its snapshot.

| A (pending, not Removing) | needs B (pending) when |
|---|---|
| tile with `successor` | the successor tile is a Draft |
| FeaturedPaper tile (or a Works tile with `settings.work`, or a Text tile with `feed: works` and `settings.work`) | its work is a Draft or Removing |
| Photo tile | its `settings.src` file record (`files.path`) is a Draft or Saved |
| work | its `pdf_path` file record (`files.path`) is a Draft or Saved |
| work | an author's researcher (`person` = researcher `key`) is a Draft |
| work | an affiliation key an author uses was added in a Saved researcher edit |
| post | its `translation_of` post is a Draft |
| post or work whose `url` changed | the redirect from the published url, and back |

A Removing record that a pending, not-Removing record still references (tile
`settings.work` or `successor`, post `translation_of`, work author `person`) can
only be published together with that record; closure does not add it, the
publish is refused with the names.

The admin has the same rules in admin/src/screens/Publish/deps.ts. Both are
tested against py/tests/fixtures/deps_cases.json.
"""

from __future__ import annotations

from collections.abc import Iterable

from htb.pbclient import PB

Item = dict  # {"coll": str, "rec": dict}

# Collections whose records the rules read (others never take part).
COLLS = ("tiles", "works", "files", "researchers", "posts", "redirects", "institutions", "pages", "profile")


def _pending(r: dict) -> bool:
    return bool(r.get("pending") or r.get("unpublish"))


def _removing(r: dict) -> bool:
    return bool(r.get("unpublish"))


def _draft(r: dict) -> bool:
    return not _removing(r) and r.get("published") is None


def _saved(r: dict) -> bool:
    return not _removing(r) and r.get("published") is not None


def _aff_keys(affs) -> set[str]:
    out = set()
    for a in affs or []:
        k = a.get("key") if isinstance(a, dict) else a
        if k:
            out.add(str(k))
    return out


def _tile_work(r: dict) -> str:
    s = r.get("settings") or {}
    if not isinstance(s, dict):
        return ""
    if r.get("type") == "FeaturedPaper" or (r.get("type") == "Works" and s.get("work")):
        return str(s.get("work") or "")
    if r.get("type") == "Text" and s.get("feed") == "works":
        return str(s.get("work") or "")
    return ""


def _tile_file(r: dict) -> str:
    """Public path of the image a My photo tile shows ("" for other tiles)."""
    s = r.get("settings") or {}
    if r.get("type") != "MyPhoto" or not isinstance(s, dict) or s.get("source") in ("unsplash", "portrait"):
        return ""
    return str(s.get("src") or "").strip()


def _authors(r: dict) -> list[tuple[str, list[str] | None]]:
    """(person key, affiliation keys or None for the old shape = every affiliation)."""
    out = []
    for a in r.get("authors") or []:
        if not isinstance(a, dict):
            continue
        key = a.get("person") or a.get("id")
        if not key:
            continue
        affs = [str(k) for k in a.get("affiliations") or []] if "person" in a else None
        out.append((str(key), affs))
    return out


def needs(items: Iterable[Item]) -> dict[str, list[str]]:
    """id -> ids it needs. Only pending records take part."""
    items = [it for it in items if _pending(it["rec"])]
    by_id = {it["rec"]["id"]: it for it in items}
    of = lambda coll: [it["rec"] for it in items if it["coll"] == coll]  # noqa: E731
    files_by_path = {str(r.get("path") or "").strip(): r for r in of("files") if r.get("path")}
    people = {str(r["key"]): r for r in of("researchers") if r.get("key")}
    inst_by_key = {str(r["key"]): r for r in of("institutions") if r.get("key")}
    redirects = [r for r in of("redirects") if not _removing(r)]

    out: dict[str, set[str]] = {}

    def add(a: str, b: str) -> None:
        if a != b:
            out.setdefault(a, set()).add(b)

    for it in items:
        coll, r = it["coll"], it["rec"]
        if _removing(r):
            continue
        rid = r["id"]
        if coll == "tiles":
            s = by_id.get(r.get("successor") or "")
            if s and s["coll"] == "tiles" and _draft(s["rec"]):
                add(rid, s["rec"]["id"])
            w = by_id.get(_tile_work(r))
            if w and w["coll"] == "works" and (_draft(w["rec"]) or _removing(w["rec"])):
                add(rid, w["rec"]["id"])
            f = files_by_path.get(_tile_file(r))
            if f and not _removing(f):
                add(rid, f["id"])
        if coll == "works":
            f = files_by_path.get(str(r.get("pdf_path") or "").strip())
            if f and not _removing(f):
                add(rid, f["id"])
            inst = by_id.get(r.get("institution") or "")
            if inst and inst["coll"] == "institutions" and _draft(inst["rec"]):
                add(rid, inst["rec"]["id"])
            for key, used in _authors(r):
                p = people.get(key)
                if not p or _removing(p):
                    continue
                if _draft(p):
                    add(rid, p["id"])
                    continue
                added = _aff_keys(p.get("affiliations")) - _aff_keys((p.get("published") or {}).get("affiliations"))
                if added & (set(used) if used is not None else _aff_keys(p.get("affiliations"))):
                    add(rid, p["id"])
        if coll == "institutions":
            logo = str((r.get("data") or {}).get("logo") or "").strip() if isinstance(r.get("data"), dict) else ""
            if logo:
                for p in (logo, f"/{logo.lstrip('/')}"):
                    f = files_by_path.get(p)
                    if f and not _removing(f):
                        add(rid, f["id"])
        if coll == "pages":
            ikey = str((r.get("data") or {}).get("institution") or "").strip() if isinstance(r.get("data"), dict) else ""
            inst = inst_by_key.get(ikey)
            if inst and _draft(inst):
                add(rid, inst["id"])
        if coll == "profile":
            d = r.get("data") if isinstance(r.get("data"), dict) else {}
            ident = d.get("identity") if isinstance(d.get("identity"), dict) else {}
            picks = d.get("picks") if isinstance(d.get("picks"), dict) else {}
            for p in (ident.get("photo"), picks.get("vcard_photo")):
                f = files_by_path.get(str(p or "").strip())
                if f and not _removing(f):
                    add(rid, f["id"])
        if coll == "posts":
            t = by_id.get(r.get("translation_of") or "")
            if t and t["coll"] == "posts" and _draft(t["rec"]):
                add(rid, t["rec"]["id"])
        if coll in ("works", "posts") and _saved(r):
            old = str((r.get("published") or {}).get("url") or "")
            if old and old != (r.get("url") or ""):
                for d in redirects:
                    if d.get("from") == old:
                        add(rid, d["id"])
                        add(d["id"], rid)
    return {k: sorted(v) for k, v in out.items()}


def _walk(graph: dict[str, list[str]], start: Iterable[str]) -> list[str]:
    seen = set(start)
    todo = list(seen)
    while todo:
        for nxt in graph.get(todo.pop(), []):
            if nxt not in seen:
                seen.add(nxt)
                todo.append(nxt)
    return sorted(seen)


def closure_of(items: Iterable[Item], ids: Iterable[str]) -> list[str]:
    return _walk(needs(items), ids)


def dependents_of(items: Iterable[Item], ids: Iterable[str]) -> list[str]:
    back: dict[str, list[str]] = {}
    for a, bs in needs(items).items():
        for b in bs:
            back.setdefault(b, []).append(a)
    return _walk(back, ids)


def refusals_of(items: Iterable[Item], ids: Iterable[str]) -> list[tuple[str, list[str]]]:
    """Removing records in `ids` that a pending, not-Removing record outside `ids` still references."""
    items = [it for it in items if _pending(it["rec"])]
    chosen = set(ids)
    out = []
    for it in items:
        b = it["rec"]
        if b["id"] not in chosen or not _removing(b):
            continue
        missing = []
        for other in items:
            a = other["rec"]
            if a["id"] in chosen or _removing(a):
                continue
            refs: set[str] = set()
            if other["coll"] == "tiles":
                s = a.get("settings")
                refs = {a.get("successor") or "", str(s.get("work") or "") if isinstance(s, dict) else ""}
            if other["coll"] == "posts":
                refs.add(a.get("translation_of") or "")
            if other["coll"] == "works":
                refs.add(str(a.get("institution") or ""))
            hit = b["id"] in refs
            if other["coll"] == "works" and it["coll"] == "researchers" and b.get("key"):
                hit = hit or any(k == b["key"] for k, _ in _authors(a))
            if other["coll"] == "pages" and it["coll"] == "institutions" and b.get("key"):
                ikey = str((a.get("data") or {}).get("institution") or "").strip() if isinstance(a.get("data"), dict) else ""
                hit = hit or (ikey == b["key"])
            if it["coll"] == "files" and b.get("path"):
                fpath = str(b.get("path") or "").strip()
                if other["coll"] == "works":
                    hit = hit or (str(a.get("pdf_path") or "").strip() == fpath)
                elif other["coll"] == "tiles":
                    hit = hit or (_tile_file(a) == fpath)
                elif other["coll"] == "institutions":
                    logo = str((a.get("data") or {}).get("logo") or "").strip() if isinstance(a.get("data"), dict) else ""
                    hit = hit or (logo in (fpath, fpath.lstrip("/")))
                elif other["coll"] == "profile":
                    d = a.get("data") if isinstance(a.get("data"), dict) else {}
                    ident = d.get("identity") if isinstance(d.get("identity"), dict) else {}
                    picks = d.get("picks") if isinstance(d.get("picks"), dict) else {}
                    hit = hit or (fpath in {str(ident.get("photo") or "").strip(), str(picks.get("vcard_photo") or "").strip()})
            if hit:
                missing.append(a["id"])
        if missing:
            out.append((b["id"], sorted(missing)))
    return sorted(out)


# ------------------------------------------------------------------ PocketBase


def pending_items(pb: PB) -> list[Item]:
    return [{"coll": c, "rec": r} for c in COLLS
            for r in pb.list(c, filter="pending = true || unpublish = true")]


def closure(pb: PB, ids: Iterable[str]) -> list[str]:
    return closure_of(pending_items(pb), ids)


def dependents(pb: PB, ids: Iterable[str]) -> list[str]:
    return dependents_of(pending_items(pb), ids)


def refusals(pb: PB, ids: Iterable[str]) -> list[tuple[str, list[str]]]:
    return refusals_of(pending_items(pb), ids)
