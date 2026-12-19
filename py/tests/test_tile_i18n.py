"""Localisation S3: migration 1700000026_tile_i18n.js on a throwaway database.

label_mm, settings.title_my and settings.text_my move into tiles.i18n.mm, on the editable
fields and, separately, on the published snapshot. A pending record stays pending with its
pending values (moved the same way); no record becomes pending; `updated` does not change.
Down puts everything back. Plus the CLI: i18n is a JSON field, the old keys are refused."""

from __future__ import annotations

import json
import shutil
import sqlite3
import subprocess
from pathlib import Path

import pytest

from htb.cli.common import CLIError
from htb.cli.tiles import check_i18n

PB_DIR = Path(__file__).resolve().parents[2] / "pb"
PB_BIN = PB_DIR / "pocketbase"
MIG = "1700000026_tile_i18n.js"
CASES = json.loads((Path(__file__).parent / "fixtures" / "tile_i18n_cases.json").read_text())["cases"]


def _db_before(tmp_path: Path) -> Path:
    migs = tmp_path / "migs"
    migs.mkdir()
    for f in sorted((PB_DIR / "pb_migrations").glob("*.js")):
        if f.name < MIG:
            shutil.copy(f, migs / f.name)
    data = tmp_path / "pb_data"
    subprocess.run([str(PB_BIN), "migrate", "up", f"--dir={data}", f"--migrationsDir={migs}"], check=True, capture_output=True)
    db = sqlite3.connect(data / "data.db")
    rows = [
        # id, type, settings (editable), label_mm (editable), pending, published snapshot (or None)
        # the shared cases (fixtures/tile_i18n_cases.json; web legacyToI18n, admin History restore): published, no edit
        *[(c["id"], c["type"], c["before"]["settings"], c["before"]["label_mm"], 0, {"type": c["type"], **c["before"]}) for c in CASES],
        # pending: the working copy has a new Burmese text, the snapshot an older one
        ("text00000000002", "Text", {"title": "Posts", "title_my": "ပို့စ်", "text_my": "အသစ်"}, "", 1,
         {"type": "Text", "settings": {"title": "Posts", "title_my": "ပို့စ်များ"}, "label_mm": ""}),
        # pending, nothing Burmese: untouched
        ("hours0000000001", "WorkHours", {"zone": "Asia/Bangkok"}, "", 1,
         {"type": "WorkHours", "settings": {"zone": "Europe/Oslo"}, "label_mm": ""}),
        # new (never published)
        ("clock0000000001", "Clock", {"zone": "Asia/Yangon"}, "နာရီ", 1, None),
        # a whitespace-only label is not a text: untouched both ways
        ("space0000000001", "Clock", {"zone": "Asia/Yangon"}, "  ", 0,
         {"type": "Clock", "settings": {"zone": "Asia/Yangon"}, "label_mm": "  "}),
        # NULL settings stay NULL (up and down); a snapshot without settings gets none
        ("nulls0000000001", "Clock", None, "နာရီ", 0, {"type": "Clock", "label_mm": "နာရီ"}),
    ]
    for rid, typ, settings, label, pending, pub in rows:
        db.execute(
            "INSERT INTO tiles (id, type, size, position, settings, label_mm, show_from, show_until, successor, layout, layout_name, "
            "pending, published, published_at, unpublish, created, updated) VALUES (?, ?, 'small', 1, ?, ?, '', '', '', "
            "'{\"desktop\":{\"position\":1,\"size\":\"small\"}}', 'desktop', ?, ?, '2026-12-03 10:00:00.000Z', 0, "
            "'2026-12-02 10:00:00.000Z', '2026-12-03 10:00:00.000Z')",
            (rid, typ, json.dumps(settings, ensure_ascii=False) if settings is not None else None, label, pending, json.dumps(pub, ensure_ascii=False) if pub else None))
    db.commit()
    db.close()
    return data


def _rows(data: Path) -> dict[str, dict]:
    db = sqlite3.connect(data / "data.db")
    db.row_factory = sqlite3.Row
    out = {}
    for r in db.execute("SELECT * FROM tiles"):
        d = dict(r)
        for k in ("settings", "published", "i18n"):
            if d.get(k):
                d[k] = json.loads(d[k])
        out[d["id"]] = d
    db.close()
    return out


# the migrations this test knows (1700000032 based_in tiles and later: their own tests)
UNTIL = "1700000032"


def _migrate(data: Path, *args: str, stdin: str | None = None) -> None:
    migs = data.parent / "migs-all"
    if not migs.exists():
        migs.mkdir()
        for f in sorted((PB_DIR / "pb_migrations").glob("*.js")):
            if f.name < UNTIL:
                shutil.copy(f, migs / f.name)
    subprocess.run([str(PB_BIN), "migrate", *args, f"--dir={data}", f"--migrationsDir={migs}"],
                   check=True, capture_output=True, input=stdin, text=True)


