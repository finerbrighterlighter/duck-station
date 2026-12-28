"""Tile templates (2026-12-04): one layout per tile record in the CLI, per-width list maxima,
and the split migration (pb/pb_migrations/1700000015_tile_per_layout.js).

    site tile add TYPE --size S [--layout desktop|phone]   (default: desktop)
    site tile set ID --size S --span CxR --position N      (the record's own layout)
    site tile move ID N

Throwaway PocketBase only (conftest pb_test). Uses the real registry.json."""

from __future__ import annotations

import json
import shutil
import sqlite3
import subprocess
from pathlib import Path

import pytest

from htb.cli.__main__ import main
from htb.cli.common import CLIError
from htb.cli.tiles import check_settings, layout_patch, max_count, slot

PB_DIR = Path(__file__).resolve().parents[2] / "pb"
PB_BIN = PB_DIR / "pocketbase"

LAYOUTS = ("desktop", "phone")


@pytest.fixture
def ed(pb_test, monkeypatch):
    monkeypatch.delenv("HTB_TILE_REGISTRY", raising=False)  # the real registry
    pb = pb_test["client"]("editor")
    before = {r["id"] for r in pb.list("tiles")}
    yield pb
    for r in pb.list("tiles"):
        if r["id"] not in before:
            pb.delete("tiles", r["id"])


def run(pb, *argv) -> int:
    return main(list(argv), pb=pb)


def mine(pb, ids):
    return {i: pb.get("tiles", i) for i in ids}


def board_ids(pb, layout, ids):
    recs = [pb.get("tiles", i) for i in ids]
    return [r["id"] for r in sorted(recs, key=lambda r: slot(r, layout)["position"])]


def one(lay, position, size, **extra):
    """A record of one layout."""
    return {"layout_name": lay, "size": size, "position": position, "layout": {lay: {"position": position, "size": size}}, **extra}


def test_slot_falls_back_to_size_and_position():
    old = {"size": "wide", "position": 7}
    assert slot(old, "phone") == {"position": 7, "size": "wide"}
    new = {"size": "wide", "position": 7, "layout": {"phone": {"position": 2, "size": "small"}}}
    assert slot(new, "phone") == {"position": 2, "size": "small"}
    assert slot(new, "desktop") == {"position": 7, "size": "wide"}


def test_layout_patch_writes_one_slot_and_its_mirror():
    rec = one("phone", 3, "wide")
    assert layout_patch(rec, "phone", {"position": 3, "size": "wide"}) == {}
    p = layout_patch(rec, "phone", {"position": 1, "size": "small"})
    assert p == {"layout": {"phone": {"position": 1, "size": "small"}}, "size": "small", "position": 1}
    # a record from before the split gets its layout_name and one slot
    old = {"size": "wide", "position": 3, "layout": {"desktop": {"position": 3, "size": "wide"}, "phone": {"position": 3, "size": "wide"}}}
    assert layout_patch(old, "desktop", {"position": 3, "size": "wide"}) == {
        "layout_name": "desktop", "layout": {"desktop": {"position": 3, "size": "wide"}}}


def test_max_count_per_layout_and_show_up_to_the_larger():
    assert max_count("Posts", "tall", "phone") == 3
    assert max_count("Posts", "tall", "desktop") == 5
    assert max_count("Clock", "small", "desktop") is None
    assert check_settings(None, "Posts", "tall", {"count": 5}) == {"count": 5}
    with pytest.raises(CLIError, match="1 to 5"):
        check_settings(None, "Posts", "tall", {"count": 6})
    # per layout sizes: phone large (6) beats desktop small (2)
    assert check_settings(None, "Posts", {"desktop": "small", "phone": "large"}, {"count": 6}) == {"count": 6}
    with pytest.raises(CLIError, match="1 to 6"):
        check_settings(None, "Posts", {"desktop": "small", "phone": "large"}, {"count": 7})


