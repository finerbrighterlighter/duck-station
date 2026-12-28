"""Publish progress (owner, 2026-12-03): step, percent and log in the `publishes` row.

Runs on the throwaway PocketBase (conftest `pb_test`) with the fake builder from
test_publish.py. A wrapper around the PB client records every progress write, because
the throttle collapses writes in a normal run.
"""

from __future__ import annotations

import time

import pytest

from htb.publish import checks
from htb.publish import progress as progress_mod
from htb.publish.progress import Progress
from htb.publish.run import publish

from test_publish import fake_builder, inventory, lock_holder, new_post, root  # noqa: F401 - root is a fixture


class Recorder:
    """The PB client, plus a list of (step, progress) for each `publishes` write that has them."""

    def __init__(self, pb):
        self.pb, self.writes = pb, []

    def __getattr__(self, name):
        return getattr(self.pb, name)

    def update(self, coll, id, data, files=None):
        if coll == "publishes" and "step" in data:
            self.writes.append((data["step"], data["progress"]))
        return self.pb.update(coll, id, data, files)


@pytest.fixture(autouse=True)
def quiet_layout(monkeypatch):
    """The shared test PocketBase holds imported works and Burmese pages the fake builder
    does not draw; a passing stand-in for the layout check keeps three checks in the run."""
    monkeypatch.setitem(checks.CHECKS, "layout", lambda release, ctx: [])


@pytest.fixture
def every_write(monkeypatch):
    monkeypatch.setattr(progress_mod, "WRITE_EVERY", 0.0)


def steps_of(writes):
    """The step keys in write order, repeats collapsed."""
    out = []
    for step, _ in writes:
        if not out or out[-1] != step:
            out.append(step)
    return out


def test_success_records_every_step_in_order_and_ends_at_100(pb_test, root, every_write):
    pb = Recorder(pb_test["client"]("editor"))
    post = new_post(pb.pb, published=False)
    deployed = []
    res = publish(pb, root, builder=fake_builder, checks=("urls", "layout", "headers"),
                  inventory=inventory(root, post["url"]), cv=False,
                  deploy=lambda rel, note: deployed.append(rel.name) or "version v1")
    assert res.ok is True, res.failed
    assert deployed == [res.release]
    assert steps_of(pb.writes) == ["collect", "build", "urls", "headers", "layout", "deploy", "commit", "swap", "done"]  # run_order: browser checks last
    percents = [p for _, p in pb.writes]
    assert percents == sorted(percents) and percents[-1] == 100
    assert all(p < 100 for _, p in pb.writes[:-1])  # 100 only at the end
    starts = [next(p for s, p in pb.writes if s == step) for step in steps_of(pb.writes)]
    assert starts == sorted(set(starts))  # each step starts higher than the one before

    row = pb.get("publishes", res.publish_id)
    assert row["step"] == "done" and row["progress"] == 100 and row["ok"] is True
    texts = [line["text"] for line in row["log"]]
    assert texts[0] == "Collect changes" and texts[-1] == "Published"
    assert "Check: old addresses: passed" in texts
    assert all(line["time"] for line in row["log"])


def test_failed_check_ends_at_that_step_below_100(pb_test, root, every_write):
    pb = Recorder(pb_test["client"]("editor"))
    post = new_post(pb.pb, published=False)
    res = publish(pb, root, builder=fake_builder, checks=("urls", "headers"),
                  inventory=inventory(root, post["url"], "/posts/never-built/"), cv=False)
    assert res.ok is False
    row = pb.get("publishes", res.publish_id)
    assert row["step"] == "urls"  # the failed check, though headers ran after it
    assert 0 < row["progress"] < 100
    assert row["ok"] is False and row["finished"]
    assert row["log"][-1]["text"].startswith("Failed: Check: old addresses: missing URL: /posts/never-built/")
    assert "commit" not in steps_of(pb.writes) and "done" not in steps_of(pb.writes)
    assert max(p for _, p in pb.writes) < 100


