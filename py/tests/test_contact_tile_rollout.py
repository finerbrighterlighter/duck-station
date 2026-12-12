"""ops/contact_tile_rollout.py (Contact tile rollout step 3): the queued Text tiles become Contact tiles in place."""

from __future__ import annotations

import importlib.util
import io
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
_spec = importlib.util.spec_from_file_location("contact_tile_rollout", ROOT / "ops" / "contact_tile_rollout.py")
R = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(R)


def _tile(i, typ, lay, settings, successor="", span=(5, 1)):
    slot = {"position": 23, "size": "small", "span": {"cols": span[0], "rows": span[1]}}
    return {"id": i, "type": typ, "layout_name": lay, "size": "small", "position": 23, "layout": {lay: slot}, "settings": settings, "successor": successor}


TEXT = {"colour": "yellow", "heading": "small", "link_on": "tile", "text": "[a](mailto:a@b.c)", "title": "Contact me"}


class FakePB:
    def __init__(self, tiles):
        self.tiles = tiles
        self.updates = []

    def list(self, coll, **kw):
        assert coll == "tiles"
        return self.tiles

    def update(self, coll, rid, data, files=None):
        self.updates.append((coll, rid, data))
        return {"id": rid, **data}


@pytest.fixture
def board():
    return [_tile("ns_d", "NextStop", "desktop", {}, successor="aj08uli147azre0"),
            _tile("aj08uli147azre0", "Text", "desktop", dict(TEXT)),
            _tile("ns_p", "NextStop", "phone", {}, successor="0y2ckxsdyjxhhk7"),
            _tile("0y2ckxsdyjxhhk7", "Text", "phone", dict(TEXT, colour="navy"), span=(2, 1))]


def test_dry_run_prints_the_plan_and_writes_nothing(board):
    pb, out = FakePB(board), io.StringIO()
    assert R.run(pb, False, out) == 0
    text = out.getvalue()
    assert pb.updates == []
    assert "aj08uli147azre0: Text -> Contact on the desktop board; slot kept: position 23, size small, span 5x1" in text
    assert "successor of ns_d (unchanged)" in text and "successor of ns_p (unchanged)" in text
    assert 'patch 0y2ckxsdyjxhhk7: {"type": "Contact", "settings": {"colour": "navy"}}' in text
    assert "dry run" in text


def test_write_makes_pending_edits_in_place_and_a_second_run_finds_nothing(board):
    pb = FakePB(board)
    R.run(pb, True, io.StringIO())
    assert [(c, i, d["type"], d["settings"], d["pending"]) for c, i, d in pb.updates] == [
        ("tiles", "aj08uli147azre0", "Contact", {"colour": "yellow"}, True),
        ("tiles", "0y2ckxsdyjxhhk7", "Contact", {"colour": "navy"}, True),
    ]
    for _, i, d in pb.updates:
        next(t for t in board if t["id"] == i).update(type=d["type"], settings=d["settings"])
    out = io.StringIO()
    R.run(pb, True, out)
    assert len(pb.updates) == 2 and "nothing to do" in out.getvalue()


def test_another_title_becomes_the_label_and_other_types_are_skipped(board):
    board[1]["settings"]["title"] = "Write to me"
    board[3]["type"] = "Clock"
    changes, lines = R.plan(board, R.QUEUED)
    assert changes == [("aj08uli147azre0", {"type": "Contact", "settings": {"colour": "yellow", "label": "Write to me"}})]
    assert "0y2ckxsdyjxhhk7: a Clock tile, not the queued Text tile; skipped" in lines
