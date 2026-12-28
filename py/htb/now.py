"""now.json: the live tile data, fetched by a server job (roadmap Q5 / Q13).

The browser never holds an API key. This job fetches the live sources and writes one
small, read-only file; the home tiles (Listening, Watching, Reading, Photos and the
random Unsplash Photo, Top artist) read only that file.

    python now.py --env secrets/web.env --file public/now.json --only listening   every 5 minutes
    python now.py ... --only watching,reading,photos,top_artists                   hourly
    python now.py ... --only aurora                                                 every 15 minutes
    python now.py ... --only holidays                                               daily

Since 2026-12-03 this file runs on oslo as a standalone script (main() below, httpx only;
ops/oslo-now/deploy.sh copies it, timers ops/oslo-now/htb-now-*.timer) and
now.htunteza.com/now.json serves the result. fib mirrors that file into var/now.json
(ops/now_mirror.sh) and fetches nothing.

File: --file. On fib, htb.now_common.now_file() is the mirror: $HTB_NOW_FILE, default <project>/var/now.json.
Keys: the --env file (oslo secrets/web.env): HTB_SIMKL_CLIENT_ID, HTB_SIMKL_TOKEN,
HTB_UNSPLASH_KEY, HTB_ABS_TOKEN (Audiobookshelf API key of the owner's user). They are never
printed and never written to the file. The same file may set non-secret paths: HTB_KOITO_API
(default http://127.0.0.1:3004), HTB_ABS_URL (default http://127.0.0.1:13378), HTB_CWA_APP_DB,
HTB_CWA_LIBRARY_DB (Calibre-Web-Automated app.db and metadata.db, read only) and HTB_CWA_USERS
(the CWA users whose books count, default "athene1,Finer").

Shape (only the fields the tiles render):

    {"version": 1, "updated_at": "...",
     "listening": {"ok": true, "fetched_at": "...", "tried_at": "...",
                   "data": {"track", "artist", "now_playing", "href", "at"?}},
     "watching":  {..., "data": {"items": [{"href", "image", "alt", "title", "meta", "at"}]}},
     "reading":   {..., "data": {"items": [{..., "source": "anilist" | "book" | "audiobook", "at"}],
                                  "sources": {"anilist": {"ok", "fetched_at"}, "book": {...}, "audiobook": {...}}}},
     "photos":    {..., "data": {"items": [{"raw", "href", "alt", "date", "width", "height", "loc"}]}},
     "top_artists": {..., "data": {"source": "koito" | "listenbrainz", "href",
                                   "week" | "month" | "year": [{"name", "count", "href", "image"?}]}},
     "aurora":    {..., "data": {"likely", "kp", "dark", "cloud", "place"}},
     tiles B (2026-12-05, plan docs/plans/done/2026-12-05-tiles-b.md), from the oslo feeds files:
     "climate":   {..., "data": {"bangkok": {"t", "cond"}, "trondheim": {"t", "cond"}, "gap"}},
     "air":       {..., "data": {"Asia/Bangkok" | "Europe/Oslo": {"aqi", "band", "pol", "at"}}},
     "fx":        {..., "data": {"rate", "week", "pct", "dir", "date"}},
     "f1":        {..., "data": {"race", "season", "round", "sessions": [{"k", "t"}], "state", "next", "gap_days"}},
     "mlb":       {..., "data": {"season", "phase", "spring", "opening", "spring_days", "opening_days", "teams": {<abbr>: {"w", "l", "rank", "div", "gb", "last"?: {"opp", "us", "them", "home", "date", "res"}}}}},
     "research":  {..., "data": {"title", "url", "source", "date"}},
     "bots":      {..., "data": {"week", "days", "more"}},
     and from the Unsplash API (hourly): "photo_reach": {..., "data": {"views", "downloads", "views_s", "downloads_s", "href"}}}

     now.json v2 (2026-12-06, plan docs/plans/done/2026-12-06-weather-ducks.md), for the current city of Based in:
     "place":     {..., "data": {"city", "zone", "lat", "lon", "since"}},
     "weather":   {..., "data": {"city", "t", "cond", "day", "sunrise", "sunset", "wind", "light", "light_date"}},
     "aurora" only while the current latitude is AURORA_MIN_LAT or more (else the run removes it).

     Working hours drum (2026-12-07, plan docs/plans/done/2026-12-07-workhours-drum.md):
     weather "light": 24 numbers, today's mean shortwave radiation (W/m2) of each hour [h, h+1) in the
     place zone (Open-Meteo hourly shortwave_radiation, forecast_days=2: the value at h+1 is the mean of
     the hour before it); "light_date": that date. Both are left out when Open-Meteo gives no hours.
     "holidays":  {..., "data": {"country": "TH" | "NO", "data": [{"date", "name"}]}}, the public holidays
     of the current place's country from today for 60 days (HOLIDAY_CALENDARS: Asia/Bangkok -> Google
     calendar en.th, Europe/Oslo -> en.norwegian; only events whose DESCRIPTION starts with "Public
     holiday"). Another zone: ok=false (the site then checks the country and uses none).

     Working hours day plan (2026-12-07, plan docs/plans/done/2026-12-07-work-dayplan.md; replaces the two above for
     the site, which keeps them only for older releases): "work": {..., "data": {"texts", "hours", "days": [
     yesterday, today, tomorrow]}}, each day {date, weekday, zone, city, country, kind, work, brk, away, holiday,
     light, rise, set, next} (DayPlan; inputs: the private work.json, HTB_WORK_FILE; the holiday cache,
     --holiday-cache, filled by the daily holidays run for every Based in country; Open-Meteo light by date).

    python now.py ... --only feeds                                                  every 10 minutes
    (feeds = climate,air,fx,f1,mlb,research,bots,place,weather,work; HTB_FEEDS_DIR, default ~/feeds; fetched_at
    is the time of the oldest source file, and a file older than FEEDS_MAX_H makes the section ok=false)

Place (2026-12-06): each run that writes place, weather, aurora or holidays fetches the site's /data/place.json
(HTB_PLACE_URL; Based in with coordinates, web/src/lib/based-in.ts placeFile) and keeps the last good
copy (--place-cache, on oslo cache/place.json). A failed fetch uses that copy; no copy: PLACE_SEED (the
admin's starting value). place_at resolves the current place with the rule of based-in.ts: a move
counts from midnight in the zone before it. Weather: Open-Meteo by the city's coordinates (temperature,
WMO code as wmo_word, wind speed in m/s (left out when missing), today's sunrise and sunset in the city; `day` = between them).

Aurora (2026-12-05, docs/plans/done/2026-12-05-name-duck-holidays.md): are the northern lights likely
tonight in the current city (2026-12-06: from place.json; only at AURORA_MIN_LAT or more)?
2026-12-11: no own fetch and no own rule. The feeds collector aurora_cache.py (every 15 minutes, for the
place in this file's `place` section) writes ~/feeds/aurora/aurora.json with the one aurora verdict
that the Glance page also shows; `likely` here = the file's `likely` (verdict level "good": dark now,
cloud now < 60 %, and Kp now >= 4 or a solar wind storm). `kp`, `cloud`, `dark` are the file's live
values (`kp` may be null). A file older than FEEDS_MAX_H["aurora"], or a current city more than
AURORA_NEAR_KM from the file's place, fails the section. A failed section is ok=false and its `likely` false, never true.
The Name tile shows the aurora duck then.

`at` (2026-12-04, decisions "Red dot"): the time of the activity, ISO UTC. Listening: the time the
last song was played (Koito `time`, ListenBrainz `listened_at`; none while a song plays: then
`now_playing` and `fetched_at` tell); Watching: Simkl `last_watched_at`; Reading: each source's own time. The tiles show their
red dot only while the activity is recent (web/src/lib/live-dot.ts).

Reading merges AniList manga, the books in progress on Calibre-Web-Automated (CWA) and the
audiobooks in progress on Audiobookshelf (ABS) into one list, newest activity first. Each source
keeps its own last good items: when one source fails, its old items stay in the list and
data.sources names it with ok=false. (Until 2026-12-04 the audiobooks were a separate
`audiobook` section for a separate tile; the next write drops that section.)

Covers: now.json carries only public https URLs. A book or audiobook has no public cover on its
own server, so CoverCache.cover() looks it up once (Open Library by ISBN, Open Library search, Google
Books), checks that the URL returns a real image (not a 1 x 1 placeholder) and caches the
answer in a cache file (--cache; on oslo cache/covers.json, outside the served folder). No cover found: the item has image "", and the
tiles draw it as a text row, never a placeholder image.

A failed source sets ok=false and keeps its last good `data` and `fetched_at`; `tried_at`
is the last attempt. The write is atomic (tmp file + rename) under a lock file, so the two
timers never lose each other's sections.
"""

from __future__ import annotations

import fcntl
import json
import os
import re
import sqlite3
import struct
import sys
import tempfile
from collections.abc import Callable
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import httpx

# the Based in rule, shared with fib's publish path; on oslo now_common.py sits next to this file
if __package__:
    from .now_common import DEFAULT_PLACE, YMD_RE, ZONES, _place, _zone_ok, day_in, place_at
else:
    from now_common import DEFAULT_PLACE, YMD_RE, ZONES, _place, _zone_ok, day_in, place_at

VERSION = 2  # 2026-12-06: sections place and weather; aurora only in the north
SECTIONS = ("listening", "watching", "reading", "photos", "top_artists", "aurora", "place", "weather",
            "climate", "air", "fx", "f1", "mlb", "research", "bots", "photo_reach", "holidays", "work")
# Tiles B (2026-12-05): the sections built from the local feeds files on oslo (--only feeds)
FEEDS_SECTIONS = ("climate", "air", "fx", "f1", "mlb", "research", "bots")
# --only feeds (the 10-minute unit) also writes the place and its weather (2026-12-06) and the Working
# hours day plan (2026-12-07, section `work`)
FEEDS_ALIAS = (*FEEDS_SECTIONS, "place", "weather", "work")
# the sections that need the current place (place.json is fetched only for these)
PLACE_SECTIONS = ("place", "weather", "aurora", "holidays")
FEEDS_DIR = Path.home() / "feeds"  # HTB_FEEDS_DIR in the env file overrides it
_LIMITS_FILES = (Path(__file__).with_name("now-limits.json"),
                  Path(__file__).resolve().parents[2] / "web" / "src" / "lib" / "now-limits.json")
_LIMITS_DOC = next((json.loads(p.read_text(encoding="utf-8")) for p in _LIMITS_FILES if p.is_file()), {})
_LIMITS_SECS = _LIMITS_DOC.get("sections") or {}
# a feeds section is ok only while its oldest source file is younger than this (hours); single source: web/src/lib/now-limits.json
FEEDS_MAX_H = {
    k: int(_LIMITS_SECS.get(k, d))
    for k, d in (("aurora", 1), ("climate", 3), ("air", 3), ("fx", 48), ("f1", 48), ("mlb", 24), ("research", 48), ("bots", 48))
}

_OWNER_FILES = (Path(__file__).with_name("owner.json"),
                Path(__file__).resolve().parents[2] / "web" / "src" / "lib" / "owner.json")
_OWNER = next((json.loads(p.read_text(encoding="utf-8")) for p in _OWNER_FILES if p.is_file()), {})

