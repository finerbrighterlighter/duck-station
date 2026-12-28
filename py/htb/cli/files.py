"""site file add LOCAL --as /docs/name.pdf [--replace]
site file list
site file remove /docs/name.pdf"""

from __future__ import annotations

from pathlib import Path

from .common import CLIError, mark_remove, q, table, write


def register(sub) -> None:
    p = sub.add_parser("file", help="public files (PDFs, images) at fixed paths")
    s = p.add_subparsers(dest="action", required=True)
    a = s.add_parser("add", help="upload a file to a public path")
    a.add_argument("local", type=Path)
    a.add_argument("--as", dest="path", required=True, help="public path, e.g. /docs/name.pdf")
    a.add_argument("--replace", action="store_true", help="overwrite a path that is already published")
    a.set_defaults(func=cmd_add)
    ls = s.add_parser("list", help="list public files")
    ls.set_defaults(func=cmd_list)
    rm = s.add_parser("remove", help="mark a live file for removal (or delete a draft)")
    rm.add_argument("path", help="public path, e.g. /docs/name.pdf")
    rm.set_defaults(func=cmd_remove)


def add_file(pb, local: Path, path: str, replace: bool = False) -> dict:
    if not path.startswith("/") or path.endswith("/"):
        raise CLIError(f"--as must be a file path that starts with /, got {path!r}")
    if not local.is_file():
        raise CLIError(f"no such file: {local}")
    rec = pb.find_one("files", f"path = {q(path)}")
    if rec and rec.get("published") is not None and not replace:
        raise CLIError(f"{path} is already published; add --replace to overwrite it")
    return write(pb, "files", rec["id"] if rec else None, {"path": path}, files={"file": local})


def cmd_add(pb, args, out) -> None:
    rec = add_file(pb, args.local, args.path, args.replace)
    out.write(f"pending file {rec['path']} ({rec['id']})\n")


def cmd_list(pb, args, out) -> None:
    rows = []
    for r in pb.list("files", sort="path"):
        st = "leaving" if r.get("unpublish") else ("new" if r.get("published") is None else ("changed" if r.get("pending") else "live"))
        rows.append([r.get("path", ""), st, r.get("id", "")])
    table(out, ["path", "status", "id"], rows)


def cmd_remove(pb, args, out) -> None:
    rec = pb.find_one("files", f"path = {q(args.path)}")
    if rec is None:
        raise CLIError(f"no files record with path {args.path}")
    what = mark_remove(pb, "files", rec)
    out.write(f"{what} file {args.path}\n")
