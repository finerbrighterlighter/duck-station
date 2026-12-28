"""Photo tile split (2026-12-05, plan 2026-12-05-portrait-tile P8): pb migration
1700000030_photo_split.js on a throwaway database. "Photo" with the random Unsplash source becomes
"Unsplash", every other "Photo" becomes "MyPhoto"; the type and the published snapshot change
together, settings stay as they were, nothing becomes pending; the down step writes "Photo" back."""

from __future__ import annotations

import json
import shutil
import sqlite3
import subprocess
from pathlib import Path

from htb.cli.tiles import registry

PB_DIR = Path(__file__).resolve().parents[2] / "pb"
PB_BIN = PB_DIR / "pocketbase"
MIG = "1700000030_photo_split.js"


def test_registry_has_the_two_types(monkeypatch):
    monkeypatch.delenv("HTB_TILE_REGISTRY", raising=False)
    reg = registry()
    assert "Photo" not in reg and reg["MyPhoto"] == reg["Unsplash"] == ["small", "wide", "tall", "large"]


def test_migration_splits_photo_types(tmp_path):
    migs = tmp_path / "migs"
    migs.mkdir()
    for f in sorted((PB_DIR / "pb_migrations").glob("*.js")):
        if f.name < MIG:
            shutil.copy(f, migs / f.name)
    data = tmp_path / "pb_data"
    subprocess.run([str(PB_BIN), "migrate", "up", f"--dir={data}", f"--migrationsDir={migs}"], check=True, capture_output=True)
    db = sqlite3.connect(data / "data.db")
    me = {"src": "/docs/home/me.webp", "alt": "", "tint": "navy", "tint_strength": "texture"}
    rnd = {"source": "unsplash", "colour": "white"}
    rows = [  # id, editable type, settings, published snapshot (None: never published), pending
        ("photome00000001", "Photo", me, {"type": "Photo", "settings": me}, 0),
        ("photornd0000001", "Photo", rnd, {"type": "Photo", "settings": rnd}, 0),
        # an unpublished edit to the random source: the snapshot is still an image
        ("photopend000001", "Photo", rnd, {"type": "Photo", "settings": me}, 1),
        ("photonew0000001", "Photo", me, None, 1),
        ("textonly0000001", "Text", {"title": "T"}, {"type": "Text", "settings": {"title": "T"}}, 0),
    ]
    for rid, typ, settings, pub, pending in rows:
        db.execute("INSERT INTO tiles (id, type, size, position, settings, label_mm, pending, published, published_at, unpublish, "
                   "created, updated) VALUES (?, ?, 'large', 1, ?, '', ?, ?, '2026-12-03 10:00:00.000Z', 0, "
                   "'2026-12-02 10:00:00.000Z', '2026-12-03 10:00:00.000Z')",
                   (rid, typ, json.dumps(settings), pending, json.dumps(pub | {"size": "large", "position": 1}) if pub else None))
    db.execute("INSERT INTO tile_presets (id, name, type, settings, shapes, created, updated) VALUES ('presetphoto0001', 'P', "
               "'Photo', ?, '{}', '2026-12-02 10:00:00.000Z', '2026-12-02 10:00:00.000Z')", (json.dumps(rnd),))
    db.commit()
    before = {r[0]: r[1] for r in db.execute("SELECT id, settings FROM tiles")}
    db.close()
    shutil.copy(PB_DIR / "pb_migrations" / MIG, migs)
    subprocess.run([str(PB_BIN), "migrate", "up", f"--dir={data}", f"--migrationsDir={migs}"], check=True, capture_output=True)
    db = sqlite3.connect(data / "data.db")
    db.row_factory = sqlite3.Row
    recs = {r["id"]: dict(r) for r in db.execute("SELECT * FROM tiles")}
    typ = {k: r["type"] for k, r in recs.items()}
    pub = {k: json.loads(r["published"])["type"] if r["published"] else None for k, r in recs.items()}
    assert typ == {"photome00000001": "MyPhoto", "photornd0000001": "Unsplash", "photopend000001": "Unsplash", "photonew0000001": "MyPhoto", "textonly0000001": "Text"}
    assert pub == {"photome00000001": "MyPhoto", "photornd0000001": "Unsplash", "photopend000001": "MyPhoto", "photonew0000001": None, "textonly0000001": "Text"}
    for k, r in recs.items():  # lossless and nothing new becomes pending; updated stays
        assert r["settings"] == before[k]
        assert r["pending"] == (1 if k in ("photopend000001", "photonew0000001") else 0) and r["updated"] == "2026-12-03 10:00:00.000Z"
    assert json.loads(recs["photome00000001"]["published"])["settings"] == me
    assert db.execute("SELECT type FROM tile_presets").fetchone()[0] == "Unsplash"
    db.close()
    subprocess.run([str(PB_BIN), "migrate", "down", "1", f"--dir={data}", f"--migrationsDir={migs}"],
                   check=True, capture_output=True, input=b"y\n")
    db = sqlite3.connect(data / "data.db")
    back = {r[0]: (r[1], json.loads(r[2])["type"] if r[2] else None) for r in db.execute("SELECT id, type, published FROM tiles")}
    assert back["photome00000001"] == ("Photo", "Photo") and back["photopend000001"] == ("Photo", "Photo") and back["textonly0000001"] == ("Text", "Text")
    assert db.execute("SELECT type FROM tile_presets").fetchone()[0] == "Photo"


def test_cli_checks_photo_sources_and_links():
    import pytest

    from htb.cli.common import CLIError
    from htb.cli.tiles import check_photo

    every = lambda _k: True  # noqa: E731
    check_photo("MyPhoto", {"source": "portrait"}, every)
    check_photo("Unsplash", {"source": "unsplash", "user_url": ""}, every)
    check_photo("Unsplash", {"photo_url": "https://unsplash.com/photos/a-boat-abcdefghijk"}, every)
    with pytest.raises(CLIError, match="source 'unsplash' is not one of"):
        check_photo("MyPhoto", {"source": "unsplash"}, every)
    with pytest.raises(CLIError, match="not an Unsplash photo link"):
        check_photo("Unsplash", {"photo_url": "https://unsplash.com/@jane"}, every)
    with pytest.raises(CLIError, match="not an Unsplash profile link"):
        check_photo("Unsplash", {"source": "unsplash", "user_url": "https://unsplash.com/photos/abcdefghijk"}, every)
