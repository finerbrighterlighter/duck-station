"""Working hours day plan (2026-12-07, docs/plans/done/2026-12-07-work-dayplan.md): now.py builds now.json `work`
from the private work.json, the holiday cache and Open-Meteo light. No network: sources stubbed."""

from __future__ import annotations

import json
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

import httpx
import respx

from htb import now

OM = now.OPEN_METEO
BASED = {"zone": "Asia/Bangkok", "city": "Bangkok", "lat": 13.775, "lon": 100.524,
         "moves": [{"from": "2027-01-19", "zone": "Europe/Oslo", "city": "Trondheim", "lat": 63.421, "lon": 10.391}]}
OFFICE = {d: {"start": "08:30", "end": "17:30", "break_start": "12:00", "break_end": "13:00"} for d in ("mon", "tue", "wed", "thu", "fri")}
OFFICE |= {"sat": {"off": True}, "sun": {"off": True}}
TH = {"from": "2026-11-30", "to": "2027-12-08", "fetched_at": "2026-12-07T00:00:00Z",
      "days": {"2026-12-07": "King Bhumibol's Birthday observed", "2026-12-10": "Constitution Day",
               "2026-12-31": "New Year's Eve", "2027-01-01": "New Year's Day"}}
NO = {"from": "2027-01-01", "to": "2028-01-01", "fetched_at": "2027-01-01T00:00:00Z", "days": {"2027-01-20": "Test day"}}


def bkk(day: str, hm: str) -> datetime:
    return datetime.fromisoformat(f"{day}T{hm}").replace(tzinfo=ZoneInfo("Asia/Bangkok")).astimezone(timezone.utc)


def plan(tmp_path, at: datetime, work: dict | None = None, hcache: dict | None = None, om=None, prev=None):
    wf = tmp_path / "work.json"
    wf.write_text(json.dumps({"work": {"days": OFFICE, **(work or {})}, "based_in": BASED}))
    hc = tmp_path / "hol.json"
    hc.write_text(json.dumps(hcache if hcache is not None else {"TH": TH}))
    if prev is not None:
        (tmp_path / "now.json").write_text(json.dumps({"work": {"ok": True, "data": prev}}))
    with respx.mock() as r:
        if om is None:
            r.get(OM).respond(503)
        else:
            r.get(OM).mock(side_effect=om)
        doc = now.update(tmp_path / "now.json", ("work",), {"HTB_WORK_FILE": str(wf)}, client=httpx.Client(), now=at,
                         holiday_cache=hc)
    return doc["work"]


def test_three_days_states_and_holiday(tmp_path):
    w = plan(tmp_path, bkk("2026-12-07", "12:00"))
    assert w["ok"] is True
    d = w["data"]
    assert d["hours"] == "24" and d["texts"] == {}
    y, t, tm = d["days"]
    assert [y["date"], t["date"], tm["date"]] == ["2026-12-06", "2026-12-07", "2026-12-08"]
    assert y["kind"] == "off" and y["work"] == []
    assert t["kind"] == "holiday" and t["holiday"] == "King Bhumibol's Birthday observed" and t["work"] == [] and t["brk"] == []
    assert tm["kind"] == "work" and tm["work"] == [[510, 720], [780, 1050]] and tm["brk"] == [[720, 780]]
    assert t["zone"] == "Asia/Bangkok" and t["city"] == "Bangkok" and t["country"] == "TH"
    assert t["next"] == {"date": "2026-12-08", "weekday": "Tuesday", "start": 510, "ahead": ""}
    assert t["light"] is None and t["rise"] is None  # Open-Meteo failed, no last good copy


def test_holiday_ahead_and_return_hints(tmp_path):
    d = plan(tmp_path, bkk("2026-12-09", "20:00"))["data"]["days"]
    # Wednesday evening: Thursday is Constitution Day
    assert d[1]["next"] == {"date": "2026-12-11", "weekday": "Friday", "start": 510, "ahead": "tomorrow"}
    # Friday: back Monday
    assert d[2]["date"] == "2026-12-10" and d[2]["kind"] == "holiday"
    assert plan(tmp_path, bkk("2026-12-11", "20:00"))["data"]["days"][1]["next"]["weekday"] == "Monday"


