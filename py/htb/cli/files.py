"""site file add LOCAL --as /docs/name.pdf [--replace]"""

from __future__ import annotations

from pathlib import Path

from .common import CLIError, q, write


def register(sub) -> None:
    p = sub.add_parser("file", help="public files (PDFs, images) at fixed paths")
    s = p.add_subparsers(dest="action", required=True)
    a = s.add_parser("add", help="upload a file to a public path")
    a.add_argument("local", type=Path)
    a.add_argument("--as", dest="path", required=True, help="public path, e.g. /docs/name.pdf")
    a.add_argument("--replace", action="store_true", help="overwrite a path that is already published")
    a.set_defaults(func=cmd_add)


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