def test_max_count_follows_a_free_span():
    # spancaps.json (web/src/lib/spancaps.mjs): Works 7x2 desktop holds 8, Posts 5x1.5 desktop 6
    assert max_count("Works", "tall", "desktop", {"cols": 7, "rows": 2}) == 8
    assert max_count("Posts", "tall", "desktop", {"cols": 5, "rows": 1.5}) == 6
    assert max_count("Works", "tall", "phone", {"cols": 2, "rows": 2}) == 4
    assert max_count("Works", "tall", "desktop", None) == 3  # no span: the size
    assert max_count("Clock", "small", "desktop", {"cols": 7, "rows": 2}) is None
    spans = {"desktop": {"cols": 7, "rows": 2}}
    assert check_settings(None, "Works", "tall", {"count": 8}, spans=spans) == {"count": 8}
    with pytest.raises(CLIError, match="1 to 8"):
        check_settings(None, "Works", "tall", {"count": 9}, spans=spans)
    with pytest.raises(CLIError, match="1 to 3"):
        check_settings(None, "Works", "tall", {"count": 4})


def test_add_goes_on_one_layout_and_name_is_once_per_layout(ed, capsys):
    assert run(ed, "tile", "add", "Clock", "--size", "small") == 0
    assert run(ed, "tile", "add", "Clock", "--size", "wide", "--layout", "phone") == 0
    d, p = ed.list("tiles", filter='type = "Clock"', sort="-created")[1::-1]
    assert d["layout_name"] == "desktop" and set(d["layout"]) == {"desktop"}
    assert p["layout_name"] == "phone" and p["layout"] == {"phone": {"position": p["position"], "size": "wide"}}
    # Name: once per layout; any other type many times
    assert run(ed, "tile", "add", "Name", "--size", "large") == 0
    assert run(ed, "tile", "add", "Name", "--size", "large") != 0
    assert "once per layout" in capsys.readouterr().err
    assert run(ed, "tile", "add", "Name", "--size", "large", "--layout", "phone") == 0
    assert run(ed, "tile", "add", "Clock", "--size", "small") == 0
    capsys.readouterr()
    assert run(ed, "tile", "list") == 0
    out = capsys.readouterr().out
    assert out.splitlines()[0].split()[:5] == ["id", "type", "layout", "shape", "pos"]


def test_name_show_hint_false(ed):
    assert run(ed, "tile", "add", "Name", "--size", "large") == 0
    tid = ed.list("tiles")[-1]["id"]
    assert run(ed, "tile", "set", tid, "--set", "show_hint=false") == 0
    assert ed.get("tiles", tid)["settings"]["show_hint"] is False


def test_set_span_checks_count_against_the_span(ed):
    assert run(ed, "tile", "add", "Works", "--size", "tall", "--set", "count=3") == 0
    tid = ed.list("tiles")[-1]["id"]
    assert run(ed, "tile", "set", tid, "--set", "count=8") != 0  # tall holds 3
    assert run(ed, "tile", "set", tid, "--span", "7x2", "--set", "count=8") == 0
    assert ed.get("tiles", tid)["settings"]["count"] == 8


def test_add_goes_last_on_its_layout(ed, capsys):
    assert run(ed, "tile", "add", "Clock", "--size", "wide", "--layout", "phone") == 0
    rec = ed.list("tiles", filter='type = "Clock"', sort="-created")[0]
    assert rec["layout"] == {"phone": {"position": rec["position"], "size": "wide"}} and rec["size"] == "wide"
    assert rec["pending"] is True
    assert "phone" in capsys.readouterr().out


def test_set_changes_the_records_own_layout(ed, capsys):
    ids = [ed.create("tiles", {"type": "Clock", "pending": False, **one("phone", 1000 + i, size)})["id"]
           for i, size in enumerate(["wide", "small", "small"], start=1)]
    desk = ed.create("tiles", {"type": "Clock", **one("desktop", 1, "wide")})["id"]
    a, b, c = ids
    assert run(ed, "tile", "set", a, "--size", "small", "--position", "999") == 0
    recs = mine(ed, ids)
    assert recs[a]["layout"] == {"phone": {"position": recs[a]["position"], "size": "small"}} and recs[a]["size"] == "small"
    assert board_ids(ed, "phone", ids) == [b, c, a]
    assert "(phone)" in capsys.readouterr().out
    assert ed.get("tiles", desk)["position"] == 1  # the desktop board did not move


