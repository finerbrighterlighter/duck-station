"""site i18n missing <id> (localisation S4)."""

from __future__ import annotations

import io
import json

from htb.cli import i18n
from htb.cli.__main__ import main


def test_missing_lists_absent_and_empty_keys(tmp_path):
    (tmp_path / "en.json").write_text(json.dumps({"a": "A", "b": "B", "c": "C"}), encoding="utf-8")
    (tmp_path / "xx.json").write_text(json.dumps({"a": "Ä", "b": "", "z": "?"}), encoding="utf-8")
    miss, odd = i18n.missing("xx", tmp_path)
    assert miss == ["b", "c"]
    assert odd == ["z"]
    assert i18n.missing("yy", tmp_path) == (["a", "b", "c"], [])


def test_command_runs_without_pocketbase():
    out, err = io.StringIO(), io.StringIO()
    assert main(["i18n", "missing", "mm"], out=out, err=err) == 0
    text = out.getvalue()
    assert text.startswith("mm: ")
    assert "about.timeline" in text
    assert "nav.works" not in text.split("\n", 1)[1]
    out = io.StringIO()
    assert main(["i18n", "missing", "nb"], out=out, err=err) == 0
    assert "no file web/src/i18n/nb.json" in out.getvalue()


def test_bad_id_is_refused():
    out, err = io.StringIO(), io.StringIO()
    assert main(["i18n", "missing", "../x"], out=out, err=err) == 1
    assert "bad language id" in err.getvalue()
