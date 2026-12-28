"""Two deploy targets (crossover plan C2, R8): beta.htunteza.com first, then htunteza.com only
when beta worked; partial failure; --beta-only; promote; rollback per target; the per-target
release links; the HTB_MAIN_ENABLED flag.

Pipeline tests use the throwaway PocketBase (conftest `pb_test`) and fake deployers; the deploy
module tests use a fake `run`/`popen` in place of wrangler. Nothing here reaches Cloudflare.
"""

from __future__ import annotations

import io
import subprocess
from pathlib import Path

import pytest

from htb.cli.common import CLIError
from htb.publish import deploy as dep
from htb.publish import promote as pm
from htb.publish import rollback as rb
from htb.publish import run as run_mod
from htb.publish import swap
from htb.publish.run import Target, publish

from test_publish import TEST_CHECKS, fake_builder, inventory, new_post, root  # noqa: F401
from test_versions_rollback import make_releases


class Deployer:
    """Records (target, release) per call into a shared `events` list; fails for names in `fail`."""

    def __init__(self, target: str, events: list, fail: set[str] | None = None):
        self.target, self.events, self.fail = target, events, fail or set()

    def __call__(self, release: Path, note=None) -> str:
        self.events.append((self.target, release.name))
        if release.name in self.fail or "*" in self.fail:
            raise dep.DeployError(f"wrangler deploy failed ({self.target}): Authentication error")
        return f"version {self.target}-{release.name}"


def link(root: Path, name: str) -> str:
    p = root / "releases" / name
    return p.resolve().name if p.is_symlink() else ""


def old_on_both(root: Path) -> Path:
    old = root / "releases" / "20260101-000000"
    old.mkdir()
    (old / "index.html").write_text("old build", encoding="utf-8")
    swap.point_current(root / "releases", old, "beta")
    swap.point_current(root / "releases", old, "main")
    return old


def go(pb, root, post, events, *, beta_fail=(), main_fail=(), main=True, **kw):
    return publish(pb, root, builder=fake_builder, checks=TEST_CHECKS, inventory=inventory(root, post["url"]),
                   cv=False, deploy=Deployer("beta", events, set(beta_fail)),
                   main=Target(Deployer("main", events, set(main_fail))) if main else None, **kw)


# ------------------------------------------------------------------ publish order and results


def test_beta_first_then_main_and_both_links_move(pb_test, root):
    pb = pb_test["client"]("editor")
    old_on_both(root)
    post = new_post(pb, published=True, title="Both")
    events: list = []
    res = go(pb, root, post, events)
    assert res.ok and not res.partial, res.failed
    assert events == [("beta", res.release), ("main", res.release)]
    assert link(root, "current-beta") == link(root, "current-main") == link(root, "current") == res.release
    row = pb.get("publishes", res.publish_id)
    assert row["targets"]["beta"] == {"state": "ok", "release": res.release, "previous": "20260101-000000", "note": ""}
    assert row["targets"]["main"]["state"] == "ok" and row["targets"]["main"]["previous"] == "20260101-000000"
    log = [x["text"] for x in row["log"]]
    assert "Upload to the main site" in log and f"Uploaded to main: version main-{res.release}" in log
    assert log[-1] == "Published to beta and the main site"
    assert pb.get("posts", post["id"])["pending"] is False


def test_failed_beta_never_touches_main(pb_test, root):
    pb = pb_test["client"]("editor")
    old_on_both(root)
    post = new_post(pb, published=True, title="Beta fails")
    events: list = []
    res = go(pb, root, post, events, beta_fail={"*"})
    assert not res.ok
    assert events == [("beta", res.release)]  # main never called, nothing to put back
    assert link(root, "current-beta") == link(root, "current-main") == "20260101-000000"
    row = pb.get("publishes", res.publish_id)
    assert row["targets"]["beta"]["state"] == "failed" and "Authentication" in row["targets"]["beta"]["note"]
    assert row["targets"]["main"] == {"state": "skipped", "release": "", "previous": "20260101-000000", "note": "beta failed"}
    assert pb.get("posts", post["id"])["pending"] is True


