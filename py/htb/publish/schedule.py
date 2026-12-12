"""Scheduled publish (admin UX redesign, decision Q8): "Publish at" for posts and works.

    site schedule run [--dry-run]   publish the records whose time has come
    site schedule list              every post and work with a "Publish at" time

A post or work with `publish_at` set and a pending change (pending or unpublish) is
"due" when publish_at <= now. `site schedule run` (ops/htb-schedule.timer, every
5 minutes) does this:

1. Find the due records. None: exit 0 and print nothing.
2. Another publish runs (releases/.lock): exit 0; the next tick tries again.
3. Leave out a record whose scheduled publish failed less than one hour ago
   (releases/.schedule-failed.json holds id -> time of the failed try).
4. Create a `publishes` row and run the normal pipeline with only the due ids
   (run.publish(only=...), the same as `site publish --only <ids>`). The pipeline
   adds the pending records they need (htb.publish.deps) and refuses a half pair.
5. Success: clear `publish_at` on the due records and on every added record that
   is no longer pending. Failure: `publish_at` stays, the error is in the
   `publishes` row, and the ids go into releases/.schedule-failed.json.

A record that is not due is never chosen. A publish_at that is not after the record's
last publish (published_at) is stale and never due: any publish clears publish_at on the
records it makes live (run.commit), and Discard clears it too; this rule is the second guard.
--dry-run only prints the due records.
"""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Callable

from htb.pbclient import PB

from . import run, swap

COLLS = ("posts", "works")
RETRY_AFTER = timedelta(hours=1)
FAILED_FILE = ".schedule-failed.json"


def _stamp(t: datetime) -> str:
    return t.astimezone(timezone.utc).strftime("%Y-%m-%d %H:%M:%S.000Z")


def scheduled(pb: PB) -> list[dict]:
    """Every post and work with a publish_at, soonest first: {coll, id, label, publish_at, pending, rec}."""
    out = []
    for coll in COLLS:
        for r in pb.list(coll, filter="publish_at != ''", sort="publish_at"):
            out.append({"coll": coll, "id": r["id"], "label": run._label(coll, r), "publish_at": r["publish_at"],
                        "pending": bool(r.get("pending") or r.get("unpublish")), "rec": r})
    return sorted(out, key=lambda d: d["publish_at"])


def stale(d: dict) -> bool:
    """A publish_at that is not after the record's last publish: it was for a change that is
    live now (a manual publish or a Discard that did not clear it), never for a later edit."""
    last = d["rec"].get("published_at") or ""
    return bool(last) and d["publish_at"] <= last


def due(pb: PB, now: datetime | None = None) -> list[dict]:
    """Scheduled records with a pending change whose publish_at <= now and is not stale."""
    when = _stamp(now or datetime.now(timezone.utc))
    return [d for d in scheduled(pb) if d["pending"] and d["publish_at"] <= when and not stale(d)]


def _action(rec: dict) -> str:
    return "unpublish" if rec.get("unpublish") else ("edit" if rec.get("published") is not None else "new")


def _failed(releases: Path) -> dict[str, str]:
    try:
        data = json.loads((releases / FAILED_FILE).read_text())
        return {str(k): str(v) for k, v in data.items()} if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def _save_failed(releases: Path, data: dict[str, str]) -> None:
    releases.mkdir(parents=True, exist_ok=True)
    tmp = releases / (FAILED_FILE + ".tmp")
    tmp.write_text(json.dumps(data, indent=1, sort_keys=True))
    tmp.replace(releases / FAILED_FILE)


