"""Admin UX redesign, decision Q8: scheduled publish (`site schedule run`).

Against the throwaway PocketBase (conftest `pb_test`) and a temp releases/ folder,
with the fake builder from test_publish. Each test removes the publish_at times it
set, so later tests see only their own due records.
"""

from __future__ import annotations

import io
from datetime import datetime, timedelta, timezone

import pytest

from htb.publish import schedule
from test_publish import crashing_builder, fake_builder, lock_holder, new_post, previous_release, root  # noqa: F401 - fixture

CHECKS = ("headers",)
NOW = datetime(2030, 6, 1, 12, 0, tzinfo=timezone.utc)


def at(t: datetime) -> str:
    return t.strftime("%Y-%m-%d %H:%M:%S.000Z")


@pytest.fixture
def pb(pb_test):
    client = pb_test["client"]("editor")
    made: list[str] = []
    client.made = made
    yield client
    for rec_id in made:  # never leave a due record behind for the next test
        try:
            client.update("posts", rec_id, {"publish_at": ""})
        except Exception:  # noqa: BLE001 - deleted by a test
            pass


def post_at(pb, when: datetime, *, pending: bool = True, published: bool = False, title: str = "Sched") -> dict:
    rec = new_post(pb, published=published, title=title)
    rec = pb.update("posts", rec["id"], {"publish_at": at(when), "pending": pending})
    pb.made.append(rec["id"])
    return rec


def tick(pb, root, now=NOW, builder=fake_builder, **kw):  # noqa: F811
    return schedule.run_due(pb, root, now=now, builder=builder, checks=CHECKS, cv=False, **kw)


def test_only_due_records_are_published(pb, root):  # noqa: F811
    previous_release(root)
    due = post_at(pb, NOW - timedelta(minutes=1), title="Due")
    later = post_at(pb, NOW + timedelta(days=1), title="Later")
    idle = post_at(pb, NOW - timedelta(hours=2), pending=False, title="Nothing to publish")
    other = new_post(pb, published=False, title="Pending, no time")

    res = tick(pb, root)

    assert res is not None and res.ok, res and res.failed
    assert [c["id"] for c in res.changes] == [due["id"]]
    got = pb.get("posts", due["id"])
    assert got["pending"] is False and got["published"]["title"] == "Due" and got["publish_at"] == ""
    assert pb.get("posts", later["id"])["pending"] is True
    assert pb.get("posts", later["id"])["publish_at"] == later["publish_at"]
    assert pb.get("posts", idle["id"])["publish_at"] == idle["publish_at"]
    assert pb.get("posts", other["id"])["pending"] is True
    assert "publish_at" not in got["published"]  # bookkeeping, never in the snapshot


def test_nothing_due_does_nothing(pb, root):  # noqa: F811
    post_at(pb, NOW + timedelta(minutes=5))
    before = len(pb.list("publishes"))
    assert tick(pb, root) is None
    assert len(pb.list("publishes")) == before


def test_dry_run_changes_nothing(pb, root):  # noqa: F811
    rec = post_at(pb, NOW - timedelta(minutes=1))
    before = len(pb.list("publishes"))
    lines: list[str] = []
    assert tick(pb, root, dry_run=True, out=lines.append) is None
    assert any(rec["id"] in line and line.startswith("due: ") for line in lines)
    assert len(pb.list("publishes")) == before
    got = pb.get("posts", rec["id"])
    assert got["pending"] is True and got["publish_at"] == rec["publish_at"]


def test_failure_keeps_publish_at_and_waits_an_hour(pb, root):  # noqa: F811
    previous_release(root)
    rec = post_at(pb, NOW - timedelta(minutes=1))

    res = tick(pb, root, builder=crashing_builder)

    assert res is not None and not res.ok
    got = pb.get("posts", rec["id"])
    assert got["pending"] is True and got["publish_at"] == rec["publish_at"]
    row = pb.get("publishes", res.publish_id)
    assert row["ok"] is False and row["finished"] and "astro crashed" in str(row["checks"])
    # the next ticks within the hour leave it alone
    before = len(pb.list("publishes"))
    assert tick(pb, root, now=NOW + timedelta(minutes=30)) is None
    assert len(pb.list("publishes")) == before
    # after an hour it tries again (and now succeeds)
    res = tick(pb, root, now=NOW + timedelta(minutes=61))
    assert res is not None and res.ok, res and res.failed
    assert pb.get("posts", rec["id"])["publish_at"] == ""
    assert rec["id"] not in schedule._failed(root / "releases")


