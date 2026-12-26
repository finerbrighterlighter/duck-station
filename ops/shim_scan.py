#!/usr/bin/env python3
"""Migration shim scan (streamline plan 2026-12-08, Phase 4; audit A-F4). READ-ONLY.

    python3 ops/shim_scan.py [--db PATH] [--json] [--examples]

Each migration shim in the code reads an older stored shape. This script counts, per shim, the
records that still have that shape:
  live      the record fields as they are now, and the `published` snapshot of each record
  versions  every snapshot in the `versions` collection (the admin History and restore read them)
A shim with 0 in both columns has no data left that needs it, so its code can go.

The database is only read: a `mode=ro` connection is copied into memory with the SQLite backup
API, and the scan runs on that copy. Nothing is written anywhere.
--db: default pb/pb_data/data.db of the main checkout (a worktree has none of its own).
--examples: also print up to 3 record ids per hit (no values).
Exit 0 always (a report, not a check).
"""

from __future__ import annotations

import argparse
import json
import sqlite3
import subprocess
import sys
from pathlib import Path
from typing import Any, Callable

REPO = Path(__file__).resolve().parents[1]


def main_checkout() -> Path:
    """The main checkout: REPO itself, or for a git worktree the folder that holds the common .git."""
    try:
        common = subprocess.run(["git", "-C", str(REPO), "rev-parse", "--path-format=absolute", "--git-common-dir"],
                                capture_output=True, text=True, check=True).stdout.strip()
        return Path(common).parent if common else REPO
    except (OSError, subprocess.CalledProcessError):
        return REPO


def default_db() -> Path:
    here = REPO / "pb" / "pb_data" / "data.db"
    return here if here.is_file() else main_checkout() / "pb" / "pb_data" / "data.db"


def snapshot(db: Path) -> sqlite3.Connection:
    """An in-memory copy of the database, made through a read-only connection."""
    src = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
    try:
        dst = sqlite3.connect(":memory:")
        src.backup(dst)
    finally:
        src.close()
    dst.row_factory = sqlite3.Row
    return dst


# ------------------------------------------------------------------ helpers

def js(v: Any) -> Any:
    """A PocketBase JSON column as Python (text → value; bad JSON → None)."""
    if isinstance(v, (bytes, str)):
        s = v.decode() if isinstance(v, bytes) else v
        if not s.strip():
            return None
        try:
            return json.loads(s)
        except ValueError:
            return None
    return v


def looks_json(v: Any) -> bool:
    """A JSON object or list column (PocketBase stores them as text); plain text stays text."""
    return isinstance(v, str) and v.lstrip()[:1] in ("{", "[")


def d(v: Any) -> dict:
    return v if isinstance(v, dict) else {}


def lst(v: Any) -> list:
    return v if isinstance(v, list) else []


def text(v: Any) -> str:
    return "" if v is None else str(v).strip()


ZONE_KEYS = {
    "Clock": [("zone", "timezone"), ("offset_from", "")],
    "Cities": [(f"zone{n}", f"timezone{n}") for n in (1, 2, 3)],
    "Daylight": [("zone", "timezone")],
    "WorkHours": [("zone", "timezone")],
}
LEGACY_ZONES = {"yangon", "bangkok", "trondheim", "oslo", "utc"}


def old_zone(t: dict) -> bool:
    keys = ZONE_KEYS.get(t.get("type"))
    s = d(t.get("settings"))
    if not keys:
        return False
    for zk, tk in keys:
        raw = text(s.get(zk))
        if raw in LEGACY_ZONES or raw == "other":
            return True
        if tk and tk in s:
            return True
    return False


# ------------------------------------------------------------------ the shims
# (id, collection, what the code reads, where, predicate on one record dict)

Shim = tuple[str, str, str, str, Callable[[dict], bool]]

