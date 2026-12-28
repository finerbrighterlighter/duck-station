"""Preview: build the real site with one record's unsaved form, for the admin Preview tab.

    site preview --request var/preview/req-<token>.json --token <token> [--root DIR] [--pb-url URL]

The request file is `{coll, id, collectionId, fields}` (pb/pb_hooks/preview.pb.js
writes it). Steps:
  1. Take var/preview/.lock, then refuse when another preview holds it or a publish
     holds releases/.lock (htb.publish.swap.lock): one build at a time.
  2. `astro build` (htb.publish.run.astro_build) into var/preview/<token>, with
     HTB_PREVIEW_FILE=<request> (web/src/lib/pb.ts shows that record with the form
     fields over its stored fields; every other record shows its published snapshot).
     A stored record's id goes in as the one publish id, with the editor login (from
     editor.env, passed in the build's environment, never in argv): the build reads that
     record and its files as a publish does, also when it was never published. Nothing
     is committed: the preview writes no record.
  3. Point root-absolute links in the HTML and CSS ("/fonts/x", "/_astro/y.css") at
     /api/preview/<token>/. (Astro's `base` option is not used: pages compare their
     URL with the record url.) Links inside scripts stay as they are.
  4. Delete every older preview (only the newest token works).
  5. Print one JSON line: {"path": "<page path>", "ms": <build time>}.
No CV step, no checks, nothing is published. var/ is not in git.
"""

from __future__ import annotations

import json
import os
import re
import shutil
import time
from pathlib import Path

from htb.pbclient import ENV_FILE, PB, read_env
from htb.publish import swap
from htb.publish.checks import ROOT
from htb.publish.run import Plan, astro_build

COLLS = ("posts", "works", "pages")
TOKEN = re.compile(r"^[A-Za-z0-9]{24,64}$")
RECORD_ID = re.compile(r"^[a-z0-9]{15}$")
LOG_KEEP = 5

# attribute values and CSS url() that start with one "/" (not "//", not already under base)
_ATTR = re.compile(r"""(\s(?:href|src|action|poster|data-src|data-href)=)(["'])/(?!/)""")
_SRCSET = re.compile(r"""(\ssrcset=)(["'])([^"']*)\2""")
_CSS_URL = re.compile(r"""(url\(\s*)(["']?)/(?!/)""")


def preview_root(root: Path) -> Path:
    return Path(root) / "var" / "preview"


def read_request(path: Path) -> dict:
    """The request file, checked: coll, id (15 chars or null), fields (object)."""
    from htb.cli.common import CLIError

    try:
        req = json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise CLIError(f"cannot read the preview request: {exc}") from None
    if not isinstance(req, dict) or req.get("coll") not in COLLS:
        raise CLIError(f"coll must be one of {', '.join(COLLS)}")
    rid = req.get("id")
    if rid is not None and not (isinstance(rid, str) and RECORD_ID.match(rid)):
        raise CLIError(f"not a record id: {rid!r}")
    if not isinstance(req.get("fields"), dict):
        raise CLIError("fields must be an object")
    return req


def page_path(req: dict) -> str:
    """The site path of the previewed record (its `url` field), e.g. /posts/x/."""
    from htb.cli.common import CLIError

    url = str(req["fields"].get("url") or "").strip()
    if not url.startswith("/") or ".." in url:
        raise CLIError("this record has no page address (url) yet")
    return url if url.endswith("/") else url + "/"


def rewrite(text: str, base: str, css: bool = False) -> str:
    """Prefix root-absolute links with base ("/x" -> "/api/preview/t/x"). Links that
    already start with base and "//host" links stay as they are (so a second run changes nothing)."""
    skip = base.lstrip("/")

    def one(m: re.Match) -> str:
        rest = m.string[m.end():]
        return m.group(0) if rest.startswith(skip) else m.group(0)[:-1] + base

    if css:
        return _CSS_URL.sub(one, text)
    out = _ATTR.sub(one, text)
    out = _CSS_URL.sub(one, out)  # inline style="background:url(/x)"

    def srcset(m: re.Match) -> str:
        parts = []
        for item in m.group(3).split(","):
            s = item.strip()
            if s.startswith("/") and not s.startswith("//") and not s.startswith(base):
                s = base + s[1:]
            parts.append(s)
        return f"{m.group(1)}{m.group(2)}{', '.join(parts)}{m.group(2)}"

    return _SRCSET.sub(srcset, out)


def rewrite_tree(out: Path, base: str) -> int:
    n = 0
    for path in out.rglob("*"):
        if path.suffix not in (".html", ".css") or not path.is_file():
            continue
        text = path.read_text(encoding="utf-8", errors="surrogateescape")
        new = rewrite(text, base, css=path.suffix == ".css")
        if new != text:
            path.write_text(new, encoding="utf-8", errors="surrogateescape")
            n += 1
    return n


