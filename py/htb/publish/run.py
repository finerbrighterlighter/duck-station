"""Publish: build every saved change into a new release, check it, then swap it in.

    site publish [--publish-id ID] [--no-fetch] [--rebuild-only] [--no-deploy] [--beta-only] [--only ID[,ID...]] [--skip CHECK ...]

Two targets (crossover plan C2, R8): beta.htunteza.com (Worker htunteza-beta) and htunteza.com
(Worker htunteza-main). One build per release. Beta goes live first; main only when beta worked.
Main is skipped with --beta-only, and always while HTB_MAIN_ENABLED is not set in web.env (until
switch day; htb.publish.deploy.main_enabled). A failed main deploy after a good beta deploy is a
partial failure: the publish stays ok (records committed, beta live), the row's
`targets.main.state` is "failed", the log says so, and the CLI exits 1. `site promote`
(htb.publish.promote) puts beta's release on main later. The live release per target is
releases/current-beta and releases/current-main (htb.publish.swap; `current` follows beta).

Steps (all saved changes at once):
  1. Take releases/.lock (refuse when another publish runs).
  2. Collect records with pending=true or unpublish=true.
  3. Build the CV files, then `astro build --outDir releases/<stamp>` with
     HTB_PUBLISH_IDS=<ids>, so those records show their editable fields.
  4. Run the checks (htb.publish.checks). Warnings ("warning:" lines from a check) never
     fail the publish; they go into the `publishes` row as checks["warnings"].
     While they run, the release already uploads to the Worker as a new version that
     is not live yet (htb.publish.deploy.Upload; plan A5).
  5. All pass: make that version live (deploy.activate), or, when the early upload
     failed, upload the release with `wrangler deploy` (htb.publish.deploy; skipped with
     --no-deploy). Beta first; a failed beta upload fails the publish: the Workers keep serving
     the release before. Then the same for main (its own early upload and fallback).
     Failed checks stop the early uploads; their versions never go live.
  6. Upload done: copy each record's editable fields into `published`, clear
     `pending`, store each published snapshot in `versions` (htb.publish.versions),
     point releases/current-beta (and `current`) at the new release, and current-main when
     main got it; keep the last 10 (never one that a link names).
     Then delete the records that are gone from the site (delete_removed): each
     record this publish removed, and older removals that have version history.
     Each gets a `versions` row {kind: "removed"} first. A record that another
     record still points at is kept (a note in the progress log).
  7. Any failure: delete the new release; records and `current` stay as they were.
  8. After a good publish with a deploy: write the private work.json (settings.data.work and Based in)
     to releases/.work.json and copy it to oslo for the Working hours day plan (htb.publish.work;
     2026-12-07). A failed copy is a warning: oslo keeps its last copy.
     A failure after the upload (commit) uploads the release before again, to each target it went to.
Every run writes one `publishes` row (the Publish page polls it), with live progress
(step, percent, last log lines; htb.publish.progress). Each entry of its `changes` carries
the record's `updated` stamp, so the Publish page can tell when nothing changed since a
failed publish (plan A7).

Build clock (plan A8): the build and the CV PDFs run at a clock that changes once a day
(build_clock: 00:00 UTC today), so a publish with no new input gives the same bytes for
index.html and the PDFs as the publish before it, and the upload skips them. Only the
build-time state of the time-based tiles (Clock, Working hours, Daylight, Cities, Countdown,
Next stop, the live dot, the About timeline's "now") uses that clock; the browser replaces
it at once, so only a visitor without JavaScript sees it (the live dot can show "live" for
activity after 00:00). The CV file date is the UTC date of the same clock (fib's local date
before 2026-12-05). A tile whose show_from or show_until falls between
00:00 UTC and now moves the clock to now, so a tile that starts today still shows at once.
A dated role of the profile (htb.dated) that starts in that time moves the clock to now too.

--only ID[,ID...] publishes only the listed pending records, plus every pending
record they need (htb.publish.deps.closure; the CLI prints what it added). Every
other pending record stays pending (the release shows its published snapshot).
All checks still run. A selection that removes a record which a pending record
left out still references is refused with the names (deps.refusals). The Publish
page sends its selection as POST /api/publish {"ids": [...]}, which runs this.

The astro build gets only the HTB_NOW_* lines of ~/.config/duck_station/web.env
(KEY=VALUE lines, mode 600, not in git; $HTB_WEB_ENV overrides the path):
HTB_NOW_URL, the address the tiles read now.json from (default /now.json), and
HTB_NOW_FILE (default: htb.now_common.now_file()), the file the build reads for the
no-script first photo. The API keys in that file are for the now.json fetcher
(htb.now) only; they never reach the build or the browser. One exception runs in this process,
not in the build: before the build, HTB_UNSPLASH_KEY resolves the Unsplash tiles' pasted links
into web/.cache/unsplash-resolve.json (htb.unsplash; skipped with --no-fetch).
"""

from __future__ import annotations

import os
import re
import shutil
import subprocess
import sys
import tempfile
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable

from htb import buildsrc
from htb.pbclient import PB

from . import checks as checks_mod
from . import deploy as deploy_mod
from . import admin_build, deps, swap, versions
from . import work as work_mod
from .checks import NICE, NODE, REPO, ROOT
from .progress import LABELS, Progress

CONTENT = (
    "works", "posts", "pages", "cv_entries", "tiles", "files", "redirects",
    "blood_centres", "institutions", "researchers", "profile", "settings",
)
# publish_at (posts, works) is the "Publish at" time for `site schedule run`: bookkeeping,
# never part of the published snapshot. admin/src/data.ts has the same list.
NOT_EDITABLE = {"id", "collectionId", "collectionName", "created", "updated", "expand",
                "pending", "published", "published_at", "unpublish", "publish_at"}
