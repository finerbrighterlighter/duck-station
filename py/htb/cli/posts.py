"""site post new FILE.md [--mm FILE.mm.md] [--kind essay] [--slug S]
site post edit URL [--body FILE.md] [--set k=v ...]"""

from __future__ import annotations

import datetime as dt
import re
from pathlib import Path

import frontmatter

from .common import CLIError, apply_sets, by_url, mark_remove, pb_date, q, table, write

KINDS = ["essay", "conference", "journal_club", "tool", "paper", "life"]
IMG_REF = re.compile(r"""!\[[^\]]*\]\(\s*<?([^)\s>]+)>?|src=["']([^"']+)["']""")


def register(sub) -> None:
    p = sub.add_parser("post", help="posts")
    s = p.add_subparsers(dest="action", required=True)
    n = s.add_parser("new", help="new post draft from a Markdown file with front matter")
    n.add_argument("file", type=Path)
    n.add_argument("--mm", type=Path, help="Burmese translation (Markdown file)")
    n.add_argument("--kind", choices=KINDS)
    n.add_argument("--slug")
    n.set_defaults(func=cmd_new)
    e = s.add_parser("edit", help="change a post")
    e.add_argument("url")
    e.add_argument("--body", type=Path, help="replace the body (front matter in the file is ignored)")
    e.add_argument("--set", action="append", metavar="KEY=VALUE", default=[])
    e.set_defaults(func=cmd_edit)
    ls = s.add_parser("list", help="list posts")
    ls.set_defaults(func=cmd_list)
    rm = s.add_parser("remove", help="mark a live post for removal (or delete a draft)")
    rm.add_argument("url")
    rm.set_defaults(func=cmd_remove)


def _load(path: Path) -> frontmatter.Post:
    if not path.is_file():
        raise CLIError(f"no such file: {path}")
    return frontmatter.load(path)


def _slug_from(path: Path) -> str:
    stem = path.name.split(".")[0]
    return path.parent.name if stem == "index" else stem


def _date(v) -> str | None:
    if v is None or v == "":
        return None
    if isinstance(v, dt.datetime):
        v = v.date()
    if isinstance(v, dt.date):
        return pb_date(v.isoformat())
    return pb_date(str(v)[:10])


def _images(md_path: Path, body: str, extra: tuple[str, ...] = ()) -> dict[str, Path]:
    """Local image references, as the author wrote them -> file next to the Markdown."""
    found: dict[str, Path] = {}
    refs = [m.group(1) or m.group(2) for m in IMG_REF.finditer(body)] + [r for r in extra if r]
    for ref in refs:
        if re.match(r"^[a-z]+:|^/", ref) or ref in found:
            continue
        p = (md_path.parent / ref).resolve()
        if p.is_file():
            found[ref] = p
    return found


def _upload(pb, rec: dict, refs: dict[str, Path]) -> tuple[dict, dict[str, str]]:
    """Append each file to posts.images, one at a time; return the record and
    ref -> stored name (PocketBase renames uploads), as the importer and Duplicate do."""
    stored: dict[Path, str] = {}
    names: dict[str, str] = {}
    for ref, path in refs.items():
        if path not in stored:
            before = set(rec.get("images") or [])
            rec = write(pb, "posts", rec["id"], {}, files={"images+": path})
            stored[path] = next(n for n in rec["images"] if n not in before)
        names[ref] = stored[path]
    return rec, names


def _point_at(body: str, names: dict[str, str]) -> str:
    """Point image references at the stored names (same rewrite as the admin Duplicate)."""
    for ref, st in names.items():
        body = body.replace(f"]({ref}", f"]({st}").replace(f'src="{ref}"', f'src="{st}"')
    return body


