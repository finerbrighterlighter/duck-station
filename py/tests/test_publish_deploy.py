"""Worker deploy (owner decision 2026-12-03): publish and rollback upload the release to the
Cloudflare Worker `htunteza-beta` (htb.publish.deploy).

Pipeline tests use the throwaway PocketBase (conftest `pb_test`) and a fake deployer; the
deploy module tests use a fake `run` in place of wrangler. Nothing here reaches Cloudflare.
"""

from __future__ import annotations

import subprocess
from pathlib import Path

import pytest

from htb.publish import deploy as dep
from htb.publish import rollback as rb
from htb.publish import run as run_mod
from htb.publish.run import publish

from test_publish import TEST_CHECKS, fake_builder, inventory, new_post, previous_release, root  # noqa: F401
from test_versions_rollback import make_releases

SECRET = "tok-SECRET-123"


class Deployer:
    """Records each release it is asked to upload; fails for names in `fail`."""

    def __init__(self, fail: set[str] | None = None, events: list | None = None):
        self.calls: list[str] = []
        self.fail = fail or set()
        self.events = events

    def __call__(self, release: Path, note=None) -> str:
        self.calls.append(release.name)
        if self.events is not None:
            self.events.append(("deploy", release.name))
        if release.name in self.fail:
            raise dep.DeployError("wrangler deploy failed: Authentication error [code: 10000]")
        return f"version {release.name}"


def go(pb, root, inv, **kw):
    return publish(pb, root, builder=fake_builder, checks=TEST_CHECKS, inventory=inv, cv=False, **kw)


# ------------------------------------------------------------------ publish


def test_deploy_runs_after_checks_and_before_commit(pb_test, root, monkeypatch):
    pb = pb_test["client"]("editor")
    previous_release(root)
    post = new_post(pb, published=True, title="Edited")
    events: list = []
    real_commit = run_mod.commit

    def commit(*a, **k):
        events.append(("commit", (root / "releases" / "current").resolve().name))
        return real_commit(*a, **k)

    monkeypatch.setattr(run_mod, "commit", commit)
    d = Deployer(events=events)
    res = go(pb, root, inventory(root, post["url"]), deploy=d)
    assert res.ok, res.failed
    # upload first, while current still names the old release; commit after it
    assert events == [("deploy", res.release), ("commit", "20260101-000000")]
    assert (root / "releases" / "current").resolve().name == res.release
    log = [line["text"] for line in pb.get("publishes", res.publish_id)["log"]]
    assert "Upload to Cloudflare" in log and f"Uploaded: version {res.release}" in log


def test_failed_deploy_leaves_records_pending_and_current_unchanged(pb_test, root):
    pb = pb_test["client"]("editor")
    old = previous_release(root)
    post = new_post(pb, published=True, title="Edited")
    calls = []

    def failing(release, note=None):
        calls.append(release.name)
        raise dep.DeployError("wrangler deploy failed: fetch failed")

    res = go(pb, root, inventory(root, post["url"]), deploy=failing)
    assert res.ok is False and any(f.startswith("deploy: ") for f in res.failed)
    assert calls == [res.release]  # no upload of the old release: the Worker never changed
    assert (root / "releases" / "current").resolve() == old.resolve()
    assert not (root / "releases" / res.release).exists()
    rec = pb.get("posts", post["id"])
    assert rec["pending"] is True and rec["published"]["title"] == "Old"
    row = pb.get("publishes", res.publish_id)
    assert row["ok"] is False and row["step"] == "deploy" and "fetch failed" in row["checks"]["deploy"][0]
    assert any("Failed: Upload to Cloudflare" in line["text"] for line in row["log"])


def test_commit_failure_after_deploy_uploads_the_release_before(pb_test, root, monkeypatch):
    pb = pb_test["client"]("editor")
    old = previous_release(root)
    post = new_post(pb, published=True, title="Edited")

    def broken(*a, **k):
        raise RuntimeError("PocketBase went away")

    monkeypatch.setattr(run_mod, "commit", broken)
    d = Deployer()
    res = go(pb, root, inventory(root, post["url"]), deploy=d)
    assert res.ok is False and any("commit" in f for f in res.failed)
    assert d.calls == [res.release, old.name]  # the Worker goes back to what `current` names
    assert (root / "releases" / "current").resolve() == old.resolve()


def test_rebuild_only_deploys(pb_test, root):
    pb = pb_test["client"]("editor")
    previous_release(root)
    post = new_post(pb, published=True, title="Waits")
    d = Deployer()
    res = go(pb, root, inventory(root), rebuild_only=True, deploy=d)
    assert res.ok, res.failed
    assert d.calls == [res.release]
    assert pb.get("posts", post["id"])["pending"] is True


def test_no_deploy_skips_the_step(pb_test, root):
    pb = pb_test["client"]("editor")
    previous_release(root)
    post = new_post(pb, published=False)
    res = go(pb, root, inventory(root, post["url"]))
    assert res.ok, res.failed
    assert pb.get("publishes", res.publish_id)["step"] == "done"