LOG_KEEP = 20
WEB_ENV = Path.home() / ".config" / "duck_station" / "web.env"


@dataclass
class Plan:
    raw: dict[str, list[dict]]
    ids: set[str]
    changes: list[dict]
    pb: PB | None = None


@dataclass
class PublishResult:
    ok: bool
    release: str
    failed: list[str]
    publish_id: str = ""
    changes: list[dict] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    added: list[dict] = field(default_factory=list)  # --only: changes added because a chosen one needs them
    targets: dict = field(default_factory=dict)  # per target {state, release, previous, note} (the row's `targets`)

    @property
    def partial(self) -> str:
        """The main deploy's error when beta went live and main did not, else ""."""
        m = self.targets.get("main") or {}
        return m.get("note", "") if self.ok and m.get("state") == "failed" else ""


@dataclass
class Target:
    """The main site's deploy pair for publish (crossover plan R8). Beta keeps the
    `deploy` and `stage` arguments of publish(); main gets its own early upload and fallback."""
    deploy: Callable[..., str]
    stage: object | None = None


Builder = Callable[[Path, Plan], None]
Deployer = Callable[..., str]  # deploy(release, note=...) -> summary; raises on failure (htb.publish.deploy)
# stage.start(release) -> upload (.wait() -> version id, .cancel()); stage.activate(id, release, note)
# -> summary (htb.publish.deploy.Staged; plan A5)
Stager = object


def pb_now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S.000Z")


def editable(rec: dict) -> dict:
    return {k: v for k, v in rec.items() if k not in NOT_EDITABLE}


def _label(coll: str, rec: dict) -> str:
    for key in ("url", "path", "from", "title", "name", "type", "section"):
        if rec.get(key):
            return str(rec[key])
    return coll


# ------------------------------------------------------------------ collect


def _name(change: dict) -> str:
    return f"{change['collection']} {change['label']} ({change['id']})"


def collect(pb: PB) -> Plan:
    raw = {c: pb.list(c) for c in CONTENT}
    changes = []
    for coll, recs in raw.items():
        for r in recs:
            if not (r.get("pending") or r.get("unpublish")):
                continue
            action = "unpublish" if r.get("unpublish") else ("edit" if r.get("published") is not None else "new")
            changes.append({"collection": coll, "id": r["id"], "action": action, "label": _label(coll, r),
                            "updated": r.get("updated", "")})
    return Plan(raw=raw, ids={c["id"] for c in changes}, changes=changes, pb=pb)


def effective(plan: Plan) -> dict[str, list[dict]]:
    """What the release shows per collection: editable fields for records in the
    publish, the snapshot for the rest, nothing for unpublished or never-published ones."""
    out: dict[str, list[dict]] = {}
    for coll, recs in plan.raw.items():
        shown = []
        for r in recs:
            if r["id"] in plan.ids:
                if r.get("unpublish"):
                    continue
                shown.append(editable(r) | {"id": r["id"]})
            elif isinstance(r.get("published"), dict):
                shown.append(dict(r["published"]) | {"id": r["id"]})
        out[coll] = shown
    for coll in CONTENT:
        out.setdefault(coll, [])
    return out


# ------------------------------------------------------------------ build


def _utc(stamp: str) -> datetime | None:
    try:
        return datetime.fromisoformat(str(stamp).strip().replace(" ", "T").replace("Z", "+00:00"))
    except ValueError:
        return None


def build_clock(plan: Plan | None = None, now: datetime | None = None) -> datetime:
    """The clock a publish builds at (plan A8): 00:00 UTC today, so two builds of the same
    input on one day give the same bytes. When a shown tile starts or ends between 00:00 UTC
    and now, the clock is now: that tile shows (or goes) at once, as before. A dated role of the profile
    (htb.dated, decisions.md "Dated roles") that starts between 00:00 UTC and now does the same."""
    now = now or datetime.now(timezone.utc)
    day = now.replace(hour=0, minute=0, second=0, microsecond=0)
    shown = effective(plan) if plan is not None else {"tiles": [], "profile": [], "settings": []}
    for t in shown["tiles"]:
        for key in ("show_from", "show_until"):
            at = _utc(t.get(key) or "")
            if at is not None and at.tzinfo is not None and day < at <= now:
                return now.replace(microsecond=0)
    # a dated role (htb.dated) that starts between 00:00 UTC and now: the same rule as a tile
    if dated_changed(shown, day, now):
        return now.replace(microsecond=0)
    return day


def dated_changed(shown: dict[str, list[dict]], since: datetime, now: datetime) -> bool:
    """Do the dated roles that apply differ between `since` and `now`? `shown`: effective(plan)."""
    from htb.dated import active_dated

    profile = (shown["profile"][:1] or [{}])[0].get("data") or {}
    settings = (shown["settings"][:1] or [{}])[0].get("data") or {}
    if not profile.get("dated"):
        return False
    return active_dated(profile, settings, since) != active_dated(profile, settings, now)


def publish_clock(plan: Plan | None = None) -> datetime:
    """The one clock of a publish: $HTB_NOW when set (tests, previews), else build_clock.
    The site build and the CV (its date stamp is the UTC date of this clock) share it."""
    env = _utc(os.environ.get("HTB_NOW") or "")
    return env.astimezone(timezone.utc) if env is not None and env.tzinfo is not None else build_clock(plan)


