"""now.json aurora section (2026-12-05, docs/plans/done/2026-12-05-name-duck-holidays.md): Kp, cloud, dark
and `likely`. Since 2026-12-06 the place comes from the site's place.json (stubbed here:
based in Trondheim). Since 2026-12-11 Kp and cloud come from the feeds file aurora/aurora.json
(written here into a temp HTB_FEEDS_DIR); the section makes no SWPC or Open-Meteo call. Since 2026-12-11
(later) the verdict too: `likely` is the file's `likely` (feeds tests the rule)."""

from __future__ import annotations

import json
import os
from datetime import datetime, timezone

import httpx
import respx

from htb import now

NIGHT = datetime(2026, 12, 5, 22, 0, tzinfo=timezone.utc)  # Trondheim, dark
NOON = datetime(2026, 6, 21, 11, 15, tzinfo=timezone.utc)  # Trondheim, midsummer noon
TRD = {"zone": "Europe/Oslo", "city": "Trondheim", "lat": 63.421, "lon": 10.391, "moves": []}
TROMSO = {**TRD, "city": "Tromsø", "lat": 69.649, "lon": 18.955}


def _feed(tmp_path, kp=4.33, cloud=22, when=NIGHT, place=None, likely=True, dark=True):
    d = tmp_path / "feeds" / "aurora"
    d.mkdir(parents=True, exist_ok=True)
    f = d / "aurora.json"
    f.write_text(json.dumps({"place": place or {"city": "Trondheim", "lat": 63.43, "lon": 10.40},
                             "likely": likely, "now": {"kp_30m": kp, "cloud": cloud, "dark": dark}}))
    os.utime(f, (when.timestamp(), when.timestamp()))
    return {"HTB_FEEDS_DIR": str(tmp_path / "feeds")}


def _run(tmp_path, env, when=NIGHT, place=TRD, name="now.json"):
    with respx.mock() as r:
        r.get(now.PLACE_URL).respond(json=place)
        doc = now.update(tmp_path / name, ("aurora",), env, client=httpx.Client(), now=when)
        hosts = {c.request.url.host for c in r.calls}
    assert hosts == {"htunteza.com"}  # place.json only: no aurora fetch of its own
    return doc


def test_likely_dark_kp_cloud(tmp_path):
    doc = _run(tmp_path, _feed(tmp_path))
    assert doc["aurora"]["ok"] is True
    assert doc["aurora"]["data"] == {"likely": True, "kp": 4.33, "dark": True, "cloud": 22, "place": "Trondheim"}
    assert doc["aurora"]["fetched_at"] == "2026-12-05T22:00:00Z"  # the feeds file's time


def test_the_file_decides(tmp_path):
    data = _run(tmp_path, _feed(tmp_path, kp=2.0, cloud=10, likely=True))["aurora"]["data"]  # e.g. a solar wind storm
    assert data["likely"] is True and data["kp"] == 2.0
    data = _run(tmp_path, _feed(tmp_path, likely=False, dark=False))["aurora"]["data"]
    assert data["likely"] is False and data["dark"] is False
    data = _run(tmp_path, _feed(tmp_path, kp=None))["aurora"]["data"]  # no Kp: still a section, kp null
    assert data["kp"] is None


def test_failed_source_is_never_likely(tmp_path):
    env = _feed(tmp_path)
    _run(tmp_path, env)
    _feed(tmp_path, cloud=None)  # the collector found no cloud value
    a = _run(tmp_path, env)["aurora"]
    assert a["ok"] is False and a["data"]["likely"] is False
    assert a["fetched_at"] == "2026-12-05T22:00:00Z" and a["data"]["kp"] == 4.33  # the last good values stay
    _feed(tmp_path, when=datetime(2026, 12, 5, 20, 30, tzinfo=timezone.utc))  # 90 min old: dead collector
    a = _run(tmp_path, env, name="old.json")["aurora"]
    assert a["ok"] is False and a["data"] is None
    a = _run(tmp_path, {"HTB_FEEDS_DIR": str(tmp_path / "none")}, name="none.json")["aurora"]
    assert a["ok"] is False and a["data"] is None


def test_other_northern_city_fails(tmp_path):
    a = _run(tmp_path, _feed(tmp_path), place=TROMSO)["aurora"]  # Trondheim's cloud is not Tromsø's
    assert a["ok"] is False and a["data"] is None
