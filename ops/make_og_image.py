#!/usr/bin/env python3
"""Build the social share card /general/og_image.webp (owner decision 2026-12-07).

    py/.venv/bin/python ops/make_og_image.py

The card is 1200 x 630: the white single-line lockup on navy, and a small mascot duck in the
bottom right corner: the kit's `white` variant (owner, 2026-12-07: a light duck that sits quietly
on navy; the kit has no flat light style, and the yellow line render reads as a second accent). The duck stays outside the lockup clear space (house_style guide ch. 3:
1 x-height of the wordmark on every side, 0.577 x the lockup height in the lockup files).

Inputs: web/public/house-style/lockup/lockup-single-white.svg (ops/sync_house_style.py) and
web/public/ducks/white.svg (ops/sync_ducks.py). Output: web/public/general/og_image.webp. A file
in web/public wins over the PocketBase `files` record with the same path (integrations/static-files.ts),
so the URL stays /general/og_image.webp (url-inventory.txt). Run it again after a lockup or mascot change.
Needs the resvg command and Pillow (py/.venv).
"""
from __future__ import annotations

import re
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
PUB = ROOT / "web" / "public"
LOCKUP = PUB / "house-style" / "lockup" / "lockup-single-white.svg"
MASCOT = PUB / "ducks" / "white.svg"
OUT = PUB / "general" / "og_image.webp"

W, H = 1200, 630
NAVY = "#00205B"
LOCKUP_W = 720            # px; the guide minimum on screen is 131 px
CLEAR = 481 / 834.401     # clear space / lockup height (the -on-<ground> lockup files)
DUCK = 88                 # px, the mascot box
EDGE = 32                 # px, mascot box to the card edge


def nested(svg: str, x: float, y: float, w: float, h: float) -> str:
    """The SVG file as a nested <svg> element at x, y with size w x h (its viewBox kept)."""
    svg = re.sub(r"<\?xml[^>]*\?>", "", svg).strip()
    m = re.match(r"<svg\b([^>]*)>", svg)
    if not m:
        raise SystemExit("not an SVG file")
    attrs = re.sub(r'\s(?:width|height|x|y)="[^"]*"', "", m.group(1))
    return f'<svg x="{x:.2f}" y="{y:.2f}" width="{w:.2f}" height="{h:.2f}"{attrs}>' + svg[m.end():]


def layout() -> dict[str, float]:
    """Box of the lockup, its clear space and the mascot; fails if the mascot enters the clear space."""
    vb = re.search(r'viewBox="([^"]+)"', LOCKUP.read_text()).group(1).split()
    lh = LOCKUP_W * float(vb[3]) / float(vb[2])
    lx, ly = (W - LOCKUP_W) / 2, (H - lh) / 2
    c = CLEAR * lh
    dx, dy = W - EDGE - DUCK, H - EDGE - DUCK
    if dx < lx + LOCKUP_W + c and dy < ly + lh + c:
        raise SystemExit("the mascot enters the lockup clear space")
    return {"lx": lx, "ly": ly, "lh": lh, "clear": c, "dx": dx, "dy": dy}


def card_svg() -> str:
    b = layout()
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}">'
        f'<rect width="{W}" height="{H}" fill="{NAVY}"/>'
        + nested(LOCKUP.read_text(), b["lx"], b["ly"], LOCKUP_W, b["lh"])
        + nested(MASCOT.read_text(), b["dx"], b["dy"], DUCK, DUCK)
        + "</svg>"
    )


def main() -> int:
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        src, png = Path(tmp) / "card.svg", Path(tmp) / "card.png"
        src.write_text(card_svg())
        subprocess.run(["resvg", "-w", str(W), "-h", str(H), str(src), str(png)], check=True)
        img = Image.open(png).convert("RGB")
        if img.size != (W, H):
            raise SystemExit(f"rendered {img.size}, not {(W, H)}")
        img.save(OUT, "WEBP", quality=90, method=6)
    print(f"{OUT.relative_to(ROOT)}: {OUT.stat().st_size} bytes")
    return 0


if __name__ == "__main__":
    sys.exit(main())