def iso_z(at: datetime) -> str:
    return at.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def build_cv(plan: Plan, out_dir: Path, fetch: bool = True) -> None:
    """CV PDFs + Markdown from what the release shows, into out_dir (cv/, cv_short/)."""
    import json

    from htb.cvpdf.build import build

    shown = effective(plan)
    data = (shown["profile"][:1] or [{}])[0].get("data") or {}
    if "contacts" not in data:  # the code reads only the new fields (decisions.md, 2026-12-07)
        raise RuntimeError("the profile has no contact list yet: run `site profile migrate --write`, then publish")
    site = {"cv": shown["cv_entries"], "works": shown["works"], "researchers": shown["researchers"],
            "profile": shown["profile"][:1], "settings": shown["settings"][:1], "institutions": shown["institutions"]}
    with tempfile.TemporaryDirectory(prefix="htb_cv_") as tmp:
        src = Path(tmp) / "site.json"
        src.write_text(json.dumps(site), encoding="utf-8")
        clock = publish_clock(plan)
        build(src, out_dir, today=clock.date(), fetch=fetch, at=clock)


def build_vcard(plan: Plan, out_dir: Path, live: Path | None = None) -> list[str]:
    """The vCard /general/hteza.vcf from what the release shows (htb.vcard), into out_dir; it is
    copied into the release with the CV files, so it wins over the hand-made `files` record.
    Photo bytes: PocketBase, else the live release. Returns notes for the publish log."""
    from htb import vcard

    shown = effective(plan)
    profile = (shown["profile"][:1] or [{}])[0].get("data") or {}

    def fetch(rec: dict) -> bytes | None:
        if plan.pb is not None:
            try:
                return plan.pb._request("GET", f"/api/files/files/{rec['id']}/{rec['file']}").content
            except Exception:  # noqa: BLE001 - try the live release next
                pass
        old = (live / str(rec.get("path", "")).lstrip("/")) if live else None
        return old.read_bytes() if old is not None and old.is_file() else None

    settings = (shown["settings"][:1] or [{}])[0].get("data") or {}
    return vcard.build(profile, shown["files"], fetch, out_dir, iso_z(publish_clock(plan)), public=REPO / "web" / "public",
                       settings=settings)


SECRET_KEYS = {"HTB_SIMKL_CLIENT_ID", "HTB_SIMKL_TOKEN", "HTB_UNSPLASH_KEY"}


def web_env(path: Path | None = None) -> dict[str, str]:
    """KEY=VALUE lines from web.env (blank lines and # comments skipped; quotes stripped)."""
    path = Path(path or os.environ.get("HTB_WEB_ENV") or WEB_ENV)
    out: dict[str, str] = {}
    if not path.is_file():
        return out
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.removeprefix("export ").partition("=")
        out[key.strip()] = value.strip().strip("'\"")
    return out


def astro_build(release: Path, plan: Plan) -> None:
    """`astro build --outDir release` from PocketBase, with the publish ids' editable fields
    and the HTB_NOW_* settings from web.env (never the API keys). HTB_LIVE_RELEASE names the resolved releases/current,
    the fallback source for stored files that PocketBase no longer has (web/src/lib/live-release.ts)."""
    from htb.now_common import now_file

    now_env = {k: v for k, v in web_env().items() if k.startswith("HTB_NOW_")}
    env = {k: v for k, v in os.environ.items() if k not in SECRET_KEYS} | {"HTB_NOW_FILE": str(now_file())} | now_env | {
        "HTB_SOURCE": "pb",
        "HTB_NOW": iso_z(publish_clock(plan)),
        "HTB_PUBLISH_IDS": ",".join(sorted(plan.ids)),
        "ASTRO_TELEMETRY_DISABLED": "1",
        "UV_THREADPOOL_SIZE": "4",
    }
    # the mirrored build feeds (ops/now_mirror.sh) stay in the working tree, also when the code is an
    # export (htb.buildsrc): citation counts and GitHub repos (plan 2026-12-05-hugo-tiles H8)
    env.setdefault("HTB_OPENALEX_FILE", str(ROOT / "var" / "openalex.json"))
    env.setdefault("HTB_GITHUB_FILE", str(ROOT / "var" / "github.json"))
    env.setdefault("HTB_UNSPLASH_CACHE", str(ROOT / "web" / ".cache" / "unsplash-resolve.json"))  # htb.unsplash writes it
    # re-encoded post images by content hash (web/src/lib/image-fit.ts): kept across exports
    env.setdefault("HTB_IMAGE_CACHE", str(ROOT / "web" / ".cache" / "images"))
    live = swap.current(release.parent)
    if live is not None and live.is_dir():
        # files whose bytes PocketBase no longer has (replaced or deleted in the media
        # library before this publish) are copied from the live release instead
        env["HTB_LIVE_RELEASE"] = str(live)
    else:
        env.pop("HTB_LIVE_RELEASE", None)
    pb = plan.pb
    if pb is not None:
        env["PB_URL"] = pb.url
        if pb.collection == "editors":
            env["PB_EDITOR_EMAIL"] = pb.email
            env["PB_EDITOR_PASSWORD"] = pb.password
    logs = release.parent / "logs"
    logs.mkdir(exist_ok=True)
    log = logs / f"{release.name}.log"
    with log.open("w") as fh:
        p = subprocess.run(
            [*NICE, NODE, str(REPO / "web" / "node_modules" / "astro" / "bin" / "astro.mjs"),
             "build", "--outDir", str(release)],
            cwd=REPO / "web", env=env, stdout=fh, stderr=subprocess.STDOUT, timeout=1800,
        )
    if p.returncode != 0:
        tail = log.read_text(errors="replace").strip().splitlines()[-15:]
        raise RuntimeError(f"astro build exited {p.returncode} (log {log}):\n" + "\n".join(tail))


