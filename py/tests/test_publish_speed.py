"""Publish speed (owner-efficiency plan part A, 2026-12-05): check order and parallel run,
early stop, progress weights, the early upload and the build clock.

The browser checks are stand-ins here (sleeps and events); test_layout_overflow runs the
real check_layout.js. Nothing here reaches Cloudflare.
"""

from __future__ import annotations

import re
import subprocess
import threading
import time
from datetime import datetime, timezone
from pathlib import Path

import pytest

from htb.publish import checks
from htb.publish import deploy as dep
from htb.publish import progress as progress_mod
from htb.publish import run as run_mod


def _release(tmp_path: Path) -> Path:
    rel = tmp_path / "release"
    rel.mkdir()
    (rel / "index.html").write_text("<!doctype html><title>t</title>")
    return rel


def _ctx(tmp_path: Path) -> checks.Context:
    return checks.Context(inventory=tmp_path / "inv.txt")


# ------------------------------------------------------------------ order


def test_run_order_puts_the_browser_checks_last():
    assert checks.run_order(checks.ALL) == ["urls", "pdfs", "burmese", "headers", "stamps", "exhibition", "weight", "images", "layout", "a11y"]
    assert checks.run_order(("a11y", "urls", "layout", "headers")) == ["urls", "headers", "layout", "a11y"]
    assert checks.run_order(("urls", "headers")) == ["urls", "headers"]


def test_layout_and_a11y_run_at_the_same_time_with_one_server(tmp_path, monkeypatch):
    seen: dict[str, str] = {}

    def slow(name):
        def check(release, ctx):
            seen[name] = ctx.server_url
            time.sleep(0.6)
            return []
        return check

    for name in ("layout", "a11y"):
        monkeypatch.setitem(checks.CHECKS, name, slow(name))
    monkeypatch.setitem(checks.CHECKS, "urls", lambda r, c: [])
    monkeypatch.setitem(checks.CHECKS, "headers", lambda r, c: [])
    events: list[tuple[str, bool]] = []
    ctx = _ctx(tmp_path)
    t0 = time.monotonic()
    out = checks.run_all(_release(tmp_path), ctx, ("urls", "layout", "a11y", "headers"),
                         lambda name, msgs: events.append((name, msgs is None)))
    took = time.monotonic() - t0
    assert out == {"urls": [], "headers": [], "layout": [], "a11y": []}
    assert took < 1.1, took  # one after another would take 1.2 s plus the server start
    # both browser checks start before either ends; the quick ones ran first
    assert events[:4] == [("urls", True), ("urls", False), ("headers", True), ("headers", False)]
    assert events[4:6] == [("layout", True), ("a11y", True)]
    assert sorted(events[6:]) == [("a11y", False), ("layout", False)]
    # one shared ops/serve_static.js served both, and it is gone afterwards
    assert seen["layout"].startswith("http://127.0.0.1:") and seen["layout"] == seen["a11y"]
    assert ctx.server_url == ""


def test_layout_failure_stops_a11y(tmp_path, monkeypatch):
    started = threading.Event()

    def layout(release, ctx):
        started.wait(5)
        return ["390px: 1 hole(s) in the 2-column tile grid: row 3 col 2"]

    def a11y(release, ctx):
        started.set()
        if ctx.stop.wait(10):  # the real check_a11y: _node ends the process and raises Stopped
            raise checks.Stopped("a11y.js")
        return ["never"]

    monkeypatch.setitem(checks.CHECKS, "layout", layout)
    monkeypatch.setitem(checks.CHECKS, "a11y", a11y)
    ctx = _ctx(tmp_path)
    t0 = time.monotonic()
    out = checks.run_all(_release(tmp_path), ctx, ("layout", "a11y"))
    assert time.monotonic() - t0 < 3
    assert out["layout"] and out["a11y"] == []
    assert ctx.skipped == {"a11y": "layout failed first"}


