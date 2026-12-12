"""site weight: the page weight of the release the main site shows, against the publish budgets.

    site weight [--json] [--release NAME]

Streamline 2026-12-08 (audit C Q7): the Board shows "Home 36.4 of 38 KB" and the post editor the
post's weight from the last release, so the owner sees the headroom before a publish fails.
The numbers are those of the publish check (py/htb/publish/checks.py PAGE_BUDGETS, measured by
ops/page_weight.py: HTML+CSS+JS, gzip -9, KB of 1024 B). Read-only: it reads one release folder.

The release: --release NAME, else releases/current-main (the main site), else releases/current.
JSON: {release, budgets: {home, post, page}, home: {url, bytes}, posts: {url: bytes},
       heaviest_post: {url, bytes}}
"""

from __future__ import annotations

import json
from pathlib import Path

from htb.publish import checks

from .common import CLIError


def release_dir(root: Path, name: str | None = None) -> Path:
    releases = root / "releases"
    if name:
        p = releases / name
    else:
        p = next((releases / n for n in ("current-main", "current") if (releases / n).exists()), releases / "current")
    if not p.is_dir():
        raise CLIError(f"no release folder {p}")
    return p.resolve()


def weights(release: Path) -> dict:
    pw = checks._page_weight()
    posts: dict[str, int] = {}
    for d in sorted((release / "posts").iterdir()) if (release / "posts").is_dir() else []:
        url = f"/posts/{d.name}/"
        if (d / "index.html").is_file() and checks.POST_URL.match(url):
            posts[url] = pw.page(release, url)["total"]
    heaviest = max(posts.items(), key=lambda kv: kv[1], default=("", 0))
    return {
        "release": release.name,
        "budgets": dict(checks.PAGE_BUDGETS),
        "home": {"url": "/", "bytes": pw.page(release, "/")["total"]},
        "posts": posts,
        "heaviest_post": {"url": heaviest[0], "bytes": heaviest[1]},
    }


def register(sub) -> None:
    p = sub.add_parser("weight", help="page weight of the live release against the budgets (read-only)")
    p.add_argument("--json", action="store_true")
    p.add_argument("--release", help="a release folder name (default: the main site's release)")
    p.set_defaults(func=cmd_weight, no_pb=True)


def cmd_weight(pb, args, out) -> None:
    w = weights(release_dir(checks.ROOT, args.release))
    if args.json:
        out.write(json.dumps(w) + "\n")
        return
    kb = lambda n: f"{n / 1024:.1f}"  # noqa: E731
    b = w["budgets"]
    out.write(f"release {w['release']}\n")
    out.write(f"home /: {kb(w['home']['bytes'])} of {b['home']} KB\n")
    if w["heaviest_post"]["url"]:
        out.write(f"heaviest post {w['heaviest_post']['url']}: {kb(w['heaviest_post']['bytes'])} of {b['post']} KB\n")