def _prune_logs(releases: Path) -> None:
    logs = releases / "logs"
    if logs.is_dir():
        for old in sorted(logs.glob("*.log"), key=lambda p: p.stat().st_mtime)[:-LOG_KEEP]:
            old.unlink(missing_ok=True)


# ------------------------------------------------------------------ commit


def commit(pb: PB, plan: Plan, when: str, removed: list[dict] | None = None) -> list[dict]:
    """Copy built fields into each record's snapshot. A record edited during the
    build keeps pending=true: its newer fields wait for the next publish. A record that
    is live afterwards (not edited during the build) loses its "Publish at" time, unless the
    time was set during the build; a record edited during the build loses a time that has passed.
    Uses atomic POST /api/publish/commit when the PocketBase client supports it, falling back
    to per-record PATCH for lightweight test stubs."""
    written: list[dict] = []
    batch: list[dict] = []
    for coll, recs in plan.raw.items():
        for rec in recs:
            if rec["id"] not in plan.ids:
                continue
            fresh = pb.get(coll, rec["id"])
            still = editable(fresh) != editable(rec) or bool(fresh.get("unpublish")) != bool(rec.get("unpublish"))
            if rec.get("unpublish"):
                patch = {"published": None, "pending": still, "unpublish": bool(still and fresh.get("unpublish"))}
                if not still and removed is not None:
                    snap = rec.get("published") if isinstance(rec.get("published"), dict) else None
                    removed.append({"coll": coll, "id": rec["id"], "snapshot": snap,
                                    "label": _label(coll, snap or rec)})
            else:
                snap = dict(fresh.get("published") or {}) | editable(rec)
                patch = {"published": snap, "published_at": when, "pending": still, "unpublish": False}
                written.append({"coll": coll, "id": rec["id"], "label": _label(coll, snap), "snapshot": snap})
            at = fresh.get("publish_at") or ""
            if at and at == (rec.get("publish_at") or "") and (not still or at <= when):
                patch["publish_at"] = ""
            batch.append({
                "coll": coll, "id": rec["id"],
                "expected_updated": str(fresh.get("updated") or ""),
                "patch": patch,
            })
    if not batch:
        return written
    if hasattr(pb, "post_json"):
        try:
            pb.post_json("/api/publish/commit", {"items": batch})
            return written
        except Exception as exc:  # noqa: BLE001
            # Fallback only when an older PocketBase instance lacks the endpoint (404)
            if getattr(exc, "status", None) != 404:
                raise
    for item in batch:
        pb.update(item["coll"], item["id"], item["patch"])
    return written


# ------------------------------------------------------------------ removal cleanup

# PocketBase relation fields between content collections (pb_migrations/1700000000_init.js):
# target collection -> [(collection, field)] that can point at its records.
RELATIONS = {
    "institutions": [("works", "institution")],
    "posts": [("posts", "translation_of")],
    "tiles": [("tiles", "successor")],
}


def _gone(rec: dict) -> bool:
    """A published removal that is already live: no snapshot, nothing waiting."""
    return rec.get("published") is None and not rec.get("pending") and not rec.get("unpublish")


def _ref_values(coll: str, fields: dict) -> dict[str, set[str]]:
    """What one state (record fields or a published snapshot) of a record points at,
    per target collection: relation ids plus the references htb.publish.deps follows
    (tile settings.work and settings.src, work pdf_path and author keys)."""
    out: dict[str, set[str]] = {}

    def add(target: str, value) -> None:
        if value:
            out.setdefault(target, set()).add(str(value).strip())

    for target, pairs in RELATIONS.items():
        for c, f in pairs:
            if c == coll:
                vals = fields.get(f)
                for v in vals if isinstance(vals, list) else [vals]:
                    add(target, v)
    if coll == "tiles":
        add("works", deps._tile_work(fields))
        add("files", deps._tile_file(fields))
    if coll == "works":
        add("files", fields.get("pdf_path"))
        for key, _ in deps._authors(fields):
            add("researchers", key)
    if coll == "profile":
        d = fields.get("data") if isinstance(fields.get("data"), dict) else {}
        ident = d.get("identity") if isinstance(d.get("identity"), dict) else {}
        picks = d.get("picks") if isinstance(d.get("picks"), dict) else {}
        add("files", ident.get("photo"))
        add("files", picks.get("vcard_photo"))
    if coll == "institutions":
        d = fields.get("data") if isinstance(fields.get("data"), dict) else {}
        logo = str(d.get("logo") or "").strip()
        if logo:
            add("files", logo)
            add("files", f"/{logo.lstrip('/')}")
    if coll == "pages":
        d = fields.get("data") if isinstance(fields.get("data"), dict) else {}
        add("institutions", d.get("institution"))
        pdoc = d.get("protected_document") if isinstance(d.get("protected_document"), dict) else {}
        add("files", pdoc.get("document_path"))
    if coll in ("posts", "pages"):
        body = str(fields.get("body") or "")
        for m in re.findall(r"(?:/docs/|/general/)[^)\s\"'<>]+", body):
            add("files", m)
    return out


def _referrers(others: dict[str, list[dict]], coll: str, rec: dict, skip: set[str]) -> list[str]:
    """Records (not in `skip`) whose fields or published snapshot still point at `rec`."""
    keys = {rec["id"]}
    snap = rec.get("published") if isinstance(rec.get("published"), dict) else {}
    if coll == "files":
        keys |= {str(x.get("path") or "").strip() for x in (rec, snap)} - {""}
    if coll == "researchers":
        keys |= {str(x.get("key") or "").strip() for x in (rec, snap)} - {""}
    if coll == "institutions":
        keys |= {str(x.get("key") or "").strip() for x in (rec, snap)} - {""}
    out = []
    for other_coll, recs in others.items():
        for other in recs:
            if other["id"] in skip or other["id"] == rec["id"]:
                continue
            states = [other] + ([other["published"]] if isinstance(other.get("published"), dict) else [])
            if any(_ref_values(other_coll, s).get(coll, set()) & keys for s in states):
                out.append(f"{other_coll} {_label(other_coll, other)} ({other['id']})")
    return out


