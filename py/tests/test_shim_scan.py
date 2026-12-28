"""ops/shim_scan.py (streamline plan Phase 4): counts old shapes in the record fields, the
published snapshots and the versions, and only reads the database."""

from __future__ import annotations

import importlib.util
import json
import sqlite3
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("shim_scan", REPO / "ops" / "shim_scan.py")
ss = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ss)


def make_db(path: Path) -> Path:
    c = sqlite3.connect(path)
    c.execute("create table tiles (id text, type text, label_mm text, settings text, layout_name text, published text)")
    c.execute("create table settings (id text, data text, published text)")
    c.execute("create table versions (id text, coll text, record text, kind text, snapshot text)")
    c.execute("insert into tiles values ('t1', 'Text', 'ထွန်း', '{\"link_on\": \"title\"}', 'desktop', "
              "'{\"type\": \"Photo\", \"settings\": {}, \"layout_name\": \"phone\"}')")
    c.execute("insert into tiles values ('t2', 'Clock', '', '{\"zone\": \"Europe/Oslo\"}', 'phone', '')")
    c.execute("insert into settings values ('s1', '{\"burmese_enabled\": true}', '')")
    c.execute("insert into versions values ('v1', 'tiles', 't2', 'publish', ?)",
              (json.dumps({"type": "Clock", "settings": {"zone": "bangkok"}}),))
    c.commit()
    c.close()
    return path


def test_counts_live_published_and_versions(tmp_path):
    db = make_db(tmp_path / "data.db")
    before = db.read_bytes()
    c = ss.snapshot(db)
    got = {r["shim"]: (r["live"], r["versions"]) for r in ss.scan(c)}
    assert got["tile-i18n-legacy"] == (1, 0)  # label_mm on the row
    assert got["text-link-on"] == (1, 0)
    assert got["photo-type"] == (1, 0)  # in the published snapshot
    assert got["zone-presets"] == (0, 1)  # only in versions
    assert got["burmese-enabled"] == (1, 0)
    assert got["tile-both-layouts"] == (0, 1)  # the version has no layout_name
    assert got["author-old-shape"] == (0, 0)  # no works table: nothing to count
    assert db.read_bytes() == before


def test_main_prints_a_table(tmp_path, capsys):
    db = make_db(tmp_path / "data.db")
    assert ss.main(["--db", str(db)]) == 0
    out = capsys.readouterr().out
    assert "| text-link-on | tiles | 1 | 0 |" in out