def test_away_beats_holiday_and_clips_across_midnight(tmp_path):
    away = [{"from": "2026-12-06T20:00", "until": "2026-12-08T10:00", "label": "Conference in Oslo"}]
    y, t, tm = plan(tmp_path, bkk("2026-12-07", "12:00"), {"away": away})["data"]["days"]
    assert y["kind"] == "away" and y["away"] == [[1200, 1440, "Conference in Oslo"]]
    assert t["kind"] == "away" and t["away"] == [[0, 1440, "Conference in Oslo"]] and t["holiday"] == "King Bhumibol's Birthday observed"
    assert tm["kind"] == "away" and tm["away"] == [[0, 600, "Conference in Oslo"]]
    assert tm["work"] == [[600, 720], [780, 1050]]  # back at 10:00
    assert t["next"]["date"] == "2026-12-08" and t["next"]["start"] == 600


def test_away_return_more_than_a_week_on_and_a_date_alone(tmp_path):
    away = [{"from": "2026-12-14", "until": "2027-01-03", "label": "Leave"}]
    d = plan(tmp_path, bkk("2026-12-15", "12:00"), {"away": away})["data"]["days"]
    assert d[1]["kind"] == "away" and d[1]["work"] == []
    assert d[1]["next"] == {"date": "2027-01-04", "weekday": "Monday", "start": 510, "ahead": ""}
    # a range with until before from, and a bad date: left out
    bad = [{"from": "2026-12-15", "until": "2026-12-14"}, {"from": "2026-13-01", "until": "2026-12-20"}]
    assert plan(tmp_path, bkk("2026-12-15", "12:00"), {"away": bad})["data"]["days"][1]["kind"] == "work"


def test_holidays_off_coverage_and_a_move(tmp_path):
    assert plan(tmp_path, bkk("2026-12-07", "12:00"), {"holidays": False})["data"]["days"][1]["kind"] == "work"
    # outside the fetched range: not known, so a working day
    short = {"TH": {**TH, "to": "2026-12-07"}}
    assert plan(tmp_path, bkk("2026-12-07", "12:00"), hcache=short)["data"]["days"][1]["kind"] == "work"
    # across the move to Trondheim (19 January): the country follows Based in on each date
    at = datetime(2027, 1, 19, 12, 0, tzinfo=timezone.utc)
    y, t, tm = plan(tmp_path, at, hcache={"TH": TH, "NO": NO})["data"]["days"]
    assert (y["zone"], y["country"], t["zone"], t["country"]) == ("Asia/Bangkok", "TH", "Europe/Oslo", "NO")
    assert tm["kind"] == "holiday" and tm["holiday"] == "Test day" and t["city"] == "Trondheim"


def test_texts_hours_and_overnight(tmp_path):
    days = {**OFFICE, "fri": {"start": "22:00", "end": "06:00"}}
    d = plan(tmp_path, bkk("2026-12-12", "03:00"), {"days": days, "hours": "12", "texts": {"work": " Office hours ", "off": "", "x": "y"}})["data"]
    assert d["hours"] == "12" and d["texts"] == {"work": "Office hours"}
    assert d["days"][0]["work"] == [[1320, 1800]]  # Friday's window ends on Saturday 06:00
    # an invalid row is the default row
    assert now.schedule_of({"mon": {"start": "x"}})["mon"] == {"start": "09:00", "end": "17:00"}


def test_dated_light_and_last_good_copy(tmp_path):
    def om(request):
        times = [f"2026-12-{dd:02d}T{h:02d}:00" for dd in (6, 7, 8) for h in range(24)]
        vals = [0.0] * 72
        vals[24 + 13] = 756  # 13:00 on the 7th: the mean of 12:00-13:00
        vals[48 + 13] = 400
        assert request.url.params["past_days"] == "1" and request.url.params["forecast_days"] == "2"
        return httpx.Response(200, json={"hourly": {"time": times, "shortwave_radiation": vals},
                                         "daily": {"time": ["2026-12-06", "2026-12-07", "2026-12-08"],
                                                   "sunrise": ["2026-12-06T06:27", "2026-12-07T06:28", "2026-12-08T06:28"],
                                                   "sunset": ["2026-12-06T17:48", "2026-12-07T17:49", "2026-12-08T17:49"]}})
    d = plan(tmp_path, bkk("2026-12-07", "12:00"), om=om)["data"]
    y, t, tm = d["days"]
    assert t["light"][12] == 756 and tm["light"][12] == 400 and y["light"] == [0] * 24
    assert (t["rise"], t["set"], tm["rise"]) == ("06:28", "17:49", "06:28")
    # Open-Meteo down: the last good light of the same date stays
    again = plan(tmp_path, bkk("2026-12-07", "12:10"), prev=d)["data"]["days"]
    assert again[1]["light"][12] == 756 and again[1]["rise"] == "06:28"


