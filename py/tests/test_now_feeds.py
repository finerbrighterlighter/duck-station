"""now.json sections from the oslo feeds files (plan docs/plans/done/2026-12-05-tiles-b.md): climate,
air, fx, f1, mlb, research, bots, and photo_reach (Unsplash statistics, stubbed). Files in a temp
feeds folder (HTB_FEEDS_DIR); no live calls."""

from __future__ import annotations

import json
import os
from datetime import datetime, timedelta, timezone

import httpx
import pytest
import respx

from htb import now

T = datetime(2026, 12, 5, 9, 0, tzinfo=timezone.utc)

FILES = {
    "weather/weather.json": {"current": {"time": "2026-12-05T15:30", "temperature_2m": 34.7, "weather_code": 3}},
    "weather/trondheim.json": {"properties": {"timeseries": [
        {"time": "2026-12-05T08:00:00Z", "data": {"instant": {"details": {"air_temperature": -4.4}},
                                                  "next_1_hours": {"summary": {"symbol_code": "lightsnow_night"}}}},
        {"time": "2026-12-05T10:00:00Z", "data": {"instant": {"details": {"air_temperature": 9}}}}]}},
    "air/air.json": {"status": "ok", "data": {"aqi": 69, "dominentpol": "pm25", "time": {"iso": "2026-12-05T16:00:00+07:00"},
                                              "city": {"name": "EGAT, Some Street 12, Nonthaburi", "geo": [13.8, 100.5]}}},
    "air/trondheim.json": {"status": "ok", "data": {"aqi": 12, "dominentpol": "no2", "time": {"iso": "2026-12-05T10:00:00+01:00"},
                                                    "city": {"name": "Elgeseter gate, Trondheim"}}},
    "nok/nok.json": {"result": "success", "time_last_update_unix": int(datetime(2026, 12, 5, 0, 2, tzinfo=timezone.utc).timestamp()),
                     "rates": {"THB": 3.426503, "USD": 0.1}},
    "nok/history.json": {"2026-11-28": 3.47, "2026-12-05": 3.426503},
    "f1/next.json": {"season": 2026, "round": 23, "race": [{"raceName": "Abu Dhabi Grand Prix", "round": 23, "schedule": {
        "race": {"date": "2026-12-06", "time": "13:00:00"}, "qualy": {"date": "2026-12-05", "time": "14:00:00"},
        "fp1": {"date": "2026-12-04", "time": "09:30:00"}, "fp3": {"date": "2026-12-05", "time": "10:30:00Z"},
        "sprintQualy": {"date": None, "time": None}, "sprintRace": {"date": None, "time": None}},
        "circuit": {"circuitName": "Yas Marina Circuit", "country": "UAE", "city": "Abu Dhabi"}}]},
    "mlb/teams.json": {"version": 1, "updated_at": "x", "season": 2026, "phase": "off", "spring": "2027-02-19", "opening": "2027-03-24",
                       "teams": {"LAD": {"w": 97, "l": 65, "rank": 1, "div": "NL West", "gb": "-",
                                         "last": {"opp": "SD", "us": 1, "them": 5, "home": True, "date": "2026-09-27"}},
                                 "SD": {"w": 90, "l": 72, "rank": 2, "div": "NL West", "gb": "7.0"}}},
    "research/overview.json": {"updated": "x", "sources": [
        {"name": "medRxiv · Epi", "item": {"title": "Older <i>paper</i> &amp; more", "url": "https://www.medrxiv.org/content/1v1?rss=1", "date": "2026-12-03"}},
        {"name": "PubMed · Migraine registry", "item": {"title": "Newest  paper", "url": "https://pubmed.ncbi.nlm.nih.gov/431/?utm_source=Other&utm_content=SAVEDSEARCH&fc=None", "date": "2026-12-04"}},
        {"name": "arXiv · stat.ME", "item": None},
        {"name": "odd", "item": {"title": "No date", "url": "https://x.org/a", "date": "Thu, 04 Dec"}}]},
    "cloudflare/edge.json": {"requests": "44,036", "status": [{"class": "5xx", "count": "11,518"}], "has_5xx": True,
                             "hosts": [{"host": "usage.htunteza.com", "count": "1"}],
                             "recent_blocks": [{"host": "beta.htunteza.com", "path": "/.git/config", "country": "NL"}],
                             "blocked": "1,000+", "blocked_week": 6932, "blocked_week_days": 7, "blocked_week_capped": False},
}


