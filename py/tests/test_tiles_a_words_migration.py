"""Dagens ord (tiles A, 2026-12-05): pb migration 1700000040_tiles_a_words.js on a throwaway database.
The settings record gets the nine vowels of the wiki page in data and in the published snapshot
together (nothing becomes pending); a record that has a word list keeps it; down removes the seed
only where it is unchanged."""

from __future__ import annotations

import json
import shutil
import sqlite3
import subprocess
from pathlib import Path

PB_DIR = Path(__file__).resolve().parents[2] / "pb"
PB_BIN = PB_DIR / "pocketbase"
MIG = "1700000040_tiles_a_words.js"


def _db(tmp_path: Path, data: dict, published: dict | None) -> tuple[Path, Path]:
    migs = tmp_path / "migs"
    migs.mkdir()
    for f in sorted((PB_DIR / "pb_migrations").glob("*.js")):
        if f.name < MIG:
            shutil.copy(f, migs / f.name)
    pb_data = tmp_path / "pb_data"
    subprocess.run([str(PB_BIN), "migrate", "up", f"--dir={pb_data}", f"--migrationsDir={migs}"], check=True, capture_output=True)
    db = sqlite3.connect(pb_data / "data.db")
    db.execute("DELETE FROM settings")  # the init migration makes an empty singleton
    db.execute("INSERT INTO settings (id, data, pending, published, unpublish, created, updated) VALUES "
               "('settings0000001', ?, 0, ?, 0, '2026-12-02 10:00:00.000Z', '2026-12-03 10:00:00.000Z')",
               (json.dumps(data), json.dumps({"data": published}) if published is not None else None))
    db.commit()
    db.close()
    shutil.copy(PB_DIR / "pb_migrations" / MIG, migs)
    return pb_data, migs


def _migrate(data: Path, migs: Path, *args: str) -> None:
    subprocess.run([str(PB_BIN), "migrate", *args, f"--dir={data}", f"--migrationsDir={migs}"],
                   check=True, capture_output=True, input="y\n", text=True)


def _row(data: Path) -> dict:
    db = sqlite3.connect(data / "data.db")
    db.row_factory = sqlite3.Row
    r = dict(db.execute("SELECT * FROM settings").fetchone())
    db.close()
    r["data"] = json.loads(r["data"])
    r["published"] = json.loads(r["published"]) if r["published"] else None
    return r


def test_seed_up_and_down(tmp_path):
    data, migs = _db(tmp_path, {"ielts": {"sittings": []}}, {"ielts": {"sittings": []}})
    before = _row(data)
    _migrate(data, migs, "up")
    after = _row(data)
    words = after["data"]["words"]
    assert [w["word"] for w in words] == ["A", "E", "I", "O", "U", "Y", "Æ", "Ø", "Å"]
    assert words[-1] == {"word": "Å", "ipa": "/oː/", "gloss": "vowel"}
    assert after["published"]["data"]["words"] == words
    assert after["data"]["ielts"] == {"sittings": []}
    assert (after["pending"], after["updated"]) == (before["pending"], before["updated"])
    _migrate(data, migs, "down", "1")
    down = _row(data)
    assert "words" not in down["data"] and "words" not in down["published"]["data"]


def test_an_existing_list_stays_and_survives_down(tmp_path):
    own = [{"word": "koselig", "ipa": "", "gloss": "cosy, roughly"}]
    data, migs = _db(tmp_path, {"words": own}, None)
    _migrate(data, migs, "up")
    assert _row(data)["data"]["words"] == own
    assert _row(data)["published"] is None
    _migrate(data, migs, "down", "1")
    assert _row(data)["data"]["words"] == own
