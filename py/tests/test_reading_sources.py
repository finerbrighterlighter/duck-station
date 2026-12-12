"""Reading with audiobooks (2026-12-04): the `sources` checkboxes in the CLI (check_options; web
lib/tile-options.ts optionErrors and legacyValue) and pb migration 1700000019_reading_sources.js on
a throwaway database: older text values become lists, editable and published together. Also the
Cited by `href` link option (same day)."""

from __future__ import annotations

import json
import shutil
import sqlite3
import subprocess
from pathlib import Path

import pytest

from htb.cli.common import CLIError
from htb.cli.tiles import check_options, schema_of

PB_DIR = Path(__file__).resolve().parents[2] / "pb"
PB_BIN = PB_DIR / "pocketbase"


@pytest.fixture
def real_registry(monkeypatch):
    monkeypatch.delenv("HTB_TILE_REGISTRY", raising=False)


def test_sources_checks(real_registry):
    spec = next(o for o in schema_of("Reading") if o["key"] == "sources")
    assert spec["kind"] == "checks" and spec["default"] == ["manga", "books", "audiobooks"]
    assert check_options("Reading", {"sources": "audiobooks,manga"})["sources"] == ["manga", "audiobooks"]
    assert check_options("Reading", {"sources": ["books"]})["sources"] == ["books"]
    assert check_options("Reading", {"sources": "both"})["sources"] == ["manga", "books", "audiobooks"]
    assert check_options("Reading", {"sources": "manga"})["sources"] == ["manga"]
    for bad in ("films", "manga,films", [], ","):
        with pytest.raises(CLIError, match="pick one or more of manga, books, audiobooks"):
            check_options("Reading", {"sources": bad})


def test_audiobook_template_is_gone(real_registry):
    assert schema_of("Audiobook") == []


def test_migration_writes_editable_and_published_together(tmp_path):
    migs = tmp_path / "migs"
    migs.mkdir()
    for f in sorted((PB_DIR / "pb_migrations").glob("*.js")):
        if f.name < "1700000019":
            shutil.copy(f, migs / f.name)
    data = tmp_path / "pb_data"
    subprocess.run([str(PB_BIN), "migrate", "up", f"--dir={data}", f"--migrationsDir={migs}"], check=True, capture_output=True)
    db = sqlite3.connect(data / "data.db")
    rows = [("readboth0000001", {"sources": "both", "count": 2}), ("readmanga000001", {"sources": "manga"}),
            ("readbooks000001", {"sources": "books", "view": "grid"}), ("readnone0000001", {"colour": "light"}),
            ("readpend0000001", {"sources": "books"})]
    for rid, settings in rows:
        pub = {"type": "Reading", "size": "large", "position": 1, "settings": settings, "label_mm": ""}
        pending = 1 if rid == "readpend0000001" else 0
        if pending:  # an unpublished edit: the snapshot still has the older value
            pub = {**pub, "settings": {"sources": "manga"}}
        db.execute("INSERT INTO tiles (id, type, size, position, settings, label_mm, pending, published, published_at, unpublish, "
                   "created, updated) VALUES (?, 'Reading', 'large', 1, ?, '', ?, ?, '2026-12-03 10:00:00.000Z', 0, "
                   "'2026-12-02 10:00:00.000Z', '2026-12-03 10:00:00.000Z')", (rid, json.dumps(settings), pending, json.dumps(pub)))
    db.execute("INSERT INTO tile_presets (id, name, type, settings, shapes, created, updated) VALUES ('presetread00001', 'R', "
               "'Reading', ?, '{}', '2026-12-02 10:00:00.000Z', '2026-12-02 10:00:00.000Z')", (json.dumps({"sources": "both"}),))
    db.commit()
    db.close()
    shutil.copy(PB_DIR / "pb_migrations" / "1700000019_reading_sources.js", migs)  # this one only (later ones: their own tests)
    subprocess.run([str(PB_BIN), "migrate", "up", f"--dir={data}", f"--migrationsDir={migs}"], check=True, capture_output=True)
    db = sqlite3.connect(data / "data.db")
    db.row_factory = sqlite3.Row
    recs = {r["id"]: dict(r) for r in db.execute("SELECT * FROM tiles")}
    s = {k: json.loads(r["settings"]) for k, r in recs.items()}
    p = {k: json.loads(r["published"])["settings"] for k, r in recs.items()}
    assert s["readboth0000001"] == p["readboth0000001"] == {"sources": ["manga", "books", "audiobooks"], "count": 2}
    assert s["readmanga000001"] == p["readmanga000001"] == {"sources": ["manga"]}
    assert s["readbooks000001"] == p["readbooks000001"] == {"sources": ["books"], "view": "grid"}
    assert s["readnone0000001"] == p["readnone0000001"] == {"colour": "light"}
    assert s["readpend0000001"] == {"sources": ["books"]} and p["readpend0000001"] == {"sources": ["manga"]}
    for k, r in recs.items():  # nothing new becomes pending; updated stays
        assert r["pending"] == (1 if k == "readpend0000001" else 0) and r["updated"] == "2026-12-03 10:00:00.000Z"
    preset = db.execute("SELECT settings FROM tile_presets WHERE id = 'presetread00001'").fetchone()[0]
    assert json.loads(preset) == {"sources": ["manga", "books", "audiobooks"]}
    # down: back to text values
    subprocess.run([str(PB_BIN), "migrate", "down", "1", f"--dir={data}", f"--migrationsDir={migs}"],
                   check=True, capture_output=True, input=b"y\n")
    back = {r[0]: json.loads(r[1]) for r in db.execute("SELECT id, settings FROM tiles")}
    assert back["readboth0000001"]["sources"] == "both" and back["readmanga000001"]["sources"] == "manga"


def test_cited_by_link(real_registry):
    """Cited by `href` (2026-12-04): an https:// link or a site path; empty = the OpenAlex page."""
    assert check_options("CitedBy", {"href": " https://scholar.google.com/x "})["href"] == "https://scholar.google.com/x"
    assert check_options("CitedBy", {"href": "/works/"})["href"] == "/works/"
    assert check_options("CitedBy", {"href": ""})["href"] == ""
    for bad in ("http://example.org", "javascript:alert(1)", "//evil.example", "example.org", "https://"):
        with pytest.raises(CLIError, match="is not an https:// link or a site path"):
            check_options("CitedBy", {"href": bad})