def test_failed_main_is_a_partial_failure(pb_test, root):
    pb = pb_test["client"]("editor")
    old_on_both(root)
    post = new_post(pb, published=True, title="Main fails")
    events: list = []
    res = go(pb, root, post, events, main_fail={"*"})
    assert res.ok and "Authentication" in res.partial
    assert events == [("beta", res.release), ("main", res.release)]  # no put-back: beta keeps the new release
    assert link(root, "current-beta") == link(root, "current") == res.release
    assert link(root, "current-main") == "20260101-000000"
    assert pb.get("posts", post["id"])["pending"] is False  # beta shows it: the records are published
    row = pb.get("publishes", res.publish_id)
    assert row["ok"] is True and row["targets"]["main"]["state"] == "failed"
    log = [x["text"] for x in row["log"]]
    assert any(t.startswith("Main site not updated (beta is)") and "20260101-000000" in t for t in log)
    assert log[-1].startswith("Published to beta only")
    with pytest.raises(CLIError, match=r"(?s)partial: beta shows release .* main site upload failed .*site promote"):
        run_mod.report_main(res, io.StringIO())


def test_main_skipped_keeps_its_link_and_says_why(pb_test, root):
    pb = pb_test["client"]("editor")
    old_on_both(root)
    post = new_post(pb, published=True, title="Beta only")
    events: list = []
    res = go(pb, root, post, events, main=False, main_skip="beta only (--beta-only)")
    assert res.ok and not res.partial
    assert events == [("beta", res.release)]
    assert link(root, "current-main") == "20260101-000000" and link(root, "current-beta") == res.release
    row = pb.get("publishes", res.publish_id)
    assert row["targets"]["main"]["state"] == "skipped" and row["targets"]["main"]["note"] == "beta only (--beta-only)"
    assert "Main site: skipped (beta only (--beta-only))" in [x["text"] for x in row["log"]]
    out = io.StringIO()
    run_mod.report_main(res, out)
    assert out.getvalue() == "main: skipped (beta only (--beta-only))\n"


def test_commit_failure_puts_both_targets_back(pb_test, root, monkeypatch):
    pb = pb_test["client"]("editor")
    old = old_on_both(root)
    post = new_post(pb, published=True, title="Commit fails")
    monkeypatch.setattr(run_mod, "commit", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("PocketBase went away")))
    events: list = []
    res = go(pb, root, post, events)
    assert not res.ok
    assert events == [("beta", res.release), ("main", res.release), ("beta", old.name), ("main", old.name)]
    assert link(root, "current-beta") == link(root, "current-main") == old.name
    row = pb.get("publishes", res.publish_id)
    assert row["targets"]["main"]["state"] == "failed" and "put back" in row["targets"]["main"]["note"]


def test_first_main_deploy_has_nothing_to_put_back(pb_test, root, monkeypatch):
    pb = pb_test["client"]("editor")
    old = root / "releases" / "20260101-000000"
    old.mkdir()
    swap.point_current(root / "releases", old, "beta")  # main never had a release (before switch day)
    post = new_post(pb, published=True, title="First main")
    monkeypatch.setattr(run_mod, "commit", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("down")))
    events: list = []
    res = go(pb, root, post, events)
    assert events == [("beta", res.release), ("main", res.release), ("beta", old.name)]
    log = [x["text"] for x in pb.get("publishes", res.publish_id)["log"]]
    assert "The main Worker keeps the new release: no release before it to upload" in log
    assert link(root, "current-main") == ""


class Stage:
    def __init__(self, name, events, vid=None):
        self.name, self.events, self.vid = name, events, vid or f"v-{name}"

    def start(self, release):
        stage = self
        self.events.append((self.name, "start"))

        class Up:
            def wait(self):
                return stage.vid

            def cancel(self):
                stage.events.append((stage.name, "cancel"))

        return Up()

    def activate(self, vid, release, note=None):
        self.events.append((self.name, "activate", vid))
        return f"version {vid}"