def run_due(pb: PB, root: Path, *, now: datetime | None = None, dry_run: bool = False,
            out: Callable[[str], None] = lambda s: None, **publish_kw) -> run.PublishResult | None:
    """One tick of the timer. Returns the publish result, or None when nothing ran.
    publish_kw goes to run.publish (tests pass builder, checks, cv, inventory)."""
    now = now or datetime.now(timezone.utc)
    releases = Path(root) / "releases"
    items = due(pb, now)
    if not items:
        return None
    failed = _failed(releases)
    cutoff = _stamp(now - RETRY_AFTER)
    waiting = [d for d in items if failed.get(d["id"], "") > cutoff]
    items = [d for d in items if d not in waiting]
    for d in waiting:
        out(f"wait: {d['coll']} {d['label']} ({d['id']}): its scheduled publish failed at {failed[d['id']]}")
    for d in items:
        out(f"due: {d['coll']} {d['label']} ({d['id']}) at {d['publish_at']}")
    if dry_run or not items:
        return None
    if swap.held(releases):
        out("another publish is running; the next tick tries again")
        return None

    ids = {d["id"] for d in items}
    row = pb.create("publishes", {"started": run.pb_now(), "ok": False, "kind": "publish", "changes": [
        {"collection": d["coll"], "id": d["id"], "action": _action(d["rec"]), "label": d["label"]} for d in items]})
    res = run.publish(pb, root, publish_id=row["id"], only=ids, **publish_kw)
    if res.ok:
        for d in items:
            failed.pop(d["id"], None)
        for c in res.changes:
            if c["collection"] not in COLLS:
                continue
            try:
                rec = pb.get(c["collection"], c["id"])
            except Exception:  # noqa: BLE001 - deleted by the removal cleanup (a published removal)
                continue
            if not rec.get("publish_at"):
                continue
            if c["id"] not in ids and rec.get("pending"):
                continue  # added because a due record needs it, and changed again: it keeps its own time
            pb.update(c["collection"], c["id"], {"publish_at": ""})
    elif not (res.failed and res.failed[0].startswith("locked: ")):  # a busy lock is no failure
        for d in items:
            failed[d["id"]] = _stamp(now)
    if failed != _failed(releases):
        _save_failed(releases, failed)
    return res


# ------------------------------------------------------------------ CLI


def register(sub) -> None:
    p = sub.add_parser("schedule", help="scheduled publish of posts and works (\"Publish at\")")
    ss = p.add_subparsers(dest="schedule_cmd", required=True)
    r = ss.add_parser("run", help="publish the posts and works whose Publish-at time has come (the timer runs this)")
    r.add_argument("--dry-run", action="store_true", help="only print the due records")
    r.set_defaults(func=cmd_run)
    ls = ss.add_parser("list", help="list every post and work with a Publish-at time")
    ls.set_defaults(func=cmd_list)


def cmd_run(pb: PB, args, out) -> None:
    from htb.cli.common import CLIError

    from . import deploy as deploy_mod
    from .checks import ROOT

    if not due(pb):
        if args.dry_run:
            out.write("0 due\n")
        return
    if not args.dry_run:
        from htb import buildsrc

        buildsrc.enter(["schedule", "run"])  # run the publish from an export of HEAD (returns in the export)
    from .run import main_target, report_main

    main, skip = main_target()
    res = run_due(pb, ROOT, dry_run=args.dry_run, out=lambda s: out.write(s + "\n"),
                  deploy=deploy_mod.deploy, stage=deploy_mod.Staged(), main=main, main_skip=skip)
    if res is None:
        return
    out.write(f"{len(res.changes)} change(s); release {res.release or '-'}; publishes {res.publish_id}\n")
    if not res.ok:
        raise CLIError("scheduled publish failed; the sites are unchanged:\n  " + "\n  ".join(res.failed))
    out.write("published: releases/current-beta -> " + res.release + "\n")
    report_main(res, out)


def cmd_list(pb: PB, args, out) -> None:
    now = _stamp(datetime.now(timezone.utc))
    items = scheduled(pb)
    for d in items:
        state = ("nothing to publish" if not d["pending"] else "stale (before the last publish)" if stale(d)
                 else "due" if d["publish_at"] <= now else "waiting")
        out.write(f"{d['publish_at']}  {state:31}  {d['coll']} {d['label']} ({d['id']})\n")
    out.write(f"{len(items)} scheduled\n")
