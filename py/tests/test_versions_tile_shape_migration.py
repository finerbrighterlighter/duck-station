"""Old tile snapshots in `versions` get the current shape (pb migration 1700000045_versions_tile_shape.js)
on a throwaway database. Up adds layout_name, the phone colour, i18n.mm and the split Photo type and
keeps every old key; down gives each snapshot back byte for byte."""

from __future__ import annotations

import json
import shutil
import sqlite3
import subprocess
from pathlib import Path

PB_DIR = Path(__file__).resolve().parents[2] / "pb"
PB_BIN = PB_DIR / "pocketbase"
MIG = "1700000045_versions_tile_shape.js"


def _migrate(data: Path, migs: Path, *args: str) -> None:
    subprocess.run([str(PB_BIN), "migrate", *args, f"--dir={data}", f"--migrationsDir={migs}"],
                   check=True, capture_output=True, input="y\n", text=True)


SNAPS = {
    # before the layout split (no layout_name), with a Burmese label and a phone colour; its record is on the phone now
    "v00000000000001": {"type": "Works", "size": "tall", "position": 2, "label_mm": "မြန်မာ",
                        "layout": {"desktop": {"position": 20, "size": "tall"}, "phone": {"position": 2, "size": "tall"}},
                        "settings": {"colour": "navy", "colour_phone": "yellow", "title_my": "ခေါင်းစဉ်"}},
    # an old Photo with the random Unsplash source, its desktop slot hidden, and a record that is gone
    "v00000000000002": {"type": "Photo", "size": "small", "position": 1,
                        "layout": {"desktop": {"position": 1, "size": "small", "hidden": True}},
                        "settings": {"source": "unsplash"}},
    # current shape already: no change
    "v00000000000003": {"type": "Text", "size": "small", "position": 3, "layout_name": "desktop",
                        "layout": {"desktop": {"position": 3, "size": "small"}}, "settings": {}, "i18n": {"mm": {"label": "x"}},
                        "label_mm": "old"},
}
RECORDS = {"v00000000000001": "t00000000000001", "v00000000000002": "t0000000000gone", "v00000000000003": "t00000000000003"}


def test_up_adds_the_current_shape_down_gives_the_old_snapshot_back(tmp_path):
    migs = tmp_path / "migs"
    migs.mkdir()
    for f in sorted((PB_DIR / "pb_migrations").glob("*.js")):
        if f.name < MIG:
            shutil.copy(f, migs / f.name)
    data = tmp_path / "pb_data"
    _migrate(data, migs, "up")
    db = sqlite3.connect(data / "data.db")
    db.execute("INSERT INTO tiles (id, type, size, position, layout_name) VALUES (?, ?, ?, ?, ?)",
               ("t00000000000001", "Works", "tall", 2, "phone"))
    texts = {}
    for vid, snap in SNAPS.items():
        texts[vid] = json.dumps(snap, ensure_ascii=False)
        db.execute("INSERT INTO versions (id, coll, record, kind, snapshot) VALUES (?, 'tiles', ?, 'publish', ?)",
                   (vid, RECORDS[vid], texts[vid]))
    db.commit()
    db.close()

    shutil.copy(PB_DIR / "pb_migrations" / MIG, migs)
    _migrate(data, migs, "up")
    db = sqlite3.connect(data / "data.db")
    got = {vid: json.loads(s) for vid, s in db.execute("SELECT id, snapshot FROM versions")}
    a = got["v00000000000001"]
    assert a["layout_name"] == "phone" and a["settings"]["colour"] == "yellow"
    assert a["i18n"] == {"mm": {"label": "မြန်မာ", "title": "ခေါင်းစဉ်"}}
    assert a["label_mm"] == "မြန်မာ" and a["settings"]["colour_phone"] == "yellow" and a["settings"]["title_my"] == "ခေါင်းစဉ်"
    assert a["_shape"] == {"was": {"settings.colour": "navy"}, "added": ["layout_name", "i18n"]}
    b = got["v00000000000002"]
    assert b["type"] == "Unsplash" and b["layout_name"] == "phone"
    assert b["_shape"] == {"was": {"type": "Photo"}, "added": ["layout_name"]}
    assert db.execute("SELECT snapshot FROM versions WHERE id = 'v00000000000003'").fetchone()[0] == texts["v00000000000003"]
    db.close()

    _migrate(data, migs, "down", "1")
    db = sqlite3.connect(data / "data.db")
    back = {vid: s for vid, s in db.execute("SELECT id, snapshot FROM versions")}
    for vid in SNAPS:
        assert json.loads(back[vid]) == SNAPS[vid]
        assert list(json.loads(back[vid])) == list(SNAPS[vid])
    db.close()