def test_urls_failure_skips_a11y_but_runs_layout(tmp_path, monkeypatch):
    ran: list[str] = []
    monkeypatch.setitem(checks.CHECKS, "urls", lambda r, c: ["missing URL: /old/"])
    monkeypatch.setitem(checks.CHECKS, "layout", lambda r, c: ran.append("layout") or [])
    monkeypatch.setitem(checks.CHECKS, "a11y", lambda r, c: ran.append("a11y") or [])
    ctx = _ctx(tmp_path)
    out = checks.run_all(_release(tmp_path), ctx, ("urls", "layout", "a11y"))
    assert ran == ["layout"]
    assert out == {"urls": ["missing URL: /old/"], "layout": [], "a11y": []}
    assert ctx.skipped == {"a11y": "urls failed first"}


def test_a_crashing_browser_check_fails(tmp_path, monkeypatch):
    def boom(release, ctx):
        raise RuntimeError("no Chromium")

    monkeypatch.setitem(checks.CHECKS, "a11y", boom)
    out = checks.run_all(_release(tmp_path), _ctx(tmp_path), ("a11y",))
    assert out == {"a11y": ["a11y check crashed: no Chromium"]}


def test_skipped_a11y_logs_the_reason(pb_test, tmp_path, monkeypatch):
    """run.py's progress log names the skip: "...: skipped: layout failed first"."""
    from test_publish import fake_builder, inventory, new_post, previous_release  # noqa: F401

    root = tmp_path
    (root / "releases").mkdir()
    monkeypatch.setitem(checks.CHECKS, "layout", lambda r, c: ["390px: 1 hole(s)"])

    def a11y(release, ctx):
        if ctx.stop.wait(10):
            raise checks.Stopped("a11y.js")
        return []

    monkeypatch.setitem(checks.CHECKS, "a11y", a11y)
    pb = pb_test["client"]("editor")
    post = new_post(pb, published=False, title="Layout broke")
    res = run_mod.publish(pb, root, builder=fake_builder, checks=("urls", "layout", "a11y"),
                          inventory=inventory(root, post["url"]), cv=False)
    assert not res.ok
    row = pb.get("publishes", res.publish_id)
    texts = [line["text"] for line in row["log"]]
    assert "Check: accessibility (phone and desktop): skipped: layout failed first" in texts
    assert row["checks"]["skipped"] == ["a11y: layout failed first"]
    # A7: each change carries its record's updated stamp
    mine = next(c for c in row["changes"] if c["id"] == post["id"])
    assert mine["updated"] == pb.get("posts", post["id"])["updated"]


# ------------------------------------------------------------------ progress weights


def test_progress_weights_follow_the_measured_seconds():
    steps = ["collect", "cv", "build", *checks.run_order(checks.ALL), "deploy", "commit", "swap"]
    total_w = sum(progress_mod.WEIGHTS[s] for s in steps)
    total_s = sum(progress_mod.SECONDS[s] for s in steps)
    for s in steps:  # each step's share of the bar is within 7 points of its share of the time (each 0.1 s check gets the 1-point floor)
        assert abs(progress_mod.WEIGHTS[s] / total_w - progress_mod.SECONDS[s] / total_s) < 0.07, s
    # the slow parts of a publish today: a11y (with layout beside it), build, deploy
    assert max(steps, key=progress_mod.WEIGHTS.get) == "a11y"
    p = progress_mod.Progress(None, "x", steps)
    assert p.starts["build"] < 15 and 30 < p.starts["layout"] < 55 and p.starts["deploy"] > 60


# ------------------------------------------------------------------ early upload (A5)


class FakeProc:
    def __init__(self, code: int | None, out: str = "", stdout=None):
        self.code, self.text, self.terminated = code, out, False
        if stdout is not None:
            stdout.write(out)

    def wait(self, timeout=None):
        return self.code

    def poll(self):
        return None if self.terminated is False and self.code is None else self.code

    def terminate(self):
        self.terminated = True
        self.code = -15

    def kill(self):
        self.code = -9


@pytest.fixture
def cf_env(tmp_path, monkeypatch):
    f = tmp_path / "cloudflare.env"
    f.write_text("CLOUDFLARE_ACCOUNT_ID=acc\nCLOUDFLARE_API_TOKEN=tok-SECRET\n")
    monkeypatch.setenv("HTB_CF_ENV", str(f))
    return f