def test_early_uploads_start_together_and_main_goes_live_after_beta(pb_test, root):
    pb = pb_test["client"]("editor")
    old_on_both(root)
    post = new_post(pb, published=False, title="Early both")
    events: list = []
    res = publish(pb, root, builder=fake_builder, checks=TEST_CHECKS, inventory=inventory(root, post["url"]), cv=False,
                  deploy=Deployer("beta-full", events), stage=Stage("beta", events),
                  main=Target(Deployer("main-full", events), Stage("main", events)))
    assert res.ok, res.failed
    # Beta early upload runs during checks; main deploys only after checks and beta pass.
    assert events == [("beta", "start"), ("beta", "activate", "v-beta"), ("beta", "cancel"),
                      ("main-full", res.release)]


def test_failed_checks_cancel_both_early_uploads(pb_test, root, monkeypatch):
    from htb.publish import checks

    monkeypatch.setitem(checks.CHECKS, "headers", lambda r, c: ["_headers is missing"])
    pb = pb_test["client"]("editor")
    old_on_both(root)
    post = new_post(pb, published=False, title="Checks fail")
    events: list = []
    res = publish(pb, root, builder=fake_builder, checks=TEST_CHECKS, inventory=inventory(root, post["url"]), cv=False,
                  deploy=Deployer("beta-full", events), stage=Stage("beta", events),
                  main=Target(Deployer("main-full", events), Stage("main", events)))
    assert not res.ok
    # Failed checks cancel beta's early upload and never touch main.
    assert events == [("beta", "start"), ("beta", "cancel")]


# ------------------------------------------------------------------ CLI and the flag


def test_main_target_follows_the_flag_and_beta_only(monkeypatch, tmp_path):
    env = tmp_path / "web.env"
    env.write_text("HTB_NOW_URL=x\n")
    monkeypatch.setenv("HTB_WEB_ENV", str(env))
    monkeypatch.delenv("HTB_MAIN_ENABLED", raising=False)
    assert run_mod.main_target() == (None, "main is off (HTB_MAIN_ENABLED is not set)")
    env.write_text("HTB_MAIN_ENABLED=1\n")  # switch day: the line in web.env
    t, skip = run_mod.main_target()
    assert isinstance(t, Target) and skip == "" and t.deploy.target == "main" and t.stage.target == "main"
    assert run_mod.main_target(beta_only=True) == (None, "beta only (--beta-only)")
    monkeypatch.setenv("HTB_MAIN_ENABLED", "0")  # the environment wins over web.env
    assert run_mod.main_target()[0] is None


def test_cli_passes_main_unless_beta_only_or_no_deploy(monkeypatch):
    from htb.cli.__main__ import build_parser

    seen = []
    monkeypatch.setenv("HTB_MAIN_ENABLED", "yes")
    monkeypatch.setattr(run_mod, "publish", lambda pb, root, **kw: seen.append((kw["main"], kw["main_skip"])) or
                        run_mod.PublishResult(True, "r1", [], "p1"))
    for argv in (["publish"], ["publish", "--beta-only"], ["publish", "--no-deploy"]):
        run_mod.cmd_publish(None, build_parser().parse_args(argv), io.StringIO())
    assert isinstance(seen[0][0], Target)
    assert seen[1] == (None, "beta only (--beta-only)") and seen[2] == (None, "")


def test_deploy_to_main_is_refused_without_the_flag(monkeypatch, tmp_path):
    monkeypatch.setenv("HTB_WEB_ENV", str(tmp_path / "none.env"))
    monkeypatch.delenv("HTB_MAIN_ENABLED", raising=False)
    rel = tmp_path / "releases" / "20261205-010000"
    rel.mkdir(parents=True)
    ran = []
    with pytest.raises(dep.MainOff, match="HTB_MAIN_ENABLED"):
        dep.deploy(rel, target="main", run=lambda *a, **k: ran.append(a))
    with pytest.raises(dep.MainOff):
        dep.Upload(rel, target="main", popen=lambda *a, **k: ran.append(a))
    with pytest.raises(dep.MainOff):
        dep.activate("v1", rel, target="main", run=lambda *a, **k: ran.append(a))
    assert ran == []  # wrangler never ran