def test_set_rejects_a_size_the_type_lacks_and_size_via_set(ed):
    r = ed.create("tiles", {"type": "Clock", **one("phone", 2001, "small")})
    assert run(ed, "tile", "set", r["id"], "--size", "large") != 0
    assert run(ed, "tile", "set", r["id"], "--set", "size=wide") != 0
    assert ed.get("tiles", r["id"])["layout"]["phone"]["size"] == "small"


def test_move_on_the_records_board(ed):
    ids = [ed.create("tiles", {"type": "Duck", **one("desktop", 3000 + i, "small")})["id"] for i in range(1, 4)]
    other = ed.create("tiles", {"type": "Duck", **one("phone", 3000, "small")})["id"]
    a, b, c = ids
    assert run(ed, "tile", "move", c, "1") == 0
    assert board_ids(ed, "desktop", ids)[:1] == [c]
    assert run(ed, "tile", "move", a, "99") == 0
    assert board_ids(ed, "desktop", ids)[-1] == a
    assert ed.get("tiles", other)["position"] == 3000  # the phone board stays


def test_successor_must_be_on_the_same_board(ed):
    p = ed.create("tiles", {"type": "WorkingOn", **one("phone", 5000, "wide")})["id"]
    d = ed.create("tiles", {"type": "WorkingOn", **one("desktop", 5000, "wide")})["id"]
    assert run(ed, "tile", "add", "NextStop", "--size", "wide", "--until", "2027-01-18", "--then", p) != 0
    assert run(ed, "tile", "add", "NextStop", "--size", "wide", "--until", "2027-01-18", "--then", d) == 0
    assert ed.list("tiles", filter='type = "NextStop"', sort="-created")[0]["successor"] == d


def test_migrations_added_the_layout_fields_and_presets(pb_test):
    """1700000005 (layout), 1700000015 (layout_name, pair) and 1700000016 (tile_presets, editors only)."""
    su = pb_test["client"]("superuser")
    coll = su._request("GET", "/api/collections/tiles").json()
    names = {f["name"]: f["type"] for f in coll["fields"]}
    assert names.get("layout") == "json" and names.get("layout_name") == "select" and names.get("pair") == "text"
    presets = su._request("GET", "/api/collections/tile_presets").json()
    assert {f["name"] for f in presets["fields"]} >= {"name", "type", "settings", "shapes"}
    assert all(presets[k] == '@request.auth.collectionName = "editors"' for k in ("listRule", "viewRule", "createRule", "updateRule", "deleteRule"))
    ed = pb_test["client"]("editor")
    made = ed.create("tile_presets", {"name": "Trondheim clock", "type": "Clock", "settings": {"city": "TRONDHEIM"},
                                      "shapes": {"desktop": {"size": "small"}, "phone": {"size": "small"}}})
    ed.delete("tile_presets", made["id"])


