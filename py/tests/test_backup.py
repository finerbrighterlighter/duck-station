"""Task 12: ops/backup.sh against the throwaway test PocketBase.

HTB_BACKUP_REMOTE is a local path, so rclone copies to disk; no Drive access.
"""

from __future__ import annotations

import os
import subprocess
import zipfile
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "ops" / "backup.sh"


def _run(pb_test, tmp_path: Path, remote: Path, log: Path, **extra) -> subprocess.CompletedProcess:
    env = {
        **os.environ,
        "PB_URL": pb_test["url"],
        "PB_SUPERUSER_EMAIL": pb_test["superuser"][0],
        "PB_SUPERUSER_PASSWORD": pb_test["superuser"][1],
        "HTB_SU_ENV": str(tmp_path / "no-such.env"),
        "HTB_BACKUP_REMOTE": str(remote),
        "HTB_BACKUP_LOG": str(log),
        "HTB_BACKUP_WORK": str(tmp_path / "work"),
        **extra,
    }
    return subprocess.run(["bash", str(SCRIPT)], env=env, capture_output=True, text=True, timeout=120)


def _remote_zips(remote: Path) -> list[str]:
    return sorted(p.name for p in remote.glob("htb-*.zip"))


def test_backup_creates_zip_and_logs(pb_test, tmp_path):
    remote = tmp_path / "remote"
    log = tmp_path / "backup-history.log"
    r = _run(pb_test, tmp_path, remote, log)
    assert r.returncode == 0, r.stderr + r.stdout

    zips = _remote_zips(remote)
    assert len(zips) == 1
    with zipfile.ZipFile(remote / zips[0]) as z:
        assert "data.db" in z.namelist()

    lines = log.read_text().splitlines()
    assert len(lines) == 1
    fields = lines[0].split("\t")
    date.fromisoformat(fields[0][:10])  # ISO timestamp first
    assert fields[1] == zips[0]
    assert int(fields[2]) > 0  # size in bytes
    assert fields[3] == "ok"

    # the server-side copy is removed so pb_data does not grow
    su = pb_test["client"]("superuser")
    names = [b["key"] for b in su._request("GET", "/api/backups").json()]
    assert zips[0] not in names


def test_failure_is_logged_and_exits_nonzero(pb_test, tmp_path):
    remote = tmp_path / "remote"
    log = tmp_path / "backup-history.log"
    r = _run(pb_test, tmp_path, remote, log, PB_SUPERUSER_PASSWORD="wrong-password")
    assert r.returncode != 0
    line = log.read_text().splitlines()[-1]
    assert line.split("\t")[3].startswith("fail")
    assert _remote_zips(remote) == []


def test_retention_keeps_30_daily_and_12_monthly(pb_test, tmp_path):
    remote = tmp_path / "remote"
    remote.mkdir()
    # fixed old dates (the new backup of today is always the newest): 40 daily zips up to
    # 2025-03-01, and two a month (the 1st and the 15th) from 2023-06 to 2024-12
    days = [date(2025, 3, 1) - timedelta(days=i) for i in range(40)]
    months = [date(y, m, d) for y in (2023, 2024) for m in range(1, 13) for d in (1, 15) if (y, m) >= (2023, 6)]
    fake = {f"htb-{d.isoformat()}-031700.zip" for d in days + months}
    for n in fake:
        (remote / n).write_bytes(b"x")
    log = tmp_path / "backup-history.log"
    r = _run(pb_test, tmp_path, remote, log)
    assert r.returncode == 0, r.stderr + r.stdout

    kept = set(_remote_zips(remote))
    new = kept - fake
    assert len(new) == 1  # today's backup
    # the 30 newest: today's and the 29 newest old ones (2025-02-01 to 2025-03-01)
    daily = {f"htb-{(date(2025, 3, 1) - timedelta(days=i)).isoformat()}-031700.zip" for i in range(29)}
    # the oldest zip of each of the 12 newest months: today's month, 2025-03 and 2025-02 (in the
    # 30 already), 2025-01 (the 21st, the oldest daily one), 2024-12 back to 2024-05 (the 1st)
    monthly = {"htb-2025-01-21-031700.zip"} | {f"htb-2024-{m:02d}-01-031700.zip" for m in range(5, 13)}
    assert kept == new | daily | monthly
    # non-zip files on the remote are never touched
    (remote / "notes.txt").write_text("keep me")
    r = _run(pb_test, tmp_path, remote, log)
    assert r.returncode == 0
    assert (remote / "notes.txt").exists()


def test_log_prunes_lines_older_than_6_months(pb_test, tmp_path):
    remote = tmp_path / "remote"
    log = tmp_path / "backup-history.log"
    old = (date.today() - timedelta(days=200)).isoformat()
    recent = (date.today() - timedelta(days=20)).isoformat()
    log.write_text(
        f"{old}T03:17:00+07:00\thtb-old.zip\t10\tok\n"
        f"{recent}T03:17:00+07:00\thtb-recent.zip\t10\tok\n"
    )
    r = _run(pb_test, tmp_path, remote, log)
    assert r.returncode == 0, r.stderr + r.stdout
    text = log.read_text()
    assert "htb-old.zip" not in text
    assert "htb-recent.zip" in text
    assert len(text.splitlines()) == 2


def test_timer_is_0317_bangkok():
    timer = (ROOT / "ops" / "htb-backup.timer").read_text()
    assert "OnCalendar=*-*-* 03:17:00 Asia/Bangkok" in timer
    assert "Persistent=true" in timer
    svc = (ROOT / "ops" / "htb-backup.service").read_text()
    assert "Slice=agents.slice" in svc
    assert "backup.sh" in svc
