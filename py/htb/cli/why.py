"""site why <id>: why an item is not on the site (or not as the owner expects). Read-only.

    site why <id> [--json] [--all]

Streamline 2026-12-08 (audit C Q3, scenario S10): the causes the owner had to check by hand on six
screens, in the order that explains most: the first cause that applies is the answer (--all lists
every cause). The admin's "Why not on the site?" button runs `site why <id> --json` through
GET /api/why/<id> (pb_hooks/why.pb.js).

Causes, first to last (code: what it checks):
  missing      no item with this id in any content collection
  leaving      marked Leaving: it goes off the site at the next publish
  new          never published (with "Publish at": when it is due)
  changed      saved changes not published yet, or unticked at the last publish (with "Publish at")
  private      a private post: its own page, but no list shows it
  language     its language is off in Settings › Languages
  not-placed   a tile on no board (its slot is hidden)
  starts       a tile whose start date is still to come
  ended        a tile whose end date has passed
  waiting      a tile that waits for the tile before it to end
  beta-only    published after the release the main site shows (beta only, or the main upload failed)
  not-built    the page is not in the main site's release
  data-age     a live tile whose data part in now.json is old (or failed), or citations older than 13 h
  work-copy    the working hours copy to the data server failed at the last publish that wrote one
  live         none of the above: it is in the release; the browser may keep an old copy for a minute

Inputs: the record (PB, read-only), the published settings, releases/ and var/ under the data root
(HTB_ROOT, else this checkout), the newest `publishes` rows.
"""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

from htb.publish import checks

from .common import CLIError
from .status import COLLECTIONS

# now.json part of each live tile type (lib/live-dot.ts and the feed tiles) and its age limit
LIVE_PART = {
    "Listening": "listening", "Watching": "watching", "Reading": "reading", "Photos": "photos", "TopArtist": "top_artists",
    "WorkHours": "work", "Climates": "climate", "AirToday": "air", "LightsOut": "f1", "MlbTeam": "mlb",
    "NewPaper": "research", "Bots": "bots", "PhotoReach": "photo_reach", "Aurora": "aurora",
}
HOUR = timedelta(hours=1)
_LIMITS_DATA = json.loads((Path(__file__).resolve().parents[3] / "web/src/lib/now-limits.json").read_text(encoding="utf-8"))
PART_LIMIT = {k: h * HOUR for k, h in _LIMITS_DATA["sections"].items()}
DEFAULT_LIMIT = _LIMITS_DATA.get("default_hours", 24) * HOUR
CITATION_TILES = {"CitedBy", "CiteYears", "NextH", "FeaturedPaper", "Authorship", "Collab"}
RELEASE = "%Y%m%d-%H%M%S"


def _utc(s: str | None) -> datetime | None:
    if not s:
        return None
    try:
        d = datetime.fromisoformat(str(s).replace(" ", "T").replace("Z", "+00:00"))
    except ValueError:
        return None
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


def _day(d: datetime) -> str:
    return d.astimezone(timezone(timedelta(hours=7))).strftime("%-d %b %Y, %H:%M") + " (Bangkok time)"


def find(pb, rid: str, coll: str | None = None) -> tuple[str, dict] | None:
    if coll and coll in COLLECTIONS:
        try:
            return coll, pb.get(coll, rid)
        except Exception:  # noqa: BLE001 - fall back to scan if not found
            pass
    for c in COLLECTIONS:
        hits = pb.list(c, filter=f'id = "{rid}"')
        if hits:
            return c, hits[0]
    return None


def language_on(settings: dict, lang: str) -> bool:
    """A language is on: its entry in settings.data.languages, else (Burmese) the older burmese_enabled."""
    if not lang or lang == "en":
        return True
    for entry in settings.get("languages") or []:
        if isinstance(entry, dict) and entry.get("id") == lang:
            return bool(entry.get("enabled"))
    return bool(settings.get("burmese_enabled")) if lang == "mm" else True


def label(coll: str, r: dict) -> str:
    snap = r.get("published") or {}
    for k in ("title", "url", "path", "name"):
        if r.get(k) or snap.get(k):
            return str(r.get(k) or snap.get(k))
    if coll == "tiles":
        return f"{r.get('type') or snap.get('type')} tile"
    return f"{coll} {r['id']}"