def test_upload_returns_the_version_id_and_activate_switches_it(tmp_path, cf_env):
    rel = tmp_path / "releases" / "20261205-010000"
    rel.mkdir(parents=True)
    calls: list[list[str]] = []

    def popen(argv, **kw):
        calls.append(argv)
        assert "tok-SECRET" not in " ".join(argv) and kw["env"]["CLOUDFLARE_API_TOKEN"] == "tok-SECRET"
        return FakeProc(0, "Uploaded htunteza-beta (3.9 sec)\nWorker Version ID: 0f1e2d3c-aaaa-bbbb-cccc-1234567890ab\n",
                        kw["stdout"])

    up = dep.Upload(rel, popen=popen)
    assert (rel / ".assetsignore").read_text() == dep.ASSETS_IGNORE
    assert calls[0][calls[0].index("versions"):calls[0].index("versions") + 2] == ["versions", "upload"]
    vid = up.wait()
    assert vid == "0f1e2d3c-aaaa-bbbb-cccc-1234567890ab"
    up.cancel()

    ran: list[list[str]] = []

    def run(argv, **kw):
        ran.append(argv)
        return subprocess.CompletedProcess(argv, 0, "Success! Deployed htunteza-beta version 0f1e2d3c", "")

    assert dep.activate(vid, rel, run=run) == f"version {vid}"
    assert f"{vid}@100%" in ran[0] and "--yes" in ran[0] and ran[0][ran[0].index("versions") + 1] == "deploy"
    log = (rel.parent / "logs" / f"{rel.name}.deploy.log").read_text()
    assert "versions upload" in log and "versions deploy" in log and "tok-SECRET" not in log


def test_failed_upload_raises(tmp_path, cf_env):
    rel = tmp_path / "r"
    rel.mkdir()
    up = dep.Upload(rel, popen=lambda argv, **kw: FakeProc(1, "✘ [ERROR] Authentication error [code: 10000]\n", kw["stdout"]))
    with pytest.raises(dep.DeployError, match="Authentication error"):
        up.wait()


class Stage:
    """Stand-in for deploy.Staged: an upload that gives `vid` (or raises), an activate that may fail."""

    def __init__(self, vid="v-early", activate_fails=False):
        self.vid, self.activate_fails, self.events = vid, activate_fails, []

    def start(self, release):
        stage = self

        class Up:
            def wait(self):
                stage.events.append("wait")
                if isinstance(stage.vid, Exception):
                    raise stage.vid
                return stage.vid

            def cancel(self):
                stage.events.append("cancel")

        self.events.append(("start", release.name))
        return Up()

    def activate(self, vid, release, note=None):
        self.events.append(("activate", vid))
        if self.activate_fails:
            raise dep.DeployError("wrangler versions deploy failed: 503")
        return f"version {vid}"


def _publish(pb_test, tmp_path, stage, deployer, checks_=("headers",)):
    from test_publish import fake_builder, inventory, new_post  # noqa: F401

    (tmp_path / "releases").mkdir(exist_ok=True)
    pb = pb_test["client"]("editor")
    post = new_post(pb, published=False, title="Early upload")
    return pb, run_mod.publish(pb, tmp_path, builder=fake_builder, checks=checks_,
                               inventory=inventory(tmp_path, post["url"]), cv=False,
                               deploy=deployer, stage=stage)


def test_early_upload_goes_live_after_the_checks(pb_test, tmp_path):
    full: list[str] = []
    stage = Stage()
    pb, res = _publish(pb_test, tmp_path, stage, lambda rel, note=None: full.append(rel.name) or "full")
    assert res.ok, res.failed
    assert stage.events == [("start", res.release), "wait", ("activate", "v-early"), "cancel"]
    assert full == []  # no second upload
    log = [line["text"] for line in pb.get("publishes", res.publish_id)["log"]]
    assert "Uploaded: version v-early" in log


@pytest.mark.parametrize("stage", [Stage(vid=dep.DeployError("upload failed")), Stage(activate_fails=True)])
def test_failed_early_upload_falls_back_to_a_full_deploy(pb_test, tmp_path, stage):
    full: list[str] = []
    pb, res = _publish(pb_test, tmp_path, stage, lambda rel, note=None: full.append(rel.name) or "full")
    assert res.ok, res.failed
    assert full == [res.release]
    log = [line["text"] for line in pb.get("publishes", res.publish_id)["log"]]
    assert any(t.startswith("Early upload not used") for t in log) and "Uploaded: full" in log


