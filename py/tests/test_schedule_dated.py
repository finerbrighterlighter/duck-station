"""Dated roles (decisions.md "Dated roles", 2026-12-18): the scheduled step that rebuilds the live
release once when a dated role of the profile starts (htb.publish.schedule dated_due, run_dated).
No PocketBase and no build: a stand-in client and a stand-in run.publish."""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path

import pytest

from htb.publish import run, schedule

SEED = {"based_in": {"zone": "Asia/Bangkok", "moves": [{"from": "2027-01-19", "zone": "Europe/Oslo", "city": "Trondheim"}]}}
ROLE = {"id": "ntnu", "from": "2027-01-19", "identity": {"job_title": "PhD Candidate"}}
PROFILE = {"identity": {"job_title": "Research Assistant"}, "contacts": [], "picks": {}, "dated": [ROLE]}
BEFORE = datetime(2027, 1, 18, 12, 0, tzinfo=timezone.utc)
START = datetime(2027, 1, 18, 23, 0, tzinfo=timezone.utc)  # 00:00 on 19 January in Oslo
AFTER = datetime(2027, 1, 18, 23, 5, tzinfo=timezone.utc)


def test_release_time_reads_the_folder_name():
    assert schedule.release_time(Path("releases/20270118-120000")) == BEFORE
    assert schedule.release_time(Path("releases/20270118-120000-2")) == BEFORE
    assert schedule.release_time(Path("releases/current")) is None
    assert schedule.release_time(None) is None


def test_dated_due_only_after_the_start_and_for_an_older_release():
    assert schedule.dated_due(PROFILE, SEED, [BEFORE], BEFORE) == []      # not started yet
    assert schedule.dated_due(PROFILE, SEED, [BEFORE], AFTER) == ["ntnu"]  # started; release built before
    assert schedule.dated_due(PROFILE, SEED, [START], AFTER) == []       # release built at the start
    assert schedule.dated_due(PROFILE, SEED, [START, None], AFTER) == ["ntnu"]  # main has no release
    # midnight in Oslo, not in Bangkok: at 17:00 UTC Bangkok is on 19 January, Oslo is not
    assert schedule.dated_due(PROFILE, SEED, [BEFORE], datetime(2027, 1, 18, 17, 0, tzinfo=timezone.utc)) == []


def test_dated_due_runs_once_per_set_of_roles():
    assert schedule.dated_due(PROFILE, SEED, [BEFORE], AFTER, {"done": "ntnu"}) == []
    two = {**PROFILE, "dated": [ROLE, {"id": "later", "from": "2027-09-01", "identity": {"job_title": "Fellow"}}]}
    late = datetime(2027, 9, 1, 12, tzinfo=timezone.utc)
    assert schedule.dated_due(two, SEED, [AFTER], late, {"done": "ntnu"}) == ["ntnu", "later"]


def test_dated_due_without_dated_roles():
    assert schedule.dated_due({"identity": {}}, SEED, [BEFORE], AFTER) == []
    assert schedule.dated_due({**PROFILE, "dated": []}, SEED, [None], AFTER) == []


class FakePB:
    def __init__(self, profile, settings):
        self.data = {"profile": profile, "settings": settings}

    def list(self, coll, filter="", sort=""):  # noqa: A002 - the PB signature
        return [{"id": coll, "published": {"data": self.data[coll]}}]


@pytest.fixture
def releases(tmp_path):
    rel = tmp_path / "releases"
    (rel / "20270118-120000").mkdir(parents=True)
    (rel / "current-beta").symlink_to("20270118-120000")
    return tmp_path


def test_run_dated_rebuilds_once_then_waits(releases, monkeypatch):
    calls = []

    def fake_publish(pb, root, **kw):
        calls.append(kw)
        return run.PublishResult(True, "20270118-230500", [], "row1")

    monkeypatch.setattr(run, "publish", fake_publish)
    pb = FakePB(PROFILE, SEED)
    lines: list[str] = []
    assert schedule.run_dated(pb, releases, now=BEFORE, out=lines.append) is None
    assert schedule.run_dated(pb, releases, now=AFTER, dry_run=True, out=lines.append) is None and not calls
    res = schedule.run_dated(pb, releases, now=AFTER, out=lines.append, checks=("headers",))
    assert res is not None and res.ok
    assert calls == [{"rebuild_only": True, "checks": ("headers",)}]
    assert any("due: dated roles ntnu" in s for s in lines)
    # the live link still names the old release (the fake publish swaps nothing): the state stops a second run
    assert schedule.run_dated(pb, releases, now=AFTER, out=lines.append) is None
    assert len(calls) == 1


def test_run_dated_failure_waits_one_hour(releases, monkeypatch):
    calls = []
    monkeypatch.setattr(run, "publish", lambda pb, root, **kw: calls.append(kw) or run.PublishResult(False, "", ["build: broken"], "r"))
    pb = FakePB(PROFILE, SEED)
    assert not schedule.run_dated(pb, releases, now=AFTER).ok
    assert schedule.run_dated(pb, releases, now=datetime(2027, 1, 18, 23, 30, tzinfo=timezone.utc)) is None
    assert len(calls) == 1
    assert schedule.run_dated(pb, releases, now=datetime(2027, 1, 19, 0, 10, tzinfo=timezone.utc)) is not None
    assert len(calls) == 2


def test_build_clock_moves_to_now_when_a_role_starts_today():
    plan = run.Plan(raw={"profile": [{"id": "p", "published": {"data": PROFILE}}],
                         "settings": [{"id": "s", "published": {"data": {"based_in": {"zone": "Europe/Oslo"}}}}]}, ids=set(), changes=[])
    now = datetime(2027, 1, 19, 9, 30, 15, tzinfo=timezone.utc)
    assert run.build_clock(plan, now) == datetime(2027, 1, 19, 0, 0, tzinfo=timezone.utc)  # started 23:00 UTC the day before
    oslo_day = datetime(2027, 1, 18, 23, 30, tzinfo=timezone.utc)
    assert run.build_clock(plan, oslo_day) == oslo_day  # 00:00 UTC on the 18th is before the start
    bkk = run.Plan(raw={"profile": [{"id": "p", "published": {"data": PROFILE}}], "settings": []}, ids=set(), changes=[])
    assert run.build_clock(bkk, datetime(2027, 1, 18, 18, 0, tzinfo=timezone.utc)) == datetime(2027, 1, 18, 18, 0, tzinfo=timezone.utc)
    none = run.Plan(raw={"profile": [{"id": "p", "published": {"data": {**PROFILE, "dated": []}}}]}, ids=set(), changes=[])
    assert run.build_clock(none, now) == datetime(2027, 1, 19, tzinfo=timezone.utc)