KOITO = str(_OWNER.get("koito") or "https://music.htunteza.com").rstrip("/")
LB_USER = "fibrili"
ANILIST_USER = str(_OWNER.get("anilist") or "https://anilist.co/user/finer/").rstrip("/").split("/")[-1]
UNSPLASH_USER = str(_OWNER.get("unsplash") or "finerbrighterlighter")
COVERS_MAX = 10  # the largest Watching / Reading count (desktop large)
PHOTOS_MAX = 30  # lib/unsplash-pick.ts PICKS_MAX
TIMEOUT = 15.0
KOITO_API = "http://127.0.0.1:3004"  # Koito on oslo, local (no internet needed)
ABS_URL = "http://127.0.0.1:13378"  # Audiobookshelf on oslo, local
CWA_HOME = Path.home() / "containers" / "calibre-web-automated"
CWA_USERS = "athene1,Finer"
TOP_MAX = 5  # Top artist: up to 5 per period
PLACE_URL = "https://htunteza.com/data/place.json"  # HTB_PLACE_URL overrides (a beta or a local build)
# no place.json and no good copy yet: single source web/src/lib/zones.json (shipped by deploy.sh)
PLACE_SEED = {**DEFAULT_PLACE, "moves": [dict(ZONES["seed_move"])]}
AURORA_MIN_LAT = float(ZONES.get("aurora_min_lat", 55.0))  # the aurora section exists only while the current city is this far north
OPEN_METEO = "https://api.open-meteo.com/v1/forecast"
AURORA_NEAR_KM = 50  # the feeds file's cloud value counts for a city this close to its place (it follows place; differs only right after a move)


def _iso(t: datetime | None = None) -> str:
    return (t or datetime.now(timezone.utc)).strftime("%Y-%m-%dT%H:%M:%SZ")


# ---------------------------------------------------------------- Listening


def _koito(c: httpx.Client, base: str = KOITO, href: str | None = None) -> dict | None:
    link = (href or base).rstrip("/")

    def play(track: dict | None, playing: bool, at: str | None) -> dict | None:
        if not track or not track.get("title"):
            return None
        artists = ", ".join(a.get("name", "") for a in track.get("artists") or [] if a.get("name"))
        out = {"track": track["title"], "artist": artists, "now_playing": playing, "href": link}
        return {**out, "at": at} if at else out

    now = c.get(f"{base}/apis/web/v1/now-playing").raise_for_status().json()
    if now.get("currently_playing"):
        return play(now.get("track"), True, None)
    items = c.get(f"{base}/apis/web/v1/listens", params={"period": "all_time", "limit": 1}).raise_for_status().json()
    last = ((items or {}).get("items") or [{}])[0]
    return play(last.get("track"), False, last.get("time") if isinstance(last.get("time"), str) else None)


def _listenbrainz(c: httpx.Client, user: str = LB_USER) -> dict | None:
    def play(listen: dict | None, playing: bool) -> dict | None:
        m = (listen or {}).get("track_metadata") or {}
        if not m.get("track_name"):
            return None
        out = {"track": m["track_name"], "artist": m.get("artist_name") or "", "now_playing": playing,
               "href": f"https://listenbrainz.org/user/{user}/"}
        when = (listen or {}).get("listened_at")
        if not playing and isinstance(when, (int, float)) and when > 0:
            out["at"] = _iso(datetime.fromtimestamp(int(when), timezone.utc))
        return out

    base = f"https://api.listenbrainz.org/1/user/{user}"
    playing = (c.get(f"{base}/playing-now").raise_for_status().json().get("payload") or {}).get("listens") or []
    if playing:
        return play(playing[0], True)
    last = (c.get(f"{base}/listens", params={"count": 1}).raise_for_status().json().get("payload") or {}).get("listens") or []
    return play(last[0] if last else None, False)


def listening(c: httpx.Client, env: dict[str, str]) -> dict:
    """The last song: Koito first (preferring local HTB_KOITO_API when set), then ListenBrainz."""
    errors = []
    koito_api = (env.get("HTB_KOITO_API") or "").strip().rstrip("/")
    sources = (
        ("_koito", lambda: _koito(c, base=koito_api, href=KOITO) if koito_api else _koito(c)),
        ("_listenbrainz", lambda: _listenbrainz(c)),
    )
    for name, fn in sources:
        try:
            got = fn()
            if got:
                return got
            errors.append(f"{name}: no song")
        except (httpx.HTTPError, ValueError, KeyError, IndexError, TypeError) as exc:
            errors.append(f"{name}: {type(exc).__name__}")
    raise RuntimeError("; ".join(errors))


# ---------------------------------------------------------------- Watching (Simkl)

SIMKL = "https://api.simkl.com"
SIMKL_PATHS = {"movies": "movies", "shows": "tv", "anime": "anime"}


def simkl_flatten(library: dict | None) -> list[dict]:
    """The three library buckets as one list of watched titles, newest first (tiles-covers.js simklFlatten)."""
    out = []
    for kind in SIMKL_PATHS:
        for it in (library or {}).get(kind) or []:
            if not it.get("last_watched_at"):
                continue
            m = it.get("movie") if kind == "movies" else it.get("show")
            ids = (m or {}).get("ids") or {}
            if not ids.get("simkl"):
                continue
            out.append({"at": it["last_watched_at"], "kind": kind, "title": m.get("title") or "", "year": m.get("year"),
                        "poster": m.get("poster"), "simkl": ids["simkl"], "slug": ids.get("slug"),
                        "last": it.get("last_watched") or "", "watched": it.get("watched_episodes_count")})
    return sorted(out, key=lambda x: x["at"], reverse=True)


def simkl_meta(item: dict) -> str:
    """"S05E06" -> "Season 5, episode 6"; anime -> "Episode 818"; movies: the year."""
    if item["kind"] == "movies":
        return str(item["year"]) if item.get("year") else ""
    m = re.fullmatch(r"S(\d+)E(\d+)", item.get("last") or "", re.I)
    w = item.get("watched")
    if item["kind"] == "anime":
        if m:
            return f"Episode {int(m[2])}"
        return f"Episode {w}" if w else ""
    if m:
        return f"Season {int(m[1])}, episode {int(m[2])}"
    return f"{w} {'episode' if w == 1 else 'episodes'}" if w else ""


def watching(c: httpx.Client, env: dict[str, str], now: datetime | None = None) -> dict:
    cid, token = env.get("HTB_SIMKL_CLIENT_ID"), env.get("HTB_SIMKL_TOKEN")
    if not cid or not token:
        raise RuntimeError("no Simkl key in web.env")
    app = {"client_id": cid, "app-name": "htunteza-site", "app-version": "1.0"}
    auth = {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}
    since = _iso((now or datetime.now(timezone.utc)) - timedelta(days=14))
    items = simkl_flatten(c.get(f"{SIMKL}/sync/all-items", params={"date_from": since, **app}, headers=auth)
                          .raise_for_status().json())
    if len(items) < COVERS_MAX:
        items = simkl_flatten(c.get(f"{SIMKL}/sync/all-items", params=app, headers=auth).raise_for_status().json())
    out = []
    for it in items[:COVERS_MAX]:
        title = it["title"]
        if it["kind"] == "anime":  # English title; a failed lookup keeps the romaji title
            try:
                title = c.get(f"{SIMKL}/anime/{it['simkl']}", params={"extended": "full", **app}).raise_for_status() \
                    .json().get("en_title") or title
            except (httpx.HTTPError, ValueError):
                pass
        slug = f"/{it['slug']}" if it.get("slug") else ""
        out.append({"href": f"https://simkl.com/{SIMKL_PATHS[it['kind']]}/{it['simkl']}{slug}",
                    "image": f"https://simkl.in/posters/{it['poster']}_c.webp" if it.get("poster") else "",
                    "alt": f"Poster: {title}", "title": title, "meta": simkl_meta(it), "at": it["at"]})
    return {"items": out}


# ---------------------------------------------------------------- Reading (AniList)

ANILIST_STATUS = {"CURRENT": "Reading", "REPEATING": "Rereading", "COMPLETED": "Finished", "DROPPED": "Dropped",
                  "PAUSED": "Paused"}
ANILIST_QUERY = """
query ($name: String, $perPage: Int) {
  manga: Page(perPage: $perPage) {
    mediaList(userName: $name, type: MANGA, status_not: PLANNING, sort: UPDATED_TIME_DESC) {
      status
      progress
      updatedAt
      media { siteUrl chapters coverImage { large medium } title { romaji english } }
    }
  }
}"""


def anilist_items(data: dict) -> list[dict]:
    out = []
    for e in (((data or {}).get("data") or {}).get("manga") or {}).get("mediaList") or []:
        w = e.get("media") or {}
        title = (w.get("title") or {}).get("english") or (w.get("title") or {}).get("romaji") or ""
        p, total = e.get("progress"), w.get("chapters")
        meta = (f"Chapter {p} of {total}" if total else f"Chapter {p}") if p else ANILIST_STATUS.get(e.get("status"), "")
        cover = w.get("coverImage") or {}
        item = {"href": w.get("siteUrl") or "", "image": cover.get("large") or cover.get("medium") or "",
                "alt": f"Cover: {title}", "title": title, "meta": meta, "source": "anilist"}
        if e.get("updatedAt"):
            item["at"] = _iso(datetime.fromtimestamp(int(e["updatedAt"]), timezone.utc))
        out.append(item)
    return out[:COVERS_MAX]


def anilist(c: httpx.Client) -> list[dict]:
    r = c.post("https://graphql.anilist.co", headers={"Accept": "application/json"},
               json={"query": ANILIST_QUERY, "variables": {"name": ANILIST_USER, "perPage": COVERS_MAX}})
    data = r.raise_for_status().json()
    if data.get("errors"):
        raise RuntimeError(f"AniList: {data['errors'][0].get('message', 'error')}")
    return anilist_items(data)


def _sql_time(v: Any) -> str | None:
    """A CWA / SQLAlchemy UTC time ("2026-11-27 11:35:01.027205", maybe "+00:00") as ISO Z."""
    if not v:
        return None
    try:
        t = datetime.fromisoformat(str(v).replace("Z", "+00:00"))
    except ValueError:
        return None
    return _iso(t if t.tzinfo else t.replace(tzinfo=timezone.utc))


def _ro(path: Path) -> sqlite3.Connection:
    """Open an SQLite file read only (mode=ro: no write, the live WAL is still read)."""
    if not path.is_file():
        raise RuntimeError(f"no database at {path.name}")
    return sqlite3.connect(f"file:{path}?mode=ro", uri=True, timeout=5)