def test_failed_checks_cancel_the_early_upload(pb_test, tmp_path, monkeypatch):
    monkeypatch.setitem(checks.CHECKS, "headers", lambda r, c: ["_headers is missing"])
    full: list[str] = []
    stage = Stage()
    pb, res = _publish(pb_test, tmp_path, stage, lambda rel, note=None: full.append(rel.name) or "full")
    assert not res.ok
    assert stage.events == [("start", res.release), "cancel"] and full == []


# ------------------------------------------------------------------ build clock (A8)


def _plan(tiles):
    return run_mod.Plan(raw={"tiles": tiles}, ids=set(), changes=[])


def test_build_clock_is_the_start_of_the_utc_day():
    now = datetime(2026, 12, 5, 13, 47, 12, tzinfo=timezone.utc)
    assert run_mod.build_clock(None, now) == datetime(2026, 12, 5, tzinfo=timezone.utc)
    # dates from the admin are 00:00 UTC: a tile that starts today or ended today keeps the day clock
    plan = _plan([{"id": "a", "published": {"show_from": "2026-12-05 00:00:00.000Z", "show_until": ""}},
                  {"id": "b", "published": {"show_until": "2026-12-05 00:00:00.000Z"}}])
    assert run_mod.build_clock(plan, now) == datetime(2026, 12, 5, tzinfo=timezone.utc)
    assert run_mod.iso_z(run_mod.build_clock(plan, now)) == "2026-12-05T00:00:00Z"


def test_build_clock_is_now_when_a_tile_starts_or_ends_since_midnight():
    now = datetime(2026, 12, 5, 13, 47, 12, 500, tzinfo=timezone.utc)
    for key in ("show_from", "show_until"):
        plan = _plan([{"id": "a", "published": {key: "2026-12-05 09:30:00.000Z"}}])
        assert run_mod.build_clock(plan, now) == now.replace(microsecond=0)
    later = _plan([{"id": "a", "published": {"show_from": "2026-12-05 15:00:00.000Z"}}])  # not yet: day clock
    assert run_mod.build_clock(later, now) == datetime(2026, 12, 5, tzinfo=timezone.utc)


def test_astro_build_gets_the_build_clock(tmp_path, monkeypatch):
    seen = {}

    def fake_run(argv, **kw):
        seen.update(kw["env"])
        return subprocess.CompletedProcess(argv, 0)

    monkeypatch.setattr(run_mod.subprocess, "run", fake_run)
    monkeypatch.delenv("HTB_NOW", raising=False)
    monkeypatch.setattr(run_mod, "web_env", lambda: {})
    (tmp_path / "releases").mkdir()
    run_mod.astro_build(tmp_path / "releases" / "x", _plan([]))
    assert seen["HTB_NOW"] == run_mod.iso_z(run_mod.build_clock(None))
    assert seen["HTB_NOW"].endswith("T00:00:00Z")


def test_publish_clock_is_htb_now_when_set_for_both_the_site_and_the_cv(monkeypatch):
    monkeypatch.setenv("HTB_NOW", "2026-12-03T05:06:07Z")
    assert run_mod.publish_clock(None) == datetime(2026, 12, 3, 5, 6, 7, tzinfo=timezone.utc)
    monkeypatch.delenv("HTB_NOW")
    assert run_mod.publish_clock(None) == run_mod.build_clock(None)


def test_hung_upload_stops_after_the_short_timeout(tmp_path, cf_env):
    """A `versions upload` that hangs fails after UPLOAD_TIMEOUT (120 s), not deploy's 900 s, so
    the fallback deploy starts soon (v1 fixes)."""
    rel = tmp_path / "r"
    rel.mkdir()
    asked: list[float | None] = []

    class Hung(FakeProc):
        def wait(self, timeout=None):
            if self.terminated:
                return self.code
            asked.append(timeout)
            raise subprocess.TimeoutExpired("wrangler", timeout)

    proc: list[Hung] = []
    up = dep.Upload(rel, popen=lambda argv, **kw: proc.append(Hung(None, "Uploading...\n", kw["stdout"])) or proc[0])
    with pytest.raises(dep.DeployError, match="timed out after 120 s"):
        up.wait()
    assert asked == [120] and dep.UPLOAD_TIMEOUT == 120 < dep.TIMEOUT
    assert proc[0].terminated  # stopped: it never goes live



