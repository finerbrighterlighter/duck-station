"""Builds use committed code only (decisions.md 2026-12-04, "Builds use committed code only").

`site publish`, `site preview` and `site schedule run` never run the code in the working
tree, where an agent may have half-done changes. Before the command runs, enter():
  1. Exports the commit HEAD (only EXPORT_PATHS) with `git archive` into
     var/build-src/<sha12>/, or reuses that folder when it is already there.
     The folder holds `.commit` (the full sha), a symlink web/node_modules ->
     <working tree>/web/node_modules (the build only reads it), and the private assets that
     git does not carry (ops/sync_private_assets.py: portraits, a font, a sound).
  2. Keeps the newest KEEP exports and deletes older ones that no process uses.
  3. Runs the same command again from the export (os.execve, same pid):
     python -P -m htb.cli <args> with PYTHONPATH=<export>/py. So the Python pipeline,
     the astro build (web/), the check scripts (ops/, check_urls.py) and the URL inventory
     all come from the commit.
The new process gets HTB_ROOT (the working tree: releases/, var/ and the caches stay there),
HTB_BUILD_SRC (the export) and HTB_BUILD_DIRTY (the code paths that differ from HEAD, one
per line; the publish log names them as "not included").

Each process holds a shared flock on var/build-src/<sha12>.use for its whole life (the fd
survives the exec), so a prune never deletes an export that a running build uses.
Exports and prunes take var/build-src/.lock (a short exclusive flock).
"""

from __future__ import annotations

import fcntl
import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]  # this copy of the code: the working tree or an export
EXPORT_PATHS = ("web", "ops", "py", "check_urls.py", "url-inventory.txt")
LINKS = ("web/node_modules",)  # heavy dependency folders, symlinked from the working tree
KEEP = 2
DIRTY_SHOWN = 10


class ExportError(RuntimeError):
    pass


def root() -> Path:
    """The data root (releases/, var/): $HTB_ROOT in an export run, else this repo."""
    return Path(os.environ.get("HTB_ROOT") or REPO)


def commit(src: Path | None = None) -> str:
    """The full sha this code was exported from ("" when it runs from the working tree)."""
    f = Path(src or REPO) / ".commit"
    return f.read_text(encoding="utf-8").strip() if f.is_file() else ""


def dirty_paths() -> list[str]:
    """The code paths that differed from HEAD when the export was made (from HTB_BUILD_DIRTY)."""
    return [ln for ln in os.environ.get("HTB_BUILD_DIRTY", "").splitlines() if ln.strip()]


def dirty_note(paths: list[str] | None = None) -> str:
    """One log line naming the uncommitted code changes the build left out ("" when none)."""
    paths = dirty_paths() if paths is None else paths
    if not paths:
        return ""
    shown = ", ".join(paths[:DIRTY_SHOWN]) + (f" and {len(paths) - DIRTY_SHOWN} more" if len(paths) > DIRTY_SHOWN else "")
    return f"Uncommitted code changes were not included ({len(paths)} file(s): {shown})"


def _git(repo: Path, *args: str) -> str:
    p = subprocess.run(["git", "-C", str(repo), *args], capture_output=True, text=True, timeout=60)
    if p.returncode != 0:
        raise ExportError(f"git {' '.join(args)} failed: {(p.stderr or p.stdout).strip()[-300:]}")
    return p.stdout


def head(repo: Path) -> str:
    return _git(repo, "rev-parse", "--verify", "HEAD").strip()


def dirty(repo: Path) -> list[str]:
    """Paths under EXPORT_PATHS that differ from HEAD (changed, staged, or untracked)."""
    out = _git(repo, "status", "--porcelain", "--untracked-files=normal", "--", *EXPORT_PATHS)
    return [ln[3:].strip() for ln in out.splitlines() if ln.strip()]


def exports_dir(repo: Path) -> Path:
    return Path(repo) / "var" / "build-src"


