#!/usr/bin/env python3
"""Contact tile rollout, step 3 (docs/plans/done/2026-12-07-contact-tile.md "Rollout"): the two queued
"Contact me" Text tiles become Contact tiles in the same records, so each keeps its id, its slot
(position, size, span) and its colour, and each stays the successor of its Next stop tile (the Next
stop record names the id; nothing there changes).

    PYTHONPATH=py py/.venv/bin/python ops/contact_tile_rollout.py            dry run (the default): print the plan
    PYTHONPATH=py py/.venv/bin/python ops/contact_tile_rollout.py --write    save it as pending edits (publish to apply)

Each record gets type "Contact" and settings {colour} (the Text keys title, text, heading and link_on
go: the title "Contact me" is the Contact tile's default label). Run it after `site profile
migrate-tile --write`. A second run finds nothing to do.
"""

from __future__ import annotations

import argparse
import json
import sys
from typing import Any, TextIO

# desktop 5 x 1 (after Next stop 7173e5a85ad7376), phone 2 x 1 (after Next stop 72yph4u0m1yfqr3)
QUEUED = ["aj08uli147azre0", "0y2ckxsdyjxhhk7"]


def plan(tiles: list[dict], ids: list[str]) -> tuple[list[tuple[str, dict]], list[str]]:
    """[(id, patch)] for the records to change, and one line per record (what changes, or why not)."""
    by = {t["id"]: t for t in tiles}
    out: list[tuple[str, dict]] = []
    lines: list[str] = []
    for i in ids:
        t = by.get(i)
        if t is None:
            lines.append(f"{i}: not found; skipped")
            continue
        if t.get("type") == "Contact":
            lines.append(f"{i}: a Contact tile already; nothing to do")
            continue
        if t.get("type") != "Text":
            lines.append(f"{i}: a {t.get('type')} tile, not the queued Text tile; skipped")
            continue
        lay = t.get("layout_name") or "desktop"
        s = (t.get("layout") or {}).get(lay) or {}
        before = [p["id"] for p in tiles if p.get("successor") == i]
        settings = {k: v for k, v in (t.get("settings") or {}).items() if k == "colour"}
        title = str((t.get("settings") or {}).get("title") or "").strip()
        if title and title != "Contact me":
            settings["label"] = title
        patch = {"type": "Contact", "settings": settings}
        out.append((i, patch))
        span = s.get("span")
        lines.append(f"{i}: Text -> Contact on the {lay} board; slot kept: position {s.get('position')}, size {s.get('size')}"
                     + (f", span {span.get('cols')}x{span.get('rows')}" if span else "")
                     + f"; settings {json.dumps(settings)}; successor of {', '.join(before) or 'no tile'} (unchanged)")
    return out, lines


def run(pb: Any, write: bool, out: TextIO, ids: list[str] = QUEUED) -> int:
    from htb.cli.common import write as pending
    from htb.cli.tiles import check_options, check_size

    tiles = pb.list("tiles")
    changes, lines = plan(tiles, ids)
    for line in lines:
        out.write(line + "\n")
    for i, patch in changes:
        t = next(x for x in tiles if x["id"] == i)
        check_size("Contact", ((t.get("layout") or {}).get(t.get("layout_name") or "desktop") or {}).get("size") or t.get("size"))
        patch["settings"] = check_options("Contact", patch["settings"])
        out.write(f"  patch {i}: {json.dumps(patch)}\n")
    if not changes:
        out.write("nothing to do\n")
        return 0
    if write:
        for i, patch in changes:
            pending(pb, "tiles", i, patch)
            out.write(f"pending tile {i}: Contact (publish to apply)\n")
    else:
        out.write("dry run: nothing saved (--write saves pending edits)\n")
    return 0


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    g = ap.add_mutually_exclusive_group()
    g.add_argument("--dry-run", action="store_true", help="print the plan (the default)")
    g.add_argument("--write", action="store_true", help="save the plan as pending edits")
    args = ap.parse_args(argv)
    from htb.pbclient import PB

    return run(PB.from_env(), args.write, sys.stdout)


if __name__ == "__main__":
    sys.exit(main())
