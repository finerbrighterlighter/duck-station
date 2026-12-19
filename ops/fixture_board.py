#!/usr/bin/env python3
"""Fixture board (streamline plan, Phase 0): a fixtures folder whose home board places EVERY tile
type, at every size and every view, on the desktop AND the phone layout.

    python3 ops/fixture_board.py OUT_DIR [--src web/test/fixtures]

compare_dist proves a refactor only for the tiles a build draws. The live board places 13 types;
`ops/compare_dist.py --source fixtures` builds this board instead, so a refactor of a tile that is
not on the live board (Works, Posts, Clock, Cities, Countdown, Daylight, TopArtist, Photos, ...)
gets a byte proof too.

What it writes (a copy of --src with these changes; the checked-in fixtures are never changed):
  - tiles.json: one record per type x size x view x layout. Each record belongs to one layout
    (`layout_name`), as the live records do. The colour turns through yellow, navy, light and white,
    so each type meets several colours. Positions follow the registry order.
  - settings.json: Based in with the move to Trondheim, two watches, two words (the Tiles A data).
  - profile.json: the owner's work contacts and the Contact tile pick (web/test/contact-fixtures.ts).
  - pages.json: a donation count on /blood/.
The output is deterministic: the same --src gives the same bytes.
"""

from __future__ import annotations

import argparse
import json
import shutil
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
REGISTRY = REPO / "web" / "src" / "components" / "tiles" / "registry.json"
COLOURS = ("yellow", "navy", "light", "white")
LAYOUTS = ("desktop", "phone")
PUBLISHED_AT = "2026-12-03 00:00:00.000Z"

# settings a type needs to draw something (all other settings take the registry defaults)
NEEDS: dict[str, dict] = {
    "Text": {"title": "Fixture title", "text": "A fixture Text tile with a [link](/works/) and **bold** words."},
    "NextStop": {"place": "TRONDHEIM", "when": "JAN 2027", "status": "Boarding soon"},
    "Countdown": {"date": "2027-01-19", "label": "Move"},
    "MyPhoto": {"src": "/docs/home/me.webp", "alt": "A fixture photo", "focus": "50% 50%"},
    "Unsplash": {"source": "unsplash", "focus": "50% 50%"},
    "Listening": {"source": "listenbrainz", "user": "fixture", "fallback": "https://music.htunteza.com"},
    "WorkingOn": {"text": "FIXTURES"},
    "WorkHours": {"label": "{city}"},
}

# WORK_CONTACTS and MIGRATED_TILE of web/test/contact-fixtures.ts
WORK_CONTACTS = [
    {"id": "em1", "kind": "email", "label": "Work", "value": "htun.tez@mahidol.ac.th"},
    {"id": "ph1", "kind": "phone", "label": "Work", "value": "+6622010833", "display": "+66 2 201 0833"},
    {"id": "ad1", "kind": "address", "label": "Work", "parts": {
        "building": "4th Floor, Sukho Place Building", "street": "Sukhothai Road", "district": "Dusit",
        "city": "Bangkok", "postcode": "10300", "country": "Thailand"}},
    {"id": "ln2", "kind": "link", "label": "Work site", "value": "ceb-rama.org", "href": "https://www.rama.mahidol.ac.th/ceb/"},
]
TILE_PICK = {"email": "em1", "phone": "ph1", "address": "ad1", "links": ["ln2"]}


def views_of(spec: dict) -> tuple[str | None, list[str]]:
    """The view setting of a type (key, values), or (None, [""]) when the type has one look."""
    for s in spec.get("schema", []):
        if s.get("kind") == "view":
            return s["key"], [o["value"] for o in s.get("options", [])]
    return None, [""]


def rid(n: int) -> str:
    """A 15-character record id: 'fxb' + layout-free counter (lowercase letters and digits)."""
    return f"fxb{n:012d}"


def board(registry: dict, works: list[dict]) -> list[dict]:
    paper = next((w["id"] for w in works if (w.get("published") or {}).get("doi")), works[0]["id"] if works else "")
    out: list[dict] = []
    n = 0
    for layout in LAYOUTS:
        pos = 0
        for type_, spec in registry.items():
            key, views = views_of(spec)
            for size in spec["sizes"]:
                for view in views:
                    n += 1
                    pos += 1
                    settings = {"colour": COLOURS[(pos - 1) % len(COLOURS)], **NEEDS.get(type_, {})}
                    if type_ == "FeaturedPaper":
                        settings["work"] = paper
                    if key:
                        settings[key] = view
                    fields = {
                        "type": type_, "size": size, "position": pos, "settings": settings,
                        "layout_name": layout, "layout": {layout: {"position": pos, "size": size}},
                        "label_mm": "", "i18n": None, "pair": "", "show_from": "", "show_until": "", "successor": "",
                    }
                    out.append({"id": rid(n), "collectionId": "pbc_tiles", "collectionName": "tiles",
                                "published": fields, "published_at": PUBLISHED_AT})
    return out


def write(dest: Path, name: str, value) -> None:
    (dest / name).write_text(json.dumps(value, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


def make(dest: Path, src: Path) -> Path:
    if dest.exists():
        shutil.rmtree(dest)
    shutil.copytree(src, dest)
    read = lambda f: json.loads((dest / f).read_text(encoding="utf-8"))  # noqa: E731
    registry = json.loads(REGISTRY.read_text(encoding="utf-8"))
    write(dest, "tiles.json", board(registry, read("works.json")))

    settings = read("settings.json")
    d = settings[0]["published"]["data"]
    d.setdefault("based_in", {"zone": "Asia/Bangkok", "city": "Bangkok",
                              "moves": [{"from": "2027-01-19", "zone": "Europe/Oslo", "city": "Trondheim"}]})
    d["watches"] = [{"name": "Seiko 5", "movement": "automatic"}, {"name": "Casio F-91W", "movement": "quartz"}]
    d["words"] = [{"word": "Å", "ipa": "/oː/", "gloss": "vowel"}, {"word": "Ø", "ipa": "/øː/", "gloss": "vowel"}]
    settings[0]["data"] = d
    write(dest, "settings.json", settings)

    profile = read("profile.json")
    pd = profile[0]["published"]["data"]
    ids = {c["id"] for c in WORK_CONTACTS}
    pd["contacts"] = WORK_CONTACTS + [c for c in pd.get("contacts", []) if c.get("id") not in ids]
    pd["picks"] = {**(pd.get("picks") or {}), "tile": TILE_PICK}
    if "data" in profile[0]:
        profile[0]["data"] = pd
    write(dest, "profile.json", profile)

    pages = read("pages.json")
    for p in pages:
        pub = p.get("published") or {}
        if pub.get("url") == "/blood/":
            pub.setdefault("data", {}).setdefault("blood", {})["donations"] = {"count": 18, "last": "2026-11-12", "gap_days": 90}
    write(dest, "pages.json", pages)
    return dest


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("out", type=Path)
    ap.add_argument("--src", type=Path, default=REPO / "web" / "test" / "fixtures")
    a = ap.parse_args(argv)
    make(a.out, a.src)
    tiles = json.loads((a.out / "tiles.json").read_text(encoding="utf-8"))
    print(f"fixture board: {len(tiles)} tiles ({len(tiles) // 2} per layout) in {a.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
