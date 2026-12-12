"""site cv add SECTION --set k=v ... | edit ID --set k=v ... | remove ID
site cv from-profile [--dry-run | --write]   (htb.cli.legacy: the old home page rows and PIN links)

Keys other than `section` and `order` go into the entry's `fields` JSON."""

from __future__ import annotations

from . import legacy
from .common import CLIError, apply_sets, get, write

SECTIONS = ["interests", "education", "experience", "projects", "skills", "awards", "additional"]


def register(sub) -> None:
    p = sub.add_parser("cv", help="CV entries")
    s = p.add_subparsers(dest="action", required=True)
    a = s.add_parser("add", help="new CV entry (placed last in its section unless --order)")
    a.add_argument("section", choices=SECTIONS)
    a.add_argument("--order", type=int)
    a.add_argument("--set", action="append", metavar="KEY=VALUE", default=[])
    a.set_defaults(func=cmd_add)
    e = s.add_parser("edit", help="change a CV entry")
    e.add_argument("id")
    e.add_argument("--set", action="append", metavar="KEY=VALUE", default=[])
    e.set_defaults(func=cmd_edit)
    r = s.add_parser("remove", help="drop a CV entry at the next publish")
    r.add_argument("id")
    r.set_defaults(func=cmd_remove)
    legacy.register_cv(s)


def cmd_add(pb, args, out) -> None:
    patch = apply_sets("cv_entries", {}, args.set, default_json="fields")
    if not patch.get("fields"):
        raise CLIError("give the entry's fields with --set key=value")
    if args.order is None:
        same = pb.list("cv_entries", filter=f'section = "{args.section}"')
        args.order = max((r.get("order") or 0 for r in same), default=0) + 1
    patch.update({"section": args.section, "order": args.order})
    rec = write(pb, "cv_entries", None, patch)
    out.write(f"pending cv entry {rec['id']} ({args.section}, order {args.order})\n")


def cmd_edit(pb, args, out) -> None:
    rec = get(pb, "cv_entries", args.id)
    patch = apply_sets("cv_entries", rec, args.set, default_json="fields")
    if not patch:
        raise CLIError("nothing to change; give --set key=value")
    if "section" in patch and patch["section"] not in SECTIONS:
        raise CLIError(f"section must be one of {', '.join(SECTIONS)}")
    write(pb, "cv_entries", rec["id"], patch)
    out.write(f"pending cv entry {rec['id']}: {', '.join(sorted(patch))}\n")


def cmd_remove(pb, args, out) -> None:
    rec = get(pb, "cv_entries", args.id)
    pb.update("cv_entries", rec["id"], {"unpublish": True, "pending": True})
    out.write(f"cv entry {rec['id']} will be removed at the next publish\n")