@pytest.fixture
def feeds(tmp_path):
    root = tmp_path / "feeds"
    for rel, obj in FILES.items():
        p = root / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(json.dumps(obj))
        os.utime(p, (T.timestamp() - 600, T.timestamp() - 600))
    return root


def run(tmp_path, feeds, names=now.FEEDS_SECTIONS, when=T):
    return now.update(tmp_path / "now.json", tuple(names), {"HTB_FEEDS_DIR": str(feeds)}, client=httpx.Client(), now=when)


def test_every_feeds_section_with_public_fields_only(tmp_path, feeds):
    doc = run(tmp_path, feeds)
    for name in now.FEEDS_SECTIONS:
        assert doc[name]["ok"] is True, name
        assert doc[name]["fetched_at"] == "2026-12-05T08:50:00Z", name  # the files' time, not the run time
        assert doc[name]["tried_at"] == "2026-12-05T09:00:00Z"
        assert "_fetched_at" not in doc[name]["data"]
    assert doc["climate"]["data"] == {"bangkok": {"t": 35, "cond": "cloudy"}, "trondheim": {"t": -4, "cond": "snow"}, "gap": 39}
    assert doc["air"]["data"] == {"Asia/Bangkok": {"aqi": 69, "band": "moderate", "pol": "PM2.5", "at": "2026-12-05T16:00:00+07:00"},
                                  "Europe/Oslo": {"aqi": 12, "band": "good", "pol": "NO2", "at": "2026-12-05T10:00:00+01:00"}}
    assert doc["fx"]["data"] == {"rate": 3.43, "week": 3.47, "pct": 1.3, "dir": "down", "date": "2026-12-05"}
    f1 = doc["f1"]["data"]
    assert {k: f1[k] for k in ("race", "season", "round", "sessions")} == {"race": "Abu Dhabi Grand Prix", "season": 2026, "round": 23, "sessions": [
        {"k": "fp1", "t": "2026-12-04T09:30:00Z"}, {"k": "fp3", "t": "2026-12-05T10:30:00Z"},
        {"k": "quali", "t": "2026-12-05T14:00:00Z"}, {"k": "race", "t": "2026-12-06T13:00:00Z"}]}
    # at 09:00 UTC the next is FP3 at 10:30: in 1 h; Sat 17:30 in Bangkok, Sat 11:30 in Oslo
    assert (f1["state"], f1["gap_days"]) == ("on", None)
    assert f1["next"] == {"k": "fp3", "t": "2026-12-05T10:30:00Z", "in_n": 1, "in_u": "h",
                          "at": {"Asia/Bangkok": {"w": "Sat 17:30"}, "Europe/Oslo": {"w": "Sat 11:30"}}}
    assert doc["mlb"]["data"]["teams"]["LAD"]["last"] == {"opp": "SD", "us": 1, "them": 5, "home": True, "date": "2026-09-27", "res": "L"}
    assert "last" not in doc["mlb"]["data"]["teams"]["SD"]
    assert (doc["mlb"]["data"]["phase"], doc["mlb"]["data"]["spring"]) == ("off", "2027-02-19")
    assert (doc["mlb"]["data"]["spring_days"], doc["mlb"]["data"]["opening_days"]) == (76, 109)
    assert doc["research"]["data"] == {"title": "Newest paper", "url": "https://pubmed.ncbi.nlm.nih.gov/431/",
                                       "source": "PubMed · Migraine registry", "date": "2026-12-04"}
    assert doc["bots"]["data"] == {"week": 6932, "days": 7, "more": False}
    text = json.dumps(doc)
    for secret in ("EGAT", "Elgeseter", "Street", "13.8", "htunteza.com", ".git", "5xx", "11,518", "SAVEDSEARCH", "utm", "USD", "rss=1"):
        assert secret not in text, secret


