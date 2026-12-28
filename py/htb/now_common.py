"""The parts of now.json that fib needs without the oslo fetcher (htb.now): the path of the
mirrored file and the Based in rule. No third-party imports, so the publish path and the CV
build never load the 1,700-line fetcher. On oslo, now.py imports this file from its own
folder (ops/oslo-now/deploy.sh copies both).

    now_file()          $HTB_NOW_FILE, default <project>/var/now.json (the fib mirror)
    place_at(pj, t)     the place of a place.json value at instant t
"""

from __future__ import annotations

import json
import os
import re
from datetime import datetime
from pathlib import Path
from typing import Any

ROOT = Path(os.environ.get("HTB_ROOT") or Path(__file__).resolve().parents[2])  # data root (htb.buildsrc)
DEFAULT_FILE = ROOT / "var" / "now.json"
_ZONES_FILES = (Path(__file__).with_name("zones.json"),
                Path(__file__).resolve().parents[2] / "web" / "src" / "lib" / "zones.json")
_ZONES_FALLBACK = {
    "default_place": {"zone": "Asia/Bangkok", "city": "Bangkok", "lat": 13.775, "lon": 100.524},
    "seed_move": {"from": "2027-01-19", "zone": "Europe/Oslo", "city": "Trondheim", "lat": 63.421, "lon": 10.391},
    "aurora_min_lat": 55.0,
}


def load_zones() -> dict[str, Any]:
    for p in _ZONES_FILES:
        if p.is_file():
            return json.loads(p.read_text(encoding="utf-8"))
    return _ZONES_FALLBACK


ZONES = load_zones()
DEFAULT_PLACE = dict(ZONES["default_place"])  # a bad base zone
YMD_RE = re.compile(r"\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])")


def now_file() -> Path:
    return Path(os.environ.get("HTB_NOW_FILE") or DEFAULT_FILE)


def _zone_ok(zone: Any) -> bool:
    from zoneinfo import ZoneInfo

    if not isinstance(zone, str) or not zone.strip():
        return False
    try:
        ZoneInfo(zone.strip())
        return True
    except (ValueError, KeyError, OSError):  # ZoneInfoNotFoundError is a KeyError
        return False


def _coord(v: Any, limit: float) -> float | None:
    if isinstance(v, bool) or not isinstance(v, (int, float)) or v != v or abs(v) > limit:
        return None
    return float(v)


def _place(p: dict, zone: str) -> dict:
    """One place: the city (empty: the zone's last part, as based-in.ts cityName) and its coordinates (both or none)."""
    city = str(p.get("city") or "").strip() if not re.search(r"[|~]", str(p.get("city") or "")) else ""
    lat, lon = _coord(p.get("lat"), 90), _coord(p.get("lon"), 180)
    if lat is None or lon is None:
        lat = lon = None
    return {"city": city or zone.split("/")[-1].replace("_", " "), "zone": zone, "lat": lat, "lon": lon}


def day_in(t: datetime, zone: str) -> str:
    from zoneinfo import ZoneInfo

    return t.astimezone(ZoneInfo(zone)).date().isoformat()


def place_at(pj: Any, t: datetime) -> dict:
    """The place of a place.json value at instant t: {city, zone, lat, lon, since} (since: the date of the
    move that made it current, None for the base). The rules of web/src/lib/based-in.ts placesOf and
    placeAt: a bad base zone is Bangkok, bad moves are left out, moves count in date order, each from
    midnight in the zone before it."""
    pj = pj if isinstance(pj, dict) else {}
    base = {**_place(pj, pj["zone"].strip()), "since": None} if _zone_ok(pj.get("zone")) else {**DEFAULT_PLACE, "since": None}
    moves = [{**_place(m, m["zone"].strip()), "since": m["from"]} for m in pj.get("moves") or []
             if isinstance(m, dict) and YMD_RE.fullmatch(str(m.get("from") or "")) and _zone_ok(m.get("zone"))]
    moves.sort(key=lambda m: m["since"])
    cur = base
    for m in moves:
        if day_in(t, cur["zone"]) >= m["since"]:
            cur = m
    return cur