def cwa_books(env: dict[str, str]) -> list[dict]:
    """Books in progress on CWA (read status 2), newest activity first. Reads app.db and the
    library's metadata.db read only: CWA has no HTTP API that gives another user's progress
    without that user's password (kosync needs it; /cover and /book need a login)."""
    app_db = Path(env.get("HTB_CWA_APP_DB") or CWA_HOME / "config" / "app.db")
    lib_db = Path(env.get("HTB_CWA_LIBRARY_DB") or CWA_HOME / "library" / "metadata.db")
    users = [u.strip() for u in (env.get("HTB_CWA_USERS") or CWA_USERS).split(",") if u.strip()]
    books: dict[int, dict] = {}
    with _ro(app_db) as a:
        marks = ",".join("?" * len(users))
        rows = a.execute(f"""
            SELECT l.book_id, l.user_id, l.last_modified, b.progress_percent, b.last_modified
            FROM book_read_link l JOIN user u ON u.id = l.user_id
            LEFT JOIN kobo_reading_state s ON s.user_id = l.user_id AND s.book_id = l.book_id
            LEFT JOIN kobo_bookmark b ON b.kobo_reading_state_id = s.id
            WHERE l.read_status = 2 AND u.name IN ({marks})""", users).fetchall()
        for book_id, user_id, read_at, pct, pct_at in rows:
            ks = a.execute("SELECT percentage, timestamp FROM kosync_progress WHERE user_id = ? AND document = ? "
                           "ORDER BY timestamp DESC LIMIT 1", (user_id, str(book_id))).fetchone()
            stamps = [(t, p) for t, p in ((_sql_time(read_at), None), (_sql_time(pct_at), pct),
                                          (_sql_time(ks[1]) if ks else None, ks[0] if ks else None)) if t]
            if not stamps:
                continue
            at = max(t for t, _ in stamps)
            prog = next((p for _, p in sorted(stamps, key=lambda x: x[0], reverse=True) if p is not None), None)
            old = books.get(book_id)
            if not old or at > old["at"]:
                books[book_id] = {"id": book_id, "at": at, "pct": prog}
    if not books:
        return []
    with _ro(lib_db) as m:
        for b in books.values():
            row = m.execute("SELECT title FROM books WHERE id = ?", (b["id"],)).fetchone()
            b["title"] = row[0] if row else ""
            b["author"] = ", ".join(r[0] for r in m.execute(
                "SELECT a.name FROM authors a JOIN books_authors_link l ON l.author = a.id WHERE l.book = ? "
                "ORDER BY l.id", (b["id"],)))
            ids = dict(m.execute("SELECT type, val FROM identifiers WHERE book = ?", (b["id"],)).fetchall())
            b["isbn"] = ids.get("isbn") or ""
            b["slug"] = ids.get("hardcover-slug") or ids.get("hardcover") or ""
    return sorted((b for b in books.values() if b["title"]), key=lambda b: b["at"], reverse=True)[:COVERS_MAX]


def pct_text(p: Any) -> str:
    """0..100 -> "34 %"; under 1 % but started: "<1 %"."""
    if p is None:
        return ""
    p = float(p)
    return "<1 %" if 0 < p < 1 else f"{round(p)} %"


def book_items(c: httpx.Client, books: list[dict], covers: "CoverCache") -> list[dict]:
    out = []
    for b in books:
        meta = pct_text(b.get("pct")) or ""  # no author: manga shows none, and a phone tile has no room
        out.append({"href": f"https://hardcover.app/books/{b['slug']}" if b.get("slug") else "",
                    "image": covers.cover(c, b.get("isbn", ""), b["title"], b["author"]),
                    "alt": f"Cover: {b['title']}", "title": b["title"], "meta": meta, "source": "book", "at": b["at"]})
    return out


READING_SOURCES = ("anilist", "book", "audiobook")


def reading(c: httpx.Client, env: dict[str, str], prev: dict | None = None, covers: "CoverCache | None" = None,
            stamp: str | None = None) -> dict:
    """AniList manga, CWA books and ABS audiobooks as one list, newest activity first. A failed
    source keeps its last good items (from `prev`); all failing raises, so the section keeps its
    last good data."""
    prev = prev if isinstance(prev, dict) else {}
    old_items = [i for i in prev.get("items") or [] if isinstance(i, dict)]
    old_src = prev.get("sources") or {}
    covers = covers or CoverCache(None)
    stamp = stamp or _iso()
    got: dict[str, list[dict]] = {}
    sources: dict[str, dict] = {}
    errors = []
    for name, fetch in (("anilist", lambda: anilist(c)), ("book", lambda: book_items(c, cwa_books(env), covers)),
                        ("audiobook", lambda: audiobooks(c, env, covers))):
        try:
            got[name] = fetch()
            sources[name] = {"ok": True, "fetched_at": stamp}
        except Exception as exc:  # noqa: BLE001 - one source down keeps its old items
            errors.append(f"{name}: {exc if isinstance(exc, RuntimeError) else type(exc).__name__}")
            # items written before the merge have no source: they are AniList manga
            got[name] = [i for i in old_items if i.get("source", "anilist") == name]
            sources[name] = {"ok": False, "fetched_at": (old_src.get(name) or {}).get("fetched_at")}
    if not any(s["ok"] for s in sources.values()):
        raise RuntimeError("; ".join(errors))
    merged = [i for name in READING_SOURCES for i in got[name]]
    # newest first; Python's sort is stable, so items without a time keep their order at the end
    merged.sort(key=lambda i: i.get("at") or "", reverse=True)
    return {"items": merged, "sources": sources}


# ---------------------------------------------------------------- Photos (Unsplash)


def unsplash_items(data: Any) -> list[dict]:
    """API rows -> photos, the shape of lib/unsplash-pick.ts toPhotos plus `loc` (Photos tile caption)."""
    out = []
    for p in data if isinstance(data, list) else []:
        raw = (p.get("urls") or {}).get("raw")
        if not raw:
            continue
        words = " ".join(str(p.get("alt_description") or p.get("description") or "").split())
        loc = p.get("location") or {}
        out.append({"raw": raw, "href": (p.get("links") or {}).get("html") or f"https://unsplash.com/@{UNSPLASH_USER}",
                    "alt": words[:1].upper() + words[1:] if words else "Photo by Htun Teza",
                    "date": str(p.get("created_at") or "")[:10], "width": int(p.get("width") or 0),
                    "height": int(p.get("height") or 0),
                    "loc": loc.get("name") or ", ".join(x for x in (loc.get("city"), loc.get("country")) if x)})
    return out[:PHOTOS_MAX]


def photos(c: httpx.Client, env: dict[str, str]) -> dict:
    key = env.get("HTB_UNSPLASH_KEY")
    if not key:
        raise RuntimeError("no Unsplash key in web.env")
    r = c.get(f"https://api.unsplash.com/users/{UNSPLASH_USER}/photos",
              params={"per_page": PHOTOS_MAX, "order_by": "latest"},
              headers={"Authorization": f"Client-ID {key}", "Accept-Version": "v1"})
    items = unsplash_items(r.raise_for_status().json())
    if not items:
        raise RuntimeError("Unsplash: no photos")
    return {"items": items}


# ---------------------------------------------------------------- covers for books and audiobooks

COVER_RETRY_DAYS = 30  # a book with no cover found is looked up again after this many days
COVER_MIN_PX = 40  # smaller images are placeholders (Open Library's "no cover" is 1 x 1)
COVER_MIN_BYTES = 1000


def image_size(b: bytes) -> tuple[int, int] | None:
    """(width, height) of a PNG, GIF, JPEG or WebP image from its bytes; None if unknown."""
    try:
        if b[:8] == b"\x89PNG\r\n\x1a\n":
            return struct.unpack(">II", b[16:24])
        if b[:6] in (b"GIF87a", b"GIF89a"):
            return struct.unpack("<HH", b[6:10])
        if b[:4] == b"RIFF" and b[8:12] == b"WEBP":
            kind = b[12:16]
            if kind == b"VP8X":
                return 1 + int.from_bytes(b[24:27], "little"), 1 + int.from_bytes(b[27:30], "little")
            if kind == b"VP8 ":
                w, h = struct.unpack("<HH", b[26:30])
                return w & 0x3FFF, h & 0x3FFF
            if kind == b"VP8L":
                bits = int.from_bytes(b[21:25], "little")
                return (bits & 0x3FFF) + 1, ((bits >> 14) & 0x3FFF) + 1
            return None
        if b[:2] == b"\xff\xd8":
            i = 2
            while i + 9 < len(b):
                if b[i] != 0xFF:
                    i += 1
                    continue
                marker = b[i + 1]
                if marker in (0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF):
                    h, w = struct.unpack(">HH", b[i + 5:i + 9])
                    return w, h
                if marker in (0xD8, 0x01) or 0xD0 <= marker <= 0xD7:
                    i += 2
                    continue
                i += 2 + struct.unpack(">H", b[i + 2:i + 4])[0]
    except (struct.error, IndexError):
        return None
    return None


COVER_MAX_BYTES = 262_144  # cap streamed cover verification at 256 KB


def real_image(c: httpx.Client, url: str) -> bool:
    """True when `url` returns an image that is not a placeholder (too small, too few bytes).
    Streams up to COVER_MAX_BYTES so oversized responses never exhaust memory or timer budget."""
    try:
        with c.stream("GET", url) as r:
            if r.status_code != 200 or not r.headers.get("content-type", "").startswith("image/"):
                return False
            buf = bytearray()
            for chunk in r.iter_bytes():
                buf.extend(chunk)
                if len(buf) >= COVER_MAX_BYTES:
                    break
            data = bytes(buf)
    except httpx.HTTPError:
        return False
    size = image_size(data)
    return len(data) >= COVER_MIN_BYTES and bool(size) and min(size) >= COVER_MIN_PX


def _https(url: str) -> str:
    return "https://" + url[len("http://"):] if url.startswith("http://") else url


def cover_candidates(c: httpx.Client, isbn: str, title: str, author: str):
    """Public cover URLs to try, best first: Open Library by ISBN, Open Library search by title and
    author, Google Books. Each search runs only when the earlier candidates failed (a generator)."""
    isbn = re.sub(r"[^0-9Xx]", "", isbn or "")
    if isbn:
        yield f"https://covers.openlibrary.org/b/isbn/{isbn}-M.jpg?default=false"
    if not title:
        return
    try:
        docs = c.get("https://openlibrary.org/search.json",
                     params={"title": title, "author": author or "", "limit": 3, "fields": "cover_i"}
                     ).raise_for_status().json().get("docs") or []
        for d in docs:
            if d.get("cover_i"):
                yield f"https://covers.openlibrary.org/b/id/{int(d['cover_i'])}-M.jpg?default=false"
                break
    except (httpx.HTTPError, ValueError):
        pass
    try:
        q = f'intitle:"{title}"' + (f' inauthor:"{author.split(",")[0]}"' if author else "")
        vols = c.get("https://www.googleapis.com/books/v1/volumes", params={"q": q, "maxResults": 3}
                     ).raise_for_status().json().get("items") or []
        for v in vols:
            links = (v.get("volumeInfo") or {}).get("imageLinks") or {}
            url = links.get("thumbnail") or links.get("smallThumbnail")
            if url:
                yield _https(url.replace("&edge=curl", ""))
                break
    except (httpx.HTTPError, ValueError):
        pass


