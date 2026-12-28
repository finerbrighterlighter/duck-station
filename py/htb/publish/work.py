"""work.json: the private input of the Working hours day plan (docs/plans/done/2026-12-07-work-dayplan.md).

Each good publish writes work.json from the published settings (settings.data.work and Based in) and
copies it to oslo, where now.py (the feeds unit, every 10 minutes) builds now.json `work` from it.
The file holds future Away dates, so it is never part of a release and never under oslo `public/`:

    fib   releases/.work.json            mode 600 (the copy of the last publish; not uploaded)
    oslo  Sandbox/duck_now/private/work.json  mode 600 (HTB_WORK_FILE of now.py; default there)

A failed copy is a publish warning, not a failure: the site publishes, and oslo keeps its last copy.
HTB_WORK_TARGET (web.env or the environment) overrides the target: "host:path" for scp, or a local
folder path (tests and dry runs; no network).
"""

from __future__ import annotations

import json
import os
import shlex
import subprocess
import tempfile
from pathlib import Path
from typing import Any

TARGET = "oslo:Sandbox/duck_now/private/work.json"
FILE = ".work.json"
TIMEOUT = 60


def work_doc(settings_data: Any, when: str = "") -> dict:
    """{version, written_at, work, based_in} from a settings record's data (lib/based-in.ts storedBasedIn)."""
    d = settings_data if isinstance(settings_data, dict) else {}
    based = d.get("based_in") if isinstance(d.get("based_in"), dict) else None
    work = d.get("work") if isinstance(d.get("work"), dict) else {}
    return {"version": 1, "written_at": when, "work": work, "based_in": based}


def settings_data(effective: dict) -> dict:
    """The data of the published settings record (effective(plan)["settings"]), or {}."""
    recs = effective.get("settings") or []
    for r in recs:
        if isinstance(r.get("data"), dict):
            return r["data"]
    return {}


def write(path: Path, doc: dict) -> Path:
    """Write `doc` to `path` (mode 600, atomic)."""
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix=".work-", suffix=".tmp", dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(doc, f, ensure_ascii=False, indent=1)
        os.chmod(tmp, 0o600)
        os.replace(tmp, path)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise
    return path


def copy(path: Path, target: str | None = None, run=subprocess.run) -> str:
    """Copy `path` to the target (default TARGET, or HTB_WORK_TARGET). "host:dir/file": scp to a temporary
    name, then a rename and mode 600 on the host; a local path: a plain copy. Returns a summary; raises on failure."""
    target = (target or os.environ.get("HTB_WORK_TARGET") or TARGET).strip()
    host, sep, rest = target.partition(":")
    if not sep or "/" in host:  # a local path (a dry run)
        dest = Path(target)
        write(dest, json.loads(path.read_text(encoding="utf-8")))
        return f"work.json copied to {dest}"
    folder = str(Path(rest).parent)
    tmp = f"{rest}.tmp"
    run(["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=15", host, f"mkdir -p {shlex.quote(folder)} && chmod 700 {shlex.quote(folder)}"],
        check=True, timeout=TIMEOUT, capture_output=True)
    run(["scp", "-q", "-o", "BatchMode=yes", "-o", "ConnectTimeout=15", str(path), f"{host}:{tmp}"],
        check=True, timeout=TIMEOUT, capture_output=True)
    run(["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=15", host, f"chmod 600 {shlex.quote(tmp)} && mv {shlex.quote(tmp)} {shlex.quote(rest)}"],
        check=True, timeout=TIMEOUT, capture_output=True)
    return f"work.json copied to {host}:{rest}"


def publish_step(releases: Path, effective: dict, when: str, target: str | None = None, run=subprocess.run) -> tuple[str, str]:
    """Write releases/.work.json and copy it. Returns (note, warning): one of them is "" ."""
    try:
        path = write(Path(releases) / FILE, work_doc(settings_data(effective), when))
    except Exception as exc:  # noqa: BLE001 - never fails the publish
        return "", f"work.json not written: {type(exc).__name__}: {exc}"
    try:
        return copy(path, target, run), ""
    except Exception as exc:  # noqa: BLE001 - oslo keeps its last copy
        return "", f"work.json not copied to oslo (it keeps the last copy): {type(exc).__name__}"
