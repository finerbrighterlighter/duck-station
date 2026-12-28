"""Dismissed warnings (2026-12-06): pb migration 1700000041_dismissed_warnings.js on a throwaway
database. Up makes the collection (editors read, create, delete; nobody edits; one row per key);
down removes it and leaves the content tables alone."""

from __future__ import annotations

import shutil
import sqlite3
import subprocess
from pathlib import Path

import pytest

PB_DIR = Path(__file__).resolve().parents[2] / "pb"
PB_BIN = PB_DIR / "pocketbase"
MIG = "1700000041_dismissed_warnings.js"


def _migrate(data: Path, migs: Path, *args: str) -> None:
    subprocess.run([str(PB_BIN), "migrate", *args, f"--dir={data}", f"--migrationsDir={migs}"],
                   check=True, capture_output=True, input="y\n", text=True)


def _tables(data: Path) -> set[str]:
    db = sqlite3.connect(data / "data.db")
    out = {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
    db.close()
    return out


def test_up_makes_the_collection_and_down_removes_it(tmp_path):
    migs = tmp_path / "migs"
    migs.mkdir()
    for f in sorted((PB_DIR / "pb_migrations").glob("*.js")):
        if f.name < MIG:
            shutil.copy(f, migs / f.name)
    data = tmp_path / "pb_data"
    _migrate(data, migs, "up")
    before = _tables(data)
    assert "dismissed_warnings" not in before
    shutil.copy(PB_DIR / "pb_migrations" / MIG, migs)
    _migrate(data, migs, "up")
    assert "dismissed_warnings" in _tables(data)
    db = sqlite3.connect(data / "data.db")
    rules = db.execute("SELECT listRule, viewRule, createRule, updateRule, deleteRule FROM _collections "
                       "WHERE name = 'dismissed_warnings'").fetchone()
    editor = '@request.auth.collectionName = "editors"'
    assert rules == (editor, editor, editor, None, editor)
    db.execute("INSERT INTO dismissed_warnings (id, key, note, created) VALUES ('a00000000000001', 'works:x:no-pmid', '', '')")
    with pytest.raises(sqlite3.IntegrityError):  # one row per key
        db.execute("INSERT INTO dismissed_warnings (id, key, note, created) VALUES ('a00000000000002', 'works:x:no-pmid', '', '')")
    db.commit()
    db.close()
    _migrate(data, migs, "down", "1")
    assert _tables(data) == before
