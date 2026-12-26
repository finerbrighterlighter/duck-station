"""now.json v2 (weather ducks, 2026-12-06, docs/plans/done/2026-12-06-weather-ducks.md): place.json from the
site, the current place (base + moves, midnight in the old zone), the `place` and `weather` sections, and
`aurora` only while the current latitude is 55 N or more. Sources stubbed (no live calls)."""

from __future__ import annotations

import json
import os
from datetime import datetime, timezone

import httpx
import respx

from htb import now

PLACE_URL = now.PLACE_URL
OM = now.OPEN_METEO
SEED = {"zone": "Asia/Bangkok", "city": "Bangkok", "lat": 13.775, "lon": 100.524,
        "moves": [{"from": "2027-01-19", "zone": "Europe/Oslo", "city": "Trondheim", "lat": 63.421, "lon": 10.391}]}
BEFORE = datetime(2027, 1, 18, 16, 59, tzinfo=timezone.utc)  # 23:59 on 18 January in Bangkok
AFTER = datetime(2027, 1, 18, 17, 0, tzinfo=timezone.utc)  # 00:00 on 19 January in Bangkok
T = datetime(2026, 12, 6, 5, 0, tzinfo=timezone.utc)  # 12:00 in Bangkok


def _om(router, t=31.4, code=0, wind=12.6, rise="2026-12-06T06:30", sset="2026-12-06T17:50", is_day=1):
    return router.get(OM).respond(json={
        "utc_offset_seconds": 25200,
        "current": {"time": "2026-12-06T12:00", "temperature_2m": t, "weather_code": code, "wind_speed_10m": wind, "is_day": is_day},
        "daily": {"time": ["2026-12-06"], "sunrise": [rise], "sunset": [sset]}})


def _run(tmp_path, names, when=T, env=None):
    return now.update(tmp_path / "now.json", names, env or {}, client=httpx.Client(), now=when,
                      place_cache=tmp_path / "place.json")


def test_place_at_follows_moves_at_midnight_in_the_old_zone():
    assert now.place_at(SEED, BEFORE) == {"city": "Bangkok", "zone": "Asia/Bangkok", "lat": 13.775, "lon": 100.524, "since": None}
    assert now.place_at(SEED, AFTER) == {"city": "Trondheim", "zone": "Europe/Oslo", "lat": 63.421, "lon": 10.391, "since": "2027-01-19"}
    # moves sorted by date; bad moves left out; empty city: the zone's last part; bad coordinates: None
    pj = {"zone": "Asia/Bangkok", "moves": [{"from": "2028-01-01", "zone": "America/New_York", "lat": 99, "lon": 0},
                                            {"from": "2027-01-19", "zone": "Europe/Oslo", "city": "Trondheim"},
                                            {"from": "bad", "zone": "UTC"}, {"from": "2027-06-01", "zone": "Mars/Base"}, "junk"]}
    assert now.place_at(pj, datetime(2027, 6, 1, 12, tzinfo=timezone.utc))["city"] == "Trondheim"
    ny = now.place_at(pj, datetime(2028, 6, 1, tzinfo=timezone.utc))
    assert ny == {"city": "New York", "zone": "America/New_York", "lat": None, "lon": None, "since": "2028-01-01"}
    # the next move counts at midnight in Oslo: 23:00 UTC on 31 December
    assert now.place_at(pj, datetime(2027, 12, 31, 22, 59, tzinfo=timezone.utc))["zone"] == "Europe/Oslo"
    assert now.place_at(pj, datetime(2027, 12, 31, 23, 0, tzinfo=timezone.utc))["zone"] == "America/New_York"
    # a bad base zone: Bangkok (as web/src/lib/based-in.ts placesOf)
    assert now.place_at({"zone": "Nowhere"}, T)["zone"] == "Asia/Bangkok"
    assert now.place_at({}, T)["city"] == "Bangkok"


def test_place_and_weather_sections(tmp_path):
    with respx.mock() as r:
        r.get(PLACE_URL).respond(json=SEED)
        om = _om(r)
        doc = _run(tmp_path, ("place", "weather"))
    assert doc["version"] == 2
    assert doc["place"]["ok"] is True
    assert doc["place"]["data"] == {"city": "Bangkok", "zone": "Asia/Bangkok", "lat": 13.775, "lon": 100.524, "since": None}
    w = doc["weather"]
    assert w["ok"] is True and w["fetched_at"] == "2026-12-06T05:00:00Z"
    assert w["data"] == {"city": "Bangkok", "t": 31, "cond": "clear", "day": True, "sunrise": "2026-12-05T23:30:00Z",
                         "sunset": "2026-12-06T10:50:00Z", "wind": 12.6}
    q = dict(om.calls[0].request.url.params)
    assert q == {"latitude": "13.775", "longitude": "100.524", "current": "temperature_2m,weather_code,precipitation,cloud_cover_low,cloud_cover_mid,cloud_cover_high,wind_speed_10m,is_day",
                 "hourly": "shortwave_radiation",  # the drum's light (2026-12-07); two days for hour 23
                 "daily": "sunrise,sunset", "timezone": "Asia/Bangkok", "forecast_days": "2", "wind_speed_unit": "ms"}
    # the good copy of place.json is kept for later failures
    assert json.loads((tmp_path / "place.json").read_text()) == SEED


