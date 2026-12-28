"""Text tile links (2026-12-04): title_href, text_href and the whole-tile href in the CLI
(check_text_links; web/src/lib/text-tile.ts textHref, textHrefError, badMdLinks) and pb
migration 1700000020_text_links.js on a throwaway database: link_on "title" / "text" becomes
title_href / text_href, editable and published together."""

from __future__ import annotations

import json
import shutil
import sqlite3
import subprocess
from pathlib import Path

import pytest

from htb.cli.__main__ import main
from htb.cli.common import CLIError
from htb.cli.tiles import check_settings, text_href, text_href_error

PB_DIR = Path(__file__).resolve().parents[2] / "pb"
PB_BIN = PB_DIR / "pocketbase"


@pytest.fixture
def real_registry(monkeypatch):
    monkeypatch.delenv("HTB_TILE_REGISTRY", raising=False)


CASES = json.loads((Path(__file__).parent / "fixtures" / "text_links_cases.json").read_text())


@pytest.mark.parametrize("raw, out", CASES["allowed"] + [(raw, "") for raw in CASES["refused"]])
def test_text_href(raw, out):
    assert text_href(raw) == out
    assert bool(text_href_error(raw)) == (out == "")


def test_text_href_errors_name_the_fix():
    assert "https://" in text_href_error("http://x.org/")
    assert "mailto:you@example.com" in text_href_error("mailto:x")
    assert "tel:+66" in text_href_error("tel:abc")
    assert text_href_error("") == ""


def test_check_settings_text(real_registry):
    ok = {"title": "me@example.com", "title_href": "mailto:me@example.com", "text": "Call", "text_href": "tel:+66 2 201 0833"}
    assert check_settings(None, "Text", "small", ok) == ok
    with pytest.raises(CLIError, match="title_href 'http://x.org/'.*https://"):
        check_settings(None, "Text", "small", {"title": "A", "title_href": "http://x.org/"})
    with pytest.raises(CLIError, match=r"\[me\]\(javascript:x\) would show as plain text"):
        check_settings(None, "Text", "small", {"text": "Ask [me](javascript:x)"})
    with pytest.raises(CLIError, match="whole tile is a link"):
        check_settings(None, "Text", "small", {"title": "A", "href": "/about/", "title_href": "/cv/"})
    # an older record: link_on title makes href the title link, so both may be set
    assert check_settings(None, "Text", "small", {"title": "A", "href": "/about/", "link_on": "title", "text_href": "/cv/"})
    # a stored bad link does not block a change elsewhere
    assert check_settings(None, "Text", "small", {"title": "A", "title_href": "http://x/"}, changed={"title"})


@pytest.fixture
def ed(pb_test, real_registry):
    pb = pb_test["client"]("editor")
    before = {r["id"] for r in pb.list("tiles")}
    yield pb
    for r in pb.list("tiles"):
        if r["id"] not in before:
            pb.delete("tiles", r["id"])


def test_cli_contact_tile(ed, capsys):
    assert main(["tile", "add", "Text", "--size", "small", "--set", "title=me@example.com",
                 "--set", "title_href=mailto:me@example.com", "--set", "text=+66 2 201 0833",
                 "--set", "text_href=tel:+66 2 201 0833"], pb=ed) == 0
    rec = max(ed.list("tiles", filter="type = 'Text'"), key=lambda r: r["created"])
    assert rec["settings"]["title_href"] == "mailto:me@example.com"
    assert main(["tile", "set", rec["id"], "--set", "text_href=http://x.org/"], pb=ed) == 1
    assert "https://" in capsys.readouterr().err
    assert main(["tile", "set", rec["id"], "--set", "href=/about/"], pb=ed) == 1
    assert "whole tile is a link" in capsys.readouterr().err