def test_build_crash_ends_at_build(pb_test, root, every_write):
    def crash(release, plan):
        raise RuntimeError("astro crashed")

    pb = pb_test["client"]("editor")
    post = new_post(pb, published=False)
    res = publish(pb, root, builder=crash, checks=("urls",), inventory=inventory(root, post["url"]), cv=False)
    row = pb.get("publishes", res.publish_id)
    assert row["step"] == "build" and row["progress"] < 100 and row["ok"] is False
    assert "astro crashed" in row["log"][-1]["text"]


def test_lock_and_only_refusal_record_their_step(pb_test, root):
    pb = pb_test["client"]("editor")
    post = new_post(pb, published=False)
    with lock_holder(root / "releases"):
        res = publish(pb, root, builder=fake_builder, checks=("urls",), inventory=inventory(root, post["url"]), cv=False)
    row = pb.get("publishes", res.publish_id)
    assert (row["step"], row["progress"], row["ok"]) == ("lock", 0, False) and row["finished"]
    assert "another publish is running" in row["log"][-1]["text"]

    res = publish(pb, root, builder=fake_builder, checks=("urls",), inventory=inventory(root, post["url"]),
                  cv=False, only={"zzzzzzzzzzzzzzz"})
    row = pb.get("publishes", res.publish_id)
    assert row["step"] == "only" and row["progress"] < 100 and row["finished"]
    assert row["log"][-1]["text"].startswith("Refused: not pending")


def test_default_throttle_collapses_a_fast_run(pb_test, root):
    pb = Recorder(pb_test["client"]("editor"))
    post = new_post(pb.pb, published=False)
    res = publish(pb, root, builder=fake_builder, checks=("urls", "layout", "headers"),
                  inventory=inventory(root, post["url"]), cv=False)
    assert res.ok is True, res.failed
    # 9 steps and ~12 log lines in well under a second: far fewer writes, the last one final
    assert len(pb.writes) <= 4
    assert pb.writes[-1] == ("done", 100)
    assert pb.writes[0][0] == "collect"


class FakePB:
    def __init__(self):
        self.writes = []

    def update(self, coll, id, data):
        self.writes.append((time.monotonic(), data["step"], data["progress"], len(data["log"])))
        return data


def test_throttle_writes_at_most_once_per_interval_and_flushes_the_latest():
    pb = FakePB()
    p = Progress(pb, "row1", ["collect", "build", "urls"], every=0.3)
    p.step("collect")  # first change: written at once
    p.step("build")  # inside the interval: deferred
    p.note("still building")
    assert [w[1] for w in pb.writes] == ["collect"]
    time.sleep(0.5)  # the timer writes the latest state once
    assert [(w[1], w[3]) for w in pb.writes] == [("collect", 1), ("build", 3)]
    assert pb.writes[1][0] - pb.writes[0][0] >= 0.29
    p.step("urls")  # inside the next interval, then the final write comes at once
    p.done({"ok": True})
    time.sleep(0.4)  # the cancelled timer never writes after the final write
    assert [w[1:3] for w in pb.writes] == [("collect", 0), ("build", 12), ("done", 100)]


def test_weights_and_log_limit():
    pb = FakePB()
    p = Progress(pb, "row1", list(progress_mod.WEIGHTS), every=0.0)
    assert sum(progress_mod.WEIGHTS.values()) == 40  # 2 per measured second (test_publish_speed); +1 for the stamps check (2026-12-07); +1 exhibition (2026-12-09); +1 images (2026-12-12)
    assert p.starts["build"] == 7 and p.starts["urls"] == 22 and p.starts["deploy"] == 65
    assert p.starts["deploy_main"] == 80 and p.starts["commit"] == 95 and p.starts["swap"] == 97
    for i in range(60):
        p.note(f"line {i}")
    assert len(p.log) == progress_mod.LOG_LINES and p.log[-1]["text"] == "line 59"
    p.failed("a11y", "Failed: a11y", {})
    assert pb.writes[-1][1:3] == ("a11y", p.starts["a11y"])