def prune(proot: Path, keep: Path) -> None:
    """Delete every preview folder and request file except `keep`; keep the last logs."""
    for p in proot.iterdir():
        if p == keep or p.name in ("logs", ".lock", "current"):
            continue
        if p.is_dir() and not p.is_symlink() and TOKEN.match(p.name):
            shutil.rmtree(p, ignore_errors=True)
        elif p.is_file() and p.name.startswith("req-") and p.name != f"req-{keep.name}.json":
            p.unlink(missing_ok=True)
    logs = proot / "logs"
    if logs.is_dir():
        for old in sorted(logs.glob("*.log"), key=lambda p: p.stat().st_mtime)[:-LOG_KEEP]:
            old.unlink(missing_ok=True)


def editor_login(pb_url: str | None = None, env_file: Path | None = None) -> PB | None:
    """The editor account from editor.env, pointed at pb_url ($PB_URL, else 127.0.0.1:8090);
    None when the file is missing (the build then reads editor.env itself)."""
    path = Path(env_file or ENV_FILE)
    if not path.is_file():
        return None
    env = read_env(path)
    url = pb_url or os.environ.get("PB_URL") or "http://127.0.0.1:8090"
    return PB(url, env["PB_EDITOR_EMAIL"], env["PB_EDITOR_PASSWORD"])


def build(root: Path, request: Path, token: str, pb_url: str | None = None,
          builder=astro_build, editor: PB | None = None) -> dict:
    """Build the preview; returns {"path", "ms"}. Raises CLIError with plain words.
    `editor` (a PB login) reads the previewed record; see the module docstring."""
    from htb.cli.common import CLIError

    root = Path(root)
    if not TOKEN.match(token):
        raise CLIError("bad token")
    req = read_request(request)
    path = page_path(req)
    proot = preview_root(root)
    proot.mkdir(parents=True, exist_ok=True)
    # the live release is the fallback for stored files PocketBase no longer has (astro_build
    # reads <out>/../current); point it at releases/current
    live = proot / "current"
    if not live.is_symlink():
        live.symlink_to(root / "releases" / "current")
    out = proot / token
    base = f"/api/preview/{token}/"
    start = time.monotonic()
    try:
        with swap.lock(proot):  # own lock first, then the publish lock: never both building
            if swap.held(root / "releases"):
                raise CLIError("busy: a publish is running; try again in a minute")
            shutil.rmtree(out, ignore_errors=True)
            saved = {k: os.environ.get(k) for k in ("HTB_PREVIEW_FILE", "PB_URL", "HTB_PREVIEW_FAST")}
            os.environ["HTB_PREVIEW_FILE"] = str(Path(request).resolve())
            os.environ["HTB_PREVIEW_FAST"] = "1"
            if pb_url:
                os.environ["PB_URL"] = pb_url
            try:
                ids = {req["id"]} if req.get("id") else set()
                builder(out, Plan(raw={}, ids=ids, changes=[], pb=editor if ids else None))
            except Exception as exc:  # noqa: BLE001 - shown to the owner in the admin
                shutil.rmtree(out, ignore_errors=True)
                raise CLIError(f"the site build failed: {exc}") from None
            finally:
                for k, v in saved.items():
                    if v is None:
                        os.environ.pop(k, None)
                    else:
                        os.environ[k] = v
            if not (out / path.lstrip("/") / "index.html").is_file():
                shutil.rmtree(out, ignore_errors=True)
                raise CLIError(f"the build made no page at {path}")
            rewrite_tree(out, base)
            os.utime(out)  # the 30-minute expiry counts from now
            prune(proot, out)
    except swap.Locked:
        raise CLIError("busy: another preview is being built") from None
    return {"path": path, "ms": round((time.monotonic() - start) * 1000)}


# ------------------------------------------------------------------ CLI


def register(sub) -> None:
    p = sub.add_parser("preview", help="build one record's unsaved form into a private preview (admin Preview tab)")
    p.add_argument("--request", required=True, type=Path, help="JSON file {coll, id, collectionId, fields}")
    p.add_argument("--token", required=True, help="preview folder name (24-64 letters or digits)")
    p.add_argument("--root", type=Path, default=ROOT, help="project root (default: this repo)")
    p.add_argument("--pb-url", help="PocketBase address (default: $PB_URL or http://127.0.0.1:8090)")
    p.set_defaults(func=cmd_preview, no_pb=True, from_commit=True)


def cmd_preview(pb, args, out) -> None:
    editor = editor_login(args.pb_url)
    try:
        res = build(args.root, args.request, args.token, args.pb_url, editor=editor)
    finally:
        if editor is not None:
            editor.close()
    out.write(json.dumps(res) + "\n")
