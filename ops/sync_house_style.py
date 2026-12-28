#!/usr/bin/env python3
"""Copy the files of the /house-style/ page from house_style into the site (owner request 2026-12-07).

    python3 ops/sync_house_style.py [house-style-dir]

Source: ~/Sandbox/house_style/assets/ (or HTB_HOUSE_STYLE, or the argument). Only the files in MANIFEST
are copied: the images the page shows and the files it offers for download. house_style/private/,
house_style/exports/ and the business cards are never copied. house_style owns these files: never edit
the copies here. A change goes to house_style, then run this script again.

Each copy lands in web/public/house-style/<mark>/<file>: the format folder (svg/, pdf/, png/) is dropped,
so the page links /house-style/lockup/lockup-single-navy.svg. A sync replaces the whole folder.

After the copy the script records house_style's change stamp (stamp/1, tools/STAMP.md):
`tools/stamp.py sync <house_style>/stamp.json stamps/` writes the lock stamps/house-style.json. The publish
check "stamps" (`tools/stamp.py check stamps/`) warns when house_style changed since that lock.
"""
from __future__ import annotations

import os
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEST = ROOT / "web" / "public" / "house-style"
STAMP_TOOL = ROOT / "tools" / "stamp.py"
LOCKS = ROOT / "stamps"
DEFAULT_SRC = Path.home() / "Sandbox" / "house_style"

# Paths under house_style/assets/. Licences (house_style LICENSE): lockup, wordmark and logo all rights
# reserved; mascot and guide figures (colour cards) CC BY 4.0. The mockups show marks: page only.
MANIFEST: tuple[str, ...] = (
    # lockup: header, marks, downloads
    "lockup/svg/lockup-single-navy.svg",
    "lockup/svg/lockup-single-white.svg",
    "lockup/svg/lockup-single-mono-navy.svg",  # top bar on yellow (guide ch. 4: the beak outline, no yellow on yellow)
    "lockup/svg/lockup-stacked-navy.svg",
    "lockup/svg/lockup-stacked-white.svg",
    "lockup/pdf/lockup-single-navy.pdf",
    "lockup/pdf/lockup-stacked-navy.pdf",
    "lockup/png/lockup-single-navy-on-white-2048.png",
    "lockup/png/lockup-stacked-navy-on-white-2048.png",
    # wordmark
    "wordmark/svg/single-navy.svg",
    "wordmark/svg/single-white.svg",
    "wordmark/svg/single-black.svg",
    "wordmark/pdf/single-navy.pdf",
    # logo duck
    "logo/svg/duck-navy.svg",
    "logo/svg/duck-white.svg",
    "logo/svg/duck-mono-navy.svg",  # phone top bar on yellow
    "logo/svg/duck-white-on-navy.svg",
    "logo/pdf/duck-navy.pdf",
    "logo/favicon/icon-512.png",  # JSON-LD logo (search engines prefer a PNG of 112 px or more)
    # mascot
    "mascot/svg/duck.svg",
    # colour
    "guide/colour-cards.svg",
    # in use (chapter 11 mockups)
    "applications/cv.svg",
    "applications/cards.svg",
    "applications/slides.svg",
    "applications/github.svg",
    "applications/email.svg",
)
FORMAT_DIRS = {"svg", "pdf", "png"}


def dest_name(rel: str) -> str:
    """The copy's path under web/public/house-style/: the format folder dropped."""
    parts = rel.split("/")
    return "/".join(p for i, p in enumerate(parts) if not (0 < i < len(parts) - 1 and p in FORMAT_DIRS))



def sync(src: Path, dest: Path = DEST) -> int:
    """Replace dest with fresh copies of the manifest files; stop before any change if one is missing."""
    assets = (src / "assets").resolve()
    gone = [rel for rel in MANIFEST if not (src / "assets" / rel).is_file()]
    if gone:
        raise SystemExit(f"not in {src / 'assets'}: {', '.join(gone)}")
    # a symlink out of assets/ (into private/, say) is refused, not followed
    outside = [rel for rel in MANIFEST if not (src / "assets" / rel).resolve().is_relative_to(assets)]
    if outside:
        raise SystemExit(f"outside {src / 'assets'}: {', '.join(outside)}")
    # copy into a new folder beside dest, then swap: a failure halfway leaves the old copies whole
    tmp = dest.with_name(dest.name + ".new")
    old = dest.with_name(dest.name + ".old")
    for d in (tmp, old):
        if d.exists():
            shutil.rmtree(d)
    try:
        for rel in MANIFEST:
            d = tmp / dest_name(rel)
            d.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src / "assets" / rel, d)
    except BaseException:
        shutil.rmtree(tmp, ignore_errors=True)  # never leave a half folder in web/public/
        raise
    if dest.exists():
        dest.rename(old)
    tmp.rename(dest)
    if old.exists():
        shutil.rmtree(old)
    return len(MANIFEST)


def record_stamp(src: Path, locks: Path = LOCKS) -> None:
    """Write the lock of house_style's stamp (tools/stamp.py sync); stop when the stamp or the tool is missing."""
    stamp = src / "stamp.json"
    if not stamp.is_file():
        raise SystemExit(f"no {stamp}: house_style writes it at each build (stamp/1)")
    if not STAMP_TOOL.is_file():
        raise SystemExit(f"no {STAMP_TOOL.relative_to(ROOT)}: merge main (stamp/1)")
    subprocess.run([sys.executable, str(STAMP_TOOL), "sync", str(stamp), str(locks)], check=True)


def main(argv: list[str], dest: Path = DEST, locks: Path = LOCKS) -> int:
    src = Path(argv[0]).expanduser() if argv else Path(os.environ.get("HTB_HOUSE_STYLE") or DEFAULT_SRC)
    if not (src / "assets").is_dir():
        print(f"house: cannot sync (no {src / 'assets'})")
        return 2
    if not (src / "stamp.json").is_file():  # before any copy: a sync without its lock is not done
        raise SystemExit(f"no {src / 'stamp.json'}: house_style writes it at each build (stamp/1)")
    n = sync(src, dest)
    record_stamp(src, locks)
    print(f"copied {n} files into {dest.relative_to(ROOT) if dest.is_relative_to(ROOT) else dest}")
    return 0

if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