def test_lock_busy_waits_for_the_next_tick(pb, root):  # noqa: F811
    rec = post_at(pb, NOW - timedelta(minutes=1))
    before = len(pb.list("publishes"))
    lines: list[str] = []
    with lock_holder(root / "releases"):
        assert tick(pb, root, out=lines.append) is None
    assert len(pb.list("publishes")) == before
    assert any("another publish is running" in line for line in lines)
    got = pb.get("posts", rec["id"])
    assert got["pending"] is True and got["publish_at"] == rec["publish_at"]
    assert schedule._failed(root / "releases") == {}


def test_cli_list_and_dry_run(pb):
    from htb.cli.__main__ import main

    rec = post_at(pb, datetime.now(timezone.utc) + timedelta(days=3), title="Listed")
    out = io.StringIO()
    assert main(["schedule", "list"], pb=pb, out=out) == 0
    assert rec["id"] in out.getvalue() and "waiting" in out.getvalue()
    out = io.StringIO()
    assert main(["schedule", "run", "--dry-run"], pb=pb, out=out) == 0
    assert rec["id"] not in out.getvalue()


def test_publish_waits_then_refuses_while_a_preview_builds(pb, root, monkeypatch):  # noqa: F811
    from htb.publish import run

    monkeypatch.setattr(run, "PREVIEW_WAIT", 0.6)
    rec = post_at(pb, NOW - timedelta(minutes=1))
    with lock_holder(root / "var" / "preview"):
        res = tick(pb, root)
    assert res is not None and not res.ok and res.failed == ["locked: a preview build is running; try again in a minute"]
    assert pb.get("posts", rec["id"])["publish_at"] == rec["publish_at"]
    assert schedule._failed(root / "releases") == {}  # busy is not a failure: the next tick tries again
    res = tick(pb, root)  # the holder was killed: its lock is gone
    assert res is not None and res.ok, res.failed


# ------------------------------------------------------------------ stale "Publish at" (v1 fixes, 2026-12-05)


def test_manual_publish_clears_publish_at_so_a_later_edit_waits(pb, root):  # noqa: F811
    """A manual publish of a scheduled record makes it live: its "Publish at" goes, so the next
    edit waits for the owner instead of going out with the next timer tick."""
    from htb.publish import run as run_mod

    previous_release(root)
    rec = post_at(pb, NOW + timedelta(days=1), published=True, title="Published by hand")
    res = run_mod.publish(pb, root, builder=fake_builder, checks=CHECKS, cv=False, only={rec["id"]})
    assert res.ok, res.failed
    got = pb.get("posts", rec["id"])
    assert got["pending"] is False and got["publish_at"] == ""
    pb.update("posts", rec["id"], {"title": "Edited later", "pending": True})
    assert rec["id"] not in [d["id"] for d in schedule.due(pb, NOW + timedelta(days=2))]
    assert tick(pb, root, now=NOW + timedelta(days=2)) is None
    assert pb.get("posts", rec["id"])["pending"] is True


def test_due_ignores_a_publish_at_from_before_the_last_publish(pb, root):  # noqa: F811
    stale = post_at(pb, NOW - timedelta(hours=2), published=True, title="Stale time")
    pb.update("posts", stale["id"], {"published_at": at(NOW - timedelta(hours=1))})
    fresh = post_at(pb, NOW - timedelta(minutes=5), published=True, title="Set after the publish")
    pb.update("posts", fresh["id"], {"published_at": at(NOW - timedelta(hours=1))})
    ids = [d["id"] for d in schedule.due(pb, NOW)]
    assert stale["id"] not in ids
    assert fresh["id"] in ids


def test_publish_at_set_during_the_build_stays(pb, root):  # noqa: F811
    from htb.publish import run as run_mod

    previous_release(root)
    rec = new_post(pb, published=False, title="Scheduled during the build")
    pb.made.append(rec["id"])
    later = at(NOW + timedelta(days=3))

    def builder(release, plan):
        fake_builder(release, plan)
        pb.update("posts", rec["id"], {"publish_at": later})

    res = run_mod.publish(pb, root, builder=builder, checks=CHECKS, cv=False, only={rec["id"]})
    assert res.ok, res.failed
    assert pb.get("posts", rec["id"])["publish_at"] == later


def test_edit_during_the_build_drops_a_passed_publish_at(pb, root):  # noqa: F811
    """The record stays pending (edited during the build); its old time has passed, so it goes
    instead of lingering as a stale time that no tick uses."""
    from htb.publish import run as run_mod

    previous_release(root)
    rec = post_at(pb, datetime(2020, 1, 1, tzinfo=timezone.utc), title="Edited during the build")

    def builder(release, plan):
        fake_builder(release, plan)
        pb.update("posts", rec["id"], {"title": "During", "pending": True})

    res = run_mod.publish(pb, root, builder=builder, checks=CHECKS, cv=False, only={rec["id"]})
    assert res.ok, res.failed
    got = pb.get("posts", rec["id"])
    assert got["pending"] is True and got["publish_at"] == ""