def test_deploy_to_main_uses_the_main_config_and_its_own_log(monkeypatch, tmp_path):
    f = tmp_path / "cloudflare.env"
    f.write_text("CLOUDFLARE_ACCOUNT_ID=acc\nCLOUDFLARE_API_TOKEN=tok-SECRET\n")
    monkeypatch.setenv("HTB_CF_ENV", str(f))
    monkeypatch.setenv("HTB_MAIN_ENABLED", "1")
    rel = tmp_path / "releases" / "20261205-010000"
    rel.mkdir(parents=True)
    calls = []

    def run(argv, **kw):
        calls.append(argv)
        return subprocess.CompletedProcess(argv, 0, "Current Version ID: abc-123", "")

    assert dep.deploy(rel, target="main", run=run) == "version abc-123"
    assert calls[0][calls[0].index("--config") + 1].endswith("ops/wrangler-main.jsonc")
    assert (rel.parent / "logs" / f"{rel.name}.deploy-main.log").is_file()
    assert not (rel.parent / "logs" / f"{rel.name}.deploy.log").exists()
    assert dep.argv(rel)[dep.argv(rel).index("--config") + 1].endswith("ops/wrangler.jsonc")  # beta unchanged


def test_main_config_matches_beta_but_name():
    import json
    import re

    def load(name):
        text = (dep.REPO / "ops" / name).read_text()
        return json.loads(re.sub(r"^\s*//.*$", "", text, flags=re.M))

    beta, main = load("wrangler.jsonc"), load("wrangler-main.jsonc")
    assert main["name"] == "htunteza-main" and main["workers_dev"] is False and main["preview_urls"] is False
    assert {k: v for k, v in main["assets"].items() if k != "directory"} == \
        {k: v for k, v in beta["assets"].items() if k != "directory"}
    assert {k: main[k] for k in ("compatibility_date",)} == {k: beta[k] for k in ("compatibility_date",)}
    assert "account_id" not in main and "account_id" not in beta  # CLOUDFLARE_ACCOUNT_ID, not in git
    assert "routes" not in main and "route" not in main


# ------------------------------------------------------------------ links


def test_links_per_target_and_the_old_single_link(tmp_path):
    a, b = tmp_path / "20260101-000000", tmp_path / "20260102-000000"
    a.mkdir()
    b.mkdir()
    (tmp_path / "current").symlink_to(a.name)  # a folder from before the two links
    assert swap.current(tmp_path, "beta") == a.resolve() and swap.current(tmp_path, "main") is None
    swap.point_current(tmp_path, b, "beta")
    swap.point_current(tmp_path, a, "main")
    assert swap.current(tmp_path) == swap.current(tmp_path, "beta") == b.resolve()
    assert swap.current(tmp_path, "main") == a.resolve()
    for n in range(3, 15):
        (tmp_path / f"202601{n:02d}-000000").mkdir()
    swap.prune(tmp_path, keep=3)
    assert a.is_dir() and b.is_dir()  # both live releases stay


# ------------------------------------------------------------------ promote and rollback per target


def test_promote_puts_betas_release_on_main(pb_test, root):
    pb = pb_test["client"]("editor")
    names = make_releases(root, 3)  # beta (and current) on names[2]
    swap.point_current(root / "releases", root / "releases" / names[0], "main")
    events: list = []
    res = pm.promote(pb, root, deploy=Deployer("main", events))
    assert res.ok and res.release == names[2] and res.previous == names[0]
    assert events == [("main", names[2])]
    assert link(root, "current-main") == link(root, "current-beta") == names[2]
    row = pb.get("publishes", res.publish_id)
    assert row["kind"] == "promote" and row["ok"] is True and row["release"] == names[2] and row["previous"] == names[0]
    assert row["targets"]["main"]["state"] == "ok"
    assert [x["text"] for x in row["log"]][:2] == [f"Upload of release {names[2]} to the main site", "Swap release"]


def test_promote_refusals_change_nothing(pb_test, root):
    pb = pb_test["client"]("editor")
    names = make_releases(root, 2)
    swap.point_current(root / "releases", root / "releases" / names[0], "main")
    events: list = []
    res = pm.promote(pb, root, deploy=Deployer("main", events, {"*"}))
    assert not res.ok and "nothing changed" in res.error and link(root, "current-main") == names[0]
    swap.point_current(root / "releases", root / "releases" / names[1], "main")
    res = pm.promote(pb, root, deploy=Deployer("main", events))
    assert not res.ok and "already serves" in res.error
    assert events == [("main", names[1])]
    assert pb.get("publishes", res.publish_id)["kind"] == "promote"