SHIMS: list[Shim] = [
    # an old key that the current field covers (1700000045 added it) needs no reader
    ("tile-i18n-legacy", "tiles", "label_mm, settings.title_my / text_my and no i18n.mm (migrations 1700000026, 1700000045)",
     "lib/tile-i18n.ts legacyMm, legacyToI18n; label_mm params",
     lambda t: (bool(text(t.get("label_mm"))) or bool(text(d(t.get("settings")).get("title_my")))
                or bool(text(d(t.get("settings")).get("text_my")))) and not isinstance(d(t.get("i18n")).get("mm"), dict)),
    ("photo-type", "tiles", 'type "Photo" (migration 1700000030)',
     "lib/photo-type.ts isPhotoType, fromLegacyPhoto, photoInstant",
     lambda t: t.get("type") == "Photo"),
    ("legacy-paper", "tiles", "Works tile with settings.work",
     "lib/tiles.ts isLegacyPaper; Tile.astro; TileView.tsx; layout.ts",
     lambda t: t.get("type") == "Works" and bool(d(t.get("settings")).get("work"))),
    ("zone-presets", "tiles", 'zone preset (bangkok, ...), "other", timezone* keys (migration 1700000021)',
     "tile-options.ts LEGACY_ZONES, migrateZones; cli/tiles.py",
     old_zone),
    ("reading-sources-text", "tiles", 'Reading settings.sources as text ("both", ...)',
     "tile-options.ts LEGACY_SOURCES; tiles-covers.js; cli/tiles.py",
     lambda t: t.get("type") == "Reading" and isinstance(d(t.get("settings")).get("sources"), str)),
    ("view-big", "tiles", 'Watching / Reading view "big"',
     "tile-options.ts legacyValue; cli/tiles.py LEGACY_BIG",
     lambda t: t.get("type") in ("Watching", "Reading") and d(t.get("settings")).get("view") == "big"),
    ("text-link-on", "tiles", 'Text link_on "title" / "text" (migration 1700000020)',
     "lib/text-tile.ts migrateTextLinks; TileForms.tsx",
     lambda t: d(t.get("settings")).get("link_on") in ("title", "text")),
    ("tile-both-layouts", "tiles", "a record on both layouts (no layout_name; migration 1700000015)",
     "lib/tiles.ts layoutNameOf, onLayout, forLayout; admin layout.ts",
     lambda t: text(t.get("layout_name")) not in ("desktop", "phone")),
    ("colour-phone", "tiles", "settings.colour_phone that the colour does not cover (migrations 1700000015, 1700000045)",
     "lib/tiles.ts forLayout; admin layout.ts, Home.tsx, fields.ts",
     lambda t: d(t.get("settings")).get("colour_phone") in ("yellow", "navy", "light", "white")
     and (text(t.get("layout_name")) not in ("desktop", "phone")
          or (text(t.get("layout_name")) == "phone" and d(t.get("settings")).get("colour") != d(t.get("settings")).get("colour_phone")))),
    ("workhours-pinned-zone", "tiles", "WorkHours tile with its own zone (before Based in, 2026-12-05)",
     "tile-options.ts followsBase, workModel",
     lambda t: t.get("type") == "WorkHours" and bool(text(d(t.get("settings")).get("zone")))),
    ("workhours-days-hours", "tiles", "WorkHours settings.days / hours (before Settings › Working hours)",
     "cli/tiles.py DEAD_KEYS (refuses them); no site reader",
     lambda t: t.get("type") == "WorkHours" and ("days" in d(t.get("settings")) or "hours" in d(t.get("settings")))),
    ("burmese-enabled", "settings", "settings.data.burmese_enabled",
     "i18n/languages.ts legacyMm; admin burmese.tsx, SettingsForm.tsx",
     lambda r: "burmese_enabled" in d(r.get("data"))),
    ("based-in-duck-rules", "settings", "settings.data.duck_rules.base (before based_in)",
     "lib/based-in.ts storedBasedIn; admin moveBase",
     lambda r: "base" in d(d(r.get("data")).get("duck_rules"))),
    ("affiliation-strings", "researchers", "researchers.affiliations as plain strings",
     "py/htb/people.py affiliations_of; lib/people.ts",
     lambda r: any(isinstance(a, str) for a in lst(r.get("affiliations")))),
    ("researcher-no-key", "researchers", "researcher without a key",
     "py/htb/cli/works.py (gives it one)",
     lambda r: not text(r.get("key"))),
    ("author-old-shape", "works", "work author {id, highlight} (no person)",
     "py/htb/people.py author_parts; lib/people.ts; publish/deps.py; admin authors.ts",
     lambda r: any(isinstance(a, dict) and "person" not in a for a in lst(r.get("authors")))),
    ("address-one-text", "profile", "address contact without parts (one text)",
     "lib/contacts.ts addressParts; py/htb/contacts.py address_parts",
     lambda r: any(d(c).get("kind") == "address" and not isinstance(d(c).get("parts"), dict)
                   for c in lst(d(r.get("data")).get("contacts")))),
    ("phone-no-display", "profile", "phone / fax contact without display",
     "lib/contacts.ts (shows value); py/htb/contacts.py",
     lambda r: any(d(c).get("kind") in ("phone", "fax") and text(d(c).get("value")) and not text(d(c).get("display"))
                   for c in lst(d(r.get("data")).get("contacts")))),
    ("tile-pick-list", "profile", "picks.tile as a list of ids",
     "lib/contacts.ts tilePickOf; py/htb/contacts.py tile_pick_of",
     lambda r: isinstance(d(d(r.get("data")).get("picks")).get("tile"), list)),
]


