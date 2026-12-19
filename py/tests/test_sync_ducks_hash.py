"""Change stamps (stamp/1, 2026-12-07): the publish "stamps" check runs tools/stamp.py check stamps/, warns on
exit 1 and skips when there are no locks; every check has a progress label and weight."""
from htb.publish import checks


def test_stamps_check_skips_without_locks(tmp_path, monkeypatch):
    monkeypatch.setattr(checks, "ROOT", tmp_path)
    ctx = checks.Context(inventory=tmp_path / "inv.txt")
    assert checks.check_stamps(tmp_path, ctx) == []
    assert "stamps" in ctx.skipped and ctx.warnings == []


def test_stamps_check_warns_on_exit_1(tmp_path, monkeypatch):
    (tmp_path / "stamps").mkdir()
    (tmp_path / "stamps" / "x.json").write_text("{}")
    (tmp_path / "tools").mkdir()
    (tmp_path / "tools" / "stamp.py").write_text("import sys\nprint('x: behind (a -> b); resync')\nprint('  added: duck')\nsys.exit(1)\n")
    monkeypatch.setattr(checks, "ROOT", tmp_path)
    ctx = checks.Context(inventory=tmp_path / "inv.txt")
    assert checks.check_stamps(tmp_path, ctx) == []
    assert ctx.warnings == ["stamps: x: behind (a -> b); resync", "stamps: added: duck"]


def test_every_check_has_a_progress_label_and_weight():
    from htb.publish import progress
    for name in checks.ALL:
        assert name in progress.LABELS, name
        assert name in progress.WEIGHTS, name
