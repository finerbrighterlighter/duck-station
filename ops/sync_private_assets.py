#!/usr/bin/env python3
"""Copy the private assets into a code tree. The public repo does not carry them; the build copies them in.

    python3 ops/sync_private_assets.py [dest]      (default dest: this repo)

| Asset | Source | Copies |
|---|---|---|
| Portrait art (all rights reserved) | the portrait kit, $HTB_PORTRAIT_KIT (default ~/Sandbox/portrait_art/kit), through ops/sync_portraits.py | web/public/portraits/, admin/public/portraits/, web/src/lib/portraits.json |
| Thit Sar Shwe Si font (no redistribution licence) | <assets>/fonts/ThitSarShweSi.woff2 | web/public/fonts/, admin/public/fonts/ |
| Duck quack sound (Pixabay Content License) | <assets>/sounds/duck_quack.mp3 | web/public/sounds/ |

<assets> is $HTB_PRIVATE_ASSETS, else private-assets/ in the source repo (gitignored). The source
repo is $HTB_ROOT (the working tree of an export run), else this repo. Every copy is gitignored.

A missing source is not an error: the script prints a note and the build uses its fallback
(the Burmese voice face falls back to Myanmar Tagu, the quack button is silent, the Photo tile
shows no portrait art). When the kit is missing but the source repo already holds synced
portraits (an earlier run), the script copies those.

htb.buildsrc calls install() for every build export, and `npm run build` in admin/ runs this
script first (prebuild). Exit 0 always; the notes go to stdout.
"""
from __future__ import annotations

import importlib.util
import os
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
# source path under <assets> -> destinations relative to the code tree
FILES = {
    "fonts/ThitSarShweSi.woff2": ("web/public/fonts/ThitSarShweSi.woff2", "admin/public/fonts/ThitSarShweSi.woff2"),
    "sounds/duck_quack.mp3": ("web/public/sounds/duck_quack.mp3",),
}
PORTRAIT_PATHS = ("web/public/portraits", "admin/public/portraits", "web/src/lib/portraits.json")


def source_repo() -> Path:
    return Path(os.environ.get("HTB_ROOT") or ROOT)


def assets_dir(repo: Path | None = None) -> Path:
    return Path(os.environ.get("HTB_PRIVATE_ASSETS") or (repo or source_repo()) / "private-assets")


def _copy(src: Path, dst: Path) -> None:
    if src.resolve() == dst.resolve():
        return
    dst.parent.mkdir(parents=True, exist_ok=True)
    if src.is_dir():
        shutil.rmtree(dst, ignore_errors=True)
        shutil.copytree(src, dst)
    else:
        shutil.copyfile(src, dst)


def _portraits(dest: Path, repo: Path) -> str:
    script = dest / "ops" / "sync_portraits.py"
    if not script.is_file():
        script = ROOT / "ops" / "sync_portraits.py"
    spec = importlib.util.spec_from_file_location("sync_portraits", script)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)  # type: ignore[union-attr]
    kit = mod.default_kit()
    if (kit / "manifest.json").is_file():
        argv = sys.argv
        sys.argv = [str(script), str(kit)]
        try:
            mod.main(dest)
        finally:
            sys.argv = argv
        return f"portraits: copied from the kit {kit}"
    if dest.resolve() != repo.resolve() and all((repo / p).exists() for p in PORTRAIT_PATHS):
        for p in PORTRAIT_PATHS:
            _copy(repo / p, dest / p)
        return f"portraits: no kit at {kit}; copied the earlier sync from {repo}"
    return f"portraits: not found (no kit at {kit}); the Photo tile shows no portrait art"


def install(dest: Path, repo: Path | None = None) -> list[str]:
    """Copy every private asset that has a source into the code tree `dest`. Returns one note per asset."""
    dest, repo = Path(dest), Path(repo or source_repo())
    try:
        notes = [_portraits(dest, repo)]
    except Exception as e:  # a broken kit must not stop a publish: no portraits, one note
        notes = [f"portraits: not copied ({type(e).__name__}: {e})"]
    assets = assets_dir(repo)
    for rel, targets in FILES.items():
        src = assets / rel
        if not src.is_file():
            # an older working tree can still hold its copy: use it as the source
            src = next((repo / t for t in targets if (repo / t).is_file()), src)
        if not src.is_file():
            notes.append(f"{rel}: not found in {assets}; the build uses its fallback")
            continue
        for t in targets:
            if (dest / t).parent.parent.is_dir():  # web/public or admin/public exists in this tree
                _copy(src, dest / t)
        notes.append(f"{rel}: copied")
    return notes


def main() -> int:
    dest = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else ROOT
    for line in install(dest):
        print(line)
    return 0


if __name__ == "__main__":
    sys.exit(main())