def _fields(post: frontmatter.Post, md_path: Path) -> tuple[dict, dict | None]:
    m = post.metadata
    data = {"body": post.content}
    for key in ("title", "short_title", "summary"):
        if m.get(key):
            data[key] = str(m[key])
    if m.get("description") and "summary" not in data:
        data["summary"] = str(m["description"])
    if (d := _date(m.get("date"))) is not None:
        data["date"] = d
    if "math" in m:
        data["math"] = bool(m["math"])
    if "private" in m:
        data["private"] = bool(m["private"])
    for key in ("company", "cover_alt"):
        if m.get(key):
            data[key] = str(m[key])
    return data


def _save_with_images(pb, rec_id: str | None, data: dict, md_path: Path, cover: str = "") -> dict:
    """Write the record, upload its local images, then point body and cover at the stored names."""
    rec = write(pb, "posts", rec_id, data)
    rec, names = _upload(pb, rec, _images(md_path, data.get("body", ""), (cover,)))
    patch = {}
    if names and "body" in data:
        patch["body"] = _point_at(data["body"], names)
    if cover:
        patch["cover"] = names.get(cover, cover)
    return write(pb, "posts", rec["id"], patch) if patch else rec


def cmd_new(pb, args, out) -> None:
    en = _load(args.file)
    slug = args.slug or en.metadata.get("slug") or _slug_from(args.file)
    if not re.fullmatch(r"[A-Za-z0-9_-]+", slug):
        raise CLIError(f"slug may hold only letters, digits, _ and -; got {slug!r}")
    kind = args.kind or en.metadata.get("kind") or "essay"
    if kind not in KINDS:
        raise CLIError(f"kind must be one of {', '.join(KINDS)}")
    url = f"/posts/{slug}/"
    mm_url = f"/mm/posts/{slug}/"
    for u in [url] + ([mm_url] if args.mm else []):
        if pb.find_one("posts", f"url = {q(u)}"):
            raise CLIError(f"{u} is already used by another post")
    mm = _load(args.mm) if args.mm else None

    data = _fields(en, args.file)
    if "title" not in data:
        raise CLIError(f"{args.file} has no title in its front matter")
    data.update({"slug": slug, "url": url, "kind": kind, "lang": "en"})
    rec = _save_with_images(pb, None, data, args.file, str(en.metadata.get("image") or ""))
    out.write(f"pending post {rec['id']}: {url}\n")
    if mm is not None:
        mdata = _fields(mm, args.mm)
        mdata.setdefault("title", data["title"])
        mdata.update({"slug": slug, "url": mm_url, "kind": kind, "lang": "mm", "translation_of": rec["id"]})
        mrec = _save_with_images(pb, None, mdata, args.mm, str(mm.metadata.get("image") or ""))
        out.write(f"pending post {mrec['id']}: {mm_url}\n")


def cmd_edit(pb, args, out) -> None:
    rec = by_url(pb, "posts", args.url)
    patch = apply_sets("posts", rec, args.set)
    if args.body:
        patch["body"] = _load(args.body).content
    if not patch:
        raise CLIError("nothing to change; give --body or --set key=value")
    if "kind" in patch and patch["kind"] not in KINDS:
        raise CLIError(f"kind must be one of {', '.join(KINDS)}")
    if args.body:
        _save_with_images(pb, rec["id"], patch, args.body)  # appends the body's local images
    else:
        write(pb, "posts", rec["id"], patch)
    out.write(f"pending post {args.url}: {', '.join(sorted(patch))}\n")


def cmd_list(pb, args, out) -> None:
    rows = []
    for r in pb.list("posts", sort="-date,title"):
        st = "leaving" if r.get("unpublish") else ("new" if r.get("published") is None else ("changed" if r.get("pending") else "live"))
        rows.append([r.get("lang", ""), (r.get("date") or "")[:10], r.get("url", ""), st, r.get("title", "")])
    table(out, ["lang", "date", "url", "status", "title"], rows)


def cmd_remove(pb, args, out) -> None:
    rec = by_url(pb, "posts", args.url)
    what = mark_remove(pb, "posts", rec)
    out.write(f"{what} post {args.url}\n")