class CoverCache:
    """Cover lookups by ISBN, else title and author, kept in a JSON file (update `cache`; default
    .covers-cache.json next to now.json). A hit stays; a miss is retried after
    COVER_RETRY_DAYS. path None: no file (tests, one-off runs)."""

    def __init__(self, path: Path | None, now: datetime | None = None):
        self.path = path
        self.now = now or datetime.now(timezone.utc)
        self.data: dict[str, dict] = {}
        self.dirty = False
        if path:
            got = read(path)
            self.data = {k: v for k, v in got.items() if isinstance(v, dict)}

    @staticmethod
    def key(isbn: str, title: str, author: str) -> str:
        isbn = re.sub(r"[^0-9Xx]", "", isbn or "")
        return f"isbn:{isbn}" if isbn else "t:" + " ".join(f"{title}|{author}".lower().split())

    def cover(self, c: httpx.Client, isbn: str, title: str, author: str) -> str:
        k = self.key(isbn, title, author)
        hit = self.data.get(k)
        if hit and (hit.get("url") or self.now - datetime.fromisoformat(hit["checked"].replace("Z", "+00:00"))
                    < timedelta(days=COVER_RETRY_DAYS)):
            return hit.get("url") or ""
        url = next((u for u in cover_candidates(c, isbn, title, author) if real_image(c, u)), "")
        self.data[k] = {"url": url, "checked": _iso(self.now)}
        self.dirty = True
        self.save()  # persist incrementally so a systemd timeout never loses lookup progress
        return url

    def save(self) -> None:
        if self.path and self.dirty:
            write_atomic(self.path, self.data)
            self.dirty = False


# ---------------------------------------------------------------- Top artist (Koito, then ListenBrainz)

PERIODS = {"week": "this_week", "month": "this_month", "year": "this_year"}  # Koito period: ListenBrainz range


def _koito_top(c: httpx.Client, api: str) -> dict:
    out: dict[str, Any] = {"source": "koito", "href": KOITO}
    for period in PERIODS:
        items = (c.get(f"{api}/apis/web/v1/top/artists", params={"period": period, "limit": TOP_MAX})
                 .raise_for_status().json() or {}).get("items")
        if not isinstance(items, list):
            raise ValueError("Koito: no items")
        rows = []
        for it in items[:TOP_MAX]:
            a = it.get("item") or {}
            if not a.get("name"):
                continue
            row = {"name": a["name"], "count": int(a.get("listen_count") or 0),
                   "href": f"{KOITO}/artist/{a['id']}" if a.get("id") is not None else KOITO}
            img = (a.get("image") or {}).get("medium") or (a.get("image") or {}).get("small")
            if isinstance(img, str) and img.startswith("/image/"):
                row["image"] = KOITO + img  # public: music.htunteza.com serves /image/ without a login
            rows.append(row)
        out[period] = rows
    return out


def _lb_top(c: httpx.Client, user: str = LB_USER) -> dict:
    out: dict[str, Any] = {"source": "listenbrainz", "href": f"https://listenbrainz.org/user/{user}/stats/"}
    for period, rng in PERIODS.items():
        r = c.get(f"https://api.listenbrainz.org/1/stats/user/{user}/artists", params={"range": rng, "count": TOP_MAX})
        if r.status_code == 204:  # no statistics yet for this range
            out[period] = []
            continue
        arts = ((r.raise_for_status().json() or {}).get("payload") or {}).get("artists") or []
        out[period] = [{"name": a["artist_name"], "count": int(a.get("listen_count") or 0),
                        "href": (f"https://listenbrainz.org/artist/{a['artist_mbid']}/" if a.get("artist_mbid")
                                 else out["href"])}
                       for a in arts[:TOP_MAX] if a.get("artist_name")]
    return out


def top_artists(c: httpx.Client, env: dict[str, str]) -> dict:
    """The most played artists of this week, month and year: Koito (local on oslo) first, then
    ListenBrainz statistics. Raises when both fail or both have no artist at all."""
    errors = []
    for name, fetch in (("koito", lambda: _koito_top(c, (env.get("HTB_KOITO_API") or KOITO_API).rstrip("/"))),
                        ("listenbrainz", lambda: _lb_top(c))):
        try:
            got = fetch()
            if any(got.get(p) for p in PERIODS):
                return got
            errors.append(f"{name}: no artists")
        except (httpx.HTTPError, ValueError, KeyError, IndexError, TypeError) as exc:
            errors.append(f"{name}: {type(exc).__name__}")
    raise RuntimeError("; ".join(errors))


# ---------------------------------------------------------------- Reading: audiobooks (Audiobookshelf)


def _isbn_of(m: dict) -> str:
    """The ISBN for the cover lookup: the ISBN, else an ASIN in ISBN-10 shape (Amazon gives a
    print book's ISBN-10 as its ASIN; an Audible "B0..." ASIN is no ISBN and is not used)."""
    isbn = re.sub(r"[^0-9Xx]", "", str(m.get("isbn") or ""))
    if isbn:
        return isbn
    asin = str(m.get("asin") or "").strip()
    return asin if re.fullmatch(r"\d{9}[\dXx]", asin) else ""


def audiobooks(c: httpx.Client, env: dict[str, str], covers: CoverCache | None = None) -> list[dict]:
    """Audiobooks in progress for the owner's ABS user as Reading items (source "audiobook"), most
    recently listened first. Needs HTB_ABS_TOKEN (an ABS API key of that user). ABS covers and item
    pages need a login, so the item has no link and its cover is a public lookup (CoverCache.cover:
    ISBN, an ISBN-shaped ASIN, else title and author) or none. No ABS URL goes into now.json."""
    token = env.get("HTB_ABS_TOKEN")
    if not token:
        raise RuntimeError("no Audiobookshelf key in web.env")
    base = (env.get("HTB_ABS_URL") or ABS_URL).rstrip("/")
    auth = {"Authorization": f"Bearer {token}"}
    covers = covers or CoverCache(None)
    items = (c.get(f"{base}/api/me/items-in-progress", params={"limit": COVERS_MAX * 2}, headers=auth)
             .raise_for_status().json() or {}).get("libraryItems") or []
    prog = {p.get("libraryItemId"): p for p in (c.get(f"{base}/api/me", headers=auth).raise_for_status().json()
                                                 or {}).get("mediaProgress") or [] if not p.get("episodeId")}
    out = []
    for it in items:
        if it.get("mediaType", "book") != "book":
            continue
        p = prog.get(it.get("id")) or {}
        if p.get("isFinished"):
            continue
        m = (it.get("media") or {}).get("metadata") or {}
        title = m.get("title") or ""
        if not title:
            continue
        author = m.get("authorName") or ", ".join(a.get("name", "") for a in m.get("authors") or [] if a.get("name"))
        last = p.get("lastUpdate") or it.get("progressLastUpdate")
        pct = pct_text(float(p.get("progress") or 0) * 100)
        out.append({"href": "", "image": covers.cover(c, _isbn_of(m), title, author), "alt": f"Cover: {title}",
                    "title": title, "meta": f"{pct} listened",
                    "source": "audiobook",
                    "at": _iso(datetime.fromtimestamp(int(last) / 1000, timezone.utc)) if last else None})
    out.sort(key=lambda i: i["at"] or "", reverse=True)
    return [{k: v for k, v in i.items() if v is not None} for i in out[:COVERS_MAX]]


# ---------------------------------------------------------------- Aurora


