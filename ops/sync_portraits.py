#!/usr/bin/env python3
"""Copy the portrait art the Photo tile uses from the portrait kit (~/Sandbox/portrait_art/kit,
wiki Personal/Portrait_Art.md; docs/plans/done/2026-12-05-portrait-tile.md P1, P2, P6).

    python3 ops/sync_portraits.py [kit-dir]      (default: $HTB_PORTRAIT_KIT, else ~/Sandbox/portrait_art/kit)

The kit's manifest.json is the only source of file names (downstream of the kit, like the
ducks): {portraits: {<name>: {<style>: {<variant>: {file, gzip_kb}}, _viewbox: [w, h], _source}}},
paths relative to the kit. Re-run this script after every kit rebuild. The kit repo is private and holds the real photos, so only the
names in PUBLIC are copied, and only the files the tile uses: for each style in STYLES, the
`transparent` master (navy ink on a light tile) and the `transparent_dark` master (light ink
on a navy tile; a plain colour swap would give a photo negative). Each lands at
web/public/portraits/<style>[-dark]/<name>.svg and admin/public/portraits/... (the admin
board shows the same portrait). The script also writes web/src/lib/portraits.json: one row
per copied portrait (name, aspect = width / height from the manifest's `_viewbox`; a manifest
without it: the SVG's viewBox, read once here), in PUBLIC order, for the build
(lib/portraits.ts) and the admin. Never edit a copied SVG by hand: change the kit, run this again.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
# The public set (owner decision P1). Left out: scrubs, labcoat (work clothes), egg (face
# hidden), shrine, ayutthaya, bench, grass (small figure). Add a name here to publish it.
PUBLIC = ["closeup", "laugh", "hood", "eyes", "pout", "boat", "steps", "calton"]
STYLES = ["engraving", "engraving_bold"]  # P2: engraving on tall and large tiles, bold on small and wide
MASTERS = {"transparent": "", "transparent_dark": "-dark"}
VIEWBOX = re.compile(r'viewBox="\s*0\s+0\s+([0-9.]+)\s+([0-9.]+)\s*"')


def source(kit: Path, portraits: dict, name: str, style: str, master: str) -> Path | None:
    rel = (((portraits.get(name) or {}).get(style) or {}).get(master) or {}).get("file")
    if not isinstance(rel, str):
        return None
    p = (kit / rel).resolve()
    # the manifest names files inside the kit only, and a portrait's files sit in its own folder
    # (<name>/<style>/); anything else could publish a private file under a public name
    return p if p.is_relative_to((kit / name).resolve()) and p.is_file() and p.suffix == ".svg" else None


def aspect(svg: Path) -> float | None:
    m = VIEWBOX.search(svg.read_text(errors="replace")[:2000])
    return round(float(m[1]) / float(m[2]), 4) if m and float(m[2]) > 0 else None


def plan(kit: Path) -> tuple[dict[str, Path], list[dict]]:
    """Files to copy (destination path relative to portraits/ -> source) and the generated list."""
    portraits = json.loads((kit / "manifest.json").read_text())["portraits"]
    files: dict[str, Path] = {}
    listed: list[dict] = []
    for name in PUBLIC:
        found = {f"{style}{suffix}/{name}.svg": source(kit, portraits, name, style, master)
                 for style in STYLES for master, suffix in MASTERS.items()}
        if any(v is None for v in found.values()):
            print(f"skip {name}: the kit lacks a file the tile needs")
            continue
        vb = (portraits.get(name) or {}).get("_viewbox")
        a = (round(float(vb[0]) / float(vb[1]), 4) if isinstance(vb, list) and len(vb) == 2 and float(vb[1]) > 0
             else aspect(found[f"{STYLES[0]}/{name}.svg"]))  # type: ignore[arg-type]
        if a is None:
            print(f"skip {name}: no viewBox")
            continue
        files.update(found)  # type: ignore[arg-type]
        listed.append({"name": name, "aspect": a})
    return files, listed


def default_kit() -> Path:
    return Path(os.environ.get("HTB_PORTRAIT_KIT") or Path.home() / "Sandbox" / "portrait_art" / "kit")


def main(root: Path | None = None) -> int:
    """Copy into `root` (default: this repo). The copies are not in git (.gitignore): the
    public repo carries no portrait art, and ops/sync_private_assets.py runs this at build time."""
    root = root or ROOT
    kit = Path(sys.argv[1]) if len(sys.argv) > 1 else default_kit()
    files, listed = plan(kit)
    for dest in (root / "web" / "public" / "portraits", root / "admin" / "public" / "portraits"):
        # copy into a fresh folder first, swap it in only when every copy worked
        tmp = dest.with_name(dest.name + ".new")
        if tmp.exists():
            shutil.rmtree(tmp)
        tmp.mkdir(parents=True)
        for rel, src in files.items():
            (tmp / rel).parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(src, tmp / rel)
        if dest.exists():
            shutil.rmtree(dest)
        tmp.rename(dest)
    (root / "web" / "src" / "lib").mkdir(parents=True, exist_ok=True)
    (root / "web" / "src" / "lib" / "portraits.json").write_text(json.dumps(listed, indent=1) + "\n")
    print(f"portraits: {len(listed)} of {len(PUBLIC)} public, {len(files)} files each for site and admin, from {kit}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
