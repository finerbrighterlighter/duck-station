"""Release folder handling: the publish lock, the `current` symlink, pruning.

    releases/
    ├── .lock                 flock of the running publish, promote or rollback (swap.lock)
    ├── 20261203-101500/      one folder per successful build
    ├── current-beta -> 20261203-101500   live on beta.htunteza.com (Worker htunteza-beta)
    ├── current-main -> 20261202-090000   live on htunteza.com (Worker htunteza-main); none before switch day
    └── current -> 20261203-101500        alias of current-beta, for the tools that read it

Two targets (crossover plan R8). `current` follows beta, not main: beta gets every publish first,
the records match its release, and main stays unchanged until switch day (HTB_MAIN_ENABLED), so
the tools that read `current` (the build's file fallback HTB_LIVE_RELEASE, previews, ops/accept.sh,
ops/compare_dist.py, GET /api/station) keep meaning "the newest live release". A folder from before
the two links has only `current`; current(releases, "beta") falls back to it.

Every release also holds `now.json`, a symlink to the live tile data file that the
now.json mirror rewrites (htb.now_common; default <project>/var/now.json). The publish checks
read it; the Worker upload leaves it out (a `.assetsignore`, htb.publish.deploy), because
the site reads https://now.htunteza.com/now.json.
"""

from __future__ import annotations

import fcntl
import hashlib
import os
import re
import shutil
from contextlib import contextmanager
from pathlib import Path

RELEASE_NAME = re.compile(r"^\d{8}-\d{6}(-\d+)?$")
KEEP = 10  # Round B: rollback can go back up to 9 publishes
LINKS = {"beta": "current-beta", "main": "current-main"}


class Locked(RuntimeError):
    pass


@contextmanager
def lock(folder: Path, owner: str = ""):
    """Hold folder/.lock (fcntl.flock) for one publish, rollback or preview. The kernel drops
    the lock when its process ends, so a dead holder never blocks. While held, the file says
    "<pid> <owner>" (owner: the publishes row id; the publish reaper in pb_hooks reads it)."""
    folder.mkdir(parents=True, exist_ok=True)
    fd = os.open(folder / ".lock", os.O_CREAT | os.O_RDWR, 0o644)
    try:
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise Locked("locked: another publish is running") from None
        os.ftruncate(fd, 0)
        os.write(fd, f"{os.getpid()} {owner}".strip().encode())
        try:
            yield
        finally:
            os.ftruncate(fd, 0)
    finally:
        os.close(fd)


def held(folder: Path) -> bool:
    """True while a live process holds folder/.lock (a probe that takes and drops it at once)."""
    try:
        fd = os.open(folder / ".lock", os.O_RDONLY)
    except OSError:
        return False
    try:
        fcntl.flock(fd, fcntl.LOCK_SH | fcntl.LOCK_NB)
        return False
    except BlockingIOError:
        return True
    finally:
        os.close(fd)


def current(releases: Path, target: str | None = None) -> Path | None:
    """The release a target serves: "beta", "main", or None for the `current` alias (beta's)."""
    if target is not None:
        link = releases / LINKS[target]
        if link.is_symlink():
            return link.resolve()
        if target == "main":
            return None
    link = releases / "current"
    return link.resolve() if link.is_symlink() else None


def link_now(release: Path) -> None:
    """Put the `now.json` symlink (relative, to htb.now_common.now_file()) into `release`. Idempotent."""
    from htb.now_common import now_file

    if not release.is_dir():
        return
    link = release / "now.json"
    target = os.path.relpath(now_file(), release)
    if link.is_symlink() and os.readlink(link) == target:
        return
    tmp = release / f".now.json.tmp-{os.getpid()}"
    tmp.unlink(missing_ok=True)
    os.symlink(target, tmp)
    os.replace(tmp, link)


def _relink(releases: Path, name: str, release: Path) -> None:
    """Point releases/<name> at `release` in one rename (readers never see a missing link)."""
    tmp = releases / f".{name}.tmp-{os.getpid()}"
    tmp.unlink(missing_ok=True)
    os.symlink(release.name, tmp)
    os.replace(tmp, releases / name)


def point_current(releases: Path, release: Path, target: str = "beta") -> None:
    """Record that `target` serves `release`: current-<target>, and for beta also `current`."""
    link_now(release)
    _relink(releases, LINKS[target], release)
    if target == "beta":
        _relink(releases, "current", release)


def live(releases: Path) -> set[Path]:
    """Every release a link names (beta, main, the alias): prune keeps them all."""
    return {p for p in (current(releases), *(current(releases, t) for t in LINKS)) if p is not None}


def prune(releases: Path, keep: int = KEEP) -> list[str]:
    """Delete all but the newest `keep` release folders. A release a target serves is never deleted."""
    serving = live(releases)
    names = sorted(p.name for p in releases.iterdir() if p.is_dir() and not p.is_symlink()
                   and RELEASE_NAME.match(p.name))
    removed = []
    for name in names[:-keep] if keep else names:
        path = releases / name
        if path.resolve() in serving:
            continue
        shutil.rmtree(path, ignore_errors=True)
        removed.append(name)
    return removed


def _sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def dedupe_against(release: Path, prev: Path | None) -> int:
    """Hard-link files in `release` that are byte-identical to `prev` at the same relative path.
    Cuts disk footprint across KEEP=10 releases by ~85% without altering any file content or mtime
    semantics for static serving. Best-effort: skips symlinks and cross-device errors."""
    if prev is None or not prev.is_dir() or not release.is_dir() or release.resolve() == prev.resolve():
        return 0
    linked = 0
    for f in release.rglob("*"):
        if f.is_symlink() or not f.is_file():
            continue
        rel = f.relative_to(release)
        old = prev / rel
        if old.is_symlink() or not old.is_file():
            continue
        try:
            st_new, st_old = f.stat(), old.stat()
            if st_new.st_dev != st_old.st_dev or st_new.st_ino == st_old.st_ino or st_new.st_size != st_old.st_size:
                continue
            if _sha256(f) != _sha256(old):
                continue
            tmp = f.with_name(f".{f.name}.hl-{os.getpid()}")
            tmp.unlink(missing_ok=True)
            os.link(old, tmp)
            os.replace(tmp, f)
            linked += 1
        except OSError:
            continue
    return linked


def new_release_dir(releases: Path, stamp: str) -> Path:
    """releases/<stamp>, or <stamp>-2, -3 ... when that name is taken. Not created."""
    path = releases / stamp
    n = 2
    while path.exists():
        path = releases / f"{stamp}-{n}"
        n += 1
    return path
