"""Working hours day plan (2026-12-07, docs/plans/done/2026-12-07-work-dayplan.md): `site publish` writes the
private work.json from the published settings and copies it to oslo; a failed copy is a warning only.
No network: a local folder target or a fake scp."""

from __future__ import annotations

import json
import subprocess
from pathlib import Path

from htb.publish import work

DATA = {"based_in": {"zone": "Asia/Bangkok", "city": "Bangkok"},
        "work": {"days": {"mon": {"start": "08:30", "end": "17:30"}}, "away": [{"from": "2026-12-24", "until": "2026-12-26", "label": "Leave"}]},
        "profile_other": "never copied"}


def test_work_doc_keeps_only_work_and_based_in():
    doc = work.work_doc(DATA, "2026-12-07T00:00:00Z")
    assert doc == {"version": 1, "written_at": "2026-12-07T00:00:00Z", "work": DATA["work"], "based_in": DATA["based_in"]}
    # the older duck_rules.base has no reader (2026-12-08), and nothing stored
    assert work.work_doc({"duck_rules": {"base": {"zone": "Europe/Oslo"}}})["based_in"] is None
    assert work.work_doc(None) == {"version": 1, "written_at": "", "work": {}, "based_in": None}
    assert work.settings_data({"settings": [{"id": "x", "data": DATA}]}) == DATA
    assert work.settings_data({"settings": []}) == {}


def test_publish_step_writes_mode_600_and_copies_to_a_local_target(tmp_path):
    target = tmp_path / "oslo" / "private" / "work.json"
    note, warn = work.publish_step(tmp_path / "releases", {"settings": [{"data": DATA}]}, "T", target=str(target))
    assert warn == "" and note == f"work.json copied to {target}"
    for p in (tmp_path / "releases" / ".work.json", target):
        assert (p.stat().st_mode & 0o777) == 0o600
        assert json.loads(p.read_text())["work"]["away"][0]["label"] == "Leave"


def test_scp_target_and_a_failed_copy_is_a_warning(tmp_path):
    calls = []

    def ok(cmd, **kw):
        calls.append(cmd)
        return subprocess.CompletedProcess(cmd, 0)

    note, warn = work.publish_step(tmp_path, {"settings": [{"data": DATA}]}, "T", target="oslo:Sandbox/duck_now/private/work.json", run=ok)
    assert warn == "" and note.endswith("oslo:Sandbox/duck_now/private/work.json")
    assert calls[0][-1] == "mkdir -p Sandbox/duck_now/private && chmod 700 Sandbox/duck_now/private"
    assert calls[1][0] == "scp" and calls[1][-1] == "oslo:Sandbox/duck_now/private/work.json.tmp"
    assert "chmod 600" in calls[2][-1] and "public" not in " ".join(map(str, sum(calls, [])))

    def down(cmd, **kw):
        raise subprocess.CalledProcessError(255, cmd)

    note, warn = work.publish_step(tmp_path, {"settings": [{"data": DATA}]}, "T", target="oslo:x/work.json", run=down)
    assert note == "" and warn == "work.json not copied to oslo (it keeps the last copy): CalledProcessError"
    assert (tmp_path / ".work.json").is_file()  # the local copy is still written


def test_the_default_target_is_private_on_oslo():
    assert work.TARGET == "oslo:Sandbox/duck_now/private/work.json" and "/public/" not in work.TARGET
    assert not Path(work.FILE).name.endswith(".html")