def _km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Great-circle distance in km."""
    from math import asin, cos, radians, sin, sqrt

    p1, p2, dl = radians(lat1), radians(lat2), radians(lon2 - lon1)
    h = sin((p2 - p1) / 2) ** 2 + cos(p1) * cos(p2) * sin(dl / 2) ** 2
    return 2 * 6371 * asin(sqrt(h))


def aurora(c: httpx.Client, env: dict[str, str], now: datetime | None = None, place: dict | None = None) -> dict:
    """Are the northern lights likely now in the current city (place_at)? The verdict and the live values
    of the feeds file aurora/aurora.json. Raises when the file is missing, old or incomplete, or made for
    a place more than AURORA_NEAR_KM away."""
    now = now or datetime.now(timezone.utc)
    if not place or place.get("lat") is None:
        raise RuntimeError("no coordinates for the current city")
    doc, mtime = _feed(env, "aurora/aurora.json", "aurora", now)
    src, live = doc.get("place") or {}, doc.get("now") or {}
    try:
        far = _km(place["lat"], place["lon"], float(src["lat"]), float(src["lon"])) > AURORA_NEAR_KM
        likely, dark, cloud = doc["likely"], live["dark"], int(live["cloud"])
        kp = None if live.get("kp_30m") is None else round(float(live["kp_30m"]), 2)
    except (KeyError, TypeError, ValueError):
        raise RuntimeError("aurora/aurora.json: no verdict or live values") from None
    if far:
        raise RuntimeError(f"aurora/aurora.json is for {src.get('city', 'another place')}, not {place['city']}")
    return _with_time({"likely": likely is True, "kp": kp, "dark": dark is True, "cloud": cloud, "place": place["city"]}, mtime)


# ---------------------------------------------------------------- Place and weather (2026-12-06)


def next_switch(pj: Any, t: datetime) -> datetime | None:
    """The instant of the next move after t: midnight of its date in the zone before it (place_at's rule), UTC."""
    cur = place_at(pj, t)
    for k in range(1, 400):
        # step by hours to the first instant where the place changes, then back to the minute (cheap, exact)
        u = t + timedelta(hours=k)
        if place_at(pj, u)["zone"] != cur["zone"] or place_at(pj, u)["city"] != cur["city"]:
            lo, hi = u - timedelta(hours=1), u
            while (hi - lo) > timedelta(minutes=1):
                mid = lo + (hi - lo) / 2
                if place_at(pj, mid)["zone"] != cur["zone"] or place_at(pj, mid)["city"] != cur["city"]:
                    hi = mid
                else:
                    lo = mid
            return hi.replace(second=0, microsecond=0)
    return None


def load_place(c: httpx.Client, env: dict[str, str], cache: Path | None, log=None) -> dict:
    """The site's place.json (HTB_PLACE_URL); a good copy goes to `cache`. Failure: the cached copy, else PLACE_SEED."""
    log = log or (lambda msg: None)
    url = env.get("HTB_PLACE_URL") or PLACE_URL
    try:
        got = c.get(url).raise_for_status().json()
        if not isinstance(got, dict) or not _zone_ok(got.get("zone")):
            raise ValueError("not a place file")
        if cache:
            write_atomic(cache, got)
        return got
    except (httpx.HTTPError, ValueError, OSError) as exc:
        old = read(cache) if cache else {}
        log(f"place.json: failed ({type(exc).__name__}); using {'the last good copy' if old.get('zone') else 'the seed'}")
        return old if _zone_ok(old.get("zone")) else PLACE_SEED


def light_of(hourly: Any, day: str) -> list[int] | None:
    """Today's light (2026-12-07, Working hours drum): 24 numbers, the mean shortwave radiation (W/m2) of
    each hour [h, h+1) of `day` in the place zone. Open-Meteo gives at the time h+1 the mean of the hour
    before it, so hour 23 needs the next day's 00:00 (forecast_days=2). A missing hour is 0; no data: None."""
    hourly = hourly if isinstance(hourly, dict) else {}
    by = dict(zip(hourly.get("time") or [], hourly.get("shortwave_radiation") or []))
    if not by:
        return None
    start = datetime.fromisoformat(day)
    keys = [(start + timedelta(hours=h + 1)).strftime("%Y-%m-%dT%H:%M") for h in range(24)]
    if not any(k in by for k in keys):
        return None  # the date is outside the fetched hours
    out = []
    for h in range(24):
        v = by.get(keys[h])
        out.append(int(round(float(v))) if isinstance(v, (int, float)) and not isinstance(v, bool) and v > 0 else 0)
    return out


def weather(c: httpx.Client, env: dict[str, str], now: datetime | None = None, place: dict | None = None) -> dict:
    """The weather now in the current city (Open-Meteo by coordinates). `day`: between today's sunrise and
    sunset in the city (none, as in a polar day or night: Open-Meteo's is_day). Hourly light moved to
    `work` DayPlan (day_light) so Open-Meteo shortwave_radiation is fetched once per feeds run."""
    from zoneinfo import ZoneInfo

    now = now or datetime.now(timezone.utc)
    if not place or place.get("lat") is None:
        raise RuntimeError(f"no coordinates for {(place or {}).get('city', 'the current city')}")
    d = c.get(OPEN_METEO, params={"latitude": place["lat"], "longitude": place["lon"],
                                  "current": OM_CURRENT + ",wind_speed_10m,is_day",
                                  "daily": "sunrise,sunset", "timezone": place["zone"], "forecast_days": 2,
                                  "wind_speed_unit": "ms"}).raise_for_status().json()
    cur, daily = d["current"], d.get("daily") or {}
    tz = ZoneInfo(place["zone"])

    def utc(key: str) -> datetime | None:
        v = (daily.get(key) or [None])[0]
        return datetime.fromisoformat(v).replace(tzinfo=tz).astimezone(timezone.utc) if isinstance(v, str) and v else None

    rise, sset = utc("sunrise"), utc("sunset")
    day = rise <= now < sset if rise and sset else bool(cur.get("is_day"))
    return {"city": place["city"], "t": int(round(float(cur["temperature_2m"]))), "cond": wmo_word(cur["weather_code"], cur),
            "day": day, "sunrise": _iso(rise) if rise else None, "sunset": _iso(sset) if sset else None,
            **({"wind": round(float(cur["wind_speed_10m"]), 1)} if isinstance(cur.get("wind_speed_10m"), (int, float)) else {})}


# ---------------------------------------------------------------- public holidays (2026-12-07)
#
# Plan docs/plans/2026-12-07-workhours-drum.md. The Working hours tile knows the public holidays of
# the country where the owner is based. Source: Google's public holiday calendars (ICS, no key). They
# also list observances ("Observance" in DESCRIPTION); only events whose DESCRIPTION starts with
# "Public holiday" count.

# the zone of a place -> (the country code, the Google calendar). One table, in a JSON data file that the
# admin reads too (web/src/lib/holiday-calendars.json; deploy.sh copies it next to now.py on oslo).
CAL_FILES = (Path(__file__).with_name("holiday-calendars.json"),
             Path(__file__).resolve().parents[2] / "web" / "src" / "lib" / "holiday-calendars.json")


def _calendars() -> dict[str, tuple[str, str]]:
    for p in CAL_FILES:
        try:
            d = json.loads(p.read_text(encoding="utf-8"))
            return {z: (str(v["country"]), str(v["calendar"])) for z, v in d.items()}
        except (OSError, ValueError, KeyError, TypeError, AttributeError):
            continue
    return {}


HOLIDAY_CALENDARS = _calendars()
HOLIDAY_ICS = "https://calendar.google.com/calendar/ical/{cal}%23holiday%40group.v.calendar.google.com/public/basic.ics"
HOLIDAY_DAYS = 60  # the public `holidays` section: from today, this many days (kept for older site releases)
HOLIDAY_RANGE = (-7, 366)  # the private holiday cache: this range of days around today, per country


def ics_events(text: str) -> list[dict[str, str]]:
    """The VEVENTs of an ICS text as {DTSTART, DTEND, SUMMARY, DESCRIPTION, ...} (folded lines joined,
    parameters dropped from the names, text escapes undone)."""
    lines: list[str] = []
    for raw in text.replace("\r\n", "\n").split("\n"):
        if raw[:1] in (" ", "\t") and lines:
            lines[-1] += raw[1:]
        else:
            lines.append(raw)
    out: list[dict[str, str]] = []
    ev: dict[str, str] | None = None
    for line in lines:
        if line == "BEGIN:VEVENT":
            ev = {}
        elif line == "END:VEVENT":
            if ev is not None:
                out.append(ev)
            ev = None
        elif ev is not None and ":" in line:
            name, _, value = line.partition(":")
            value = re.sub(r"\\([\\,;nN])", lambda m: "\n" if m.group(1) in "nN" else m.group(1), value)
            ev[name.split(";")[0].upper()] = value
    return out


def ics_holidays(text: str, first, last) -> dict[str, str]:
    """The public holidays of an ICS text from `first` to before `last` (dates): {date: name}, the first
    name of a date wins (by name order). Only events whose DESCRIPTION starts with "Public holiday"."""
    seen: set[tuple[str, str]] = set()
    for ev in ics_events(text):
        if not ev.get("DESCRIPTION", "").startswith("Public holiday"):
            continue
        name = ev.get("SUMMARY", "").strip()
        try:
            start = datetime.strptime(ev.get("DTSTART", "")[:8], "%Y%m%d").date()
            end = datetime.strptime(ev.get("DTEND", "")[:8], "%Y%m%d").date() if ev.get("DTEND") else start + timedelta(days=1)
        except ValueError:
            continue
        d = max(start, first)
        while d < min(max(end, start + timedelta(days=1)), last):
            if name:
                seen.add((d.isoformat(), name))
            d += timedelta(days=1)
    out: dict[str, str] = {}
    for d, n in sorted(seen):
        out.setdefault(d, n)
    return out


def holiday_zones(*places: Any) -> list[str]:
    """The zones of Based in values (place.json or work.json based_in): the base and every move."""
    out: list[str] = []
    for pj in places:
        if not isinstance(pj, dict):
            continue
        for z in [pj.get("zone"), *[m.get("zone") for m in pj.get("moves") or [] if isinstance(m, dict)]]:
            if isinstance(z, str) and z.strip() and z.strip() not in out:
                out.append(z.strip())
    return out


def refresh_holidays(c: httpx.Client, zones: list[str], cache: dict, now: datetime, log=None) -> set[str]:
    """Fetch the public holidays of each country of `zones` (HOLIDAY_CALENDARS) for HOLIDAY_RANGE days around
    today and store them in `cache` {country: {from, to, fetched_at, days: {date: name}}}. A failed fetch keeps
    the country's last good entry (an entry counts only inside its own from..to range: coverage, not age).
    Returns the countries whose fetch failed."""
    log = log or (lambda msg: None)
    today = now.astimezone(timezone.utc).date()
    first, last = today + timedelta(days=HOLIDAY_RANGE[0]), today + timedelta(days=HOLIDAY_RANGE[1])
    done: set[str] = set()
    failed: set[str] = set()
    for zone in zones:
        if zone not in HOLIDAY_CALENDARS:
            continue
        country, cal = HOLIDAY_CALENDARS[zone]
        if country in done:
            continue
        done.add(country)
        try:
            text = c.get(HOLIDAY_ICS.format(cal=cal)).raise_for_status().text
            cache[country] = {"from": first.isoformat(), "to": last.isoformat(), "fetched_at": _iso(now),
                              "days": ics_holidays(text, first, last)}
        except Exception as exc:  # noqa: BLE001 - any failure keeps the last good copy
            log(f"holidays {country}: failed ({type(exc).__name__}); the last good copy stays")
            failed.add(country)
    return failed


def holidays(c: httpx.Client, env: dict[str, str], now: datetime | None = None, place: dict | None = None,
             hcache: Path | None = None, extra: Any = None, pj: Any = None, log=None) -> dict:
    """The daily holidays unit. Refreshes the private holiday cache (`hcache`) for every country of Based in
    (place.json `pj` and work.json `extra`: the base and the moves), then returns the public section of
    the current place's country, from today (in its zone) for HOLIDAY_DAYS days: {country, data: [{date,
    name}]} (older site releases read it). Raises for a zone without a calendar or a failed fetch of it."""
    from datetime import date as _date

    now = now or datetime.now(timezone.utc)
    zone = (place or {}).get("zone")
    cache = read(hcache) if hcache else {}
    failed = refresh_holidays(c, holiday_zones({"zone": zone}, pj, extra), cache, now, log)
    if hcache:
        write_atomic(hcache, cache, mode=0o600)
    if zone not in HOLIDAY_CALENDARS:
        raise RuntimeError(f"no public holiday calendar for {zone}")
    country = HOLIDAY_CALENDARS[zone][0]
    got = cache.get(country)
    if country in failed or not got:
        raise RuntimeError(f"holidays {country}: fetch failed")
    first = _date.fromisoformat(day_in(now, zone))
    last = first + timedelta(days=HOLIDAY_DAYS)
    return {"country": country, "data": [{"date": d, "name": n} for d, n in sorted(got["days"].items())
                                         if first.isoformat() <= d < last.isoformat()]}


# ---------------------------------------------------------------- Working hours day plan (2026-12-07)
#
# Plan docs/plans/2026-12-07-work-dayplan.md. The rules of the Working hours tile live only here: the site
# draws the plan. Input: the private work.json that `site publish` copies to oslo (settings.data.work and
# Based in; never served). Output: now.json `work` = {texts, hours, days: [yesterday, today, tomorrow]}.
# Each day, in the zone of Based in on that date (minutes from local midnight, wall clock):
#   {date, weekday, zone, city, country, kind, work, brk, away, holiday, light, rise, set, next}
# Order: away beats a public holiday; a public holiday beats the schedule.

WEEKDAYS = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")
DAY_NAMES = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
WORK_TEXT_KEYS = ("work", "break", "before", "after", "off", "holiday", "away")
DEFAULT_DAYS = {**{d: {"start": "09:00", "end": "17:00"} for d in WEEKDAYS[:5]}, "sat": {"off": True}, "sun": {"off": True}}
WORK_FILE = Path.home() / "Sandbox" / "duck_now" / "private" / "work.json"  # HTB_WORK_FILE overrides
NEXT_DAYS = 400  # the return hint looks this many days ahead
HM = re.compile(r"([01]\d|2[0-3]):([0-5]\d)")
AWAY_RE = re.compile(r"(\d{4}-\d\d-\d\d)(?:T(\d\d:\d\d))?")


def _hm(v: Any) -> int | None:
    m = HM.fullmatch(str(v if v is not None else "").strip())
    return int(m.group(1)) * 60 + int(m.group(2)) if m else None


def window_of(row: Any) -> tuple[int, int, int | None, int | None] | None:
    """A schedule row's window in minutes from its day's midnight: (start, end, break start, break end); an
    end at or before the start ends on the next day. None for an off day or an invalid row (lib/tile-options.ts
    dayRowError: the admin checks the same rules)."""
    if not isinstance(row, dict) or row.get("off") is True:
        return None
    s, e = _hm(row.get("start")), _hm(row.get("end"))
    if s is None or e is None or s == e:
        return None
    rel = lambda x: s + (x - s) % 1440  # noqa: E731
    filled = lambda v: v is not None and str(v).strip() != ""  # noqa: E731
    if not filled(row.get("break_start")) and not filled(row.get("break_end")):
        return s, rel(e), None, None
    bs, be = _hm(row.get("break_start")), _hm(row.get("break_end"))
    if bs is None or be is None or not (0 < (bs - s) % 1440 < (be - s) % 1440 < (e - s) % 1440):
        return None
    return s, rel(e), rel(bs), rel(be)


def schedule_of(days: Any) -> dict[str, Any]:
    """Each stored valid row, else the default row of that day."""
    days = days if isinstance(days, dict) else {}
    out = {}
    for d in WEEKDAYS:
        row = days.get(d)
        ok = isinstance(row, dict) and (row.get("off") is True or window_of(row) is not None)
        out[d] = row if ok else DEFAULT_DAYS[d]
    return out


def away_of(v: Any) -> list[tuple[datetime, datetime, str]]:
    """The Away ranges as local wall-clock times (naive): a date alone is 00:00 (from) or 24:00 (until).
    A bad or empty range (until not after from) is left out."""
    out = []
    for a in v if isinstance(v, list) else []:
        if not isinstance(a, dict):
            continue
        f, u = AWAY_RE.fullmatch(str(a.get("from") or "").strip()), AWAY_RE.fullmatch(str(a.get("until") or "").strip())
        if not f or not u:
            continue
        try:
            t0 = datetime.fromisoformat(f"{f.group(1)}T{f.group(2) or '00:00'}")
            t1 = datetime.fromisoformat(f"{u.group(1)}T{u.group(2) or '00:00'}") + (timedelta(days=1) if not u.group(2) else timedelta())
        except ValueError:
            continue
        if t1 > t0:
            out.append((t0, t1, str(a.get("label") or "").strip()[:80]))
    return out


def place_on(pj: Any, day: str) -> dict:
    """The place of a Based in value on a local date (the rule of place_at: a move counts from its date)."""
    pj = pj if isinstance(pj, dict) else {}
    cur = _place(pj, pj["zone"].strip()) if _zone_ok(pj.get("zone")) else dict(DEFAULT_PLACE)
    moves = sorted(({**_place(m, m["zone"].strip()), "since": m["from"]} for m in pj.get("moves") or []
                    if isinstance(m, dict) and YMD_RE.fullmatch(str(m.get("from") or "")) and _zone_ok(m.get("zone"))),
                   key=lambda m: m["since"])
    for m in moves:
        if day >= m["since"]:
            cur = {k: v for k, v in m.items() if k != "since"}
    return cur


def _cut(spans: list[list[int]], holes: list[tuple[float, float]]) -> list[list[int]]:
    """`spans` without the `holes` (minutes)."""
    out = [list(x) for x in spans]
    for a, b in holes:
        nxt = []
        for s, e in out:
            if b <= s or a >= e:
                nxt.append([s, e])
                continue
            if a > s:
                nxt.append([s, int(a)])
            if b < e:
                nxt.append([int(b), e])
        out = nxt
    return [x for x in out if x[1] > x[0]]


class DayPlan:
    """The per-date rules over a work.json value (see the block comment above)."""

    def __init__(self, work: dict, based: Any, hcache: dict):
        self.days = schedule_of(work.get("days"))
        self.hol_on = work.get("holidays") is not False
        self.away = away_of(work.get("away"))
        self.based = based
        self.hcache = hcache if isinstance(hcache, dict) else {}
        self._memo: dict[str, dict] = {}

    def holiday(self, day: str, country: str) -> str:
        got = self.hcache.get(country) if self.hol_on and country else None
        if not isinstance(got, dict) or not (str(got.get("from")) <= day < str(got.get("to"))):
            return ""  # coverage: a date outside the fetched range is not known
        return str((got.get("days") or {}).get(day) or "")

    def day(self, day: str, place: dict | None = None) -> dict:
        """The plan of `day`, in the zone of `place` (default: Based in on that date). Today passes the place
        where Based in is now: on the evening of a move day the new zone's date is still the day before
        (owner 2026-12-07: the tile must work through the move with no publish)."""
        from datetime import date as _date

        place = place or place_on(self.based, day)
        key = f"{day}|{place['zone']}"
        if key in self._memo:
            return self._memo[key]
        d = _date.fromisoformat(day)
        country = HOLIDAY_CALENDARS.get(place["zone"], ("",))[0]
        win = window_of(self.days[WEEKDAYS[d.weekday()]])
        hol = self.holiday(day, country)
        base = datetime.fromisoformat(day)
        holes = [((a - base).total_seconds() / 60, (b - base).total_seconds() / 60, lab) for a, b, lab in self.away]
        holes = [h for h in holes if h[1] > -1440 and h[0] < 2880]
        span = (0, 1440) if hol or not win else (win[0], win[1])
        away = [[max(0, int(a)), min(1440, int(b)), lab] for a, b, lab in holes if a < 1440 and b > 0]
        if any(a < span[1] and b > span[0] for a, b, _ in holes):
            kind = "away"
        elif hol:
            kind = "holiday"
        elif not win:
            kind = "off"
        else:
            kind = "work"
        work: list[list[int]] = []
        brk: list[list[int]] = []
        if win and not hol:
            s, e, bs, be = win
            work = [[s, bs], [be, e]] if bs is not None else [[s, e]]
            brk = [[bs, be]] if bs is not None else []
            cuts = [(a, b) for a, b, _ in holes]
            work, brk = _cut(work, cuts), _cut(brk, cuts)
        out = {"date": day, "weekday": WEEKDAYS[d.weekday()], "zone": place["zone"], "city": place["city"],
               "country": country, "kind": kind, "work": work, "brk": brk, "away": away, "holiday": hol,
               "_lat": place.get("lat"), "_lon": place.get("lon")}
        self._memo[key] = out
        return out

    def next(self, day: str) -> dict | None:
        """The first working time after this date's last work: {date, weekday, start, ahead}. ahead: a public
        holiday on a working weekday before the return ("tomorrow" or its weekday name), else ""."""
        from datetime import date as _date

        d0 = _date.fromisoformat(day)
        for k in range(1, NEXT_DAYS + 1):
            dd = (d0 + timedelta(days=k)).isoformat()
            got = self.day(dd)
            if not got["work"]:
                continue
            ahead = ""
            for j in range(1, k):
                h = self.day((d0 + timedelta(days=j)).isoformat())
                if h["kind"] == "holiday" and window_of(self.days[h["weekday"]]):
                    ahead = "tomorrow" if j == 1 else DAY_NAMES[WEEKDAYS.index(h["weekday"])]
                    break
            return {"date": dd, "weekday": DAY_NAMES[WEEKDAYS.index(got["weekday"])], "start": got["work"][0][0], "ahead": ahead}
        return None


def _hhmm(v: Any, day: str) -> str | None:
    """"2026-12-07T06:28" on `day` -> "06:28"; else None."""
    return v[11:16] if isinstance(v, str) and v[:10] == day and len(v) >= 16 else None


def day_light(c: httpx.Client, days: list[dict], prev: Any, log=None) -> None:
    """Fill `light`, `rise`, `set` of each day: Open-Meteo by the day's coordinates in its zone (hourly
    shortwave_radiation, past_days=1, forecast_days=2: yesterday to tomorrow; light_of). One call per place.
    A failed call keeps the last good values of the same date and zone (`prev`: the last plan), else null."""
    log = log or (lambda msg: None)
    old = {(d.get("date"), d.get("zone")): d for d in ((prev or {}).get("days") or []) if isinstance(d, dict)}
    got: dict[tuple, Any] = {}
    for d in days:
        key = (d["_lat"], d["_lon"], d["zone"])
        if d["_lat"] is not None and key not in got:
            try:
                got[key] = c.get(OPEN_METEO, params={"latitude": d["_lat"], "longitude": d["_lon"], "hourly": "shortwave_radiation",
                                                     "daily": "sunrise,sunset", "timezone": d["zone"], "past_days": 1,
                                                     "forecast_days": 2}).raise_for_status().json()
            except (httpx.HTTPError, ValueError) as exc:
                log(f"work light: failed ({type(exc).__name__}); the last good values stay")
                got[key] = None
        om = got.get(key)
        if isinstance(om, dict):
            daily = om.get("daily") or {}
            i = (daily.get("time") or []).index(d["date"]) if d["date"] in (daily.get("time") or []) else None
            d["light"] = light_of(om.get("hourly"), d["date"])
            d["rise"] = _hhmm((daily.get("sunrise") or [None] * 9)[i], d["date"]) if i is not None else None
            d["set"] = _hhmm((daily.get("sunset") or [None] * 9)[i], d["date"]) if i is not None else None
        else:
            o = old.get((d["date"], d["zone"])) or {}
            d["light"], d["rise"], d["set"] = o.get("light"), o.get("rise"), o.get("set")


def read_work(env: dict[str, str]) -> dict:
    """The private work.json (HTB_WORK_FILE, default WORK_FILE): {work, based_in}; raises when missing or broken."""
    p = Path(env.get("HTB_WORK_FILE") or WORK_FILE)
    try:
        doc = json.loads(p.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise RuntimeError(f"work.json: {type(exc).__name__}") from None
    if not isinstance(doc, dict) or not isinstance(doc.get("work", {}), dict):
        raise RuntimeError("work.json: not a work file")
    return doc


def work(c: httpx.Client, env: dict[str, str], now: datetime | None = None, hcache: Path | None = None,
         prev: Any = None, log=None) -> dict:
    """now.json `work`: the day plan of yesterday, today and tomorrow (today: the date where Based in is now)."""
    from datetime import date as _date

    now = now or datetime.now(timezone.utc)
    doc = read_work(env)
    w = doc.get("work") or {}
    based = doc.get("based_in") if isinstance(doc.get("based_in"), dict) else PLACE_SEED
    plan = DayPlan(w, based, read(hcache) if hcache else {})

    def three(t: datetime) -> list[dict]:
        cur = place_at(based, t)
        today = _date.fromisoformat(day_in(t, cur["zone"]))
        out = [dict(plan.day((today + timedelta(days=k)).isoformat(), cur if k == 0 else None)) for k in (-1, 0, 1)]
        for d in out:
            d["next"] = plan.next(d["date"])
        return out

    days = three(now)
    # a move within 24 h: also the plan after the switch, so the browser changes at that second with no
    # wait for the next run (owner 2026-12-07: no intervention on the move day)
    at = next_switch(based, now)
    soon = {"at": _iso(at), "days": three(at)} if at and at - now <= timedelta(hours=24) else None
    day_light(c, days + (soon["days"] if soon else []), prev, log)
    for d in days + (soon["days"] if soon else []):
        d.pop("_lat"), d.pop("_lon")
    texts = {k: str(v).strip() for k, v in (w.get("texts") or {}).items() if k in WORK_TEXT_KEYS and str(v or "").strip()}
    out = {"texts": texts, "hours": "12" if str(w.get("hours")) == "12" else "24", "days": days}
    if soon:
        out["soon"] = soon
    return out


# ---------------------------------------------------------------- Tiles B: the oslo feeds files
#
# Plan docs/plans/2026-12-05-tiles-b.md. Each function reads files that the feeds collectors
# (~/Sandbox/feeds) write into ~/feeds, and returns only public-safe fields. "_fetched_at" is the
# modification time of the oldest file used (update() takes it as the section's fetched_at), so a
# dead collector shows even while another one runs. A file older than FEEDS_MAX_H fails the section
# (ok=false, the last good data stays). Never: station names (a WAQI name is a street address),
# coordinates, host names, paths, error rates, amounts, feed query strings.


def _feeds_dir(env: dict[str, str]) -> Path:
    return Path(env.get("HTB_FEEDS_DIR") or FEEDS_DIR)


def _feed(env: dict[str, str], rel: str, section: str, now: datetime | None) -> tuple[Any, datetime]:
    """The JSON of ~/feeds/<rel> and its modification time; raises when missing, broken or too old."""
    p = _feeds_dir(env) / rel
    try:
        mtime = datetime.fromtimestamp(p.stat().st_mtime, timezone.utc)
        data = json.loads(p.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise RuntimeError(f"{rel}: {type(exc).__name__}") from None
    if (now or datetime.now(timezone.utc)) - mtime > timedelta(hours=FEEDS_MAX_H[section]):
        raise RuntimeError(f"{rel}: older than {FEEDS_MAX_H[section]} h")
    return data, mtime


def _with_time(data: dict, *times: datetime) -> dict:
    return {**data, "_fetched_at": _iso(min(times))}


# Weather word rules (2026-12-18). Owner saw "rain" in Bangkok with a dry, milky sky: the model gave drizzle
# (code 51) at 0.03 mm under 98 % thin high cloud, and the airports reported no rain and few clouds.
RAIN_MIN_MM = 0.1  # less than this in the 15 min is a trace (rain gauges record 0.1 mm or more): no rain word
HIGH_CLOUD_WEIGHT = 0.5  # thin high cloud (cirrus) lets the sun through: it counts half
SKY_CLEAR, SKY_PARTLY = 25, 75  # effective cover %: <= 2/8 of the sky clear, <= 6/8 partly, more cloudy
OM_CURRENT = "temperature_2m,weather_code,precipitation,cloud_cover_low,cloud_cover_mid,cloud_cover_high"


def _num(v: Any) -> float | None:
    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else None


def sky_word(cur: dict) -> str | None:
    """clear, partly or cloudy from Open-Meteo's cloud layers (thick low/mid cloud in full, high cloud at
    HIGH_CLOUD_WEIGHT). None when the layers are missing."""
    low, mid, high = (_num(cur.get(f"cloud_cover_{k}")) for k in ("low", "mid", "high"))
    if low is None or mid is None or high is None:
        return None
    cover = max(low, mid, high * HIGH_CLOUD_WEIGHT)
    return "clear" if cover <= SKY_CLEAR else "partly" if cover <= SKY_PARTLY else "cloudy"


def wmo_word(code: Any, cur: dict | None = None) -> str:
    """Open-Meteo WMO weather code -> one word of the tile's set (clear, partly, cloudy, fog, rain, sleet, snow, storm).
    `cur`: the Open-Meteo current block. With it, the sky (codes 0-3) comes from the cloud layers (sky_word), and a
    drizzle or rain code with less than RAIN_MIN_MM of precipitation gives the sky word, not rain."""
    c = int(code)
    cur = cur or {}
    sky = sky_word(cur)
    if c <= 3:
        return sky or ("clear" if c <= 1 else "partly" if c == 2 else "cloudy")
    if c in (45, 48):
        return "fog"
    if 71 <= c <= 77 or c in (85, 86):
        return "snow"
    if c >= 95:
        return "storm"
    mm = _num(cur.get("precipitation"))
    if mm is not None and mm < RAIN_MIN_MM:
        return sky or "cloudy"
    return "rain"


def met_word(symbol: str) -> str:
    """MET Norway symbol_code (lightsnow_night, partlycloudy_day) -> the same word set as wmo_word."""
    s = str(symbol).split("_")[0]
    if "thunder" in s:
        return "storm"
    if "sleet" in s:
        return "sleet"
    if "snow" in s:
        return "snow"
    if "rain" in s:
        return "rain"
    return {"clearsky": "clear", "fair": "partly", "partlycloudy": "partly", "cloudy": "cloudy", "fog": "fog"}.get(s, "cloudy")


def climate(c: httpx.Client, env: dict[str, str], now: datetime | None = None) -> dict:
    """Bangkok (Open-Meteo, weather/weather.json) and Trondheim (MET Norway, weather/trondheim.json)."""
    now = now or datetime.now(timezone.utc)
    bkk, t1 = _feed(env, "weather/weather.json", "climate", now)
    trd, t2 = _feed(env, "weather/trondheim.json", "climate", now)
    cur = bkk["current"]
    b = {"t": int(round(float(cur["temperature_2m"]))), "cond": wmo_word(cur["weather_code"], cur)}
    series = [x for x in trd["properties"]["timeseries"] if x.get("time")]
    past = [x for x in series if datetime.fromisoformat(x["time"].replace("Z", "+00:00")) <= now]
    row = past[-1] if past else series[0]
    d = row["data"]
    sym = ((d.get("next_1_hours") or d.get("next_6_hours") or {}).get("summary") or {}).get("symbol_code", "cloudy")
    t = {"t": int(round(float(d["instant"]["details"]["air_temperature"]))), "cond": met_word(sym)}
    return _with_time({"bangkok": b, "trondheim": t, "gap": abs(b["t"] - t["t"])}, t1, t2)


AQI_BANDS = ((50, "good"), (100, "moderate"), (150, "sensitive"), (200, "unhealthy"), (300, "very"))
POLLUTANT = {"pm25": "PM2.5", "pm10": "PM10", "o3": "O3", "no2": "NO2", "so2": "SO2", "co": "CO"}
AIR_FILES = {"Asia/Bangkok": "air/air.json", "Europe/Oslo": "air/trondheim.json"}


def aqi_band(aqi: int) -> str:
    return next((b for top, b in AQI_BANDS if aqi <= top), "hazardous")


def air(c: httpx.Client, env: dict[str, str], now: datetime | None = None) -> dict:
    """The US AQI per base zone (WAQI). A city whose file is missing or old is left out; none: fails."""
    out, times, errors = {}, [], []
    for zone, rel in AIR_FILES.items():
        try:
            d, t = _feed(env, rel, "air", now)
            x = d["data"]
            aqi = int(x["aqi"])
            out[zone] = {"aqi": aqi, "band": aqi_band(aqi), "pol": POLLUTANT.get(str(x.get("dominentpol", "")), ""),
                         "at": str((x.get("time") or {}).get("iso") or "")}
            times.append(t)
        except (RuntimeError, KeyError, TypeError, ValueError) as exc:
            errors.append(f"{rel}: {exc}")
    if not out:
        raise RuntimeError("; ".join(errors))
    return _with_time(out, *times)


def fx(c: httpx.Client, env: dict[str, str], now: datetime | None = None) -> dict:
    """THB per NOK (nok/nok.json) and the change from 7 days before (nok/history.json). Rate only."""
    d, t1 = _feed(env, "nok/nok.json", "fx", now)
    rate = float(d["rates"]["THB"])
    day = datetime.fromtimestamp(int(d["time_last_update_unix"]), timezone.utc).date()
    try:
        hist = json.loads((_feeds_dir(env) / "nok" / "history.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        hist = {}
    week = None
    for back in (7, 8, 6, 9):  # the rate 7 days before, else the nearest day around it
        v = hist.get((day - timedelta(days=back)).isoformat()) if isinstance(hist, dict) else None
        if isinstance(v, (int, float)) and v > 0:
            week = float(v)
            break
    pct = round(abs(rate / week - 1) * 100, 1) if week else None
    direction = None if week is None else "flat" if not pct else ("up" if rate > week else "down")
    return _with_time({"rate": round(rate, 2), "week": round(week, 2) if week else None, "pct": pct, "dir": direction,
                       "date": day.isoformat()}, t1)


F1_KEYS = (("fp1", "fp1"), ("fp2", "fp2"), ("fp3", "fp3"), ("sprintQualy", "sq"), ("sprintRace", "sprint"), ("qualy", "quali"), ("race", "race"))


def f1(c: httpx.Client, env: dict[str, str], now: datetime | None = None) -> dict:
    """The next race weekend (f1/next.json, Jolpica): its sessions as UTC instants, oldest first.
    The feeds file drops the "Z" (Glance shape); a session without a date or time is left out."""
    d, t1 = _feed(env, "f1/next.json", "f1", now)
    r = d["race"][0]
    sessions = []
    for src, key in F1_KEYS:
        s = (r.get("schedule") or {}).get(src) or {}
        day, tm = s.get("date"), str(s.get("time") or "").rstrip("Z")
        if day and re.fullmatch(r"\d{2}:\d{2}(:\d{2})?", tm):
            sessions.append({"k": key, "t": f"{day}T{tm if len(tm) == 8 else tm + ':00'}Z"})
    sessions.sort(key=lambda x: x["t"])
    if not sessions:
        raise RuntimeError("f1: no sessions")
    return _with_time({"race": str(r.get("raceName") or ""), "season": int(d["season"]), "round": int(r.get("round") or d["round"]),
                       "sessions": sessions, **f1_next(sessions, now or datetime.now(timezone.utc))}, t1)


F1_OFF_DAYS = 14
F1_ZONES = tuple(AIR_FILES)  # the Based in zones the site knows: the time of the next session in each


def f1_next(sessions: list[dict], now: datetime) -> dict:
    """The next session at this run, for the tile without a script of its own (the base-time view):
    state "on" (a session in the next 14 days: next = {k, t, in_n, in_u, at: {<zone>: {w: "Sat 17:00"}}}),
    "off" (gap_days to the next one) or "none". The run is every 10 minutes, so "in 40 min" is
    at most 10 minutes early; the visitor-time view counts in the browser (tiles-f1.js)."""
    from zoneinfo import ZoneInfo

    nxt = next((s for s in sessions if datetime.fromisoformat(s["t"].replace("Z", "+00:00")) > now), None)
    if not nxt:
        return {"state": "none", "next": None, "gap_days": None}
    t = datetime.fromisoformat(nxt["t"].replace("Z", "+00:00"))
    secs = (t - now).total_seconds()
    if secs > F1_OFF_DAYS * 86400:
        return {"state": "off", "next": None, "gap_days": int(-(-secs // 86400))}
    m = int(secs // 60)
    n, u = (0, "now") if m < 1 else (m, "m") if m < 60 else (m // 60, "h") if m < 2880 else (m // 1440, "d")
    # English weekday names on purpose (Python's C locale; the site's Burmese pages have no own texts for these tiles)
    at = {z: {"w": t.astimezone(ZoneInfo(z)).strftime("%a %H:%M")} for z in F1_ZONES}
    return {"state": "on", "next": {**nxt, "in_n": n, "in_u": u, "at": at}, "gap_days": None}


def mlb(c: httpx.Client, env: dict[str, str], now: datetime | None = None) -> dict:
    """Standings and each team's last result (mlb/teams.json, feeds mlb_site.py)."""
    d, t1 = _feed(env, "mlb/teams.json", "mlb", now)
    if d.get("version") != 1 or not isinstance(d.get("teams"), dict) or not d["teams"]:
        raise RuntimeError("mlb: bad file")
    teams = {}
    for abbr, x in d["teams"].items():
        row = {"w": int(x["w"]), "l": int(x["l"]), "rank": int(x["rank"]), "div": str(x.get("div", "")), "gb": str(x.get("gb", ""))}
        last = x.get("last")
        if isinstance(last, dict):
            us, them = int(last["us"]), int(last["them"])
            row["last"] = {"opp": str(last["opp"]), "us": us, "them": them, "home": bool(last["home"]),
                           "date": str(last["date"]), "res": "W" if us > them else "L" if us < them else "T"}
        teams[str(abbr)] = row
    today = (now or datetime.now(timezone.utc)).date()

    def days(v: Any) -> int | None:  # the site shows "in N days" without date code in the page
        try:
            return (datetime.strptime(str(v), "%Y-%m-%d").date() - today).days
        except ValueError:
            return None
    return _with_time({"season": int(d["season"]), "phase": str(d["phase"]), "spring": d.get("spring"), "opening": d.get("opening"),
                       "spring_days": days(d.get("spring")), "opening_days": days(d.get("opening")), "teams": teams}, t1)


def research(c: httpx.Client, env: dict[str, str], now: datetime | None = None) -> dict:
    """The newest paper of the research feeds (research/overview.json): title, link (no query
    string: the PubMed link holds a saved-search id), feed name, date. Public papers only."""
    import html as _html
    from urllib.parse import urlsplit, urlunsplit

    d, t1 = _feed(env, "research/overview.json", "research", now)
    best = None
    for src in d.get("sources") or []:
        it = (src or {}).get("item") or {}
        day = str(it.get("date") or "")
        u = urlsplit(str(it.get("url") or ""))
        title = re.sub(r"\s+", " ", _html.unescape(re.sub(r"<[^>]+>", "", str(it.get("title") or "")))).strip()
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", day) or u.scheme not in ("https", "http") or not u.netloc or not title:
            continue
        row = {"title": title, "url": urlunsplit(("https", u.netloc, u.path, "", "")), "source": str(src.get("name") or ""), "date": day}
        if best is None or day > best["date"]:
            best = row
    if not best:
        raise RuntimeError("research: no paper")
    return _with_time(best, t1)


def bots(c: httpx.Client, env: dict[str, str], now: datetime | None = None) -> dict:
    """Requests Cloudflare turned away in the last 7 days (cloudflare/edge.json blocked_week). The total only."""
    d, t1 = _feed(env, "cloudflare/edge.json", "bots", now)
    week, days = d.get("blocked_week"), d.get("blocked_week_days")
    if not isinstance(week, int) or not isinstance(days, int):
        raise RuntimeError("bots: no weekly count yet")
    return _with_time({"week": week, "days": days, "more": bool(d.get("blocked_week_capped"))}, t1)


def compact(n: int) -> str:
    """2134567 -> "2.1M", 14211 -> "14.2K", 999 -> "999" (as Intl compact, en-US, one decimal, half up)."""
    from decimal import ROUND_HALF_UP, Decimal

    units = ((10**9, "B"), (10**6, "M"), (10**3, "K"))
    for i, (div, unit) in enumerate(units):
        if abs(n) >= div or (i < 2 and abs(n) >= div * 0.99995):
            v = (Decimal(n) / div).quantize(Decimal("0.1"), ROUND_HALF_UP)
            if v >= 1000 and i > 0:
                v, unit = (Decimal(n) / units[i - 1][0]).quantize(Decimal("0.1"), ROUND_HALF_UP), units[i - 1][1]
            return f"{v.normalize():f}{unit}"
    return str(n)


def photo_reach(c: httpx.Client, env: dict[str, str]) -> dict:
    """Total views and downloads of the owner's Unsplash photos (GET /users/<user>/statistics)."""
    key = env.get("HTB_UNSPLASH_KEY")
    if not key:
        raise RuntimeError("no Unsplash key in web.env")
    d = c.get(f"https://api.unsplash.com/users/{UNSPLASH_USER}/statistics", params={"quantity": 1},
              headers={"Authorization": f"Client-ID {key}", "Accept-Version": "v1"}).raise_for_status().json()
    views, downloads = int(d["views"]["total"]), int(d["downloads"]["total"])
    return {"views": views, "downloads": downloads, "views_s": compact(views), "downloads_s": compact(downloads),
            "href": f"https://unsplash.com/@{UNSPLASH_USER}"}


# ---------------------------------------------------------------- file

FETCHERS: dict[str, Callable[..., dict]] = {"listening": listening, "watching": watching, "reading": reading,
                                            "photos": photos, "top_artists": top_artists, "aurora": aurora,
                                            "place": lambda c, env, place=None, **_: dict(place or {}), "weather": weather,
                                            "climate": climate, "air": air, "fx": fx, "f1": f1, "mlb": mlb,
                                            "research": research, "bots": bots, "photo_reach": photo_reach,
                                            "holidays": holidays, "work": work}


def read(path: Path) -> dict:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def write_atomic(path: Path, data: dict, mode: int = 0o644) -> None:
    """Write `data` as JSON to a tmp file next to `path`, then rename it over `path` (mode 644, or `mode`)."""
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix=".now-", suffix=".tmp", dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
        os.chmod(tmp, mode)
        os.replace(tmp, path)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise


def update(path: Path, sections: tuple[str, ...], env: dict[str, str], client: httpx.Client | None = None,
           log=None, now: datetime | None = None, cache: Path | None = None, place_cache: Path | None = None,
           holiday_cache: Path | None = None) -> dict:
    """Fetch `sections` and merge them into the file at `path`. Returns the new content.
    A failed section keeps its last good data and fetched_at, with ok=false.
    Place, weather and aurora: place.json is fetched once (place_cache: its last good copy, default
    .place-cache.json next to `path`); the run also writes `place`. Aurora outside the north
    (latitude under AURORA_MIN_LAT) is removed, with no fetch. Holidays and work: the private holiday
    cache `holiday_cache` (default .holidays-cache.json next to `path`, mode 600)."""
    log = log or (lambda msg: None)
    stamp = _iso(now)
    own = client is None
    c = client or httpx.Client(timeout=TIMEOUT, follow_redirects=True, headers={"User-Agent": "duck-station-now/1"})
    before = read(path)  # Reading keeps a failed source's old items (the 5-minute job never writes Reading)
    covers = CoverCache(cache or path.with_name(".covers-cache.json"), now)
    drop: set[str] = set()
    try:
        fresh: dict[str, dict] = {}
        here = pj = None
        hcache = holiday_cache or path.with_name(".holidays-cache.json")
        if any(n in PLACE_SECTIONS for n in sections):
            pj = load_place(c, env, place_cache or path.with_name(".place-cache.json"), log)
            here = place_at(pj, now or datetime.now(timezone.utc))
            sections = tuple(dict.fromkeys(("place", *sections)))
        for name in sections:
            kw: dict[str, Any] = {}
            if name == "reading":
                kw = {"prev": (before.get("reading") or {}).get("data"), "covers": covers, "stamp": stamp}
            elif name in PLACE_SECTIONS:
                if name == "aurora" and (here["lat"] is None or here["lat"] < AURORA_MIN_LAT):
                    drop.add(name)
                    log(f"aurora: removed ({here['city']} is south of {AURORA_MIN_LAT:g} N)")
                    continue
                kw = {"now": now, "place": here}
                if name == "holidays":
                    try:
                        extra = read_work(env).get("based_in")
                    except RuntimeError:
                        extra = None
                    kw |= {"hcache": hcache, "extra": extra, "pj": pj, "log": log}
            elif name == "work":
                kw = {"now": now, "hcache": hcache, "prev": (before.get("work") or {}).get("data"), "log": log}
            elif name in FEEDS_SECTIONS:
                kw = {"now": now}
            try:
                data = FETCHERS[name](c, env, **kw)
                at = data.pop("_fetched_at", None) if isinstance(data, dict) else None
                fresh[name] = {"ok": True, "data": data, "at": at}
                log(f"{name}: ok")
            except Exception as exc:  # noqa: BLE001 - any failure keeps the last good value
                fresh[name] = {"ok": False, "error": type(exc).__name__ if not isinstance(exc, RuntimeError) else str(exc)}
                log(f"{name}: failed ({fresh[name]['error']})")
    finally:
        if own:
            c.close()
    covers.save()
    lock = path.parent / ".now.lock"
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(lock, "w") as lf:
        fcntl.flock(lf, fcntl.LOCK_EX)
        doc = read(path)
        for name in drop:
            doc.pop(name, None)
        for name, got in fresh.items():
            old = doc.get(name) if isinstance(doc.get(name), dict) else {}
            if got["ok"]:
                doc[name] = {"ok": True, "fetched_at": got.get("at") or stamp, "tried_at": stamp, "data": got["data"]}
            else:
                data = old.get("data")
                if name == "aurora" and isinstance(data, dict):
                    data = {**data, "likely": False}  # a failed source never says likely
                doc[name] = {"ok": False, "fetched_at": old.get("fetched_at"), "tried_at": stamp, "data": data}
        doc["version"] = VERSION
        any_ok = bool(drop) or any(got.get("ok") for got in fresh.values())
        if any_ok or not doc.get("updated_at"):
            doc["updated_at"] = stamp
        ordered = {k: doc[k] for k in ("version", "updated_at", *SECTIONS) if k in doc}
        write_atomic(path, ordered)
    return ordered


# ---------------------------------------------------------------- standalone run


def env_file(path: Path) -> dict[str, str]:
    """KEY=VALUE lines (the web.env format of htb.publish.run.web_env), for the standalone run below."""
    out: dict[str, str] = {}
    for line in path.read_text(encoding="utf-8").splitlines() if path.is_file() else []:
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            key, _, value = line.removeprefix("export ").partition("=")
            out[key.strip()] = value.strip().strip("'\"")
    return out


def main(argv: list[str] | None = None) -> int:
    """Standalone run on oslo (ops/oslo-now/): needs only httpx, not the htb package.

        python now.py --env secrets/web.env --file public/now.json --only listening

    A failed source is logged and keeps its last good data; the exit code stays 0.
    """
    import argparse

    ap = argparse.ArgumentParser(description="Fetch live sources and write now.json atomically")
    ap.add_argument("--only", default=",".join(SECTIONS))
    ap.add_argument("--file", type=Path, required=True)
    ap.add_argument("--env", type=Path, required=True, help="KEY=VALUE file with the API keys")
    ap.add_argument("--cache", type=Path, help="cover lookup cache (default: .covers-cache.json next to --file)")
    ap.add_argument("--place-cache", type=Path, help="last good place.json (default: .place-cache.json next to --file)")
    ap.add_argument("--holiday-cache", type=Path, help="private public-holiday cache (default: .holidays-cache.json next to --file)")
    a = ap.parse_args(argv)
    # "feeds": every section read from the local feeds files, the place and its weather (FEEDS_ALIAS; timer htb-now-feeds)
    names = tuple(dict.fromkeys(x for n in a.only.split(",") if n.strip() for x in (FEEDS_ALIAS if n.strip() == "feeds" else (n.strip(),))))
    if not names or any(n not in SECTIONS for n in names):
        ap.error(f"--only: choose from feeds, {', '.join(SECTIONS)}")
    doc = update(a.file, names, env_file(a.env), log=print, cache=a.cache, place_cache=a.place_cache, holiday_cache=a.holiday_cache)
    print(f"wrote {a.file}")
    # Partial failures keep exit 0 (last-good values preserved); total run failure surfaces to systemd.
    if isinstance(doc, dict):
        checked = [n for n in names if n in doc]
        if checked and not any(bool((doc.get(n) or {}).get("ok")) for n in checked):
            return 1
    return 0


if __name__ == "__main__":  # pragma: no cover
    sys.exit(main())