class _Flock:
    """A blocking exclusive flock on `path` (export and prune take turns)."""

    def __init__(self, path: Path):
        self.path = path

    def __enter__(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.fd = os.open(self.path, os.O_CREAT | os.O_RDWR, 0o644)
        fcntl.flock(self.fd, fcntl.LOCK_EX)
        return self

    def __exit__(self, *exc):
        os.close(self.fd)


def hold(export: Path) -> int:
    """Take a shared flock on <export>.use for this process (and the process it execs into).
    Returns the fd; it stays open until the process ends."""
    fd = os.open(export.parent / f"{export.name}.use", os.O_CREAT | os.O_RDWR, 0o644)
    fcntl.flock(fd, fcntl.LOCK_SH)
    os.set_inheritable(fd, True)
    return fd


def export(repo: Path, sha: str | None = None, keep: int = KEEP, use: bool = False) -> Path:
    """var/build-src/<sha12>/ holding `sha` (default HEAD) of EXPORT_PATHS. Reused when present
    (its mtime is touched, so it counts as new for the prune); older exports are pruned.
    With use, this process takes its hold on the export (hold()) before the lock goes."""
    repo = Path(repo)
    sha = sha or head(repo)
    base = exports_dir(repo)
    dest = base / sha[:12]
    with _Flock(base / ".lock"):
        if commit(dest) == sha:
            os.utime(dest)
            private_assets(dest, repo)  # a kit or file added since the first export
        else:
            shutil.rmtree(dest, ignore_errors=True)
            tmp = Path(tempfile.mkdtemp(prefix=f".tmp-{sha[:12]}-", dir=base))
            try:
                paths = [p for p in EXPORT_PATHS if _git(repo, "ls-tree", "--name-only", sha, "--", p).strip()]
                arch = subprocess.run(["git", "-C", str(repo), "archive", "--format=tar", sha, "--", *paths],
                                      capture_output=True, timeout=120)
                if arch.returncode != 0:
                    raise ExportError(f"git archive failed: {arch.stderr.decode(errors='replace').strip()[-300:]}")
                tar = subprocess.run(["tar", "-x", "-C", str(tmp)], input=arch.stdout, capture_output=True, timeout=120)
                if tar.returncode != 0:
                    raise ExportError(f"tar failed: {tar.stderr.decode(errors='replace').strip()[-300:]}")
                for rel in LINKS:
                    src = repo / rel
                    if src.exists() and (tmp / rel).parent.is_dir() and not (tmp / rel).exists():
                        (tmp / rel).symlink_to(src)
                private_assets(tmp, repo)
                (tmp / ".commit").write_text(sha + "\n", encoding="utf-8")
                os.replace(tmp, dest)
            finally:
                shutil.rmtree(tmp, ignore_errors=True)
        if use:
            hold(dest)
        prune(base, keep, protect=dest)
    return dest


def private_assets(dest: Path, repo: Path) -> list[str]:
    """Copy the assets that git does not carry (portraits, a font, a sound) into the export, with
    the export's own ops/sync_private_assets.py. An older commit without that script: nothing."""
    script = dest / "ops" / "sync_private_assets.py"
    if not script.is_file():
        return []
    import importlib.util

    spec = importlib.util.spec_from_file_location("sync_private_assets", script)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)  # type: ignore[union-attr]
    import contextlib

    with contextlib.redirect_stdout(sys.stderr):  # stdout may carry a command's JSON answer
        return mod.install(dest, repo)


def _busy(use: Path) -> bool:
    try:
        fd = os.open(use, os.O_RDONLY)
    except OSError:
        return False
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        return False
    except BlockingIOError:
        return True
    finally:
        os.close(fd)


def prune(base: Path, keep: int = KEEP, protect: Path | None = None) -> list[str]:
    """Delete all but the newest `keep` exports (by mtime), except `protect` and any export
    a live process holds (<name>.use). Leftover .tmp-* folders older than an hour go too."""
    removed = []
    dirs = [p for p in base.iterdir() if p.is_dir() and not p.is_symlink()]
    for p in dirs:
        if p.name.startswith(".tmp-") and time.time() - p.stat().st_mtime > 3600:
            shutil.rmtree(p, ignore_errors=True)
    exports = sorted((p for p in dirs if not p.name.startswith(".")), key=lambda p: p.stat().st_mtime, reverse=True)
    for p in exports[keep:]:
        use = base / f"{p.name}.use"
        if p == protect or _busy(use):
            continue
        shutil.rmtree(p, ignore_errors=True)
        use.unlink(missing_ok=True)
        removed.append(p.name)
    return removed


def enter(argv: list[str], *, repo: Path | None = None, execve=os.execve) -> None:
    """Run `site <argv>` again from an export of HEAD (see the module docstring). Returns at
    once when this process already runs from an export ($HTB_BUILD_SRC)."""
    if os.environ.get("HTB_BUILD_SRC"):
        return
    repo = Path(repo or REPO)
    sha = head(repo)
    changed = dirty(repo)
    src = export(repo, sha, use=True)
    env = dict(os.environ) | {
        "HTB_ROOT": str(repo),
        "HTB_BUILD_SRC": str(src),
        "HTB_BUILD_DIRTY": "\n".join(changed),
        "PYTHONPATH": str(src / "py"),
    }
    execve(sys.executable, [sys.executable, "-P", "-m", "htb.cli", *argv], env)
