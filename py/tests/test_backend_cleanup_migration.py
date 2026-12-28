"""Backend pass schema cleanup (2026-12-27): pb migration 1700000046_backend_cleanup.js.
Up promotes posts.image_names to a real JSONField backfilled from published.image_names
and drops dead tiles.label_mm + its snapshot key (no pending change, updated stays).
Down removes posts.image_names (published.image_names stays) and restores tiles.label_mm."""

from __future__ import annotations

import json
import shutil
import sqlite3
import subprocess
from pathlib import Path

PB_DIR = Path(__file__).resolve().parents[2] / "pb"
PB_BIN = PB_DIR / "pocketbase"
MIG = "1700000046_backend_cleanup.js"


def _migrate(data: Path, migs: Path, *args: str) -> None:
    subprocess.run([str(PB_BIN), "migrate", *args, f"--dir={data}", f"--migrationsDir={migs}"],
                   check=True, capture_output=True, input="y\n", text=True)


def _cols(db: sqlite3.Connection, table: str) -> set[str]:
    return {r[1] for r in db.execute(f"PRAGMA table_info({table})")}


def test_up_promotes_image_names_and_drops_label_mm_and_down_reverses(tmp_path):
    migs = tmp_path / "migs"
    migs.mkdir()
    for f in sorted((PB_DIR / "pb_migrations").glob("*.js")):
        if f.name < MIG:
            shutil.copy(f, migs / f.name)
    data = tmp_path / "pb_data"
    _migrate(data, migs, "up")
    db = sqlite3.connect(data / "data.db")
    psnap = {"slug": "p1", "url": "/posts/p1/", "title": "P1", "image_names": {"hero.png": "hero_abc123.png"}}
    db.execute("INSERT INTO posts (id, slug, url, lang, title, pending, published, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
               ("p00000000000001", "p1", "/posts/p1/", "en", "P1", False, json.dumps(psnap), "2026-12-01 00:00:00.000Z"))
    db.execute("INSERT INTO posts (id, slug, url, lang, title, pending, updated) VALUES (?, ?, ?, ?, ?, ?, ?)",
               ("p00000000000002", "p2", "/posts/p2/", "en", "P2", True, "2026-12-02 00:00:00.000Z"))
    tsnap = {"type": "Clock", "size": "small", "position": 1, "label_mm": ""}
    db.execute("INSERT INTO tiles (id, type, size, position, label_mm, layout_name, pending, published, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
               ("t00000000000001", "Clock", "small", 1, "", "desktop", False, json.dumps(tsnap), "2026-12-01 00:00:00.000Z"))
    db.commit()
    db.close()

    shutil.copy(PB_DIR / "pb_migrations" / MIG, migs)
    _migrate(data, migs, "up")
    db = sqlite3.connect(data / "data.db")
    assert "image_names" in _cols(db, "posts")
    assert "label_mm" not in _cols(db, "tiles")
    names, pending, updated = db.execute("SELECT image_names, pending, updated FROM posts WHERE id = 'p00000000000001'").fetchone()
    assert json.loads(names) == {"hero.png": "hero_abc123.png"} and not pending and updated == "2026-12-01 00:00:00.000Z"
    tpub, tpend, tupd = db.execute("SELECT published, pending, updated FROM tiles WHERE id = 't00000000000001'").fetchone()
    assert "label_mm" not in json.loads(tpub) and not tpend and tupd == "2026-12-01 00:00:00.000Z"
    db.close()

    _migrate(data, migs, "down", "1")
    db = sqlite3.connect(data / "data.db")
    assert "image_names" not in _cols(db, "posts")
    assert "label_mm" in _cols(db, "tiles")
    assert json.loads(db.execute("SELECT published FROM posts WHERE id = 'p00000000000001'").fetchone()[0])["image_names"] == {"hero.png": "hero_abc123.png"}
    db.close()