def test_day_is_from_sunrise_and_sunset_and_words_come_from_wmo(tmp_path):
    night = datetime(2026, 12, 6, 11, 0, tzinfo=timezone.utc)  # 18:00 in Bangkok, after sunset
    with respx.mock() as r:
        r.get(PLACE_URL).respond(json=SEED)
        _om(r, t=-6.5, code=73, is_day=1)
        w = _run(tmp_path, ("weather",), when=night)["weather"]["data"]
    assert (w["t"], w["cond"], w["day"]) == (-6, "snow", False)  # round half to even, as the climate section
    with respx.mock() as r:  # no sunrise or sunset (polar day or night): Open-Meteo's is_day
        r.get(PLACE_URL).respond(json=SEED)
        r.get(OM).respond(json={"current": {"temperature_2m": 1, "weather_code": 61, "is_day": 0},
                                "daily": {"sunrise": [None], "sunset": [None]}})
        w = _run(tmp_path, ("weather",), when=night)["weather"]["data"]
    assert (w["cond"], w["day"], w["sunrise"], w["sunset"]) == ("rain", False, None, None)
    assert "wind" not in w  # no wind in the feed: the key is left out


def test_place_json_failure_uses_the_last_good_copy_then_the_seed(tmp_path):
    trd = {"zone": "Europe/Oslo", "city": "Trondheim", "lat": 63.421, "lon": 10.391, "moves": []}
    (tmp_path / "place.json").write_text(json.dumps(trd))
    with respx.mock() as r:
        r.get(PLACE_URL).respond(503)
        doc = _run(tmp_path, ("place",))
    assert doc["place"]["data"]["city"] == "Trondheim"
    (tmp_path / "place.json").unlink()
    with respx.mock() as r:
        r.get(PLACE_URL).respond(json={"not": "a place"})  # a bad file counts as a failure; no copy: the seed
        doc = _run(tmp_path, ("place",), when=AFTER)
    assert doc["place"]["data"]["city"] == "Trondheim" and doc["place"]["data"]["since"] == "2027-01-19"
    assert not (tmp_path / "place.json").exists()


def test_place_url_is_env_overridable_and_runs_without_place_need_no_fetch(tmp_path):
    with respx.mock() as r:
        route = r.get("https://beta.example/data/place.json").respond(json=SEED)
        _run(tmp_path, ("place",), env={"HTB_PLACE_URL": "https://beta.example/data/place.json"})
        assert route.called
    with respx.mock() as r:  # a run of other sections fetches no place.json
        r.get("https://music.htunteza.com/apis/web/v1/now-playing").respond(json={"currently_playing": True, "track": {"title": "x", "artists": []}})
        doc = _run(tmp_path, ("listening",))
        assert all(c.request.url.host != "htunteza.com" for c in r.calls)
    assert doc["listening"]["ok"] is True


def test_weather_without_coordinates_fails_and_keeps_the_last_good(tmp_path):
    with respx.mock() as r:
        r.get(PLACE_URL).respond(json=SEED)
        _om(r)
        _run(tmp_path, ("weather",))
    with respx.mock() as r:
        r.get(PLACE_URL).respond(json={"zone": "Asia/Tokyo", "moves": []})
        doc = _run(tmp_path, ("place", "weather"))
    assert doc["place"]["data"] == {"city": "Tokyo", "zone": "Asia/Tokyo", "lat": None, "lon": None, "since": None}
    assert doc["weather"]["ok"] is False and doc["weather"]["data"]["city"] == "Bangkok"  # the old city: the site's city check drops it


def test_aurora_only_in_the_north(tmp_path):
    (tmp_path / "now.json").write_text(json.dumps({"version": 1, "aurora": {"ok": True, "data": {"likely": True}}}))
    with respx.mock() as r:  # Bangkok: the section goes, nothing is fetched but place.json
        r.get(PLACE_URL).respond(json=SEED)
        doc = _run(tmp_path, ("aurora",), when=BEFORE)
        assert [c.request.url.host for c in r.calls] == ["htunteza.com"]
    assert "aurora" not in doc and doc["place"]["data"]["city"] == "Bangkok"
    night = datetime(2027, 1, 20, 22, 0, tzinfo=timezone.utc)
    f = tmp_path / "feeds" / "aurora" / "aurora.json"  # Trondheim: Kp and cloud from the feeds file
    f.parent.mkdir(parents=True)
    f.write_text(json.dumps({"place": {"city": "Trondheim", "lat": 63.43, "lon": 10.40},
                             "likely": True, "now": {"kp_30m": 5.0, "cloud": 10, "dark": True}}))
    os.utime(f, (night.timestamp(), night.timestamp()))
    with respx.mock() as r:
        r.get(PLACE_URL).respond(json=SEED)
        doc = _run(tmp_path, ("aurora",), when=night, env={"HTB_FEEDS_DIR": str(tmp_path / "feeds")})
        assert [c.request.url.host for c in r.calls] == ["htunteza.com"]
    assert doc["aurora"]["data"] == {"likely": True, "kp": 5.0, "dark": True, "cloud": 10, "place": "Trondheim"}
    assert doc["place"]["data"]["since"] == "2027-01-19"


def test_the_feeds_alias_writes_place_and_weather():
    assert now.FEEDS_ALIAS == (*now.FEEDS_SECTIONS, "place", "weather", "work")
    assert {"place", "weather"} <= set(now.SECTIONS)
