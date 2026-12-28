"""Unsplash tile links, resolved at publish time on fib (docs/plans/done/2026-12-05-portrait-tile.md P8).

The Unsplash tile (web/src/components/tiles/Photo.astro) takes a pasted link:
  source ""          `photo_url`  an Unsplash photo page, https://unsplash.com/photos/<slug-or-id>
  source "unsplash"  `user_url`   an Unsplash profile, https://unsplash.com/@<user>; empty = the owner

The build never holds the API key, so the publish resolves the links first (htb.publish.run,
before the astro build) with HTB_UNSPLASH_KEY from ~/.config/duck_station/web.env, and writes
web/.cache/unsplash-resolve.json:
  {"photos": {<id>: {raw, href, alt, width, height, user: {username, name, profile}, fetched_at}},
   "users":  {<username>: {username, name, profile, photos: [{raw, href, alt, date, width, height}], fetched_at}}}
The build reads only that file (web/src/lib/unsplash-resolve.ts). The owner's own photos for a
random tile come from now.json as before (no entry here). A failed lookup keeps the last good
entry and returns a warning; it never fails the publish.

    python -m htb.unsplash resolve <photo-or-user-url> ...   resolve links by hand into the cache

The URL rules mirror web/src/lib/unsplash-pick.ts (unsplashPhotoId, unsplashUser).
"""
from __future__ import annotations

import json
import os
import re
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[2]
CACHE = ROOT / "web" / ".cache" / "unsplash-resolve.json"
OWNER = json.loads((ROOT / "web" / "src" / "lib" / "owner.json").read_text(encoding="utf-8"))["unsplash"]
API = "https://api.unsplash.com"
PHOTOS_MAX = 30
HOSTS = {"unsplash.com", "www.unsplash.com"}
ID_RE = re.compile(r"^[A-Za-z0-9_-]{11}$")
USER_RE = re.compile(r"^[A-Za-z0-9_]{1,60}$")

Getter = Callable[[str, dict], Any]  # (url, params) -> parsed JSON; raises on any failure


def _parts(url: str) -> list[str] | None:
    try:
        u = urlsplit(str(url or "").strip())
    except ValueError:
        return None
    if u.scheme not in ("https", "http") or (u.hostname or "").lower() not in HOSTS:
        return None
    return [p for p in u.path.split("/") if p]


def photo_id(url: str) -> str | None:
    """The photo id of an Unsplash photo page: /photos/<id>, /photos/<slug>-<id>, also with a
    language prefix (/de/fotos/<slug>-<id>). None for anything else."""
    parts = _parts(url)
    if not parts:
        return None
    if parts[0] == "photos" and len(parts) == 2:
        seg = parts[1]
    elif len(parts) == 3 and re.fullmatch(r"[a-z]{2}(-[A-Za-z]{2})?", parts[0]):
        seg = parts[2]
    else:
        return None
    if ID_RE.match(seg):
        return seg
    if len(seg) > 12 and seg[-12] == "-" and ID_RE.match(seg[-11:]):
        return seg[-11:]
    return None


def user_name(url: str) -> str | None:
    """The user name of an Unsplash profile link (https://unsplash.com/@user). None for anything else."""
    parts = _parts(url)
    if not parts or len(parts) != 1 or not parts[0].startswith("@"):
        return None
    name = parts[0][1:]
    return name if USER_RE.match(name) else None


def _https(url: Any, hosts: set[str]) -> str:
    """The URL when it is https on one of `hosts`, else "" (API values reach href and src)."""
    try:
        u = urlsplit(str(url or ""))
    except ValueError:
        return ""
    return str(url) if u.scheme == "https" and (u.hostname or "").lower() in hosts else ""


def _user(u: dict) -> dict:
    name = str(u.get("username") or "")
    if not USER_RE.match(name):
        name = ""
    return {"username": name, "name": str(u.get("name") or name),
            "profile": _https((u.get("links") or {}).get("html"), HOSTS) or (f"https://unsplash.com/@{name}" if name else "https://unsplash.com/")}


def _alt(p: dict, fallback: str) -> str:
    words = " ".join(str(p.get("alt_description") or p.get("description") or "").split())
    return words[:1].upper() + words[1:] if words else fallback


def photo_row(p: dict) -> dict | None:
    raw = _https((p.get("urls") or {}).get("raw"), {"images.unsplash.com"})
    href = _https((p.get("links") or {}).get("html"), HOSTS)
    if not raw or not href:
        return None
    user = _user(p.get("user") or {})
    return {"raw": raw, "href": href,
            "alt": _alt(p, f"Photo by {user['name'] or 'an Unsplash photographer'}"),
            "date": str(p.get("created_at") or "")[:10],
            "width": int(p.get("width") or 0), "height": int(p.get("height") or 0), "user": user}


