"""Promote beta to main (crossover plan C2, R8): put the release beta serves on the main site, no rebuild.

    site promote [--publish-id ID] [--no-deploy]

1. Read releases/current-beta (the release beta serves) and releases/current-main.
   Refuse when beta has no release on disk, or when main serves it already.
2. Take releases/.lock (refuse while a publish or rollback runs).
3. Upload that release to the Worker htunteza-main (htb.publish.deploy, target "main"; not with
   --no-deploy). While HTB_MAIN_ENABLED is not set, the upload raises MainOff and nothing changes.
   A failed upload changes nothing: main keeps its release.
4. Point releases/current-main at it.
5. Record a `publishes` row {kind: "promote", release, previous (main's release before), ok,
   targets: {main: ...}}, with live progress like a rollback (steps deploy_main, swap).

Records are not changed: the release was built and committed by the publish that put it on beta.
POST /api/promote (pb_hooks/station.pb.js) creates the row and runs this command with --publish-id.
Uses: after `site publish --beta-only` once the design is approved, and after a partial failure
(beta went live, main did not).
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
class PromoteResult:
    ok: bool
    release: str
    previous: str
    publish_id: str
    error: str = ""


def promote(pb: PB, root: Path, *, publish_id: str | None = None,
            deploy: Callable[..., str] | None = None) -> PromoteResult:
    from .run import pb_now

    releases = Path(root) / "releases"
    base = {"started": pb_now(), "kind": "promote", "release": "", "previous": "", "changes": [], "ok": False}
    row_id = publish_id or pb.create("publishes", base)["id"]
    prog = Progress(pb, row_id, ["deploy_main", "swap"] if deploy else ["swap"])
    release = previous = ""

    def finish(ok: bool, msg: str) -> PromoteResult:
        base.update(release=release, previous=previous)
        extra = base | {"ok": ok, "finished": pb_now(), "checks": {} if ok else {"promote": [msg]},
                        "targets": {"main": {"state": "ok" if ok else "failed", "release": release if ok else "",
                                             "previous": previous, "note": "" if ok else msg}}}
        if ok:
            prog.done(extra, msg)
        else:
            prog.failed("promote", msg, extra)
        return PromoteResult(ok, release, previous, row_id, "" if ok else msg)

    note = ""
    try:
        with swap.lock(releases, row_id):
            # read the links under the lock: a publish that ends now cannot move beta under us
            beta = swap.current(releases, "beta")
            main = swap.current(releases, "main")
            release = beta.name if beta else ""
            previous = main.name if main else ""
            if beta is None or not beta.is_dir() or not swap.RELEASE_NAME.match(release):
                return finish(False, "beta has no release on disk to promote")
            if main is not None and main == beta:
                return finish(False, f"the main site already serves release {release}")
            if deploy:
                prog.step("deploy_main", f"Upload of release {release} to the main site")
                try:
                    note = f"; uploaded: {deploy(beta, note=prog.note)}"
                except Exception as exc:  # noqa: BLE001 - main keeps its release
                    return finish(False, f"upload to the main site failed, nothing changed: {type(exc).__name__}: {exc}")
            prog.step("swap")
            swap.point_current(releases, beta, "main")
    except swap.Locked as exc:
        return finish(False, f"{exc}; try again when it has finished")
    return finish(True, f"promoted: releases/current-main -> {release} (was {previous or 'none'}){note}")


# ------------------------------------------------------------------ CLI


def register(sub) -> None:
    p = sub.add_parser("promote", help="put the release beta serves on the main site (no rebuild)")
    p.add_argument("--publish-id", help="publishes record to fill in (POST /api/promote creates it)")
    p.add_argument("--no-deploy", action="store_true",
                   help="do not upload to the Cloudflare Worker (local tests only)")
    p.set_defaults(func=cmd_promote)


def cmd_promote(pb: PB, args, out) -> None:
    from htb.cli.common import CLIError

    from .checks import ROOT

    if not deploy_mod.main_enabled():  # also with --no-deploy: the link must not move ahead of switch day
        raise CLIError(f"promote refused: main is off ({deploy_mod.MAIN_FLAG} is not set in web.env)")
    res = promote(pb, ROOT, publish_id=args.publish_id,
                  deploy=None if getattr(args, "no_deploy", False) else deploy_mod.deployer("main"))
    if not res.ok:
        raise CLIError(f"promote refused: {res.error}")
    out.write(f"promoted: releases/current-main -> {res.release} (was {res.previous or 'none'}); "
              f"publishes {res.publish_id}\n")
