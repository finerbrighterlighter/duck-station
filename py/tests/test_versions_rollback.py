"""Round B: version history (written on publish, backfill) and rollback.

All against the throwaway PocketBase (conftest `pb_test`) and a temp releases/
folder: the live site and its releases are never touched.
"""

from __future__ import annotations

import io
from pathlib import Path

from htb.publish import rollback as rb
from htb.publish import swap, versions
from test_publish import fake_builder, inventory, lock_holder, new_post, previous_release, root  # noqa: F401 - fixture

from htb.publish.run import publish


def versions_of(pb, rec_id: str) -> list[dict]:
    return pb.list("versions", filter=f'record = "{rec_id}"', sort="created")


def test_publish_stores_a_version_per_published_record(pb_test, root):  # noqa: F811
    pb = pb_test["client"]("editor")
    previous_release(root)
    edited = new_post(pb, published=True, title="Edited for history")
    fresh = new_post(pb, published=False, title="New for history")

    res = publish(pb, root, builder=fake_builder, checks=("urls", "headers"),
                  inventory=inventory(root, edited["url"], fresh["url"]), cv=False)

    assert res.ok, res.failed
    for rec, title in ((edited, "Edited for history"), (fresh, "New for history")):
        vs = versions_of(pb, rec["id"])
        assert len(vs) == 1
        v = vs[0]
        assert v["coll"] == "posts" and v["kind"] == "publish" and v["publish"] == res.publish_id
        assert v["snapshot"]["title"] == title and v["snapshot"] == pb.get("posts", rec["id"])["published"]
        assert v["published_at"] and v["label"] == rec["url"]
    row = pb.get("publishes", res.publish_id)
    assert row["kind"] == "publish" and row["previous"] == "20260101-000000"
    assert any("Version history: " in line["text"] for line in row["log"])


def test_failed_publish_stores_no_version(pb_test, root):  # noqa: F811
    pb = pb_test["client"]("editor")
    previous_release(root)
    post = new_post(pb, published=True, title="Never live")
    res = publish(pb, root, builder=fake_builder, checks=("urls",),
                  inventory=inventory(root, post["url"], "/posts/not-built/"), cv=False)
    assert not res.ok
    assert versions_of(pb, post["id"]) == []


def test_backfill_one_initial_version_per_published_record(pb_test):
    pb = pb_test["client"]("editor")
    pub = new_post(pb, published=True, title="Backfill me")
    draft = new_post(pb, published=False, title="Draft, no version")
    before = pb.get("posts", pub["id"])

    made = versions.backfill(pb, ["posts"])

    assert ("posts", pub["id"]) in made and ("posts", draft["id"]) not in made
    v = versions_of(pb, pub["id"])
    assert len(v) == 1 and v[0]["kind"] == "initial" and v[0]["snapshot"] == before["published"]
    assert v[0]["publish"] == ""
    after = pb.get("posts", pub["id"])
    assert {k: after[k] for k in ("title", "pending", "published", "updated")} == \
        {k: before[k] for k in ("title", "pending", "published", "updated")}  # content untouched
    assert ("posts", pub["id"]) not in versions.backfill(pb, ["posts"])
    assert len(versions_of(pb, pub["id"])) == 1  # idempotent


def test_backfill_cli(pb_test):
    from htb.cli.__main__ import main

    pb = pb_test["client"]("editor")
    new_post(pb, published=True, title="CLI backfill")
    out = io.StringIO()
    assert main(["versions", "backfill"], pb=pb, out=out) == 0
    assert "initial version(s) stored" in out.getvalue()


def make_releases(root: Path, n: int) -> list[str]:
    rels = root / "releases"
    names = [f"202601{d:02d}-000000" for d in range(1, n + 1)]
    for name in names:
        (rels / name).mkdir()
        (rels / name / "index.html").write_text(name, encoding="utf-8")
    swap.point_current(rels, rels / names[-1])
    return names


def test_rollback_swaps_symlink_and_records_a_row(pb_test, root):  # noqa: F811
    pb = pb_test["client"]("editor")
    names = make_releases(root, 3)
    post = new_post(pb, published=True, title="Stays as it is")
    deployed = []

    res = rb.rollback(pb, root, names[0], deploy=lambda rel, note=None: deployed.append(rel.name) or "version v0")

    assert res.ok, res.error
    assert (root / "releases" / "current").resolve() == (root / "releases" / names[0]).resolve()
    assert deployed == [names[0]]  # the older release goes to the Worker
    assert "uploaded: version v0" in pb.get("publishes", res.publish_id)["log"][-1]["text"]
    row = pb.get("publishes", res.publish_id)
    assert row["kind"] == "rollback" and row["ok"] is True and row["finished"]
    # plan C2: the row carries progress like a publish (the history shows a bar)
    assert row["step"] == "done" and row["progress"] == 100
    assert [line["text"] for line in row["log"]][:2] == [f"Upload of release {names[0]} to Cloudflare", "Swap release"]
    assert row["release"] == names[0] and row["previous"] == names[-1] and row["changes"] == []
    got = pb.get("posts", post["id"])
    assert got["pending"] is True and got["title"] == "Stays as it is" and got["published"]["title"] == "Old"


def test_rollback_refusals_keep_current(pb_test, root):  # noqa: F811
    pb = pb_test["client"]("editor")
    names = make_releases(root, 2)
    live = (root / "releases" / "current").resolve()
    for bad, why in ((names[-1], "already live"), ("20250101-000000", "not on disk"), ("../etc", "not a release name")):
        res = rb.rollback(pb, root, bad)
        assert not res.ok and why in res.error
        row = pb.get("publishes", res.publish_id)
        assert row["kind"] == "rollback" and row["ok"] is False and why in row["checks"]["rollback"][0]
        assert (root / "releases" / "current").resolve() == live
    with lock_holder(root / "releases"):
        res = rb.rollback(pb, root, names[0])
    assert not res.ok and "another publish" in res.error
    assert (root / "releases" / "current").resolve() == live


def test_rollback_fills_the_given_row(pb_test, root):  # noqa: F811
    pb = pb_test["client"]("editor")
    names = make_releases(root, 2)
    row = pb.create("publishes", {"started": "2026-12-03 00:00:00.000Z", "ok": False, "kind": "rollback"})
    res = rb.rollback(pb, root, names[0], publish_id=row["id"])
    assert res.ok and res.publish_id == row["id"]
    assert pb.get("publishes", row["id"])["release"] == names[0]


def test_prune_keeps_ten_and_current(tmp_path):
    names = [f"202601{d:02d}-000000" for d in range(1, 15)]
    for n in names:
        (tmp_path / n).mkdir()
    swap.point_current(tmp_path, tmp_path / names[0])  # rolled back to the oldest
    removed = swap.prune(tmp_path)
    left = sorted(p.name for p in tmp_path.iterdir() if not p.is_symlink())
    assert swap.KEEP == 10
    assert left == [names[0], *names[-10:]]
    assert removed == names[1:4]


def test_cli_registers_rollback_and_versions():
    from htb.cli.__main__ import build_parser

    p = build_parser()
    assert p.parse_args(["rollback", "20260101-000000"]).release == "20260101-000000"
    assert p.parse_args(["versions", "backfill"]).func is versions.cmd_backfill