def test_tile_i18n_migration_up_and_down(tmp_path):
    data = _db_before(tmp_path)
    before = _rows(data)
    _migrate(data, "up")
    after = _rows(data)

    for rid, b in before.items():  # flags and timestamps never change
        a = after[rid]
        for k in ("pending", "unpublish", "updated", "published_at", "type"):
            assert a[k] == b[k], (rid, k)

    for c in CASES:  # the editable fields and the published snapshot move the same way
        a = after[c["id"]]
        for side in (a, a["published"]):
            assert {k: side.get(k) for k in ("label_mm", "settings", "i18n")} == c["after"], (c["id"], side)

    p = after["text00000000002"]  # pending: each side keeps its own value
    assert p["pending"] == 1
    assert p["i18n"] == {"mm": {"title": "ပို့စ်", "text": "အသစ်"}}
    assert p["published"]["i18n"] == {"mm": {"title": "ပို့စ်များ"}}
    assert p["settings"] == {"title": "Posts"} and p["published"]["settings"] == {"title": "Posts"}

    h = after["hours0000000001"]  # nothing Burmese: not written
    assert h["settings"] == before["hours0000000001"]["settings"] and h["published"] == before["hours0000000001"]["published"]
    assert not h.get("i18n")

    c = after["clock0000000001"]
    assert c["i18n"] == {"mm": {"label": "နာရီ"}} and c["published"] is None

    sp = after["space0000000001"]
    assert sp["label_mm"] == "  " and not sp.get("i18n") and sp["published"] == before["space0000000001"]["published"]
    nu = after["nulls0000000001"]
    assert nu["settings"] is None and nu["i18n"] == {"mm": {"label": "နာရီ"}}
    assert "settings" not in nu["published"] and nu["published"]["label_mm"] == ""

    assert sum(r["pending"] for r in after.values()) == sum(r["pending"] for r in before.values()) == 3

    # down 6: 1700000027 (posts.hide_duck), 1700000028 (posts.duck), 1700000029 (admin thumbnails),
    # 1700000030 (Photo split) and 1700000031 (publish targets) are newer, so they go first
    _migrate(data, "down", "6", stdin="y\n")
    down = _rows(data)
    def drop_empty(v):  # an empty title_my / text_my does not come back (it meant nothing)
        if isinstance(v, dict):
            return {k: drop_empty(x) for k, x in v.items() if not (k in ("title_my", "text_my") and x == "")}
        return v
    for rid, b in before.items():
        d = down[rid]
        assert "i18n" not in d
        for k in ("settings", "label_mm", "published", "pending", "updated"):
            assert drop_empty(d[k]) == drop_empty(b[k]), (rid, k)


def test_cli_i18n_checks():
    check_i18n({"i18n": {"mm": {"label": "x", "text": "[a](/about/)"}}})
    with pytest.raises(CLIError, match="i18n.mm.text"):
        check_i18n({"i18n": {"mm": {"text": "[a](http://x.com)"}}})
    with pytest.raises(CLIError, match="label, title or text"):
        check_i18n({"i18n": {"mm": {"caption": "x"}}})
    with pytest.raises(CLIError, match="i18n.mm.label"):
        check_i18n({"label_mm": "x"})
    with pytest.raises(CLIError, match="i18n.mm.title"):
        check_i18n({"settings": {"title_my": "x"}})
    with pytest.raises(CLIError, match="English"):
        check_i18n({"i18n": {"en": {"label": "x"}}})


def test_cli_i18n_values_stay_text_and_only_keys_set_now_are_refused():
    from htb.cli.common import apply_sets
    rec = {"settings": {"title": "A", "title_my": "old"}, "label_mm": "old", "i18n": {"mm": {"label": "x"}}}
    patch = apply_sets("tiles", rec, ["i18n.mm.label=2026", "i18n.mm.title=true", "i18n.mm.text=null"], default_json="settings")
    assert patch["i18n"] == {"mm": {"label": "2026", "title": "true", "text": "null"}}
    check_i18n(patch, ["i18n.mm.label=2026"])  # the record's own old keys are not this command's
    patch = apply_sets("tiles", rec, ["colour=yellow"], default_json="settings")
    check_i18n(patch, ["colour=yellow"])
    with pytest.raises(CLIError, match="i18n.mm.title"):
        check_i18n(apply_sets("tiles", rec, ["title_my=x"], default_json="settings"), ["title_my=x"])
    with pytest.raises(CLIError, match="i18n.mm.label"):
        check_i18n(apply_sets("tiles", rec, ["label_mm=y"], default_json="settings"), ["label_mm=y"])