def test_migration_writes_editable_and_published_together(tmp_path):
    migs = tmp_path / "migs"
    migs.mkdir()
    for f in sorted((PB_DIR / "pb_migrations").glob("*.js")):
        if f.name < "1700000020":
            shutil.copy(f, migs / f.name)
    data = tmp_path / "pb_data"
    subprocess.run([str(PB_BIN), "migrate", "up", f"--dir={data}", f"--migrationsDir={migs}"], check=True, capture_output=True)
    db = sqlite3.connect(data / "data.db")
    # the shared cases (also web migrateTextLinks), plus a pending record
    rows = [(c["id"], c["before"]) for c in CASES["migration"]] + [("textpend0000001", {"title": "Hi", "href": "/new/", "link_on": "title"})]
    for rid, settings in rows:
        pub = {"type": "Text", "size": "small", "position": 1, "settings": settings, "label_mm": ""}
        pending = 1 if rid == "textpend0000001" else 0
        if pending:  # an unpublished edit: the snapshot still has the older link
            pub = {**pub, "settings": {"title": "Hi", "href": "/old/", "link_on": "title"}}
        db.execute("INSERT INTO tiles (id, type, size, position, settings, label_mm, pending, published, published_at, unpublish, "
                   "created, updated) VALUES (?, 'Text', 'small', 1, ?, '', ?, ?, '2026-12-03 10:00:00.000Z', 0, "
                   "'2026-12-02 10:00:00.000Z', '2026-12-03 10:00:00.000Z')", (rid, json.dumps(settings), pending, json.dumps(pub)))
    db.execute("INSERT INTO tile_presets (id, name, type, settings, shapes, created, updated) VALUES ('presettext00001', 'T', "
               "'Text', ?, '{}', '2026-12-02 10:00:00.000Z', '2026-12-02 10:00:00.000Z')",
               (json.dumps({"title": "T", "text": "x", "href": "/a/", "link_on": "text"}),))
    db.commit()
    db.close()
    shutil.copy(PB_DIR / "pb_migrations" / "1700000020_text_links.js", migs)  # this one only (later ones: their own tests)
    subprocess.run([str(PB_BIN), "migrate", "up", f"--dir={data}", f"--migrationsDir={migs}"], check=True, capture_output=True)
    db = sqlite3.connect(data / "data.db")
    db.row_factory = sqlite3.Row
    recs = {r["id"]: dict(r) for r in db.execute("SELECT * FROM tiles WHERE type = 'Text'")}
    s = {k: json.loads(r["settings"]) for k, r in recs.items()}
    p = {k: json.loads(r["published"])["settings"] for k, r in recs.items()}
    for c in CASES["migration"]:  # editable and published the same
        assert s[c["id"]] == p[c["id"]] == c["after"], c["id"]
    assert s["textpend0000001"] == {"title": "Hi", "title_href": "/new/", "link_on": "tile"}
    assert p["textpend0000001"] == {"title": "Hi", "title_href": "/old/", "link_on": "tile"}
    for k, r in recs.items():  # nothing new becomes pending; updated stays
        assert r["pending"] == (1 if k == "textpend0000001" else 0) and r["updated"] == "2026-12-03 10:00:00.000Z"
    preset = db.execute("SELECT settings FROM tile_presets WHERE id = 'presettext00001'").fetchone()[0]
    assert json.loads(preset) == {"title": "T", "text": "x", "text_href": "/a/", "link_on": "tile"}
    db.close()
    # down: a single title or text link goes back to href with link_on
    subprocess.run([str(PB_BIN), "migrate", "down", "1", f"--dir={data}", f"--migrationsDir={migs}"],
                   check=True, capture_output=True, input=b"y\n")
    db = sqlite3.connect(data / "data.db")
    back = {r[0]: json.loads(r[1]) for r in db.execute("SELECT id, settings FROM tiles WHERE type = 'Text'")}
    assert back["texttitle000001"] == {"title": "Hi", "text": "b", "href": "https://x.org/", "link_on": "title"}
    assert back["texttext0000001"]["link_on"] == "text" and back["texttext0000001"]["href"] == "/posts/"
    assert back["texttile0000001"] == {"title": "Works", "href": "/works/", "link_on": "tile", "feed": "works"}
    db.close()
