"""site url change URL NEW [--force]

A locked URL (url_locked) is refused unless --force. When the old URL is
public (forced or already published), a 301 redirect OLD -> NEW is added."""

from __future__ import annotations

from .common import CLIError, q, write

COLLECTIONS = ["works", "posts", "pages"]


def register(sub) -> None:
    p = sub.add_parser("url", help="record URLs")
    s = p.add_subparsers(dest="action", required=True)
    c = s.add_parser("change", help="move a work, post or page to a new URL")
    c.add_argument("url")
    c.add_argument("new")
    c.add_argument("--force", action="store_true", help="change a locked URL and add a 301 redirect")
    c.set_defaults(func=cmd_change)


def _find(pb, url: str) -> tuple[str, dict] | None:
    for coll in COLLECTIONS:
        rec = pb.find_one(coll, f"url = {q(url)}")
        if rec:
            return coll, rec
    return None


def cmd_change(pb, args, out) -> None:
    if not args.new.startswith("/"):
        raise CLIError("the new URL must start with /")
    if args.new == args.url:
        raise CLIError("the new URL is the same as the old one")
    hit = _find(pb, args.url)
    if hit is None:
        raise CLIError(f"no work, post or page has url {args.url}")
    coll, rec = hit
    if _find(pb, args.new):
        raise CLIError(f"{args.new} is already used")
    if rec.get("url_locked") and not args.force:
        raise CLIError(f"{args.url} is locked (old links point to it); add --force to move it with a 301 redirect")
    write(pb, coll, rec["id"], {"url": args.new})
    out.write(f"pending {coll} url {args.url} -> {args.new}\n")
    if args.force or rec.get("published") is not None:
        existing = pb.find_one("redirects", f"from = {q(args.url)}")
        write(pb, "redirects", existing["id"] if existing else None,
              {"from": args.url, "to": args.new, "code": 301})
        out.write(f"pending redirect 301 {args.url} -> {args.new}\n")
