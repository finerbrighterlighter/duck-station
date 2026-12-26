"""ops/compare_dist.py (localisation plan S0): the compare step normalises Astro asset
hashes only, reports every other difference, and drops lines the caller ignores."""

from __future__ import annotations

import importlib.util
import re
import sqlite3
import json
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("compare_dist", REPO / "ops" / "compare_dist.py")
cd = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cd)


def tree(root: Path, files: dict[str, str]) -> Path:
    for rel, text in files.items():
        p = root / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(text, encoding="utf-8")
    return root


def test_asset_hashes_are_normalised(tmp_path):
    a = tree(tmp_path / "a", {"index.html": '<link href="/_astro/index.AbC12_-x.css">', "_astro/index.AbC12_-x.css": "x{}"})
    b = tree(tmp_path / "b", {"index.html": '<link href="/_astro/index.ZZZZZZZZ.css">', "_astro/index.ZZZZZZZZ.css": "x{}"})
    assert cd.compare(a, b, []) == []


def test_other_differences_are_reported(tmp_path):
    a = tree(tmp_path / "a", {"index.html": "<p>one</p>", "gone.txt": "x", "_astro/s.AAAAAAAA.css": "a{}"})
    b = tree(tmp_path / "b", {"index.html": "<p>two</p>", "new.txt": "y", "_astro/s.BBBBBBBB.css": "b{}"})
    out = cd.compare(a, b, [])
    heads = [ln for ln in out if not ln.startswith("    ")]
    assert heads == ["only in A: gone.txt", "only in B: new.txt", "differs: _astro/s.~.css", "differs: index.html"]


def test_ignored_lines(tmp_path):
    a = tree(tmp_path / "a", {"_redirects": "# lang off: nb\n/mm/ / 302\n"})
    b = tree(tmp_path / "b", {"_redirects": "# lang off: mm\n/mm/ / 302\n"})
    assert cd.compare(a, b, []) != []
    assert cd.compare(a, b, [re.compile(r"^# lang off:")]) == []


def test_set_burmese_patches_data_and_snapshot(tmp_path):
    db = tmp_path / "data.db"
    con = sqlite3.connect(db)
    con.execute("create table settings (id text, data text, published text)")
    langs = [{"id": "en", "enabled": True}, {"id": "mm", "enabled": False}]
    con.execute("insert into settings values ('s', ?, ?)",
                (json.dumps({"languages": langs}), json.dumps({"data": {"languages": langs}})))
    con.commit()
    con.close()
    cd.set_burmese(db, True)
    data, pub = sqlite3.connect(db).execute("select data, published from settings").fetchone()
    for d in (json.loads(data), json.loads(pub)["data"]):
        assert d["burmese_enabled"] is True
        assert [x["enabled"] for x in d["languages"]] == [True, True]


def test_scope_ids_are_normalised_only_on_request(tmp_path):
    a = tree(tmp_path / "a", {"index.html": '<p data-astro-cid-abc123xy>x</p>', "_astro/i.AAAAAAAA.css": "p[data-astro-cid-abc123xy]{}"})
    b = tree(tmp_path / "b", {"index.html": '<p data-astro-cid-zz99zz99>x</p>', "_astro/i.BBBBBBBB.css": "p[data-astro-cid-zz99zz99]{}"})
    assert cd.compare(a, b, []) != []
    assert cd.compare(a, b, [], scope_ids=True) == []
    # an element that lost its scope is still a difference
    c = tree(tmp_path / "c", {"index.html": "<p>x</p>", "_astro/i.CCCCCCCC.css": "p[data-astro-cid-zz99zz99]{}"})
    assert cd.compare(a, c, [], scope_ids=True) != []


def test_css_per_page_compares_what_a_page_loads(tmp_path):
    a = tree(tmp_path / "a", {
        "index.html": '<head><link rel="stylesheet" href="/_astro/Base.AAAAAAAA.css">\n<link rel="stylesheet" href="/_astro/Tile.AAAAAAAA.css">\n</head>',
        "_astro/Base.AAAAAAAA.css": "a{x:1}", "_astro/Tile.AAAAAAAA.css": "b{y:2}"})
    b = tree(tmp_path / "b", {
        "index.html": '<head><link rel="stylesheet" href="/_astro/Base.BBBBBBBB.css">\n<link rel="stylesheet" href="/_astro/templates.BBBBBBBB.css">\n</head>',
        "_astro/Base.BBBBBBBB.css": "a{x:1}", "_astro/templates.BBBBBBBB.css": "b{y:2}"})
    assert cd.compare(a, b, []) != []
    assert cd.compare(a, b, [], css_per_page=True) == []
    c = tree(tmp_path / "c", {
        "index.html": '<head><link rel="stylesheet" href="/_astro/Base.CCCCCCCC.css">\n</head>',
        "_astro/Base.CCCCCCCC.css": "a{x:1}b{y:3}"})
    out = cd.compare(a, c, [], css_per_page=True)
    assert "differs: index.html" in out and any("y:3" in ln for ln in out)


def test_set_burmese_fixtures_patches_data_and_snapshot(tmp_path):
    langs = [{"id": "en", "enabled": True}, {"id": "mm", "enabled": False}]
    (tmp_path / "settings.json").write_text(json.dumps([{"id": "s", "data": {"languages": langs},
                                                          "published": {"data": {"languages": langs}}}]))
    cd.set_burmese_fixtures(tmp_path, True)
    rec = json.loads((tmp_path / "settings.json").read_text())[0]
    for d in (rec["data"], rec["published"]["data"]):
        assert d["burmese_enabled"] is True
        assert [x["enabled"] for x in d["languages"]] == [True, True]


fb_spec = importlib.util.spec_from_file_location("fixture_board", REPO / "ops" / "fixture_board.py")
fb = importlib.util.module_from_spec(fb_spec)
fb_spec.loader.exec_module(fb)


def test_fixture_board_places_every_type_size_and_view_on_both_layouts(tmp_path):
    """Streamline Phase 0: the fixture board holds every registry type x size x view, per layout."""
    out = fb.make(tmp_path / "fx", REPO / "web" / "test" / "fixtures")
    tiles = json.loads((out / "tiles.json").read_text())
    registry = json.loads(fb.REGISTRY.read_text())
    want = set()
    for t, spec in registry.items():
        key, views = fb.views_of(spec)
        want |= {(layout, t, size, view) for layout in fb.LAYOUTS for size in spec["sizes"] for view in views}
    got = set()
    for r in tiles:
        p = r["published"]
        key, _ = fb.views_of(registry[p["type"]])
        got.add((p["layout_name"], p["type"], p["size"], p["settings"].get(key, "") if key else ""))
        assert set(p["layout"]) == {p["layout_name"]}
        assert re.fullmatch(r"[a-z0-9]{15}", r["id"])
    assert got == want
    assert len({r["id"] for r in tiles}) == len(tiles)
    # every colour meets every layout; the same source gives the same bytes
    assert {r["published"]["settings"]["colour"] for r in tiles} == set(fb.COLOURS)
    again = fb.make(tmp_path / "fx2", REPO / "web" / "test" / "fixtures")
    assert (again / "tiles.json").read_bytes() == (out / "tiles.json").read_bytes()


def test_main_checkout_is_found_from_a_worktree():
    """A worktree has no pb/pb_data: PB_DATA points at the main checkout's (read-only snapshot)."""
    assert (cd.MAIN / ".git").exists()
    assert cd.PB_DATA == cd.MAIN / "pb" / "pb_data"