def wanted(tiles: list[dict]) -> tuple[set[str], set[str]]:
    """(photo ids, user names) the Unsplash tiles name; the owner's random tile needs no lookup."""
    ids: set[str] = set()
    users: set[str] = set()
    for t in tiles:
        if t.get("type") != "Unsplash":
            continue
        s = t.get("settings") if isinstance(t.get("settings"), dict) else {}
        if s.get("source") == "unsplash":
            name = user_name(s.get("user_url") or "")
            if name and name.lower() != OWNER:
                users.add(name)
        else:
            pid = photo_id(s.get("photo_url") or "")
            if pid:
                ids.add(pid)
    return ids, users


def load(path: Path = CACHE) -> dict:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        data = {}
    return {"photos": dict(data.get("photos") or {}), "users": dict(data.get("users") or {})}


def save(cache: dict, path: Path = CACHE) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=path.name, suffix=".tmp")
    with os.fdopen(fd, "w", encoding="utf-8") as fh:
        json.dump(cache, fh, indent=1, ensure_ascii=False)
        fh.write("\n")
    os.replace(tmp, path)


def http_getter(key: str) -> Getter:
    import httpx

    client = httpx.Client(timeout=20, headers={"Authorization": f"Client-ID {key}", "Accept-Version": "v1"})

    def get(url: str, params: dict) -> Any:
        return client.get(url, params=params).raise_for_status().json()

    return get


def resolve(ids: set[str], users: set[str], get: Getter | None, cache: dict, now: str) -> list[str]:
    """Look up each id and user into `cache` (in place). Returns warnings; a failure keeps the old entry."""
    warnings: list[str] = []
    if (ids or users) and get is None:
        missing = [f"photo {i}" for i in sorted(ids) if i not in cache["photos"]] + [f"user {u}" for u in sorted(users) if u not in cache["users"]]
        warnings.append("Unsplash: no HTB_UNSPLASH_KEY in web.env; the build uses the last good lookups"
                        + (f" (none yet for {', '.join(missing)}: those tiles show no photo)" if missing else ""))
        return warnings
    for pid in sorted(ids):
        try:
            row = photo_row(get(f"{API}/photos/{pid}", {}))
            if row is None:
                raise ValueError("no image URL")
            cache["photos"][pid] = row | {"fetched_at": now}
        except Exception as exc:  # noqa: BLE001 - keep the last good entry
            keep = "keeps the last good lookup" if pid in cache["photos"] else "shows no photo"
            warnings.append(f"Unsplash photo {pid}: {type(exc).__name__}: {exc}; the tile {keep}")
    for name in sorted(users):
        try:
            u = _user(get(f"{API}/users/{name}", {}))
            rows = [r for r in (photo_row(p) for p in get(f"{API}/users/{name}/photos", {"per_page": PHOTOS_MAX, "order_by": "latest"}) or []) if r]
            if not rows:
                raise ValueError("no photos")
            cache["users"][name] = u | {"photos": [{k: v for k, v in r.items() if k != "user"} for r in rows], "fetched_at": now}
        except Exception as exc:  # noqa: BLE001
            keep = "keeps the last good lookup" if name in cache["users"] else "shows no photo"
            warnings.append(f"Unsplash user {name}: {type(exc).__name__}: {exc}; the tile {keep}")
    return warnings


def resolve_tiles(tiles: list[dict], key: str | None = None, get: Getter | None = None, path: Path = CACHE) -> list[str]:
    """Publish step: resolve what the shown Unsplash tiles name, write the cache, return warnings."""
    ids, users = wanted(tiles)
    if not ids and not users:
        return []
    if get is None and key:
        get = http_getter(key)
    cache = load(path)
    warnings = resolve(ids, users, get, cache, datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"))
    save(cache, path)
    return warnings


def main(argv: list[str]) -> int:
    if len(argv) < 2 or argv[0] != "resolve":
        print(__doc__)
        return 2
    from htb.publish.run import web_env

    tiles = []
    for url in argv[1:]:
        if photo_id(url):
            tiles.append({"type": "Unsplash", "settings": {"photo_url": url}})
        elif user_name(url):
            tiles.append({"type": "Unsplash", "settings": {"source": "unsplash", "user_url": url}})
        else:
            print(f"not an Unsplash photo or profile link: {url}", file=sys.stderr)
            return 2
    for w in resolve_tiles(tiles, key=web_env().get("HTB_UNSPLASH_KEY")):
        print(f"warning: {w}")
    print(f"cache: {CACHE}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