def test_split_migration_on_a_board_from_before(tmp_path):
    """1700000015 on a database with tiles of the round 3 shape: each two-layout tile splits in
    place (the desktop record keeps its id, the phone record is new); editable fields and the
    snapshot are written together, so nothing becomes pending; colour_phone becomes the phone
    record's colour; successors map per layout; a phone-only tile stays one record."""
    migs = tmp_path / "migs"
    migs.mkdir()
    for f in sorted((PB_DIR / "pb_migrations").glob("*.js")):
        if f.name < "1700000015":
            shutil.copy(f, migs / f.name)
    data = tmp_path / "pb_data"
    subprocess.run([str(PB_BIN), "migrate", "up", f"--dir={data}", f"--migrationsDir={migs}"], check=True, capture_output=True)
    db = sqlite3.connect(data / "data.db")
    both = lambda d, p: {"desktop": d, "phone": p}
    rows = [
        # id, type, settings, layout, successor, show_until
        ("nextstop0000001", "NextStop", {"place": "TRONDHEIM", "colour": "yellow", "colour_phone": "navy"},
         both({"position": 1, "size": "wide", "span": {"cols": 5, "rows": 1}}, {"position": 3, "size": "wide"}), "arrived00000001", "2027-01-18 00:00:00.000Z"),
        ("arrived00000001", "WorkingOn", {"text": "TRONDHEIM", "status": "Arrived"},
         both({"position": 2, "size": "wide"}, {"position": 4, "size": "wide"}), "", ""),
        ("phoneonly000001", "Text", {"title": "Posts", "colour": "yellow"},
         both({"position": 9, "size": "large", "hidden": True}, {"position": 5, "size": "large"}), "", ""),
    ]
    for rid, typ, settings, layout, succ, until in rows:
        snap = {"type": typ, "size": layout["desktop"]["size"], "position": layout["desktop"]["position"], "settings": settings,
                "label_mm": "", "show_from": "", "show_until": until, "successor": succ, "layout": layout}
        db.execute("INSERT INTO tiles (id, type, size, position, settings, label_mm, show_from, show_until, successor, layout, pending, "
                   "published, published_at, unpublish, created, updated) VALUES (?, ?, ?, ?, ?, '', '', ?, ?, ?, 0, ?, "
                   "'2026-12-03 10:00:00.000Z', 0, '2026-12-02 10:00:00.000Z', '2026-12-03 10:00:00.000Z')",
                   (rid, typ, snap["size"], snap["position"], json.dumps(settings), until, succ, json.dumps(layout), json.dumps(snap)))
    db.commit()
    db.close()
    subprocess.run([str(PB_BIN), "migrate", "up", f"--dir={data}", f"--migrationsDir={PB_DIR / 'pb_migrations'}"], check=True, capture_output=True)
    db = sqlite3.connect(data / "data.db")
    db.row_factory = sqlite3.Row
    recs = {r["id"]: dict(r) for r in db.execute("SELECT * FROM tiles")}
    assert len(recs) == 5  # two split, one phone-only
    for r in recs.values():
        pub = json.loads(r["published"])
        assert r["pending"] == 0 and r["unpublish"] == 0
        for k in ("type", "size", "position", "successor", "layout_name", "pair", "show_until"):
            assert pub[k] == r[k], (r["id"], k)
        assert pub["settings"] == json.loads(r["settings"]) and pub["layout"] == json.loads(r["layout"])
        assert "colour_phone" not in pub["settings"]
    ns = recs["nextstop0000001"]
    assert ns["layout_name"] == "desktop" and json.loads(ns["layout"]) == {"desktop": {"position": 1, "size": "wide", "span": {"cols": 5, "rows": 1}}}
    assert json.loads(ns["settings"])["colour"] == "yellow" and ns["successor"] == "arrived00000001" and ns["pair"] == ""
    phone = {r["pair"]: r for r in recs.values() if r["layout_name"] == "phone" and r["pair"]}
    nsp, arp = phone["nextstop0000001"], phone["arrived00000001"]
    assert json.loads(nsp["settings"]) == {"place": "TRONDHEIM", "colour": "navy"}
    assert json.loads(nsp["layout"]) == {"phone": {"position": 3, "size": "wide"}} and nsp["position"] == 3
    assert nsp["successor"] == arp["id"]  # phone to phone
    assert nsp["show_until"] == "2027-01-18 00:00:00.000Z" and nsp["published_at"] == ns["published_at"]
    assert nsp["created"] == ns["created"] and nsp["updated"] == ns["updated"]
    po = recs["phoneonly000001"]
    assert po["layout_name"] == "phone" and json.loads(po["layout"]) == {"phone": {"position": 5, "size": "large"}}
    initial = {r[0] for r in db.execute("SELECT record FROM versions WHERE coll = 'tiles' AND kind = 'initial'")}
    assert initial == {nsp["id"], arp["id"]}


