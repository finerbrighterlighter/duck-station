"""Weather ducks (2026-12-06, docs/plans/done/2026-12-06-weather-ducks.md): pb migration
1700000042_based_in_coords.js on a throwaway database. Based in places of a known city (Bangkok,
Trondheim) without coordinates get them; other places stay. Editable and published change
together (nothing becomes pending, `updated` stays); down removes lat and lon everywhere."""

from __future__ import annotations

import json
import shutil
import sqlite3
import subprocess
from pathlib import Path

PB_DIR = Path(__file__).resolve().parents[2] / "pb"
PB_BIN = PB_DIR / "pocketbase"
MIG = "1700000042_based_in_coords.js"

LIVE = {"city": "Bangkok", "zone": "Asia/Bangkok", "moves": [{"city": "Trondheim", "from": "2027-01-19", "zone": "Europe/Oslo"}]}
FILLED = {"city": "Bangkok", "zone": "Asia/Bangkok", "lat": 13.7563, "lon": 100.5018,
          "moves": [{"city": "Trondheim", "from": "2027-01-19", "zone": "Europe/Oslo", "lat": 63.4305, "lon": 10.3951}]}


def _db(tmp_path: Path, data: dict, published: dict | None) -> tuple[Path, Path]:
    migs = tmp_path / "migs"
    migs.mkdir()
    for f in sorted((PB_DIR / "pb_migrations").glob("*.js")):
        if f.name < MIG:
            shutil.copy(f, migs / f.name)
    pb_data = tmp_path / "pb_data"
    subprocess.run([str(PB_BIN), "migrate", "up", f"--dir={pb_data}", f"--migrationsDir={migs}"], check=True, capture_output=True)
    db = sqlite3.connect(pb_data / "data.db")
    db.execute("INSERT INTO settings (id, data, pending, published, unpublish, created, updated) VALUES "
               "('settings0000001', ?, 0, ?, 0, '2026-12-02 10:00:00.000Z', '2026-12-03 10:00:00.000Z')",
               (json.dumps(data), json.dumps({"data": published}) if published is not None else None))
    db.commit()
    db.close()
    shutil.copy(PB_DIR / "pb_migrations" / MIG, migs)
    return pb_data, migs


def _migrate(pb_data: Path, migs: Path, *args: str) -> None:
    subprocess.run([str(PB_BIN), "migrate", *args, f"--dir={pb_data}", f"--migrationsDir={migs}"],
                   check=True, capture_output=True, input="y\n", text=True)


def _row(pb_data: Path) -> dict:
    db = sqlite3.connect(pb_data / "data.db")
    db.row_factory = sqlite3.Row
    r = dict(db.execute("SELECT * FROM settings WHERE id = 'settings0000001'").fetchone())
    db.close()
    r["data"] = json.loads(r["data"])
    r["published"] = json.loads(r["published"]) if r["published"] else None
    return r


def test_up_fills_known_cities_in_both_copies_then_down_removes(tmp_path):
    other = {"duck_rules": {"rules": []}, "name": "x"}
    pb_data, migs = _db(tmp_path, {**other, "based_in": LIVE}, {**other, "based_in": LIVE})
    before = _row(pb_data)
    _migrate(pb_data, migs, "up")
    after = _row(pb_data)
    assert after["data"] == {**other, "based_in": FILLED}
    assert after["published"]["data"] == {**other, "based_in": FILLED}
    assert (after["pending"], after["updated"]) == (before["pending"], before["updated"])
    _migrate(pb_data, migs, "down", "1")
    down = _row(pb_data)
    assert down["data"] == {**other, "based_in": LIVE}
    assert down["published"]["data"] == {**other, "based_in": LIVE}


def test_other_cities_and_own_coordinates_stay(tmp_path):
    based = {"zone": "Europe/Oslo", "moves": [
        {"from": "2027-01-19", "zone": "Asia/Tokyo"},
        {"from": "2028-01-19", "zone": "Asia/Bangkok", "lat": 13.0, "lon": 100.0},
        {"from": "2029-01-19", "zone": "Europe/Oslo", "city": "Trondheim"},
        "junk",
    ]}
    pb_data, migs = _db(tmp_path, {"based_in": based}, None)
    _migrate(pb_data, migs, "up")
    after = _row(pb_data)
    want = json.loads(json.dumps(based))
    want["moves"][2].update(lat=63.4305, lon=10.3951)  # the city Oslo (zone part) is not known; Trondheim is
    assert after["data"]["based_in"] == want
    assert after["published"] is None


def test_no_based_in_changes_nothing(tmp_path):
    data = {"duck_rules": {"rules": [], "base": {"zone": "Asia/Bangkok"}}}
    pb_data, migs = _db(tmp_path, data, data)
    _migrate(pb_data, migs, "up")
    after = _row(pb_data)
    assert after["data"] == data and after["published"]["data"] == data