def test_research_strips_markup(tmp_path, feeds):
    p = feeds / "research/overview.json"
    d = json.loads(p.read_text())
    d["sources"][1]["item"]["date"] = "2026-12-01"
    p.write_text(json.dumps(d))
    os.utime(p, (T.timestamp(), T.timestamp()))
    doc = run(tmp_path, feeds, ("research",))
    assert doc["research"]["data"]["title"] == "Older paper & more"
    assert doc["research"]["data"]["url"] == "https://www.medrxiv.org/content/1v1"


def test_old_or_missing_file_fails_and_keeps_data(tmp_path, feeds):
    run(tmp_path, feeds)
    p = feeds / "weather/trondheim.json"
    os.utime(p, (T.timestamp() - 4 * 3600, T.timestamp() - 4 * 3600))
    (feeds / "f1/next.json").unlink()
    doc = run(tmp_path, feeds, when=T + timedelta(minutes=10))
    assert doc["climate"]["ok"] is False and doc["climate"]["data"]["gap"] == 39
    assert doc["climate"]["fetched_at"] == "2026-12-05T08:50:00Z"
    assert doc["f1"]["ok"] is False and doc["f1"]["data"]["race"] == "Abu Dhabi Grand Prix"
    assert doc["fx"]["ok"] is True


def test_oldest_file_sets_fetched_at(tmp_path, feeds):
    p = feeds / "weather/weather.json"
    os.utime(p, (T.timestamp() - 7200, T.timestamp() - 7200))
    assert run(tmp_path, feeds, ("climate",))["climate"]["fetched_at"] == "2026-12-05T07:00:00Z"


def test_air_keeps_the_city_that_works(tmp_path, feeds):
    (feeds / "air/trondheim.json").unlink()
    doc = run(tmp_path, feeds, ("air",))
    assert doc["air"]["ok"] is True and list(doc["air"]["data"]) == ["Asia/Bangkok"]


def test_fx_without_history_has_no_change(tmp_path, feeds):
    (feeds / "nok/history.json").unlink()
    assert run(tmp_path, feeds, ("fx",))["fx"]["data"] == {"rate": 3.43, "week": None, "pct": None, "dir": None, "date": "2026-12-05"}


def test_bots_without_weekly_keys_fails(tmp_path, feeds):
    p = feeds / "cloudflare/edge.json"
    p.write_text(json.dumps({"blocked": "12"}))
    os.utime(p, (T.timestamp(), T.timestamp()))
    assert run(tmp_path, feeds, ("bots",))["bots"]["ok"] is False


def test_words():
    assert [now.wmo_word(c) for c in (0, 2, 3, 45, 61, 73, 95)] == ["clear", "partly", "cloudy", "fog", "rain", "snow", "storm"]
    assert [now.met_word(s) for s in ("clearsky_day", "fair_night", "heavysleetshowers_day", "rainandthunder", "fog", "x")] == \
        ["clear", "partly", "sleet", "storm", "fog", "cloudy"]
    assert [now.aqi_band(a) for a in (0, 50, 51, 101, 151, 201, 301)] == ["good", "good", "moderate", "sensitive", "unhealthy", "very", "hazardous"]


def test_other_timers_keep_the_new_sections(tmp_path, feeds):
    run(tmp_path, feeds)
    with respx.mock:
        doc = now.update(tmp_path / "now.json", ("listening",), {}, client=httpx.Client(), now=T)
    for name in now.FEEDS_SECTIONS:
        assert name in doc, name