# ------------------------------------------------------------------ page weight (owner, 2026-12-05)


def _site(root, pages: dict[str, int]):
    """A release whose pages have about `n` KB of gzip each: random bytes do not compress."""
    import os

    (root / "_astro").mkdir(parents=True, exist_ok=True)
    (root / "_astro" / "s.css").write_bytes(os.urandom(1024))  # 1 KB, shared by every page
    for url, n in pages.items():
        f = root / url.lstrip("/") / "index.html" if url.endswith("/") else root / url.lstrip("/")
        f.parent.mkdir(parents=True, exist_ok=True)
        body = os.urandom(max(0, n - 1) * 1024).hex()[: max(0, n - 1) * 1024 * 2]
        f.write_text(f'<!doctype html><link rel="stylesheet" href="/_astro/s.css"><p>{body}</p>')
    return root


def test_weight_passes_within_the_budgets(tmp_path):
    rel = _site(tmp_path, {"/": 30, "/404.html": 5, "/posts/a/": 9, "/works/": 12, "/mm/": 30, "/mm/404.html": 5})
    assert checks.check_weight(rel) == []


def test_weight_names_each_page_over_its_budget(tmp_path):
    rel = _site(tmp_path, {"/": 45, "/404.html": 3, "/posts/a/": 10, "/posts/b/": 26, "/mm/posts/c/": 22,
                           "/works/": 30, "/about/": 8})
    out = checks.check_weight(rel)
    fix = "remove bytes or raise the budget in py/htb/publish/checks.py (PAGE_BUDGETS)"
    assert len(out) == 3
    assert re.fullmatch(rf"Home page / \d+\.\d KB, budget 38 KB: {re.escape(fix)}", out[0])
    assert re.fullmatch(rf"Page /works/ \d+\.\d KB, budget 25 KB: {re.escape(fix)}", out[1])
    assert out[-1].startswith("Heaviest post /posts/b/ ") and "budget 24 KB" in out[-1]  # only the heaviest post


def test_weight_budgets_are_one_constant_and_the_check_runs_before_the_browser(tmp_path):
    assert checks.PAGE_BUDGETS == {"home": 38, "post": 24, "page": 25}
    rel = _site(tmp_path, {"/": 20})
    assert checks.check_weight(rel, {"home": 10, "post": 18, "page": 25})[0].startswith("Home page / ")
    order = checks.run_order(checks.ALL)
    assert order.index("weight") < order.index("layout") and "weight" not in checks.BROWSER


def _showcase(root, js_kb: int):
    import os
    (root / "animation").mkdir(parents=True, exist_ok=True)
    (root / "animation" / "assets.js").write_bytes(os.urandom(js_kb * 1024))
    (root / "animation.html").write_text('<!doctype html><script src="animation/assets.js"></script><script>Saver.start();</script>')


def test_showcase_counts_its_relative_scripts_and_has_its_own_budget(tmp_path):
    rel = _site(tmp_path, {"/": 20, "/404.html": 3})
    _showcase(rel, 280)
    pw = checks._page_weight()
    assert pw.page(rel, "/animation.html")["js"] > 270 * 1024  # animation/assets.js resolves against the page folder
    assert checks.SHOWCASE_BUDGETS == {"/animation.html": 300, "/exhibition/": 45}
    assert checks.check_weight(rel) == []  # 280 KB: over the 25 KB page budget, within its showcase budget (300)


def test_showcase_over_its_budget_is_named(tmp_path):
    rel = _site(tmp_path, {"/": 20, "/404.html": 3})
    _showcase(rel, 320)
    out = checks.check_weight(rel)
    assert len(out) == 1 and out[0].startswith("Showcase /animation.html ") and "budget 300 KB" in out[0]
