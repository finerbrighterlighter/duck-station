"""Based in (2026-12-05, web/src/lib/based-in.ts): pb migration 1700000032_based_in_tiles.js on a
throwaway database. Working hours and Clock tiles that show the base (its zone and city) lose
their own zone and city and follow Based in; a label that names the city literally names {city};
any other tile stays pinned (an empty zone, the old Asia/Bangkok default, is written out).
Editable and published change together (nothing becomes pending); down puts the zone back."""

from __future__ import annotations

import json
import shutil
import sqlite3
import subprocess
from pathlib import Path

PB_DIR = Path(__file__).resolve().parents[2] / "pb"
PB_BIN = PB_DIR / "pocketbase"
MIG = "1700000032_based_in_tiles.js"

LIVE = {"colour": "navy", "label": "Bangkok (usually)", "text_work": "Office hours", "view": "clock", "zone": "Asia/Bangkok", "city": "Bangkok"}
# id, type, editable settings, published settings (None: never published), pending
ROWS = [
    ("whlive000000001", "WorkHours", LIVE, LIVE, 0),
    ("whoslo000000001", "WorkHours", {"zone": "Europe/Oslo", "city": "Trondheim"}, {"zone": "Europe/Oslo", "city": "Trondheim"}, 0),
    ("whhome000000001", "WorkHours", {"city": "Home"}, {"city": "Home"}, 0),
    ("whnone000000001", "WorkHours", {}, {}, 0),
    ("whpend000000001", "WorkHours", {"zone": "Asia/Bangkok"}, {"zone": "Europe/Oslo"}, 1),
    ("clbkk0000000001", "Clock", {"zone": "Asia/Bangkok", "label": "Home: Bangkok"}, {"zone": "Asia/Bangkok", "label": "Home: Bangkok"}, 0),
    ("closlo000000001", "Clock", {"zone": "Europe/Oslo"}, {"zone": "Europe/Oslo"}, 0),
    ("clhome000000001", "Clock", {"city": "Home"}, None, 1),
    ("clold0000000001", "Clock", {"zone": "Asia/Bangkok", "timezone": "Asia/Bangkok", "city": "Bangkok", "label": "{city} now"},
     {"zone": "Asia/Bangkok", "timezone": "Asia/Bangkok", "city": "Bangkok", "label": "{city} now"}, 0),
    ("cities000000001", "Cities", {"zone1": "Asia/Bangkok"}, {"zone1": "Asia/Bangkok"}, 0),
]
AFTER = {
    "whlive000000001": {"colour": "navy", "label": "{city} (usually)", "text_work": "Office hours", "view": "clock"},
    "whoslo000000001": {"zone": "Europe/Oslo", "city": "Trondheim"},
    "whhome000000001": {"city": "Home", "zone": "Asia/Bangkok"},
    "whnone000000001": {},
    "clbkk0000000001": {"label": "Home: {city}"},
    "closlo000000001": {"zone": "Europe/Oslo"},
    "clold0000000001": {"label": "{city} now"},
    "cities000000001": {"zone1": "Asia/Bangkok"},
}


def _db(tmp_path: Path, settings_data: dict | None = None) -> tuple[Path, Path]:
    migs = tmp_path / "migs"
    migs.mkdir()
    for f in sorted((PB_DIR / "pb_migrations").glob("*.js")):
        if f.name < MIG:
            shutil.copy(f, migs / f.name)
    data = tmp_path / "pb_data"
    subprocess.run([str(PB_BIN), "migrate", "up", f"--dir={data}", f"--migrationsDir={migs}"], check=True, capture_output=True)
    db = sqlite3.connect(data / "data.db")
    for rid, typ, settings, pub, pending in ROWS:
        snap = {"type": typ, "size": "small", "position": 1, "settings": pub, "label_mm": ""} if pub is not None else None
        db.execute("INSERT INTO tiles (id, type, size, position, settings, label_mm, pending, published, published_at, unpublish, "
                   "created, updated) VALUES (?, ?, 'small', 1, ?, '', ?, ?, '2026-12-03 10:00:00.000Z', 0, "
                   "'2026-12-02 10:00:00.000Z', '2026-12-03 10:00:00.000Z')",
                   (rid, typ, json.dumps(settings), pending, json.dumps(snap) if snap else None))
    db.execute("INSERT INTO tile_presets (id, name, type, settings, shapes, created, updated) VALUES ('presetwh0000001', 'W', "
               "'WorkHours', ?, '{}', '2026-12-02 10:00:00.000Z', '2026-12-02 10:00:00.000Z')",
               (json.dumps({"zone": "Asia/Bangkok", "city": "Bangkok", "view": "bar"}),))
    if settings_data is not None:
        db.execute("INSERT INTO settings (id, data, pending, published, unpublish, created, updated) VALUES "
                   "('settings0000001', ?, 0, ?, 0, '2026-12-02 10:00:00.000Z', '2026-12-02 10:00:00.000Z')",
                   (json.dumps(settings_data), json.dumps({"data": settings_data})))
    db.commit()
    db.close()
    shutil.copy(PB_DIR / "pb_migrations" / MIG, migs)  # this one only (later ones: their own tests)
    return data, migs