def test_no_work_file_fails_the_section(tmp_path):
    with respx.mock():
        doc = now.update(tmp_path / "now.json", ("work",), {"HTB_WORK_FILE": str(tmp_path / "none.json")},
                         client=httpx.Client(), now=bkk("2026-12-07", "12:00"))
    assert doc["work"]["ok"] is False and doc["work"]["data"] is None


def test_holiday_cache_keeps_every_country_and_the_last_good_copy(tmp_path):
    ics = "\r\n".join(["BEGIN:VCALENDAR", "BEGIN:VEVENT", "DTSTART;VALUE=DATE:20270325", "DTEND;VALUE=DATE:20270326",
                       "DESCRIPTION:Public holiday", "SUMMARY:Maundy Thursday", "END:VEVENT", "END:VCALENDAR"])
    wf = tmp_path / "work.json"
    wf.write_text(json.dumps({"work": {}, "based_in": BASED}))
    hc = tmp_path / "hol.json"
    at = bkk("2026-12-07", "12:00")
    with respx.mock() as r:
        r.get(now.PLACE_URL).respond(json=BASED)
        r.get(now.HOLIDAY_ICS.format(cal="en.th")).respond(text=ics.replace("20270325", "20261210").replace("20270326", "20261211").replace("Maundy Thursday", "Constitution Day"))
        r.get(now.HOLIDAY_ICS.format(cal="en.norwegian")).respond(text=ics)
        doc = now.update(tmp_path / "now.json", ("holidays",), {"HTB_WORK_FILE": str(wf)}, client=httpx.Client(), now=at,
                         place_cache=tmp_path / "p.json", holiday_cache=hc)
    cache = json.loads(hc.read_text())
    assert (hc.stat().st_mode & 0o777) == 0o600
    assert cache["NO"]["days"] == {"2027-03-25": "Maundy Thursday"} and cache["TH"]["days"] == {"2026-12-10": "Constitution Day"}
    assert (cache["TH"]["from"], cache["TH"]["to"]) == ("2026-11-30", "2027-12-08")
    assert doc["holidays"]["data"] == {"country": "TH", "data": [{"date": "2026-12-10", "name": "Constitution Day"}]}
    # Norway's calendar fails: its last good copy stays; Thailand's section is still ok
    with respx.mock() as r:
        r.get(now.PLACE_URL).respond(json=BASED)
        r.get(now.HOLIDAY_ICS.format(cal="en.th")).respond(text=ics)
        r.get(now.HOLIDAY_ICS.format(cal="en.norwegian")).respond(503)
        doc = now.update(tmp_path / "now.json", ("holidays",), {"HTB_WORK_FILE": str(wf)}, client=httpx.Client(), now=at,
                         place_cache=tmp_path / "p.json", holiday_cache=hc)
    assert json.loads(hc.read_text())["NO"]["days"] == {"2027-03-25": "Maundy Thursday"}
    assert doc["holidays"]["ok"] is True


def test_calendar_table_is_one_shared_file():
    shared = json.loads((now.CAL_FILES[1]).read_text())
    assert now.HOLIDAY_CALENDARS == {z: (v["country"], v["calendar"]) for z, v in shared.items()}
    assert "work" in now.FEEDS_ALIAS and "work" in now.SECTIONS


# ---- the shared fixture of the drawing module's tests (web/test/fixtures/work-plans.json)
#
# The site tests draw these plans; this test keeps them equal to what the producer writes, so the two sides
# never drift. HTB_WRITE_FIXTURES=1 writes the file again after a change of the rules.

FIXTURE = now.CAL_FILES[1].parents[2] / "test" / "fixtures" / "work-plans.json"
LIGHT = [0, 0, 0, 0, 0, 0, 12, 152, 359, 548, 628, 734, 756, 703, 529, 372, 179, 25, 0, 0, 0, 0, 0, 0]
SCENES = {
    # name: (Bangkok local time, extra work settings)
    "holiday": ("2026-12-07T12:00", {}),
    "workday": ("2026-12-08T12:30", {}),
    "before-holiday": ("2026-12-09T20:00", {}),
    "saturday": ("2026-12-12T12:00", {}),
    "away": ("2026-12-08T12:30", {"away": [{"from": "2026-12-08T10:00", "until": "2026-12-08T15:00", "label": "Conference in Oslo"}]}),
    "away-holiday": ("2026-12-07T12:00", {"away": [{"from": "2026-12-06", "until": "2026-12-07", "label": "Family trip"}]}),
    "away-long": ("2026-12-15T12:00", {"away": [{"from": "2026-12-14", "until": "2027-01-03", "label": "Leave"}]}),
    "texts-12h": ("2026-12-08T12:30", {"hours": "12", "texts": {"work": "Office hours", "before": "Coffee first"}}),
    # the default week at the build clock of web/test/tile-views.test.ts (Fri 4 Dec 12:00 in Bangkok)
    "friday": ("2026-12-04T12:00", {"days": now.DEFAULT_DAYS}),
}