def delete_removed(pb: PB, plan: Plan, removed: list[dict], publish_id: str, when: str) -> tuple[int, list[str]]:
    """After a good publish and swap: delete the records that are gone from the site.

    Two kinds: (a) `removed`, the records this publish removed, and (b) older leftovers
    (published=null, pending=false, unpublish=false) that have at least one `versions`
    row, so they were live once. A record without any history is never touched.
    Each deleted record first gets a `versions` row {kind: "removed"} with its last
    published snapshot, so its history stays readable (versions keep coll and record
    as text). A record that another record still points at is kept, with a note.
    Returns (deleted count, notes). A failed delete is a note, never a failed publish."""
    todo: list[dict] = [dict(r) for r in removed]
    seen = {r["id"] for r in todo}
    for coll, recs in plan.raw.items():
        for r in recs:
            if r["id"] not in seen and r["id"] not in plan.ids and _gone(r):
                todo.append({"coll": coll, "id": r["id"], "snapshot": None, "label": _label(coll, r), "leftover": True})
                seen.add(r["id"])
    notes: list[str] = []
    if not todo:
        return 0, notes
    deleted = 0
    ids = {t["id"] for t in todo}
    others = {c: pb.list(c) for c in ("tiles", "works", "posts", "pages", "profile", "institutions")}
    for t in todo:
        coll, rid = t["coll"], t["id"]
        name = f"{coll} {t['label']} ({rid})"
        try:
            fresh = pb.get(coll, rid)
            if not _gone(fresh):
                continue  # changed again since the build: it stays
            history = pb.list(versions.COLLECTION, filter=f'coll = "{coll}" && record = "{rid}"', sort="-created")
            snap = t["snapshot"]
            if snap is None and not history:
                continue  # never live: not ours to delete
            refs = _referrers(others, coll, fresh, ids)
            if refs:
                notes.append(f"Kept {name}: still used by {', '.join(refs)}")
                continue
            if not (history and history[0].get("kind") == "removed"):
                if snap is None:
                    snap = history[0].get("snapshot")
                versions.record_removed(pb, coll, rid, t["label"], snap, publish_id, when)
            pb.delete(coll, rid)
            deleted += 1
        except Exception as exc:  # noqa: BLE001 - one bad record never stops the rest
            notes.append(f"Could not delete {name}: {type(exc).__name__}: {exc}")
    return deleted, notes


# ------------------------------------------------------------------ publish


PREVIEW_WAIT = 30.0  # seconds a publish waits for a running preview build (htb.preview)


def _wait_for_preview(root: Path, wait: float | None = None) -> None:
    """A preview build (site preview) shares web/.astro with the publish build. Wait for its
    lock (var/preview/.lock) to go, then refuse with swap.Locked. The caller already holds
    releases/.lock, and a preview checks that lock after it takes its own, so the two never build together."""
    import time

    deadline = time.monotonic() + (PREVIEW_WAIT if wait is None else wait)
    while swap.held(root / "var" / "preview"):
        if time.monotonic() >= deadline:
            raise swap.Locked("locked: a preview build is running; try again in a minute")
        time.sleep(0.5)


def publish(pb: PB, root: Path, *, builder: Builder | None = None,
            checks: tuple[str, ...] | list[str] = checks_mod.ALL, inventory: Path | None = None,
            cv: bool = True, fetch: bool = True, publish_id: str | None = None,
            rebuild_only: bool = False, only: set[str] | None = None,
            deploy: Deployer | None = None, stage: Stager | None = None,
            main: Target | None = None, main_skip: str = "", work: dict | None = None,
            ensure_admin: bool = False) -> PublishResult:
    """Publish all pending records. With rebuild_only, rebuild from published snapshots
    only (after a code change): pending records stay pending and nothing is committed.
    With only, publish just those pending record ids; the rest stay pending.
    deploy (cmd_publish: htb.publish.deploy.deploy, unless --no-deploy) uploads the checked
    release to the Worker before anything is committed; None skips the upload (tests). stage
    (cmd_publish: htb.publish.deploy.Staged) uploads during the checks and activates after
    them; deploy is the fallback when that fails. Both are for beta. main (cmd_publish: main_target())
    deploys the same release to the main Worker after beta, only when beta worked; None skips main,
    and `main_skip` says why in the log and the row. The urls check reads url-inventory.txt from
    this copy of the code (checks.REPO: the export of HEAD, htb.buildsrc), unless `inventory` is given.
    Progress (step, percent, log) goes into the `publishes` row (htb.publish.progress).
    work (cmd_publish: {} after a real deploy; None skips it): after a good publish, write the private
    work.json and copy it to oslo (htb.publish.work.publish_step(**work)); a failed copy is a warning."""
    root = Path(root)
    releases = root / "releases"
    started = pb_now()
    names = tuple(checks)
    row_id = publish_id or pb.create("publishes", {"started": started, "ok": False})["id"]
    steps = ["collect", *(["cv"] if cv else []), "build", *checks_mod.run_order(names), *(["deploy"] if deploy else []),
             *(["deploy_main"] if deploy and main else []), *([] if rebuild_only else ["commit"]), "swap"]
    prog = Progress(pb, row_id, steps)
    try:
        with swap.lock(releases, row_id):
            _wait_for_preview(root)
            if ensure_admin:
                prog.note(admin_build.ensure(root))
            return _publish(pb, releases, builder or astro_build, names,
                            Path(inventory or checks_mod.REPO / "url-inventory.txt"), cv, fetch, row_id, started,
                            prog, rebuild_only, only, deploy, stage, main if deploy else None, main_skip, work)
    except swap.Locked as exc:
        prog.failed("lock", str(exc), {"started": started, "finished": pb_now(), "ok": False,
                                       "checks": {"lock": [str(exc)]}})
        return PublishResult(False, "", [str(exc)], row_id)
    except Exception as exc:  # a crash outside the build (PocketBase down): record it, then raise
        msg = f"{type(exc).__name__}: {exc}"
        try:
            prog.failed(prog.step_key or "collect", msg,
                        {"finished": pb_now(), "ok": False, "checks": {"build": [msg]}})
        except Exception:  # noqa: BLE001 - PocketBase itself may be the problem
            pass
        raise


