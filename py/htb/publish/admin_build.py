"""Rebuild the admin app at publish when its sources changed (docs/plans/done/2026-12-07-settings-ui.md,
"Shipping"). PocketBase serves the admin from pb/pb_public/admin, a build that git does not keep:
a merged admin change stayed invisible until someone ran `npm run build` by hand (the Contacts tab,
2026-12-07). `site publish` now calls `ensure(ROOT)` first:

    source_hash(root)   sha256 of the files the admin build reads: admin/src, admin/public,
                        admin/index.html, admin/package.json, admin/package-lock.json,
                        admin/vite.config.ts, and web/src (the admin imports "@site")
    ensure(root)        the hash differs from pb/pb_public/admin/.source-hash (or the build is
                        missing): run `npm run build` in admin/, then write the hash; returns one
                        line for the publish output. A failed build never stops the publish: the
                        old admin stays, and the line says so.

Every run appends one line to var/admin-build-history.log (6 months kept).
"""

from __future__ import annotations

import hashlib
import os
import shutil
import subprocess
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Callable

STAMP = ".source-hash"
SOURCES = ["admin/src", "admin/public", "admin/index.html", "admin/package.json", "admin/package-lock.json",
           "admin/vite.config.ts", "web/src"]
LOG = "var/admin-build-history.log"
KEEP_DAYS = 183

Runner = Callable[[list[str], Path], tuple[int, str]]


def source_hash(root: Path) -> str:
    """One hash over the path and bytes of every admin source file (sorted, so the order is fixed)."""
    h = hashlib.sha256()
    for rel in SOURCES:
        p = root / rel
        files = sorted(x for x in p.rglob("*") if x.is_file()) if p.is_dir() else ([p] if p.is_file() else [])
        for f in files:
            h.update(str(f.relative_to(root)).encode() + b"\0")
            h.update(f.read_bytes())
            h.update(b"\0")
    return h.hexdigest()


def _npm() -> str:
    found = shutil.which("npm")
    if found:
        return found
    nvm = sorted(Path.home().glob(".config/nvm/versions/node/*/bin/npm"))
    return str(nvm[-1]) if nvm else "npm"


def _run(cmd: list[str], cwd: Path) -> tuple[int, str]:
    env = None
    npm = Path(cmd[0])
    if npm.is_absolute():  # the nvm npm needs its node on PATH
        import os

        env = os.environ | {"PATH": f"{npm.parent}:{os.environ.get('PATH', '')}"}
    p = subprocess.run(["nice", "-n", "19", *cmd], cwd=cwd, capture_output=True, text=True, timeout=600, env=env)
    return p.returncode, (p.stdout + p.stderr)[-800:]


def _log(root: Path, line: str, now: datetime) -> None:
    f = root / LOG
    try:
        f.parent.mkdir(parents=True, exist_ok=True)
        old = f.read_text(encoding="utf-8").splitlines() if f.is_file() else []
        cut = (now - timedelta(days=KEEP_DAYS)).isoformat()
        keep = [ln for ln in old if ln[:10] >= cut[:10]]
        f.write_text("\n".join([*keep, f"{now.isoformat(timespec='seconds')} {line}"]) + "\n", encoding="utf-8")
    except OSError:
        pass  # the log never stops a publish


def _dirty_admin(root: Path) -> list[str]:
    """Uncommitted files under admin/ or web/src/ when running inside a committed-code export."""
    if not os.environ.get("HTB_BUILD_SRC") or not (root / ".git").exists():
        return []
    try:
        p = subprocess.run(
            ["git", "-C", str(root), "status", "--porcelain", "--untracked-files=normal", "--", "admin", "web/src"],
            capture_output=True, text=True, timeout=30,
        )
    except OSError:
        return []
    if p.returncode != 0:
        return []
    return [ln[3:].strip() for ln in p.stdout.splitlines() if ln.strip()]


def ensure(root: Path, run: Runner | None = None, now: datetime | None = None) -> str:
    """Rebuild the admin when its sources changed since the last admin build. Returns one line."""
    root = Path(root)
    now = now or datetime.now(timezone.utc)
    out = root / "pb" / "pb_public" / "admin"
    if not (root / "admin" / "package.json").is_file():
        return "admin: no admin sources here; not built"
    dirty = _dirty_admin(root)
    if dirty:
        line = f"admin: skipped ({len(dirty)} uncommitted file(s) in admin/ or web/src/); the current admin stays"
        _log(root, line, now)
        return line
    want = source_hash(root)
    stamp = out / STAMP
    have = stamp.read_text(encoding="utf-8").strip() if stamp.is_file() else ""
    if have == want and (out / "index.html").is_file():
        return "admin: current (sources unchanged since the last admin build)"
    why = "no stamp of the last build" if not have else "sources changed since the last admin build"
    if run is not None:
        code, tail = run([_npm(), "run", "build"], root / "admin")
        if code != 0:
            line = f"admin: build FAILED ({why}); the old admin stays: {tail.strip().splitlines()[-1] if tail.strip() else code}"
            _log(root, line, now)
            return line
        out.mkdir(parents=True, exist_ok=True)
        stamp.write_text(want + "\n", encoding="utf-8")
    else:
        # Build into a sibling staging folder and atomically swap so live PocketBase never serves partial files.
        out.parent.mkdir(parents=True, exist_ok=True)
        stage = out.parent / f".admin-stage-{os.getpid()}"
        old = out.parent / f".admin-old-{os.getpid()}"
        shutil.rmtree(stage, ignore_errors=True)
        shutil.rmtree(old, ignore_errors=True)
        code, tail = _run([_npm(), "run", "build", "--", "--outDir", str(stage), "--emptyOutDir"], root / "admin")
        if code != 0:
            shutil.rmtree(stage, ignore_errors=True)
            line = f"admin: build FAILED ({why}); the old admin stays: {tail.strip().splitlines()[-1] if tail.strip() else code}"
            _log(root, line, now)
            return line
        (stage / STAMP).write_text(want + "\n", encoding="utf-8")
        try:
            if out.exists():
                os.replace(out, old)
            os.replace(stage, out)
        except BaseException:
            if old.exists() and not out.exists():
                os.replace(old, out)
            shutil.rmtree(stage, ignore_errors=True)
            raise
        finally:
            shutil.rmtree(old, ignore_errors=True)
    line = f"admin: rebuilt ({why}); source hash {want[:12]}"
    _log(root, line, now)
    return line
