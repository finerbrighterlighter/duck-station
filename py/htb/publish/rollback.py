"""Roll back (admin upgrade Round B): serve an older release that is still on disk.

    site rollback <release> [--target beta|main] [--publish-id ID] [--no-deploy]

One target per run (crossover plan R8): beta (default; Worker htunteza-beta) or main
(Worker htunteza-main; refused while HTB_MAIN_ENABLED is not set: the upload raises MainOff).
1. Check that releases/<release> exists, is a release folder, and is not live on that target now.
2. Take releases/.lock (refuse while a publish runs).
3. Upload the release to the target's Worker (htb.publish.deploy; not with --no-deploy).
   A failed upload refuses the rollback: the Worker and the links stay as they were.
4. Point releases/current-<target> at it (beta: also `current`).
5. Record a `publishes` row {kind: "rollback", release, previous, ok, targets: {<target>: ...}}.

The row carries live progress like a publish (htb.publish.progress: steps deploy, swap), so
the Publish history shows a bar while the upload runs (owner-efficiency plan C2).

Records are not changed: the site shows the old build, the content (published
snapshots and pending changes) stays as it is, and the next publish builds
from the content again. POST /api/rollback {release} (pb_hooks/station.pb.js)
creates the row and runs this command with --publish-id.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Callable

from htb.pbclient import PB

from . import deploy as deploy_mod
from . import swap
from .progress import Progress


@dataclass
class RollbackResult:
    ok: bool
    release: str
    previous: str
    publish_id: str
    error: str = ""


def rollback(pb: PB, root: Path, release: str, *, publish_id: str | None = None,
             deploy: Callable[..., str] | None = None, target: str = "beta") -> RollbackResult:
    from .run import pb_now

    if target not in swap.LINKS:
        raise ValueError(f"unknown target {target!r}")
    releases = Path(root) / "releases"
    started = pb_now()
    live = swap.current(releases, target)
    previous = live.name if live else ""
    base = {"started": started, "kind": "rollback", "release": release, "previous": previous,
            "changes": [], "ok": False}
    row_id = publish_id or pb.create("publishes", base)["id"]
    prog = Progress(pb, row_id, ["deploy", "swap"] if deploy else ["swap"])
    where = "the main site" if target == "main" else "beta"

    def finish(ok: bool, msg: str) -> RollbackResult:
        extra = base | {"ok": ok, "finished": pb_now(), "checks": {} if ok else {"rollback": [msg]},
                        "targets": {target: {"state": "ok" if ok else "failed", "release": release if ok else "",
                                             "previous": previous, "note": "" if ok else msg}}}
        if ok:
            prog.done(extra, msg)
        else:
            prog.failed("rollback", msg, extra)
        return RollbackResult(ok, release, previous, row_id, "" if ok else msg)

    if not swap.RELEASE_NAME.match(release or ""):
        return finish(False, f"not a release name: {release!r}")
    folder = releases / release
    if not folder.is_dir():
        return finish(False, f"release {release} is not on disk any more")
    if live is not None and folder.resolve() == live:
        return finish(False, f"release {release} is already live on {where}")
    note = ""
    try:
        with swap.lock(releases, row_id):
            now = swap.current(releases, target)  # again under the lock: a publish may have just ended
            if now is not None and folder.resolve() == now:
                return finish(False, f"release {release} is already live on {where}")
            if now != live:
                previous = now.name if now else ""
                base["previous"] = previous
            if deploy:
                prog.step("deploy", f"Upload of release {release} to Cloudflare" + (" (main site)" if target == "main" else ""))
                try:
                    note = f"; uploaded: {deploy(folder, note=prog.note)}"
                except Exception as exc:  # noqa: BLE001 - the Worker keeps the live release
                    return finish(False, f"upload to Cloudflare failed, nothing changed: {type(exc).__name__}: {exc}")
            prog.step("swap")
            swap.point_current(releases, folder, target)
    except swap.Locked as exc:
        return finish(False, f"{exc}; try again when it has finished")
    return finish(True, f"rolled back {where}: releases/{swap.LINKS[target]} -> {release} (was {previous or 'none'}){note}")


# ------------------------------------------------------------------ CLI


def register(sub) -> None:
    p = sub.add_parser("rollback", help="serve an older release still on disk (content is not changed)")
    p.add_argument("release", help="release folder name, e.g. 20261203-073120")
    p.add_argument("--target", choices=sorted(swap.LINKS), default="beta",
                   help="which site to roll back: beta (default) or main (needs HTB_MAIN_ENABLED)")
    p.add_argument("--publish-id", help="publishes record to fill in (POST /api/rollback creates it)")
    p.add_argument("--no-deploy", action="store_true",
                   help="do not upload to the Cloudflare Worker (local tests only)")
    p.set_defaults(func=cmd_rollback)


def cmd_rollback(pb: PB, args, out) -> None:
    from htb.cli.common import CLIError

    from .checks import ROOT

    target = getattr(args, "target", "beta")
    if target == "main" and not deploy_mod.main_enabled():  # also with --no-deploy
        raise CLIError(f"rollback refused: main is off ({deploy_mod.MAIN_FLAG} is not set in web.env)")
    res = rollback(pb, ROOT, args.release, publish_id=args.publish_id, target=target,
                   deploy=None if getattr(args, "no_deploy", False) else deploy_mod.deployer(target))
    if not res.ok:
        raise CLIError(f"rollback refused: {res.error}")
    out.write(f"rolled back {target}: releases/{swap.LINKS[target]} -> {res.release} (was {res.previous or 'none'}); "
              f"publishes {res.publish_id}\n")
    out.write("Content is unchanged. Publish again to build from the content.\n")