def test_cli_passes_the_deployer_unless_no_deploy(monkeypatch):
    import io

    from htb.cli.__main__ import build_parser

    seen = []
    monkeypatch.setattr(run_mod, "publish", lambda pb, root, **kw: seen.append(kw["deploy"]) or
                        run_mod.PublishResult(True, "r1", [], "p1"))
    for argv in (["publish"], ["publish", "--no-deploy"], ["publish", "--rebuild-only"]):
        run_mod.cmd_publish(None, build_parser().parse_args(argv), io.StringIO())
    assert seen == [dep.deploy, None, dep.deploy]


# ------------------------------------------------------------------ rollback


def test_rollback_failed_deploy_keeps_current(pb_test, root):
    pb = pb_test["client"]("editor")
    names = make_releases(root, 2)
    live = (root / "releases" / "current").resolve()
    d = Deployer(fail={names[0]})
    res = rb.rollback(pb, root, names[0], deploy=d)
    assert not res.ok and "upload to Cloudflare failed" in res.error
    assert d.calls == [names[0]]
    assert (root / "releases" / "current").resolve() == live
    assert pb.get("publishes", res.publish_id)["ok"] is False


def test_rollback_cli_passes_the_deployer(monkeypatch):
    import io

    from htb.cli.__main__ import build_parser

    seen = []
    monkeypatch.setattr(rb, "rollback", lambda pb, root, release, **kw: seen.append(kw["deploy"]) or
                        rb.RollbackResult(True, release, "old", "p1"))
    rb.cmd_rollback(None, build_parser().parse_args(["rollback", "20260101-000000"]), io.StringIO())
    rb.cmd_rollback(None, build_parser().parse_args(["rollback", "20260101-000000", "--no-deploy"]), io.StringIO())
    assert seen == [dep.deploy, None]


# ------------------------------------------------------------------ deploy module


@pytest.fixture
def env_file(tmp_path):
    f = tmp_path / "cloudflare.env"
    f.write_text(f"# test\nCLOUDFLARE_ACCOUNT_ID=acc1\nCLOUDFLARE_API_TOKEN={SECRET}\n", encoding="utf-8")
    f.chmod(0o600)
    return f


@pytest.fixture
def release(tmp_path):
    rel = tmp_path / "releases" / "20261203-120000"
    rel.mkdir(parents=True)
    (rel / "index.html").write_text("hi", encoding="utf-8")
    return rel


class FakeRun:
    def __init__(self, results):
        self.results, self.calls = list(results), []

    def __call__(self, argv, **kw):
        self.calls.append((argv, kw))
        code, out = self.results.pop(0)
        if code == "timeout":
            raise subprocess.TimeoutExpired(argv, kw.get("timeout"))
        return subprocess.CompletedProcess(argv, code, out, "")


def test_token_goes_in_env_never_in_argv(env_file, release):
    fake = FakeRun([(0, "Uploaded htunteza-beta\nCurrent Version ID: abc-123\n")])
    assert dep.deploy(release, env_file=env_file, run=fake) == "version abc-123"
    argv, kw = fake.calls[0]
    assert not any(SECRET in a for a in argv)
    assert argv[argv.index("--assets") + 1] == str(release) and "deploy" in argv
    assert kw["env"]["CLOUDFLARE_API_TOKEN"] == SECRET and kw["env"]["CLOUDFLARE_ACCOUNT_ID"] == "acc1"
    assert (release / ".assetsignore").read_text() == "now.json\n.commit\n"
    log = (release.parent / "logs" / f"{release.name}.deploy.log").read_text()
    assert SECRET not in log


def test_network_errors_retry_with_backoff(env_file, release):
    fake = FakeRun([(1, "✘ [ERROR] fetch failed\n"), ("timeout", ""), (0, "Current Version ID: v9\n")])
    waits, notes = [], []
    assert dep.deploy(release, env_file=env_file, run=fake, sleep=waits.append, note=notes.append) == "version v9"
    assert len(fake.calls) == 3 and waits == list(dep.BACKOFF)
    assert "try 1 of 3" in notes[0] and "try 2 of 3" in notes[1]


def test_other_errors_fail_at_once(env_file, release):
    fake = FakeRun([(1, "✘ [ERROR] Authentication error [code: 10000]\n")])
    with pytest.raises(dep.DeployError, match="Authentication error"):
        dep.deploy(release, env_file=env_file, run=fake, sleep=lambda s: None)
    assert len(fake.calls) == 1


def test_network_errors_give_up_after_three_tries(env_file, release):
    fake = FakeRun([(1, "ECONNRESET")] * 3)
    with pytest.raises(dep.DeployError):
        dep.deploy(release, env_file=env_file, run=fake, sleep=lambda s: None)
    assert len(fake.calls) == 3


def test_missing_token_file_fails(tmp_path, release):
    with pytest.raises(dep.DeployError, match="missing"):
        dep.deploy(release, env_file=tmp_path / "nope.env", run=FakeRun([]))
    half = tmp_path / "half.env"
    half.write_text("CLOUDFLARE_ACCOUNT_ID=a\n", encoding="utf-8")
    with pytest.raises(dep.DeployError, match="CLOUDFLARE_API_TOKEN"):
        dep.deploy(release, env_file=half, run=FakeRun([]))