def test_promote_without_the_flag_is_refused(pb_test, root, monkeypatch, tmp_path):
    monkeypatch.setenv("HTB_WEB_ENV", str(tmp_path / "none.env"))
    monkeypatch.delenv("HTB_MAIN_ENABLED", raising=False)
    pb = pb_test["client"]("editor")
    make_releases(root, 2)
    res = pm.promote(pb, root, deploy=dep.deployer("main"))
    assert not res.ok and "main is off" in res.error and link(root, "current-main") == ""


def test_promote_cli(monkeypatch):
    from htb.cli.__main__ import build_parser

    monkeypatch.setenv("HTB_MAIN_ENABLED", "1")
    seen = []
    monkeypatch.setattr(pm, "promote", lambda pb, root, **kw: seen.append(kw["deploy"]) or pm.PromoteResult(True, "r2", "r1", "p1"))
    out = io.StringIO()
    pm.cmd_promote(None, build_parser().parse_args(["promote"]), out)
    pm.cmd_promote(None, build_parser().parse_args(["promote", "--no-deploy"]), out)
    assert getattr(seen[0], "target", "") == "main" and seen[1] is None
    assert "promoted: releases/current-main -> r2 (was r1)" in out.getvalue()


def test_rollback_main_moves_only_main(pb_test, root):
    pb = pb_test["client"]("editor")
    names = make_releases(root, 3)
    swap.point_current(root / "releases", root / "releases" / names[2], "main")
    events: list = []
    res = rb.rollback(pb, root, names[1], deploy=Deployer("main", events), target="main")
    assert res.ok and res.previous == names[2]
    assert events == [("main", names[1])]
    assert link(root, "current-main") == names[1] and link(root, "current-beta") == link(root, "current") == names[2]
    row = pb.get("publishes", res.publish_id)
    assert row["targets"] == {"main": {"state": "ok", "release": names[1], "previous": names[2], "note": ""}}
    res = rb.rollback(pb, root, names[1], target="main")
    assert not res.ok and "already live on the main site" in res.error


def test_main_moves_need_the_flag_also_without_upload(monkeypatch, tmp_path):
    from htb.cli.__main__ import build_parser

    monkeypatch.setenv("HTB_WEB_ENV", str(tmp_path / "none.env"))
    monkeypatch.delenv("HTB_MAIN_ENABLED", raising=False)
    monkeypatch.setattr(pm, "promote", lambda *a, **k: pytest.fail("promote ran"))
    monkeypatch.setattr(rb, "rollback", lambda *a, **k: pytest.fail("rollback ran"))
    with pytest.raises(CLIError, match="main is off"):
        pm.cmd_promote(None, build_parser().parse_args(["promote", "--no-deploy"]), io.StringIO())
    with pytest.raises(CLIError, match="main is off"):
        rb.cmd_rollback(None, build_parser().parse_args(["rollback", "20260101-000000", "--target", "main", "--no-deploy"]),
                        io.StringIO())


def test_an_empty_flag_in_the_environment_falls_back_to_web_env(monkeypatch, tmp_path):
    env = tmp_path / "web.env"
    env.write_text("export HTB_MAIN_ENABLED='yes'\n")
    monkeypatch.setenv("HTB_WEB_ENV", str(env))
    monkeypatch.setenv("HTB_MAIN_ENABLED", "")  # as PocketBase's $os.getenv sees an unset variable
    assert dep.main_enabled() is True


def test_rollback_cli_passes_the_target(monkeypatch):
    from htb.cli.__main__ import build_parser

    monkeypatch.setenv("HTB_MAIN_ENABLED", "1")
    seen = []
    monkeypatch.setattr(rb, "rollback", lambda pb, root, release, **kw: seen.append((kw["target"], kw["deploy"])) or
                        rb.RollbackResult(True, release, "old", "p1"))
    rb.cmd_rollback(None, build_parser().parse_args(["rollback", "20260101-000000", "--target", "main"]), io.StringIO())
    rb.cmd_rollback(None, build_parser().parse_args(["rollback", "20260101-000000"]), io.StringIO())
    assert seen[0][0] == "main" and seen[0][1].target == "main"
    assert seen[1] == ("beta", dep.deploy)
