#!/usr/bin/env python3
"""Copy the duck screensaver showcase from duck_screens into the site (owner request 2026-12-06).

    python3 ops/sync_screens.py [--build] [saver-dir]
Change stamp (stamp/1, 2026-12-07; spec tools/STAMP.md): after a good copy the script runs
`tools/stamp.py sync <saver>/web/animation/stamp.json stamps/`; the publish check "stamps" checks the locks.

Source: ~/Sandbox/duck_screens/saver/web/ (made by `python3 build_web.py` in saver/; --build runs it
first). The duck_screens side owns these files: never edit the copies here. A change goes to
duck_screens, then run this script again.

Copies:
  saver/web/animation.html  -> web/public/animation.html
  saver/web/animation/      -> web/public/animation/   (the old folder is replaced)

The page starts with one inline script. The site's CSP allows no inline script, so /animation.html
gets its own CSP in web/public/_headers that allows exactly that script by its SHA-256 hash. This
script rewrites the hash between the markers `# animation-csp-begin` and `# animation-csp-end`, and
stops if the page has more than one inline script (then the CSP needs a new look).
"""
from __future__ import annotations

import base64
import hashlib
import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PUBLIC = ROOT / "web" / "public"
HEADERS = PUBLIC / "_headers"
DEFAULT_SRC = Path.home() / "Sandbox" / "duck_screens" / "saver"
INLINE = re.compile(r"<script>(.*?)</script>", re.S)
BLOCK = re.compile(r"(# animation-csp-begin\n)(.*?)(# animation-csp-end\n)", re.S)


def inline_hash(html: str) -> str:
    """The CSP source for the page's one inline script ('sha256-<base64>')."""
    found = INLINE.findall(html)
    if len(found) != 1:
        raise SystemExit(f"animation.html has {len(found)} inline scripts; expected 1. Check the CSP by hand.")
    return "'sha256-" + base64.b64encode(hashlib.sha256(found[0].encode("utf-8")).digest()).decode() + "'"


def csp_block(h: str) -> str:
    csp = ("default-src 'self'; script-src 'self' " + h + "; style-src 'self' 'unsafe-inline'; "
           "img-src 'self' data: blob:; font-src 'self'; media-src 'self'; connect-src 'self'; "
           "object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'self'")
    # Cloudflare's html_handling redirects /animation.html to /animation (307), which serves the
    # file: both paths get the rule.
    rule = ("  ! Content-Security-Policy\n"
            f"  Content-Security-Policy: {csp}\n"
            "  Cache-Control: public, max-age=3600\n")
    return f"/animation\n{rule}\n/animation.html\n{rule}\n/animation/*\n  Cache-Control: public, max-age=3600\n"


STAMP_TOOL = ROOT / "tools" / "stamp.py"
LOCKS = ROOT / "stamps"


def main(argv: list[str]) -> int:
    build = "--build" in argv
    args = [a for a in argv if a != "--build"]
    saver = Path(args[0]).expanduser() if args else DEFAULT_SRC
    if build:
        subprocess.run([sys.executable, "build_web.py"], cwd=saver, check=True)
    src = saver / "web"
    page, folder = src / "animation.html", src / "animation"
    if not page.is_file() or not (folder / "assets.js").is_file():
        raise SystemExit(f"no build in {src}: run `python3 build_web.py` in {saver} (or pass --build)")
    html = page.read_text(encoding="utf-8")
    h = inline_hash(html)
    dest = PUBLIC / "animation"
    if dest.exists():
        shutil.rmtree(dest)
    shutil.copytree(folder, dest)
    shutil.copy2(page, PUBLIC / "animation.html")
    text = HEADERS.read_text(encoding="utf-8")
    if not BLOCK.search(text):
        raise SystemExit("web/public/_headers has no # animation-csp-begin/end block")
    HEADERS.write_text(BLOCK.sub(lambda m: m.group(1) + csp_block(h) + m.group(3), text), encoding="utf-8")
    n = sum(1 for _ in dest.rglob("*") if _.is_file())
    print(f"copied animation.html and {n} files under animation/; inline script {h}")
    stamp = folder / "stamp.json"
    if stamp.is_file():
        subprocess.run([sys.executable, str(STAMP_TOOL), "sync", str(stamp), str(LOCKS)], check=True)
    else:
        print(f"no {stamp}: the saver has no stamp/1 file yet; stamps/ not updated")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