# ------------------------------------------------------------------ v3 free spans

def test_valid_and_parse_span():
    from htb.cli.tiles import parse_span, valid_span
    assert valid_span({"cols": 7, "rows": 1.5}, "desktop") == {"cols": 7, "rows": 1.5}
    assert valid_span({"cols": 7, "rows": 2.0}, "desktop") == {"cols": 7, "rows": 2}
    assert valid_span({"cols": 3, "rows": 1}, "phone") is None
    assert valid_span({"cols": 2, "rows": 1.25}, "phone") is None
    assert valid_span({"cols": True, "rows": 1}, "desktop") is None
    assert parse_span("8x2", "desktop") == {"cols": 8, "rows": 2}
    assert parse_span("none", "phone") is None
    with pytest.raises(CLIError, match="COLSxROWS"):
        parse_span("13x1", "desktop")
    with pytest.raises(CLIError):
        parse_span("wide", "desktop")


def test_slot_keeps_a_valid_span_only():
    rec = {"size": "large", "position": 1, "layout": {"desktop": {"position": 1, "size": "large", "span": {"cols": 7, "rows": 1.5}},
                                                      "phone": {"position": 1, "size": "large", "span": {"cols": 5, "rows": 1}}}}
    assert slot(rec, "desktop") == {"position": 1, "size": "large", "span": {"cols": 7, "rows": 1.5}}
    assert slot(rec, "phone") == {"position": 1, "size": "large"}


def test_set_span_and_moves_keep_it(ed, capsys):
    ids = [ed.create("tiles", {"type": "Duck", **one("desktop", 4000 + i, "small")})["id"] for i in range(1, 3)]
    a, b = ids
    assert run(ed, "tile", "set", a, "--span", "7x1.5") == 0
    r = ed.get("tiles", a)
    assert r["layout"] == {"desktop": {"position": r["position"], "size": "small", "span": {"cols": 7, "rows": 1.5}}}
    assert r["pending"] is True
    assert run(ed, "tile", "move", b, "1") == 0  # renumbers the board, a keeps its span
    assert ed.get("tiles", a)["layout"]["desktop"]["span"] == {"cols": 7, "rows": 1.5}
    p = ed.create("tiles", {"type": "Duck", **one("phone", 4000, "small")})["id"]
    assert run(ed, "tile", "set", p, "--span", "3x1") != 0  # phone has 2 columns
    assert run(ed, "tile", "set", a, "--span", "none") == 0
    assert "span" not in ed.get("tiles", a)["layout"]["desktop"]


def test_colour_is_one_of_the_tile_colours():
    assert check_settings(None, "Text", "small", {"colour": "yellow"}) == {"colour": "yellow"}
    with pytest.raises(CLIError, match="colour 'photo'"):
        check_settings(None, "Text", "small", {"colour": "photo"})
    # an old stored value that this command does not touch is left alone
    assert check_settings(None, "Text", "small", {"colour": "red", "title": "x"}, changed={"title"})["colour"] == "red"


def test_each_layouts_record_has_its_own_colour(ed):
    assert run(ed, "tile", "add", "Text", "--size", "small", "--set", "title=Hi", "--set", "colour=yellow") == 0
    assert run(ed, "tile", "add", "Text", "--size", "small", "--layout", "phone", "--set", "title=Hi", "--set", "colour=navy") == 0
    d, p = ed.list("tiles", filter='type = "Text"', sort="-created")[1::-1]
    assert (d["layout_name"], d["settings"]["colour"]) == ("desktop", "yellow")
    assert (p["layout_name"], p["settings"]["colour"]) == ("phone", "navy")
    assert run(ed, "tile", "set", p["id"], "--set", "colour=purple") != 0
