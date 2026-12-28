"""Admin UX redesign, decision Q4: a publish deletes the records it removed.

After a good publish and swap, run.delete_removed() deletes (a) each record the
publish removed and (b) older removals that have version history. Each first gets
a `versions` row {kind: "removed"} with its last published snapshot. Records that
another record still points at, records edited during the build and records that
were never live stay.

All against the throwaway PocketBase (conftest `pb_test`) and a temp releases/ folder.
"""

from __future__ import annotations

import uuid

import pytest

from htb.pbclient import PBError
from htb.publish.run import publish
from test_publish import fake_builder, previous_release, root  # noqa: F401 - fixture

CHECKS = ("headers",)  # tiles have no page, so the URL check has nothing to say


def tile(pb, *, published: bool, pending: bool = False, unpublish: bool = False, **extra) -> dict:
    label = "rc-" + uuid.uuid4().hex[:8]
    data = {"type": "Text", "size": "small", "settings": {"text": label}, "pending": pending, "unpublish": unpublish}
    if published:
        data["published"] = {"type": "Text", "size": "small", "settings": {"text": label}}
        data["published_at"] = "2026-01-01 00:00:00.000Z"
    return pb.create("tiles", data | extra)


def gone(pb, coll: str, rec_id: str) -> bool:
    with pytest.raises(PBError) as exc:
        pb.get(coll, rec_id)
    return exc.value.status == 404


def history(pb, rec_id: str) -> list[dict]:
    return pb.list("versions", filter=f'record = "{rec_id}"', sort="created")


def log_lines(pb, publish_id: str) -> list[str]:
    return [line["text"] for line in pb.get("publishes", publish_id)["log"]]


def go(pb, root, builder=fake_builder, only=None):  # noqa: F811
    return publish(pb, root, builder=builder, checks=CHECKS, cv=False, only=only)


def test_published_removal_is_deleted_with_a_removed_version(pb_test, root):  # noqa: F811
    pb = pb_test["client"]("editor")
    previous_release(root)
    t = tile(pb, published=True, pending=True, unpublish=True)
    snap = t["published"]

    res = go(pb, root, only={t["id"]})

    assert res.ok, res.failed
    assert gone(pb, "tiles", t["id"])
    rows = history(pb, t["id"])
    assert [r["kind"] for r in rows] == ["removed"]
    assert rows[0]["snapshot"] == snap and rows[0]["coll"] == "tiles" and rows[0]["publish"] == res.publish_id
    assert any(line.startswith("Removed records deleted: ") and line != "Removed records deleted: 0"
               for line in log_lines(pb, res.publish_id))


def test_removal_edited_during_the_build_stays(pb_test, root):  # noqa: F811
    pb = pb_test["client"]("editor")
    previous_release(root)
    t = tile(pb, published=True, pending=True, unpublish=True)

    def builder(release, plan):
        fake_builder(release, plan)
        pb.update("tiles", t["id"], {"unpublish": False, "pending": True, "settings": {"label": "kept"}})

    res = go(pb, root, builder=builder, only={t["id"]})

    assert res.ok, res.failed
    got = pb.get("tiles", t["id"])
    assert got["pending"] is True and got["settings"]["label"] == "kept"
    assert history(pb, t["id"]) == []


def test_old_leftover_with_history_is_deleted(pb_test, root):  # noqa: F811
    pb = pb_test["client"]("editor")
    previous_release(root)
    left = tile(pb, published=False)  # simulate a pre-Q4 leftover (published=null, pending=false)
    left = pb.update("tiles", left["id"], {"pending": False})
    old_snap = {"type": "Text", "size": "small", "settings": {"text": "was live"}}
    pb.create("versions", {"coll": "tiles", "record": left["id"], "label": "Text", "snapshot": old_snap,
                           "published_at": "2026-01-01 00:00:00.000Z", "kind": "publish"})
    other = tile(pb, published=False, pending=True)

    res = go(pb, root, only={other["id"]})

    assert res.ok, res.failed
    assert gone(pb, "tiles", left["id"])
    rows = history(pb, left["id"])
    assert [r["kind"] for r in rows] == ["publish", "removed"]
    assert rows[-1]["snapshot"] == old_snap
    assert pb.get("tiles", other["id"])["pending"] is False


def test_never_published_draft_is_untouched(pb_test, root):  # noqa: F811
    pb = pb_test["client"]("editor")
    previous_release(root)
    draft = tile(pb, published=False)  # no snapshot and no history: never live
    other = tile(pb, published=False, pending=True)

    res = go(pb, root, only={other["id"]})

    assert res.ok, res.failed
    got = pb.get("tiles", draft["id"])
    assert got["updated"] == draft["updated"]
    assert history(pb, draft["id"]) == []


def test_referenced_record_is_kept_with_a_note(pb_test, root):  # noqa: F811
    pb = pb_test["client"]("editor")
    previous_release(root)
    target = tile(pb, published=True, pending=True, unpublish=True)
    user = tile(pb, published=True)  # live; its snapshot still points at the target
    pb.update("tiles", user["id"], {"published": user["published"] | {"successor": target["id"]}})

    res = go(pb, root, only={target["id"]})

    assert res.ok, res.failed
    got = pb.get("tiles", target["id"])
    assert got["published"] is None and got["pending"] is False  # removed from the site, record kept
    assert all(r["kind"] != "removed" for r in history(pb, target["id"]))
    assert any(line.startswith("Kept tiles") and user["id"] in line for line in log_lines(pb, res.publish_id))


def test_failed_publish_deletes_nothing(pb_test, root):  # noqa: F811
    from test_publish import crashing_builder

    pb = pb_test["client"]("editor")
    previous_release(root)
    t = tile(pb, published=True, pending=True, unpublish=True)
    res = go(pb, root, builder=crashing_builder, only={t["id"]})
    assert not res.ok
    got = pb.get("tiles", t["id"])
    assert got["unpublish"] is True and got["published"] is not None