@respx.mock
def test_photo_reach(tmp_path):
    route = respx.get("https://api.unsplash.com/users/finerbrighterlighter/statistics").respond(
        json={"username": "finerbrighterlighter", "downloads": {"total": 14211, "historical": {"values": [1]}},
              "views": {"total": 2134567, "historical": {"values": [2]}}})
    doc = now.update(tmp_path / "now.json", ("photo_reach",), {"HTB_UNSPLASH_KEY": "k123"}, client=httpx.Client(), now=T)
    assert doc["photo_reach"]["ok"] is True
    assert doc["photo_reach"]["data"] == {"views": 2134567, "downloads": 14211, "views_s": "2.1M", "downloads_s": "14.2K",
                                          "href": "https://unsplash.com/@finerbrighterlighter"}
    assert route.calls[0].request.headers["Authorization"] == "Client-ID k123"
    assert "k123" not in json.dumps(doc)


def test_only_feeds_alias(tmp_path, feeds, monkeypatch):
    env = tmp_path / "web.env"
    env.write_text(f"HTB_FEEDS_DIR={feeds}\n")
    seen = {}
    monkeypatch.setattr(now, "update", lambda path, names, *a, **k: seen.setdefault("names", names))
    assert now.main(["--file", str(tmp_path / "n.json"), "--env", str(env), "--only", "listening,feeds"]) == 0
    assert seen["names"] == ("listening", *now.FEEDS_ALIAS)
    with pytest.raises(SystemExit):
        now.main(["--file", str(tmp_path / "n.json"), "--env", str(env), "--only", "nope"])


def test_compact():
    assert [now.compact(n) for n in (0, 999, 1000, 1250, 14211, 999_950, 2_134_567, 1_250_000_000)] == \
        ["0", "999", "1K", "1.3K", "14.2K", "1M", "2.1M", "1.3B"]


def test_f1_next_states():
    S = [{"k": "fp1", "t": "2027-03-13T01:30:00Z"}, {"k": "race", "t": "2027-03-15T04:00:00Z"}]
    assert now.f1_next(S, datetime(2026, 12, 7, tzinfo=timezone.utc)) == {"state": "off", "next": None, "gap_days": 97}
    assert now.f1_next(S, datetime(2027, 3, 16, tzinfo=timezone.utc)) == {"state": "none", "next": None, "gap_days": None}
    for at, want in ((datetime(2027, 3, 13, 1, 29, 30, tzinfo=timezone.utc), (0, "now")), (datetime(2027, 3, 13, 0, 50, tzinfo=timezone.utc), (40, "m")),
                     (datetime(2027, 3, 10, 1, 0, tzinfo=timezone.utc), (3, "d"))):
        n = now.f1_next(S, at)["next"]
        assert (n["in_n"], n["in_u"]) == want


def test_wmo_word_trace_drizzle_and_thin_high_cloud():
    # Bangkok 2026-12-18 12:30: model drizzle at 0.03 mm under 98 % high cloud; airports: no rain, few clouds
    cur = {"precipitation": 0.03, "cloud_cover_low": 14, "cloud_cover_mid": 13, "cloud_cover_high": 98}
    assert now.wmo_word(51, cur) == "partly"
    assert now.wmo_word(61, {**cur, "precipitation": 0.4}) == "rain"
    assert now.wmo_word(51, {"precipitation": 0.03}) == "cloudy"  # no layers: trace drizzle -> cloudy
    assert now.wmo_word(3, {"cloud_cover_low": 10, "cloud_cover_mid": 5, "cloud_cover_high": 40}) == "clear"
    assert now.wmo_word(1, {"cloud_cover_low": 90, "cloud_cover_mid": 0, "cloud_cover_high": 0}) == "cloudy"
    assert now.wmo_word(95, {**cur, "precipitation": 0.0}) == "storm"
    assert now.wmo_word(51) == "rain"