# ------------------------------------------------------------------ scan

def table_cols(c: sqlite3.Connection, table: str) -> set[str]:
    return {r[1] for r in c.execute(f'pragma table_info("{table}")')}


def live_records(c: sqlite3.Connection, coll: str) -> list[tuple[str, str, dict]]:
    """(id, "row" | "published", record dict) for the record fields and each published snapshot."""
    cols = table_cols(c, coll)
    if not cols:
        return []
    out = []
    for row in c.execute(f'select * from "{coll}"'):
        rec = {k: (js(row[k]) if looks_json(row[k]) else row[k]) for k in row.keys()}
        out.append((row["id"], "row", rec))
        pub = js(row["published"]) if "published" in cols else None
        if isinstance(pub, dict):
            out.append((row["id"], "published", pub))
    return out


def version_records(c: sqlite3.Connection, coll: str) -> list[tuple[str, str, dict]]:
    out = []
    for row in c.execute('select id, record, kind, snapshot from versions where coll = ?', (coll,)):
        snap = js(row["snapshot"])
        if isinstance(snap, dict):
            out.append((row["id"], str(row["kind"]), snap))
    return out


def scan(c: sqlite3.Connection) -> list[dict]:
    cache: dict[tuple[str, str], list] = {}
    res = []
    for sid, coll, shape, where, pred in SHIMS:
        hits = {}
        for src, fn in (("live", live_records), ("versions", version_records)):
            recs = cache.setdefault((src, coll), fn(c, coll))
            hits[src] = [(rid, part) for rid, part, rec in recs if pred(rec)]
        res.append({"shim": sid, "collection": coll, "shape": shape, "where": where,
                    "live": len(hits["live"]), "versions": len(hits["versions"]),
                    "live_ids": sorted({f"{r}:{p}" for r, p in hits["live"]})[:3],
                    "version_ids": sorted({r for r, _ in hits["versions"]})[:3]})
    return res


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--db", type=Path, default=None)
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--examples", action="store_true")
    a = ap.parse_args(argv)
    db = a.db or default_db()
    if not db.is_file():
        print(f"shim_scan: no database at {db}", file=sys.stderr)
        return 2
    c = snapshot(db)
    res = scan(c)
    c.close()
    if a.json:
        print(json.dumps(res, indent=1, ensure_ascii=False))
        return 0
    print(f"database: {db} (read-only snapshot)")
    print("| Shim | Collection | Live hits | Versions hits |")
    print("|---|---|---|---|")
    for r in res:
        print(f"| {r['shim']} | {r['collection']} | {r['live']} | {r['versions']} |")
        if a.examples and (r["live"] or r["versions"]):
            print(f"|  e.g. live {r['live_ids']} versions {r['version_ids']} | | | |")
    return 0


if __name__ == "__main__":
    sys.exit(main())
