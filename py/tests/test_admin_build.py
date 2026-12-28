"""`site publish` rebuilds the admin app when its sources changed (htb.publish.admin_build,
docs/plans/done/2026-12-07-settings-ui.md "Shipping"). A fake runner stands in for `npm run build`."""

from __future__ import annotations

import io
from datetime import datetime, timezone
from pathlib import Path

from htb.publish import admin_build as AB
from htb.publish import run as run_mod

NOW = datetime(2026, 12, 7, 12, 0, tzinfo=timezone.utc)


def _tree(tmp: Path) -> Path:
    for rel, text in {"admin/package.json": "{}", "admin/src/a.ts": "a", "admin/index.html": "<html>", "web/src/lib/x.ts": "x"}.items():
        (tmp / rel).parent.mkdir(parents=True, exist_ok=True)
        (tmp / rel).write_text(text)
    return tmp


class Fake:
    def __init__(self, code: int = 0):
        self.code, self.calls = code, []

    def __call__(self, cmd, cwd):
        self.calls.append((cmd[1:], cwd))
        out = cwd.parent / "pb" / "pb_public" / "admin"
        if self.code == 0:
            out.mkdir(parents=True, exist_ok=True)
            (out / "index.html").write_text("built")  # vite empties the folder: the stamp is written after
        return self.code, "vite: done" if self.code == 0 else "error TS2322: bad type"


def test_builds_once_then_only_after_a_source_change(tmp_path):
    root = _tree(tmp_path)
    fake = Fake()
    assert AB.ensure(root, fake, NOW).startswith("admin: rebuilt (no stamp of the last build)")
    assert fake.calls == [(["run", "build"], root / "admin")]
    assert AB.ensure(root, fake, NOW) == "admin: current (sources unchanged since the last admin build)"
    assert len(fake.calls) == 1
    (root / "web/src/lib/x.ts").write_text("y")  # the admin imports @site: a site source counts
    assert AB.ensure(root, fake, NOW).startswith("admin: rebuilt (sources changed since the last admin build)")
    (root / "admin/src/b.ts").write_text("new file")
    assert "rebuilt" in AB.ensure(root, fake, NOW)
    assert len(fake.calls) == 3
    log = (root / AB.LOG).read_text().splitlines()
    assert len(log) == 3 and log[0].startswith("2026-12-07T12:00:00+00:00 admin: rebuilt")


def test_a_failed_build_keeps_the_old_admin_and_asks_again(tmp_path):
    root = _tree(tmp_path)
    line = AB.ensure(root, Fake(code=1), NOW)
    assert line.startswith("admin: build FAILED (no stamp of the last build); the old admin stays: error TS2322")
    assert not (root / "pb/pb_public/admin" / AB.STAMP).exists()
    assert "rebuilt" in AB.ensure(root, Fake(), NOW)


def test_the_log_keeps_six_months(tmp_path):
    root = _tree(tmp_path)
    (root / "var").mkdir()
    (root / AB.LOG).write_text("2026-01-01T00:00:00+00:00 admin: rebuilt old\n2026-11-01T00:00:00+00:00 admin: rebuilt keep\n")
    AB.ensure(root, Fake(), NOW)
    assert [ln[:10] for ln in (root / AB.LOG).read_text().splitlines()] == ["2026-11-01", "2026-12-07"]


def test_publish_runs_it_first_unless_switched_off(monkeypatch, tmp_path):
    from htb.cli.__main__ import build_parser

    seen = []
    monkeypatch.setattr(run_mod, "publish", lambda pb, root, **kw: (seen.append(kw.get("ensure_admin")), run_mod.PublishResult(True, "r1", [], "p1"))[1])
    out = io.StringIO()
    run_mod.cmd_publish(None, build_parser().parse_args(["publish", "--no-deploy"]), out)
    assert seen == [False]  # the tests switch it off (conftest)
    monkeypatch.setenv("HTB_ADMIN_BUILD", "1")
    out = io.StringIO()
    run_mod.cmd_publish(None, build_parser().parse_args(["publish", "--no-deploy"]), out)
    assert seen == [False, True]


def test_skips_when_export_publish_sees_uncommitted_admin_changes(monkeypatch, tmp_path):
    root = _tree(tmp_path)
    monkeypatch.setenv("HTB_BUILD_SRC", str(tmp_path / "export"))
    monkeypatch.setattr(AB, "_dirty_admin", lambda _r: ["admin/src/a.ts"])
    fake = Fake()
    line = AB.ensure(root, fake, NOW)
    assert "skipped (1 uncommitted file(s)" in line
    assert fake.calls == []