def _publish(pb: PB, releases: Path, builder: Builder, names: tuple[str, ...], inventory: Path,
             cv: bool, fetch: bool, row_id: str, started: str, prog: Progress,
             rebuild_only: bool = False, only: set[str] | None = None,
             deploy: Deployer | None = None, stage: Stager | None = None,
             main: Target | None = None, main_skip: str = "", work: dict | None = None) -> PublishResult:
    def refuse(lines: list[str]) -> PublishResult:
        prog.failed("only", "Refused: " + lines[0], {"started": started, "finished": pb_now(), "ok": False,
                                                       "checks": {"only": lines}})
        return PublishResult(False, "", [f"only: {m}" for m in lines], row_id)

    prog.step("collect")
    plan = collect(pb)
    added: list[dict] = []
    if rebuild_only:
        plan.ids, plan.changes = set(), []
    elif only is not None:
        missing = sorted(set(only) - plan.ids)
        if missing:
            return refuse([f"not pending: {', '.join(missing)}"])
        items = [{"coll": c, "rec": r} for c, recs in plan.raw.items() for r in recs]
        chosen = set(deps.closure_of(items, only))
        by_id = {c["id"]: c for c in plan.changes}
        refused = [
            f"removing {_name(by_id[b])} needs {', '.join(_name(by_id[a]) for a in refs)} in the same publish "
            "(they still use it)"
            for b, refs in deps.refusals_of(items, chosen)
        ]
        if refused:
            return refuse(refused)
        plan.ids = chosen
        plan.changes = [c for c in plan.changes if c["id"] in plan.ids]
        added = [c for c in plan.changes if c["id"] not in only]
    release = swap.new_release_dir(releases, datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S"))
    sha = buildsrc.commit()
    pb.update("publishes", row_id, {"started": started, "changes": plan.changes, "release": release.name,
                                    "ok": False, "finished": "", "kind": "publish", "commit": sha,
                                    "previous": (swap.current(releases) or Path("")).name})
    prog.note(f"{len(plan.changes)} change(s); release {release.name}")
    prog.note(f"Code: commit {sha[:7]}" if sha else "Code: the working tree (not an export of a commit)")
    if buildsrc.dirty_note():
        prog.note(buildsrc.dirty_note())
    cv_store = releases / ".cv"
    cv_new = releases / f".cv.new-{os.getpid()}"
    results: dict[str, list[str]] = {}
    ctx = checks_mod.Context(inventory=inventory)
    upload = None
    upload_main = None
    previous = {t: (swap.current(releases, t) or Path("")).name for t in swap.LINKS}
    targets: dict[str, dict] = {}

    def target(name: str, state: str, note: str = "") -> None:
        targets[name] = {"state": state, "release": release.name if state == "ok" else "",
                         "previous": previous[name], "note": note}

    def cancel_uploads() -> None:
        nonlocal upload, upload_main
        for up in (upload, upload_main):
            if up is not None:
                up.cancel()
        upload = upload_main = None

    def on_check(name: str, msgs: list[str] | None) -> None:
        if msgs is None:
            prog.step(name)
        else:
            done = f"skipped: {ctx.skipped[name]}" if name in ctx.skipped else "passed"
            prog.note(f"{LABELS[name]}: " + (f"failed ({len(msgs)})" if msgs else done))

    try:
        if cv:
            prog.step("cv")
            shutil.rmtree(cv_new, ignore_errors=True)
            if cv_store.is_dir():
                shutil.copytree(cv_store, cv_new)
            build_cv(plan, cv_new, fetch=fetch)
            for line in build_vcard(plan, cv_new, swap.current(releases)):
                prog.note(line)
        if fetch:
            # Unsplash tile links: looked up here with the key, so the build reads only the cache (htb.unsplash)
            try:
                from htb import unsplash

                for w in unsplash.resolve_tiles(effective(plan)["tiles"], key=web_env().get("HTB_UNSPLASH_KEY")):
                    prog.note(w)
            except Exception as exc:  # noqa: BLE001 - a lookup never fails the publish
                prog.note(f"Unsplash lookups skipped: {type(exc).__name__}: {exc}")
        prog.step("build")
        builder(release, plan)
        if sha and release.is_dir():
            (release / ".commit").write_text(sha + "\n", encoding="utf-8")  # never uploaded: deploy.ASSETS_IGNORE
        swap.link_now(release)  # /now.json for the checks (never uploaded: deploy.ASSETS_IGNORE)
        if cv:
            shutil.copytree(cv_new, release / "general", dirs_exist_ok=True)
        ctx.works = effective(plan)["works"]
        try:
            if deploy and stage is not None:
                try:  # beta early upload runs during checks; main uploads only after checks pass
                    upload = stage.start(release)
                except Exception as exc:  # noqa: BLE001 - the full upload after the checks still runs
                    prog.note(f"Early upload did not start: {type(exc).__name__}: {exc}")
            results = checks_mod.run_all(release, ctx, names, on_check)
        except BaseException:  # Ctrl-C or a crash: never leave wrangler uploading
            cancel_uploads()
            raise
    except Exception as exc:  # noqa: BLE001 - a crash anywhere fails the publish
        results["build"] = [f"{type(exc).__name__}: {exc}"]

    failed = [f"{name}: {msg}" for name, msgs in results.items() for msg in msgs]
    deployed = main_deployed = False
    if not failed and deploy:
        prog.step("deploy")
        try:
            prog.note(f"Uploaded: {_go_live(release, deploy, stage, upload, prog)}")
            deployed = True
            target("beta", "ok")
        except Exception as exc:  # noqa: BLE001 - the Worker keeps the release before
            results["deploy"] = [f"{type(exc).__name__}: {exc}"]
            failed = [f"deploy: {results['deploy'][0]}"]
            target("beta", "failed", results["deploy"][0])
        upload = None
        if main is not None and deployed:
            prog.step("deploy_main")
            try:
                prog.note(f"Uploaded to main: {_go_live(release, main.deploy, main.stage, upload_main, prog)}")
                main_deployed = True
                target("main", "ok")
            except Exception as exc:  # noqa: BLE001 - partial: beta is live, main keeps the release before
                msg = f"{type(exc).__name__}: {exc}"
                target("main", "failed", msg)
                prog.note(f"Main site not updated (beta is): {msg}. It keeps release {previous['main'] or '(none)'}; "
                          "try again with Promote beta to main (site promote)")
            upload_main = None
        elif main is not None:
            target("main", "skipped", "beta failed")
        cancel_uploads()
    else:
        cancel_uploads()
    if deploy and main is None:
        target("main", "skipped", main_skip or "not asked")
        if main_skip:
            prog.note(f"Main site: skipped ({main_skip})")
    removed: list[dict] = []
    if not failed and not rebuild_only:
        prog.step("commit")
        when = pb_now()
        try:
            written = commit(pb, plan, when, removed)
        except Exception as exc:  # noqa: BLE001
            results["commit"] = [f"{type(exc).__name__}: {exc} (some records may be published; publish again)"]
            failed = [f"commit: {results['commit'][0]}"]
        else:
            try:  # history only: a failure here leaves the publish itself good
                prog.note(f"Version history: {versions.record(pb, written, row_id, when)} snapshot(s) stored")
            except Exception as exc:  # noqa: BLE001
                prog.note(f"Version history not stored: {type(exc).__name__}: {exc}")

    warnings = list(ctx.warnings)
    recorded = results | ({"warnings": warnings} if warnings else {}) \
        | ({"skipped": [f"{k}: {v}" for k, v in ctx.skipped.items()]} if ctx.skipped else {})
    if failed and deployed:
        _undeploy(deploy, releases, prog, "beta")
        if main_deployed:
            _undeploy(main.deploy, releases, prog, "main")
        for name in ("beta", "main"):
            if targets.get(name, {}).get("state") == "ok":
                target(name, "failed", "uploaded, then put back: the publish failed after the upload")
    if failed:
        shutil.rmtree(release, ignore_errors=True)
        shutil.rmtree(cv_new, ignore_errors=True)
        bad = next(name for name, msgs in results.items() if msgs)
        at = prog.step_key if bad == "build" else bad  # a crash fails the step that was running
        prog.failed(at, f"Failed: {LABELS.get(at, at)}: {results[bad][0]}",
                    {"finished": pb_now(), "ok": False, "checks": recorded, "targets": targets})
        return PublishResult(False, release.name, failed, row_id, plan.changes, warnings, added, targets)

    prog.step("swap")
    linked = swap.dedupe_against(release, swap.current(releases, "beta"))
    if linked:
        prog.note(f"Release deduplicated: {linked} unchanged file(s) hard-linked")
    swap.point_current(releases, release, "beta")
    if main_deployed:
        swap.point_current(releases, release, "main")
    if cv:
        cv_old = releases / f".cv.old-{os.getpid()}"
        shutil.rmtree(cv_old, ignore_errors=True)
        try:
            if cv_store.exists():
                os.replace(cv_store, cv_old)
            os.replace(cv_new, cv_store)
        except BaseException:
            if cv_old.exists() and not cv_store.exists():
                os.replace(cv_old, cv_store)
            raise
        finally:
            shutil.rmtree(cv_old, ignore_errors=True)
    swap.prune(releases)
    _prune_logs(releases)
    if not rebuild_only:
        try:  # cleanup only: a failure here leaves the publish itself good
            deleted, notes = delete_removed(pb, plan, removed, row_id, when)
            for line in notes:
                prog.note(line)
            prog.note(f"Removed records deleted: {deleted}")
        except Exception as exc:  # noqa: BLE001
            prog.note(f"Removed records not deleted: {type(exc).__name__}: {exc}")
    if work is not None:
        # the Working hours day plan's input (docs/plans/done/2026-12-07-work-dayplan.md); never fails the publish
        note, warn = work_mod.publish_step(releases, effective(plan), pb_now(), **work)
        if note:
            prog.note(note)
        if warn:
            prog.note(f"Warning: {warn}")
            warnings.append(warn)
            recorded["warnings"] = warnings
    res = PublishResult(True, release.name, [], row_id, plan.changes, warnings, added, targets)
    text = "Published"
    if res.partial:
        text = "Published to beta only: the main site upload failed (see above)"
    elif main_deployed:
        text = "Published to beta and the main site"
    prog.done({"finished": pb_now(), "ok": True, "checks": recorded, "targets": targets}, text)
    return res


def _go_live(release: Path, deploy: Deployer, stage: Stager | None, upload, prog: Progress) -> str:
    """Make the release live: activate the early upload, else (or when that fails) deploy it."""
    if upload is not None:
        try:
            return stage.activate(upload.wait(), release, note=prog.note)
        except Exception as exc:  # noqa: BLE001 - the full upload below still runs
            prog.note(f"Early upload not used ({type(exc).__name__}: {exc}); uploading the release again")
        finally:
            upload.cancel()
    return deploy(release, note=prog.note)


def _undeploy(deploy: Deployer, releases: Path, prog: Progress, target: str = "beta") -> None:
    """After a failure that followed a good upload: upload the release current-<target> names again,
    so the Worker matches the records. Best effort: a failure is a log line."""
    site = "The main Worker" if target == "main" else "The Worker"
    live = swap.current(releases, target)
    if live is None or not live.is_dir():
        prog.note(f"{site} keeps the new release: no release before it to upload")
        return
    try:
        prog.note(f"Upload of the release before ({live.name}{', main' if target == 'main' else ''}): "
                  f"{deploy(live, note=prog.note)}")
    except Exception as exc:  # noqa: BLE001
        prog.note(f"Upload of the release before failed: {type(exc).__name__}: {exc}; "
                  f"{site.lower()} serves the new release until the next publish")


# ------------------------------------------------------------------ CLI


def main_target(beta_only: bool = False) -> tuple[Target | None, str]:
    """The main deploy pair for a real publish, or None and the reason it is skipped:
    --beta-only, or HTB_MAIN_ENABLED not set (until switch day)."""
    if beta_only:
        return None, "beta only (--beta-only)"
    if not deploy_mod.main_enabled():
        return None, f"main is off ({deploy_mod.MAIN_FLAG} is not set)"
    return Target(deploy_mod.deployer("main"), deploy_mod.Staged("main")), ""


def register(sub) -> None:
    p = sub.add_parser("publish", help="build all saved changes, check them, and deploy them to beta, then main")
    p.add_argument("--publish-id", help="publishes record to fill in (the Publish page creates it)")
    p.add_argument("--no-fetch", action="store_true", help="CV: do not ask doi.org for missing BibTeX")
    p.add_argument("--rebuild-only", action="store_true",
                   help="rebuild from published content only (after a code change); pending changes stay pending")
    p.add_argument("--no-deploy", action="store_true",
                   help="do not upload to the Cloudflare Worker (local tests only: the site stays as it was)")
    p.add_argument("--beta-only", action="store_true",
                   help="deploy to beta.htunteza.com only; the main site keeps its release (site promote later)")
    p.add_argument("--only", metavar="ID[,ID...]",
                   help="publish only these pending record ids plus the pending records they need; "
                        "every other pending record stays pending")
    p.add_argument("--skip", action="append", choices=checks_mod.ALL, default=[], metavar="CHECK",
                   help=f"skip a check (debugging only): {', '.join(checks_mod.ALL)}")
    p.set_defaults(func=cmd_publish, from_commit=True)


def cmd_publish(pb: PB, args, out) -> None:
    from htb.cli.common import CLIError

    names = tuple(n for n in checks_mod.ALL if n not in args.skip)
    only = {i.strip() for i in args.only.split(",") if i.strip()} if args.only else None
    if args.only is not None and not only:
        raise CLIError("--only needs at least one record id")
    if only and args.rebuild_only:
        raise CLIError("--only and --rebuild-only do not go together")
    no_deploy = getattr(args, "no_deploy", False)
    ensure_admin = os.environ.get("HTB_ADMIN_BUILD", "1") != "0"
    main, skip = (None, "") if no_deploy else main_target(getattr(args, "beta_only", False))
    res = publish(pb, ROOT, checks=names, fetch=not args.no_fetch, publish_id=args.publish_id,
                  rebuild_only=args.rebuild_only, only=only,
                  deploy=None if no_deploy else deploy_mod.deploy,
                  stage=None if no_deploy else deploy_mod.Staged(), main=main, main_skip=skip,
                  work=None if no_deploy else {}, ensure_admin=ensure_admin)
    for c in res.added:
        out.write(f"added (needed): {_name(c)}\n")
    out.write(f"{len(res.changes)} change(s); release {res.release or '-'}; publishes {res.publish_id}\n")
    for w in res.warnings:
        out.write(f"warning: {w}\n")
    if not res.ok:
        raise CLIError("publish failed; the sites are unchanged:\n  " + "\n  ".join(res.failed))
    out.write(("rebuilt" if args.rebuild_only else "published") + ": releases/current-beta -> " + res.release
              + ("" if no_deploy else " (uploaded to beta)") + "\n")
    report_main(res, out)


def report_main(res: PublishResult, out) -> None:
    """The main site's line after a good publish; a partial failure exits 1 (CLIError)."""
    from htb.cli.common import CLIError

    m = res.targets.get("main")
    if not m:
        return
    if m["state"] == "ok":
        out.write(f"main: releases/current-main -> {res.release}\n")
    elif res.partial:
        raise CLIError(f"partial: beta shows release {res.release}, but the main site upload failed and it keeps "
                       f"{m['previous'] or 'no release'}: {res.partial}\n  Try again: site promote")
    else:
        out.write(f"main: skipped ({m['note']})\n")


def main(argv: list[str] | None = None) -> int:
    from htb.cli.__main__ import main as cli

    return cli(["publish", *(sys.argv[1:] if argv is None else argv)])


if __name__ == "__main__":
    sys.exit(main())