def _release_time(name: str) -> datetime | None:
    try:
        return datetime.strptime(name, RELEASE).replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def causes(coll: str, r: dict, *, settings: dict, root: Path, all_tiles: list[dict], publishes: list[dict],
           now: datetime | None = None, main_enabled: bool = True) -> list[dict]:
    """Every cause that applies, first to last (see the module docstring). Pure on its inputs."""
    now = now or datetime.now(timezone.utc)
    out: list[dict] = []
    add = lambda code, text: out.append({"code": code, "text": text})  # noqa: E731
    snap = r.get("published")
    shown = snap if isinstance(snap, dict) else {}
    at = _utc(r.get("publish_at"))
    when = f" It is scheduled for {_day(at)}." if at and at > now else ""

    if r.get("unpublish"):
        add("leaving", "It is marked Leaving: it goes off the site when you publish.")
    if snap is None:
        add("new", "It is new and not published yet." + (when or " Publish it on the Publish screen."))
    elif r.get("pending"):
        add("changed", "It has saved changes that are not published yet, or that were unticked when you last published."
            + (when or " The site shows the version published " + _day(_utc(r.get("published_at")) or now) + "."))

    # the site shows the published snapshot: judge that (the working copy when nothing is published)
    s = shown or r
    if coll == "posts" and s.get("private"):
        add("private", "It is a private post: it has its own page, but no list shows it.")
    lang = s.get("lang") or ""
    if lang and not language_on(settings, lang):
        add("language", f"Its language ({lang}) is off. Turn it on in Settings › Languages.")
    if coll == "tiles":
        layout = s.get("layout") or {}
        name = s.get("layout_name") or ""
        slots = [layout.get(name)] if name else list(layout.values())
        if layout and slots and all(isinstance(x, dict) and x.get("hidden") for x in slots if x):
            add("not-placed", "The tile is on no board. Open the Board and place it.")
        start = _utc(s.get("show_from"))
        end = _utc(s.get("show_until"))
        if start and start > now:
            add("starts", f"Its start date is {_day(start)}. It shows from then.")
        if end and end <= now:
            add("ended", f"Its end date ({_day(end)}) has passed. The tile after it, if any, shows instead.")
        pred = next((t for t in all_tiles if (t.get("published") or {}).get("successor") == r["id"]), None)
        if pred:
            pend = _utc((pred.get("published") or {}).get("show_until"))
            if not pend or pend > now:
                add("waiting", f"It waits for the tile before it ({(pred.get('published') or {}).get('type')}) to end"
                    + (f" on {_day(pend)}." if pend else ". That tile has no end date."))

    releases = root / "releases"
    main_link = releases / ("current-main" if main_enabled else "current-beta")
    main_rel = main_link.resolve().name if main_link.exists() else ""
    pub_at = _utc(r.get("published_at"))
    rel_at = _release_time(main_rel)
    if snap is not None and pub_at and rel_at and pub_at > rel_at + timedelta(seconds=5):
        beta = (releases / "current-beta").resolve().name if (releases / "current-beta").exists() else ""
        add("beta-only", f"It was published {_day(pub_at)}, after release {main_rel}, which the main site shows"
            + (f" (beta shows {beta})" if beta and beta != main_rel else "") + ". Use Send to main site.")
    url = s.get("url") if coll in ("posts", "works", "pages") else ""
    if snap is not None and url and main_rel and not (releases / main_rel / url.lstrip("/") / "index.html").is_file():
        add("not-built", f"The page {url} is not in release {main_rel}. Publish again; if it stays missing, ask an agent.")

    if coll == "tiles":
        t = s.get("type") or ""
        part = LIVE_PART.get(t)
        var = root / "var"
        if part:
            try:
                sec = (json.loads((var / "now.json").read_text(encoding="utf-8")) or {}).get(part) or {}
            except (OSError, ValueError):
                sec = {}
            got = _utc(sec.get("fetched_at"))
            limit = PART_LIMIT.get(part, DEFAULT_LIMIT)
            if sec and (sec.get("ok") is False or not got or now - got > limit):
                add("data-age", f"Its live data ({part}) is " + ("failing" if sec.get("ok") is False else
                    f"{int((now - got).total_seconds() // 3600)} h old" if got else "without a time")
                    + ". The tile shows the last good value.")
        if t in CITATION_TILES:
            try:
                got = _utc(json.loads((var / "openalex.json").read_text(encoding="utf-8")).get("updated_at"))
            except (OSError, ValueError):
                got = None
            if got and now - got > 13 * HOUR:
                add("data-age", f"The citation counts are {int((now - got).total_seconds() // 3600)} h old. They come every 6 hours; publish after they come.")
    if coll == "settings":
        for p in publishes:
            line = next((x.get("text", "") for x in reversed(p.get("log") or []) if "work.json" in str(x.get("text", ""))), "")
            if line:
                if "not copied" in line or "not written" in line:
                    add("work-copy", f"The working hours copy failed when you last published: {line}. Publish again.")
                break
    if not out:
        add("live", f"It is in release {main_rel or 'none'}. If you do not see it, reload the page: a browser can keep a page for a minute.")
    return out


def register(sub) -> None:
    p = sub.add_parser("why", help="why an item is not on the site (read-only)")
    p.add_argument("id")
    p.add_argument("--coll", help="collection name hint (skips 12-collection scan)")
    p.add_argument("--json", action="store_true")
    p.add_argument("--all", action="store_true", help="every cause, not only the first")
    p.set_defaults(func=cmd_why)


def cmd_why(pb, args, out) -> None:
    from htb.publish import deploy

    hit = find(pb, args.id, getattr(args, "coll", None))
    if hit is None:
        res = {"id": args.id, "coll": "", "label": "", "causes": [{"code": "missing", "text": "No item has this ID."}]}
    else:
        coll, r = hit
        settings = ((pb.list("settings", sort="created")[:1] or [{}])[0].get("published") or {}).get("data") or {}
        tiles = pb.list("tiles") if coll == "tiles" else []
        pubs = pb.list("publishes", filter="finished != ''", sort="-created")[:20] if coll == "settings" else []
        try:
            main_on = deploy.main_enabled()
        except Exception:  # noqa: BLE001 - no web.env: judge by the links on disk
            main_on = (checks.ROOT / "releases" / "current-main").exists()
        res = {"id": r["id"], "coll": coll, "label": label(coll, r),
               "causes": causes(coll, r, settings=settings, root=checks.ROOT, all_tiles=tiles, publishes=pubs, main_enabled=main_on)}
    if not args.all:
        res["causes"] = res["causes"][:1]
    if args.json:
        out.write(json.dumps(res) + "\n")
        return
    out.write(f"{res['coll'] or '?'} {res['id']}" + (f" ({res['label']})" if res["label"] else "") + "\n")
    for c in res["causes"]:
        out.write(f"  {c['code']}: {c['text']}\n")


__all__ = ["CLIError", "causes", "language_on"]
