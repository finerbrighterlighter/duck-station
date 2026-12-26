"""Builds use committed code only (htb.buildsrc, decisions.md 2026-12-04).

A temp git repo stands in for the project: export() must copy HEAD (never the dirty
working tree), reuse an export of the same sha, prune to the newest 2 (never one in use),
and enter() must run the command again from the export. The publish pipeline must record
the sha (publishes.commit, release/.commit) and name the uncommitted changes it left out.
"""

from __future__ import annotations

import fcntl
import io
import os
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

from htb import buildsrc
from htb.publish import checks
from test_publish import TEST_CHECKS, fake_builder, inventory, new_post, root  # noqa: F401 - fixture
from htb.publish.run import publish


def git(repo: Path, *args: str) -> str:
    return subprocess.run(["git", "-C", str(repo), *args], check=True, capture_output=True, text=True).stdout.strip()


def commit_all(repo: Path, msg: str) -> str:
    git(repo, "add", "-A")
    git(repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", msg)
    return git(repo, "rev-parse", "HEAD")


@pytest.fixture
def repo(tmp_path: Path) -> Path:
    r = tmp_path / "repo"
    (r / "web" / "src").mkdir(parents=True)
    (r / "web" / "src" / "page.txt").write_text("committed\n")
    (r / "ops").mkdir()
    (r / "ops" / "check.js").write_text("// check\n")
    (r / "check_urls.py").write_text("# urls\n")
    (r / "notes.md").write_text("not exported\n")
    (r / ".gitignore").write_text("web/node_modules/\nvar/\n")
    (r / "web" / "node_modules" / "astro").mkdir(parents=True)
    git(r, "init", "-q")
    commit_all(r, "one")
    return r


def test_export_holds_head_not_the_working_tree(repo):
    sha = git(repo, "rev-parse", "HEAD")
    (repo / "web" / "src" / "page.txt").write_text("half-done\n")  # an agent's uncommitted edit
    (repo / "web" / "src" / "new.txt").write_text("untracked\n")

    assert sorted(buildsrc.dirty(repo)) == ["web/src/new.txt", "web/src/page.txt"]
    src = buildsrc.export(repo)

    assert src == repo / "var" / "build-src" / sha[:12]
    assert (src / "web" / "src" / "page.txt").read_text() == "committed\n"
    assert not (src / "web" / "src" / "new.txt").exists()
    assert not (src / "notes.md").exists()  # only EXPORT_PATHS
    assert buildsrc.commit(src) == sha
    nm = src / "web" / "node_modules"
    assert nm.is_symlink() and nm.resolve() == (repo / "web" / "node_modules").resolve()


def test_export_is_reused_for_the_same_sha(repo):
    src = buildsrc.export(repo)
    (src / "marker").write_text("x")
    assert buildsrc.export(repo) == src
    assert (src / "marker").exists()  # not rebuilt


def test_prune_keeps_the_newest_two_and_any_in_use(repo):
    first = buildsrc.export(repo)
    os.utime(first, (1, 1))  # oldest
    (repo / "web" / "src" / "page.txt").write_text("two\n")
    commit_all(repo, "two")
    second = buildsrc.export(repo)
    os.utime(second, (2, 2))
    (repo / "web" / "src" / "page.txt").write_text("three\n")
    commit_all(repo, "three")
    third = buildsrc.export(repo)
    assert not first.exists() and second.exists() and third.exists()

    # an export that a running build holds is never pruned
    fd = os.open(second.parent / f"{second.name}.use", os.O_CREAT | os.O_RDWR)
    fcntl.flock(fd, fcntl.LOCK_SH)
    try:
        os.utime(second, (1, 1))  # the oldest, but in use
        os.utime(third, (3, 3))
        (repo / "web" / "src" / "page.txt").write_text("four\n")
        commit_all(repo, "four")
        fourth = buildsrc.export(repo)
        assert second.exists() and third.exists() and fourth.exists()
    finally:
        os.close(fd)
    assert buildsrc.export(repo) == fourth  # reuse; the free old one goes now
    assert not second.exists() and not (second.parent / f"{second.name}.use").exists()


def test_enter_execs_the_command_from_the_export(repo, monkeypatch):
    monkeypatch.delenv("HTB_BUILD_SRC", raising=False)
    (repo / "ops" / "check.js").write_text("// half-done\n")
    calls = []

    buildsrc.enter(["publish", "--rebuild-only"], repo=repo, execve=lambda *a: calls.append(a))

    (path, argv, env), = calls
    src = repo / "var" / "build-src" / git(repo, "rev-parse", "HEAD")[:12]
    assert path == sys.executable
    assert argv == [sys.executable, "-P", "-m", "htb.cli", "publish", "--rebuild-only"]
    assert env["PYTHONPATH"] == str(src / "py")
    assert env["HTB_BUILD_SRC"] == str(src) and env["HTB_ROOT"] == str(repo)
    assert env["HTB_BUILD_DIRTY"] == "ops/check.js"


def test_enter_does_nothing_inside_an_export(repo, monkeypatch):
    monkeypatch.setenv("HTB_BUILD_SRC", "/somewhere")
    buildsrc.enter(["publish"], repo=repo, execve=lambda *a: pytest.fail("exec'd again"))


def test_the_export_python_runs_the_committed_code(tmp_path):
    """python -P with PYTHONPATH=<export>/py imports htb from the export, not from the
    editable install of the working tree, and its REPO is the export."""
    r = tmp_path / "repo"
    shutil.copytree(checks.REPO / "py" / "htb", r / "py" / "htb", ignore=shutil.ignore_patterns("__pycache__"))
    (r / ".gitignore").write_text("var/\n")
    git(r, "init", "-q")
    commit_all(r, "code")
    (r / "py" / "htb" / "publish" / "checks.py").write_text("raise SystemExit('half-done code ran')\n")
    src = buildsrc.export(r)
    code = "import htb.publish.checks as c; print(c.REPO, c.ROOT)"
    p = subprocess.run([sys.executable, "-P", "-c", code], capture_output=True, text=True, cwd=tmp_path,
                       env=os.environ | {"PYTHONPATH": str(src / "py"), "HTB_ROOT": str(r)})
    assert p.returncode == 0, p.stderr
    assert p.stdout.split() == [str(src), str(r)]


def test_cli_publish_and_preview_enter_the_export_only_as_the_real_cli(monkeypatch):
    from htb.cli.__main__ import main

    seen = []

    class Entered(Exception):
        pass

    def fake_enter(argv):
        seen.append(argv)
        raise Entered

    monkeypatch.setattr(buildsrc, "enter", fake_enter)
    with pytest.raises(Entered):
        main(["publish", "--rebuild-only"])
    with pytest.raises(Entered):
        main(["preview", "--request", "x.json", "--token", "A" * 32])
    assert seen == [["publish", "--rebuild-only"], ["preview", "--request", "x.json", "--token", "A" * 32]]

    # tests and other callers that pass their own PocketBase never re-exec
    seen.clear()
    out = io.StringIO()
    assert main(["schedule", "run", "--dry-run"], pb=_NoDue(), out=out) == 0
    assert seen == []


class _NoDue:
    def list(self, *a, **kw):
        return []


def test_publish_records_the_commit_and_the_left_out_changes(pb_test, root, monkeypatch):  # noqa: F811
    pb = pb_test["client"]("editor")
    post = new_post(pb, published=False, title="Built from a commit")
    sha = "0123456789abcdef0123456789abcdef01234567"
    monkeypatch.setattr(buildsrc, "commit", lambda src=None: sha)
    monkeypatch.setenv("HTB_BUILD_DIRTY", "web/src/x.astro\nops/a11y.js")

    try:
        res = publish(pb, root, builder=fake_builder, checks=TEST_CHECKS, inventory=inventory(root, post["url"]),
                      cv=False, only={post["id"]})
    finally:
        pb.delete("posts", post["id"])  # the session PocketBase is shared

    assert res.ok, res.failed
    assert (root / "releases" / res.release / ".commit").read_text().strip() == sha
    row = pb.get("publishes", res.publish_id)
    assert row["commit"] == sha
    log = [entry["text"] for entry in row["log"]]
    assert "Code: commit 0123456" in log
    assert any(t.startswith("Uncommitted code changes were not included (2 file(s): web/src/x.astro, ops/a11y.js")
               for t in log)


def test_publish_from_the_working_tree_says_so(pb_test, root, monkeypatch):  # noqa: F811
    pb = pb_test["client"]("editor")
    monkeypatch.delenv("HTB_BUILD_DIRTY", raising=False)
    monkeypatch.setattr(buildsrc, "commit", lambda src=None: "")
    res = publish(pb, root, builder=fake_builder, checks=TEST_CHECKS, inventory=inventory(root), cv=False,
                  rebuild_only=True)
    assert res.ok, res.failed
    assert not (root / "releases" / res.release / ".commit").exists()
    row = pb.get("publishes", res.publish_id)
    assert row["commit"] == ""
    assert not any("Uncommitted" in e["text"] for e in row["log"])


def test_publish_reads_the_url_inventory_from_the_export(pb_test, root, monkeypatch):  # noqa: F811
    """The urls check reads url-inventory.txt from the code copy the publish runs (the export of
    HEAD), not from the working tree where an agent may have a half-done edit (v1 fixes)."""
    pb = pb_test["client"]("editor")
    post = new_post(pb, published=False, title="Inventory from the export")
    export = root / "export"
    export.mkdir()
    (export / "check_urls.py").symlink_to(checks.REPO / "check_urls.py")
    (export / "url-inventory.txt").write_text(post["url"] + "\n", encoding="utf-8")
    # the working tree's copy names a page no release has: reading it fails the urls check
    (root / "url-inventory.txt").write_text(post["url"] + "\n/half-done/edit/\n", encoding="utf-8")
    monkeypatch.setattr(checks, "REPO", export)
    try:
        res = publish(pb, root, builder=fake_builder, checks=("urls",), cv=False, only={post["id"]})
    finally:
        pb.delete("posts", post["id"])
    assert res.ok, res.failed
