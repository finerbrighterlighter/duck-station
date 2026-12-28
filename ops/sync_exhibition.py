#!/usr/bin/env python3
"""Copy the duck_exhibition exhibition into the site at /exhibition/ (owner request 2026-12-09).

    python3 ops/sync_exhibition.py [--build] [board-dir]
Change stamp (stamp/1; spec tools/STAMP.md): after a good copy the script runs
`tools/stamp.py sync <board>/dist/stamp.json stamps/`; the publish check "stamps" checks the lock.

Source: ~/Sandbox/duck_exhibition/dist/ (made by `node tools/build.mjs` in duck_exhibition; --build runs it
first). duck_exhibition owns these files: never edit the copies here. A change goes to duck_exhibition, then
run this script again.

Copies dist/ to web/public/exhibition/ (the old folder is replaced), except the files the page asks
for by a root path (favicons, house-style/, sounds/). The main site serves those at the same paths,
so the script only checks that the bytes are the same, and stops when they are not.
index.html gets the site's visit counter (/js/count-main-v2.js) before </head>.
The home page sends first visits to /exhibition/ (web/src/lib/exhibition-gate.ts).
"""
from __future__ import annotations

import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PUBLIC = ROOT / "web" / "public"
DEST = PUBLIC / "exhibition"
DEFAULT_SRC = Path.home() / "Sandbox" / "duck_exhibition"
STAMP_TOOL = ROOT / "tools" / "stamp.py"
LOCKS = ROOT / "stamps"
# the page loads these from the site root, where htunteza.com has the same files
ROOT_PATHS = ("favicon.ico", "favicon-16x16.png", "favicon-32x32.png", "apple-touch-icon.png", "house-style/", "sounds/",
              # the site's own Atkinson files (2026-12-09): a visitor who goes on to the site has them in the cache
              "fonts/AtkinsonHyperlegibleNext.woff2", "fonts/AtkinsonHyperlegibleMono.woff2",
              "fonts/AtkinsonHyperlegibleNext-OFL.txt", "fonts/AtkinsonHyperlegibleMono-OFL.txt")
# private assets (ops/sync_private_assets.py): the build copies them in, so a worktree or a public
# clone may not have them; a missing one is not an error, other bytes are
PRIVATE = ("sounds/",)


def at_root(rel: str) -> bool:
    return any(rel == p or (p.endswith("/") and rel.startswith(p)) for p in ROOT_PATHS)


COUNT = '<script type="module" src="/js/count-main-v2.js"></script>'


def with_count(html: str) -> str:
    """The page with the site's visit counter (as every page, Base.astro), last in the head."""
    if html.count("</head>") != 1:
        raise SystemExit("duck_exhibition index.html: expected one </head>")
    return html.replace("</head>", f"  {COUNT}\n</head>")


def main(argv: list[str]) -> int:
    build = "--build" in argv
    args = [a for a in argv if a != "--build"]
    board = Path(args[0]).expanduser() if args else DEFAULT_SRC
    if build:
        subprocess.run(["node", "tools/build.mjs"], cwd=board, check=True, stdout=subprocess.DEVNULL)
    src = board / "dist"
    if not (src / "index.html").is_file() or not (src / "stamp.json").is_file():
        raise SystemExit(f"no build in {src}: run `node tools/build.mjs` in {board} (or pass --build)")
    files = sorted(p for p in src.rglob("*") if p.is_file())
    differ = []
    for p in files:
        rel = p.relative_to(src).as_posix()
        if not at_root(rel):
            continue
        site = PUBLIC / rel
        if not site.is_file():
            if not rel.startswith(PRIVATE):
                differ.append(rel)
        elif site.read_bytes() != p.read_bytes():
            differ.append(rel)
    if differ:
        raise SystemExit("the board loads these from the site root, but the site has other bytes there: "
                         + ", ".join(differ) + ". Make them the same (or give the board a relative path).")
    if DEST.exists():
        shutil.rmtree(DEST)
    n = 0
    for p in files:
        rel = p.relative_to(src).as_posix()
        if at_root(rel) or rel == "stamp.json":
            continue
        (DEST / rel).parent.mkdir(parents=True, exist_ok=True)
        if rel == "index.html":
            (DEST / rel).write_text(with_count(p.read_text(encoding="utf-8")), encoding="utf-8")
        else:
            shutil.copy2(p, DEST / rel)
        n += 1
    print(f"copied {n} files to web/public/exhibition/")
    subprocess.run([sys.executable, str(STAMP_TOOL), "sync", str(src / "stamp.json"), str(LOCKS)], check=True)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
