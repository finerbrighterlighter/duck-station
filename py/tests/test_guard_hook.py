"""Write-boundary guard hook (pb/pb_hooks/guard.pb.js, backend pass 2026-12-27)."""

from __future__ import annotations

import pytest

from htb.pbclient import PBError


def test_published_edit_without_pending_auto_marks_pending(pb_test):
    """Updating an editable field on a published record without pending=true must not silently drift."""
    ed = pb_test["client"]("editor")
    snap = {"data": {"identity": {"name": "Old"}}}
    rec = ed.create("profile", {"data": snap["data"], "published": snap, "published_at": "2026-12-08 00:00:00.000Z", "pending": False})
    try:
        # Direct edit forgetting pending=true -> guard sets pending=true
        updated = ed.update("profile", rec["id"], {"data": {"identity": {"name": "New"}}})
        assert updated["pending"] is True

        # Reverting back to match published with pending=false -> allowed to settle
        reverted = ed.update("profile", rec["id"], {"data": snap["data"], "pending": False})
        assert reverted["pending"] is False

        # Publish commit updating published + pending=false -> stays false
        next_snap = {"data": {"identity": {"name": "Published"}}}
        committed = ed.update("profile", rec["id"], {
            "data": next_snap["data"], "published": next_snap,
            "published_at": "2026-12-27 00:00:00.000Z", "pending": False,
        })
        assert committed["pending"] is False
    finally:
        ed.delete("profile", rec["id"])


def test_publish_at_only_does_not_flip_pending(pb_test):
    """Bookkeeping-only updates (publish_at) do not force pending=true."""
    ed = pb_test["client"]("editor")
    snap = {"slug": "guard-pa", "url": "/posts/guard-pa/", "lang": "en", "title": "Guard PA"}
    rec = ed.create("posts", {**snap, "published": snap, "published_at": "2026-12-08 00:00:00.000Z", "pending": False})
    try:
        updated = ed.update("posts", rec["id"], {"publish_at": "2027-01-01 00:00:00.000Z"})
        assert updated["pending"] is False
    finally:
        ed.delete("posts", rec["id"])


def test_rejects_unknown_tile_type(pb_test):
    ed = pb_test["client"]("editor")
    with pytest.raises(PBError) as exc:
        ed.create("tiles", {"type": "BogusTileType", "size": "small", "position": 1, "layout_name": "desktop"})
    assert exc.value.status == 400


def test_rejects_non_object_json_shapes(pb_test):
    ed = pb_test["client"]("editor")
    with pytest.raises(PBError) as exc:
        ed.create("tiles", {"type": "Clock", "size": "small", "position": 1, "layout_name": "desktop", "settings": [1, 2]})
    assert exc.value.status == 400
    with pytest.raises(PBError) as exc2:
        ed.create("cv_entries", {"section": "interests", "order": 1, "fields": ["not-an-object"]})
    assert exc2.value.status == 400
