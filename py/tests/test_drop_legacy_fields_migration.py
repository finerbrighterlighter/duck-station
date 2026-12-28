"""Drop the last Hugo schema fields (2026-12-08, audit B-T4/T6/T9): pb migration
1700000043_drop_legacy_fields.js on a throwaway database. Up drops works.render, works.scholar,
blood_centres.city and blood_centres.country, and the same keys from each published snapshot (no
record becomes pending, `updated` stays); down brings the fields back (render true on every row)."""

from __future__ import annotations

import json
import shutil
import sqlite3
import subprocess
from pathlib import Path

PB_DIR = Path(__file__).resolve().parents[2] / "pb"
PB_BIN = PB_DIR / "pocketbase"
MIG = "1700000043_drop_legacy_fields.js"


def _migrate(data: Path, migs: Path, *args: str) -> None:
    subprocess.run([str(PB_BIN), "migrate", *args, f"--dir={data}", f"--migrationsDir={migs}"],
                   check=True, capture_output=True, input="y\n", text=True)


def _cols(db: sqlite3.Connection, table: str) -> set[str]:
    return {r[1] for r in db.execute(f"PRAGMA table_info({table})")}


def test_up_drops_the_fields_and_the_snapshot_keys_down_brings_the_fields_back(tmp_path):
    migs = tmp_path / "migs"
    migs.mkdir()
    for f in sorted((PB_DIR / "pb_migrations").glob("*.js")):
        if f.name < MIG:
            shutil.copy(f, migs / f.name)
    data = tmp_path / "pb_data"
    _migrate(data, migs, "up")
    db = sqlite3.connect(data / "data.db")
    snap = {"title": "A paper", "render": True, "scholar": "123456"}
    db.execute("INSERT INTO works (id, title, render, scholar, pending, published, updated) VALUES (?, ?, ?, ?, ?, ?, ?)",
               ("w00000000000001", "A paper", True, "123456", False, json.dumps(snap), "2026-12-01 00:00:00.000Z"))
    db.execute("INSERT INTO works (id, title, render, pending, updated) VALUES (?, ?, ?, ?, ?)",
               ("w00000000000002", "A draft", True, True, "2026-12-02 00:00:00.000Z"))
    db.execute("INSERT INTO blood_centres (id, name, city, country, pending, published, updated) VALUES (?, ?, ?, ?, ?, ?, ?)",
               ("b00000000000001", "A centre", "", "", False, json.dumps({"name": "A centre", "city": "", "country": ""}),
                "2026-12-01 00:00:00.000Z"))
    db.commit()
    db.close()

    shutil.copy(PB_DIR / "pb_migrations" / MIG, migs)
    _migrate(data, migs, "up")
    db = sqlite3.connect(data / "data.db")
    assert not {"render", "scholar"} & _cols(db, "works")
    assert not {"city", "country"} & _cols(db, "blood_centres")
    pub, pending, updated = db.execute("SELECT published, pending, updated FROM works WHERE id = 'w00000000000001'").fetchone()
    assert json.loads(pub) == {"title": "A paper"} and not pending and updated == "2026-12-01 00:00:00.000Z"
    assert db.execute("SELECT published FROM works WHERE id = 'w00000000000002'").fetchone()[0] in (None, "", "null")
    assert json.loads(db.execute("SELECT published FROM blood_centres").fetchone()[0]) == {"name": "A centre"}
    db.close()

    _migrate(data, migs, "down", "1")
    db = sqlite3.connect(data / "data.db")
    assert {"render", "scholar"} <= _cols(db, "works") and {"city", "country"} <= _cols(db, "blood_centres")
    assert [r[0] for r in db.execute("SELECT render FROM works ORDER BY id")] == [1, 1]
    assert json.loads(db.execute("SELECT published FROM works WHERE id = 'w00000000000001'").fetchone()[0]) == {"title": "A paper", "render": True}
    db.close()