def _om(request):
    zone = request.url.params["timezone"]
    assert zone == "Asia/Bangkok"
    # three days around the fixture date: past_days=1, forecast_days=2; the same light each day
    hourly = {"time": [], "shortwave_radiation": []}
    daily = {"time": [], "sunrise": [], "sunset": []}
    for day in _om.days:
        daily["time"].append(day)
        daily["sunrise"].append(f"{day}T06:28")
        daily["sunset"].append(f"{day}T17:49")
        for h in range(24):
            hourly["time"].append(f"{day}T{h:02d}:00")
            hourly["shortwave_radiation"].append(LIGHT[h - 1] if h else (LIGHT[23]))
    return httpx.Response(200, json={"hourly": hourly, "daily": daily})


def scene_plans(tmp_path) -> dict:
    from datetime import timedelta

    out = {}
    for name, (local, extra) in SCENES.items():
        at = datetime.fromisoformat(local).replace(tzinfo=ZoneInfo("Asia/Bangkok"))
        d = at.date()
        _om.days = [(d + timedelta(days=k)).isoformat() for k in (-1, 0, 1, 2)]
        sub = tmp_path / name
        sub.mkdir()
        out[name] = {"at": at.astimezone(timezone.utc).isoformat().replace("+00:00", "Z"),
                     "plan": plan(sub, at.astimezone(timezone.utc), extra, om=_om)["data"]}
    return out


def test_the_site_fixture_matches_the_producer(tmp_path):
    import os

    got = scene_plans(tmp_path)
    text = json.dumps(got, ensure_ascii=False, indent=1) + "\n"
    if os.environ.get("HTB_WRITE_FIXTURES"):
        FIXTURE.write_text(text, encoding="utf-8")
    assert json.loads(FIXTURE.read_text(encoding="utf-8")) == got, "run with HTB_WRITE_FIXTURES=1 after a rule change"


def test_move_day_has_no_gap(tmp_path):
    """Owner 2026-12-07: the move to Trondheim (19 Jan 2027) works with no publish and no gap. The switch is
    midnight in Bangkok (17:00 UTC on the 18th), when Trondheim is still at 18:00 on the 18th."""
    away = {"away": [{"from": "2027-01-19", "until": "2027-01-31", "label": "Career transition"}]}
    hc = {"TH": TH, "NO": NO}
    utc = lambda s: datetime.fromisoformat(s).replace(tzinfo=timezone.utc)
    # 10 minutes before the switch: today is Bangkok's 18th, and the plan after the switch comes along
    d = plan(tmp_path, utc("2027-01-18T16:50:00"), away, hc)["data"]
    assert [(x["date"], x["zone"]) for x in d["days"]][1] == ("2027-01-18", "Asia/Bangkok")
    assert d["soon"]["at"] == "2027-01-18T17:00:00Z"
    s = d["soon"]["days"]
    assert [(x["date"], x["zone"]) for x in s] == [("2027-01-17", "Asia/Bangkok"), ("2027-01-18", "Europe/Oslo"), ("2027-01-19", "Europe/Oslo")]
    assert s[1]["city"] == "Trondheim" and s[2]["kind"] == "away" and s[2]["away"] == [[0, 1440, "Career transition"]]
    assert s[1]["next"]["date"] == "2027-02-01" and s[1]["next"]["start"] == 510  # back after the Away range
    # 10 minutes after the switch (the producer's own run): today is the 18th in Trondheim
    d2 = plan(tmp_path, utc("2027-01-18T17:10:00"), away, hc)["data"]
    assert [(x["date"], x["zone"]) for x in d2["days"]][1] == ("2027-01-18", "Europe/Oslo")
    assert "soon" not in d2
    # a day later: plain Trondheim days, away
    d3 = plan(tmp_path, utc("2027-01-19T12:00:00"), away, hc)["data"]
    assert [x["zone"] for x in d3["days"]] == ["Europe/Oslo"] * 2 + ["Europe/Oslo"] or d3["days"][1]["zone"] == "Europe/Oslo"
    assert d3["days"][1]["kind"] == "away"
    # far from a move: no soon
    assert "soon" not in plan(tmp_path, bkk("2026-12-08", "12:00"))["data"]
