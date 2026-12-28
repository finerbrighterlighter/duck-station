#!/usr/bin/env python3
"""Copy the duck art the site and the admin use from the kit (~/Sandbox/duck_mascot,
wiki Personal/Duck_Mascot.md). The kit's out/manifest.json is the source of file names:
{canvas, lineColours, variants: {<v>: {group, role, tags, files}}}, paths relative to out/.
Never edit a copied SVG by hand: a change goes to the kit, then run this script again
(docs/plans/done/2026-12-04-duck-pass.md).

    python3 ops/sync_ducks.py [kit-dir]

Names below are "<variant>" (the filled duck, files.svg) or "<style>/<variant>" (a line
render of that variant, files.<style>: blueprint = navy lines, blueprint-yellow = yellow
lines). Each lands at web/public/ducks/<name>.svg (and admin/public/ducks/<name>.svg).
A name the kit does not have yet is skipped with a note (lib/duck-map.ts falls through).

Tile duck option (2026-12-04): both folders also get every filled kit duck (a variant with a
`blueprint` render) and its blueprint render, so any duck the owner picks works; the script
writes their list (name, group, role, tags; manifest order) to web/src/lib/kit-ducks.json for
the admin picker and the build check (lib/tile-duck.ts).
More ducks pass (2026-12-04): also each kit duck's blueprint-yellow render (yellow lines), for the
Name tile rules on a navy Name tile (lib/name-rules.ts; the visitor loads one only on a match).
Quack tile (2026-12-05, plan docs/plans/done/2026-12-05-tiles-a.md D13): the manifest's `quack` key names the
quack duck renders; the variants in QUACK go to web/src/assets/quack/ (web/src/pages/ducks/quack-tile/ makes
one symbol file per variant from them),
with quack.json (viewBox, hinge, openDeg, ids; no file list).
Change stamp (stamp/1, 2026-12-07; spec tools/STAMP.md): after a good sync the script runs
`tools/stamp.py sync <kit>/out/stamp.json stamps/`, so stamps/duck-mascot.json records what was copied.
The publish check "stamps" runs `tools/stamp.py check stamps/`.
"""
from __future__ import annotations

import json
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
# the ducks this repo uses, by place (web/src/lib/ducks-used.json; the TS code reads the same file):
# site = loaded as <img> or CSS background only where a duck shows (lib/ducks.ts, lib/duck-map.ts);
# admin = the board look-alike and the admin screens; QUACK = one render per Quack tile colour
USED = json.loads((ROOT / "web" / "src" / "lib" / "ducks-used.json").read_text())
SITE = [n for names in USED["site"].values() for n in names]
ADMIN = [n for names in USED["admin"].values() for n in names]
QUACK = USED["quack"]


def source(out: Path, variants: dict, name: str) -> Path | None:
    style, _, v = name.rpartition("/")
    rel = (variants.get(v) or {}).get("files", {}).get(style or "svg")
    if not isinstance(rel, str):
        return None
    p = (out / rel).resolve()
    # the manifest names files inside out/ only; anything else could publish a private file
    return p if p.is_relative_to(out.resolve()) and p.is_file() else None


def kit_ducks(variants: dict) -> list[str]:
    """The filled kit ducks the tile duck option offers: variants with an svg and a blueprint render."""
    return [v for v, x in variants.items() if all(isinstance((x.get("files") or {}).get(k), str) for k in ("svg", "blueprint"))]


def sync_quack(out: Path, dest: Path) -> int:
    """The quack renders the tile uses (manifest key `quack`), into dest; the count copied."""
    q = json.loads((out / "manifest.json").read_text()).get("quack")
    if not isinstance(q, dict):
        print("skip quack: not in the kit yet")
        return 0
    dest.mkdir(parents=True, exist_ok=True)
    n = 0
    for name in QUACK:
        rel = (q.get("files") or {}).get(name, {}).get("file")
        p = (out / rel).resolve() if isinstance(rel, str) else None
        if p is None or not p.is_relative_to(out.resolve()) or not p.is_file():
            print(f"skip quack {name}: not in the kit yet")
            continue
        shutil.copyfile(p, dest / f"{name}.svg")
        n += 1
    meta = {k: v for k, v in q.items() if k != "files"}
    (dest / "quack.json").write_text(json.dumps(meta, indent=1) + "\n")
    return n


STAMP_TOOL = ROOT / "tools" / "stamp.py"
LOCKS = ROOT / "stamps"


def main() -> int:
    args = sys.argv[1:]
    kit = Path(args[0]) if args else Path.home() / "Sandbox" / "duck_mascot"
    out = kit / "out"
    manifest = json.loads((out / "manifest.json").read_text())
    variants = manifest["variants"]
    every = [n for v in kit_ducks(variants) for n in (v, f"blueprint/{v}", f"blueprint-yellow/{v}")]
    for dest, names in ((ROOT / "web" / "public" / "ducks", SITE), (ROOT / "admin" / "public" / "ducks", ADMIN)):
        names = list(dict.fromkeys([*names, *every]))
        # copy into a fresh folder first, swap it in only when every copy worked
        tmp = dest.with_name(dest.name + ".new")
        if tmp.exists():
            shutil.rmtree(tmp)
        for name in names:
            src = source(out, variants, name)
            if src is None:
                print(f"skip {name}: not in the kit yet")
                continue
            (tmp / name).parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(src, tmp / f"{name}.svg")
        if dest.exists():
            shutil.rmtree(dest)
        tmp.rename(dest)
    # the scroll duck is inlined once per page (Credits, posts): Astro imports it with ?raw
    shutil.copyfile(out / variants["duck"]["files"]["scroll"], ROOT / "web" / "src" / "assets" / "duck-scroll.svg")
    sync_quack(out, ROOT / "web" / "src" / "assets" / "quack")
    listed = [{"name": v, "group": variants[v].get("group", ""), "role": variants[v].get("role", ""), "tags": variants[v].get("tags") or []}
              for v in kit_ducks(variants)]
    (ROOT / "web" / "src" / "lib" / "kit-ducks.json").write_text(json.dumps(listed, indent=1, ensure_ascii=False) + "\n")
    stamp = out / "stamp.json"
    if stamp.is_file():
        subprocess.run([sys.executable, str(STAMP_TOOL), "sync", str(stamp), str(LOCKS)], check=True)
    else:
        print(f"no {stamp}: the kit has no stamp/1 file yet; stamps/ not updated")
    print(f"ducks: {len(SITE)} site, {len(ADMIN)} admin, {len(listed)} kit ducks for tiles, scroll duck, from {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