def _migrate(data: Path, migs: Path, *args: str) -> None:
    subprocess.run([str(PB_BIN), "migrate", *args, f"--dir={data}", f"--migrationsDir={migs}"],
                   check=True, capture_output=True, input="y\n", text=True)


def _rows(data: Path) -> dict[str, dict]:
    db = sqlite3.connect(data / "data.db")
    db.row_factory = sqlite3.Row
    out = {}
    for r in db.execute("SELECT * FROM tiles"):
        d = dict(r)
        d["settings"] = json.loads(d["settings"]) if d["settings"] else None
        d["published"] = json.loads(d["published"]) if d["published"] else None
        out[d["id"]] = d
    out["preset"] = {"settings": json.loads(db.execute("SELECT settings FROM tile_presets WHERE id = 'presetwh0000001'").fetchone()[0])}
    db.close()
    return out


def test_up_moves_tiles_that_show_the_base_and_pins_the_rest_then_down(tmp_path):
    data, migs = _db(tmp_path)  # no settings record: the base is Asia/Bangkok, Bangkok
    before = _rows(data)
    _migrate(data, migs, "up")
    after = _rows(data)
    for rid, want in AFTER.items():  # editable and published the same
        assert after[rid]["settings"] == want, rid
        assert after[rid]["published"]["settings"] == want, rid
    # pending: each side through the same rule (the editable copy follows, the snapshot stays pinned)
    assert after["whpend000000001"]["settings"] == {}
    assert after["whpend000000001"]["published"]["settings"] == {"zone": "Europe/Oslo"}
    # never published: the editable copy only; an empty zone with another city is pinned to the old default
    assert after["clhome000000001"]["settings"] == {"city": "Home", "zone": "Asia/Bangkok"}
    assert after["clhome000000001"]["published"] is None
    for rid, b in before.items():  # nothing new becomes pending; updated stays
        if rid != "preset":
            assert (after[rid]["pending"], after[rid]["updated"]) == (b["pending"], b["updated"]), rid
    assert after["preset"]["settings"] == {"view": "bar"}

    _migrate(data, migs, "down", "1")
    down = _rows(data)
    # the live tiles: the same values as before (the key order may differ)
    assert down["whlive000000001"]["settings"] == LIVE and down["whlive000000001"]["published"]["settings"] == LIVE
    assert down["whoslo000000001"]["settings"] == before["whoslo000000001"]["settings"]
    # a tile that had no zone gets the base back (the same on the site: the old default was Bangkok)
    assert down["whnone000000001"]["settings"] == {"zone": "Asia/Bangkok", "city": "Bangkok"}
    assert down["clbkk0000000001"]["settings"] == {"zone": "Asia/Bangkok", "city": "Bangkok", "label": "Home: Bangkok"}
    assert down["clold0000000001"]["settings"] == {"zone": "Asia/Bangkok", "city": "Bangkok", "label": "Bangkok now"}
    assert down["preset"]["settings"] == {"view": "bar", "zone": "Asia/Bangkok", "city": "Bangkok"}
    assert down["cities000000001"]["settings"] == {"zone1": "Asia/Bangkok"}


def test_the_base_comes_from_the_settings_record(tmp_path):
    # based_in (Trondheim): the Oslo tile follows, the Bangkok tile stays pinned
    data, migs = _db(tmp_path, {"based_in": {"zone": "Europe/Oslo", "city": "Trondheim", "moves": []}})
    _migrate(data, migs, "up")
    after = _rows(data)
    assert after["whoslo000000001"]["settings"] == {}
    assert after["whlive000000001"]["settings"] == LIVE
    assert after["closlo000000001"]["settings"] == {"zone": "Europe/Oslo"}  # shows Oslo, not Trondheim: pinned


def test_the_older_duck_rules_base_counts(tmp_path):
    data, migs = _db(tmp_path, {"duck_rules": {"rules": [], "base": {"zone": "Europe/Oslo"}}})
    _migrate(data, migs, "up")
    after = _rows(data)
    assert after["closlo000000001"]["settings"] == {}  # Oslo, city Oslo: the base
    assert after["whoslo000000001"]["settings"] == {"zone": "Europe/Oslo", "city": "Trondheim"}  # city differs: pinned


def test_down_puts_the_zones_back_into_duck_rules(tmp_path):
    rules = [{"from": "07-01", "until": "07-02", "duck": "santa", "group": "event"}]
    based = {"zone": "Asia/Bangkok", "city": "Bangkok", "moves": [{"from": "2027-01-19", "zone": "Europe/Oslo", "city": "Trondheim"}]}
    data, migs = _db(tmp_path, {"duck_rules": {"rules": rules}, "based_in": based})
    _migrate(data, migs, "up")
    _migrate(data, migs, "down", "1")
    db = sqlite3.connect(data / "data.db")
    d, p = (json.loads(x) for x in db.execute("SELECT data, published FROM settings WHERE id = 'settings0000001'").fetchone())
    want = {"rules": rules, "base": {"zone": "Asia/Bangkok", "moves": [{"from": "2027-01-19", "zone": "Europe/Oslo"}]}}
    assert d["duck_rules"] == want and p["data"]["duck_rules"] == want
    assert d["based_in"] == based  # kept (the newer code reads it first)
