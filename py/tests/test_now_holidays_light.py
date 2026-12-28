"""Working hours drum (2026-12-07, docs/plans/done/2026-12-07-workhours-drum.md): the weather section's hourly
`light` (Open-Meteo shortwave_radiation, shifted by one hour) and the `holidays` section (Google public
holiday ICS, only "Public holiday" events, the next 60 days). Sources stubbed (no live calls)."""

from __future__ import annotations

from datetime import datetime, timezone

import httpx
import respx

from htb import now

PLACE_URL = now.PLACE_URL
OM = now.OPEN_METEO
SEED = {"zone": "Asia/Bangkok", "city": "Bangkok", "lat": 13.775, "lon": 100.524,
        "moves": [{"from": "2027-01-19", "zone": "Europe/Oslo", "city": "Trondheim", "lat": 63.421, "lon": 10.391}]}
T = datetime(2026, 12, 7, 5, 0, tzinfo=timezone.utc)  # 12:00 on Monday 7 December in Bangkok
TH_ICS = now.HOLIDAY_ICS.format(cal="en.th")
NO_ICS = now.HOLIDAY_ICS.format(cal="en.norwegian")


def _hours(day: str, nxt: str, values: dict[int, float]) -> dict:
    """Open-Meteo hourly for two days: the value at hh:00 is the mean of the hour before it."""
    times = [f"{day}T{h:02d}:00" for h in range(24)] + [f"{nxt}T{h:02d}:00" for h in range(24)]
    return {"time": times, "shortwave_radiation": [values.get(i, 0.0) for i in range(48)]}


def test_light_is_the_hour_after_shifted_into_hour_cells():
    # index 7 is 07:00, the mean of 06:00-07:00, so it is light[6]; index 24 is 00:00 next day = light[23]
    hourly = _hours("2026-12-07", "2026-12-08", {7: 12.4, 8: 152, 13: 756.6, 24: 3, 25: 99})
    light = now.light_of(hourly, "2026-12-07")
    assert len(light) == 24
    assert (light[6], light[7], light[12], light[23], light[0]) == (12, 152, 757, 3, 0)
    assert sum(light) == 12 + 152 + 757 + 3
    # missing or bad hours are 0; no hours at all: None
    assert now.light_of({"time": ["2026-12-07T08:00"], "shortwave_radiation": [None]}, "2026-12-07") == [0] * 24
    assert now.light_of({}, "2026-12-07") is None
    assert now.light_of(None, "2026-12-07") is None


def test_weather_omits_legacy_light(tmp_path):
    """Backend pass 2026-12-27 (OPEN #9): weather no longer fetches or emits legacy light/light_date."""
    with respx.mock() as r:
        r.get(PLACE_URL).respond(json=SEED)
        req = r.get(OM).respond(json={
            "current": {"temperature_2m": 31, "weather_code": 0, "is_day": 1},
            "daily": {"time": ["2026-12-07", "2026-12-08"], "sunrise": ["2026-12-07T06:28", "2026-12-08T06:29"],
                      "sunset": ["2026-12-07T17:49", "2026-12-08T17:49"]}})
        doc = now.update(tmp_path / "now.json", ("weather",), {}, client=httpx.Client(), now=T, place_cache=tmp_path / "p.json")
    assert "hourly" not in str(req.calls[0].request.url)
    w = doc["weather"]["data"]
    assert "light" not in w and "light_date" not in w
    assert w["sunrise"] == "2026-12-06T23:28:00Z"  # today's sunrise, not tomorrow's (forecast_days=2)


ICS = "\r\n".join([
    "BEGIN:VCALENDAR", "VERSION:2.0",
    # a public holiday today (an observed day, with an escaped comma and a folded summary)
    "BEGIN:VEVENT", "DTSTART;VALUE=DATE:20261207", "DTEND;VALUE=DATE:20261208",
    "DESCRIPTION:Public holiday", "SUMMARY:King Bhumibol's Birthday observed\\, a",
    "  long name", "END:VEVENT",
    # an observance: left out
    "BEGIN:VEVENT", "DTSTART;VALUE=DATE:20261224", "DTEND;VALUE=DATE:20261225",
    "DESCRIPTION:Observance\\nTo hide observances\\, go to Google Calendar Setting",
    " s > Holidays in Thailand", "SUMMARY:Christmas Eve", "END:VEVENT",
    # yesterday: left out (from today)
    "BEGIN:VEVENT", "DTSTART;VALUE=DATE:20261205", "DTEND;VALUE=DATE:20261206",
    "DESCRIPTION:Public holiday", "SUMMARY:King Bhumibol's Birthday", "END:VEVENT",
    # two days in one event, and a day 60 days on (left out)
    "BEGIN:VEVENT", "DTSTART;VALUE=DATE:20261231", "DTEND;VALUE=DATE:20270102",
    "DESCRIPTION:Public holiday", "SUMMARY:Year end", "END:VEVENT",
    "BEGIN:VEVENT", "DTSTART;VALUE=DATE:20270205", "DTEND;VALUE=DATE:20270206",
    "DESCRIPTION:Public holiday", "SUMMARY:Too late", "END:VEVENT",
    # a bad date: skipped
    "BEGIN:VEVENT", "DTSTART;VALUE=DATE:2026xx10", "DESCRIPTION:Public holiday", "SUMMARY:Bad", "END:VEVENT",
    "BEGIN:VEVENT", "DTSTART;VALUE=DATE:20261210", "DTEND;VALUE=DATE:20261211",
    "DESCRIPTION:Public holiday", "SUMMARY:Constitution Day", "END:VEVENT",
    "END:VCALENDAR", ""])


def test_ics_events_unfold_and_unescape():
    evs = now.ics_events(ICS)
    assert evs[0]["SUMMARY"] == "King Bhumibol's Birthday observed, a long name"
    assert evs[0]["DTSTART"] == "20261207"
    assert evs[1]["DESCRIPTION"].startswith("Observance\nTo hide observances, go to Google Calendar Settings")


def test_holidays_section_keeps_public_holidays_from_today_for_60_days(tmp_path):
    with respx.mock() as r:
        r.get(PLACE_URL).respond(json=SEED)
        ics = r.get(TH_ICS).respond(text=ICS)
        r.get(NO_ICS).respond(text="")  # the planned move's country goes into the private cache
        doc = now.update(tmp_path / "now.json", ("holidays",), {}, client=httpx.Client(), now=T, place_cache=tmp_path / "p.json")
        assert ics.called
    h = doc["holidays"]
    assert h["ok"] is True and h["fetched_at"] == "2026-12-07T05:00:00Z" and h["tried_at"] == "2026-12-07T05:00:00Z"
    assert h["data"] == {"country": "TH", "data": [
        {"date": "2026-12-07", "name": "King Bhumibol's Birthday observed, a long name"},
        {"date": "2026-12-10", "name": "Constitution Day"},
        {"date": "2026-12-31", "name": "Year end"}, {"date": "2027-01-01", "name": "Year end"}]}
    assert doc["place"]["data"]["city"] == "Bangkok"  # a holidays run also writes the place


def test_holidays_follow_the_place_and_fail_without_a_calendar(tmp_path):
    after = datetime(2027, 2, 1, 12, 0, tzinfo=timezone.utc)  # in Trondheim since 19 January
    with respx.mock() as r:
        r.get(PLACE_URL).respond(json=SEED)
        r.get(TH_ICS).respond(text="")
        r.get(NO_ICS).respond(text="\r\n".join(["BEGIN:VCALENDAR", "BEGIN:VEVENT", "DTSTART;VALUE=DATE:20270325",
                                                 "DTEND;VALUE=DATE:20270326", "DESCRIPTION:Public holiday",
                                                 "SUMMARY:Maundy Thursday", "END:VEVENT", "END:VCALENDAR"]))
        doc = now.update(tmp_path / "now.json", ("holidays",), {}, client=httpx.Client(), now=after, place_cache=tmp_path / "p.json")
    assert doc["holidays"]["data"] == {"country": "NO", "data": [{"date": "2027-03-25", "name": "Maundy Thursday"}]}
    # a zone with no calendar: ok=false, the last good data stays (the site's country check drops it)
    with respx.mock() as r:
        r.get(PLACE_URL).respond(json={"zone": "Asia/Tokyo", "moves": []})
        doc = now.update(tmp_path / "now.json", ("holidays",), {}, client=httpx.Client(), now=after, place_cache=tmp_path / "p.json")
    assert doc["holidays"]["ok"] is False and doc["holidays"]["data"]["country"] == "NO"
    # a failed fetch: ok=false too
    with respx.mock() as r:
        r.get(PLACE_URL).respond(json=SEED)
        r.get(TH_ICS).respond(text="")
        r.get(NO_ICS).respond(503)
        doc = now.update(tmp_path / "now.json", ("holidays",), {}, client=httpx.Client(), now=after, place_cache=tmp_path / "p.json")
    assert doc["holidays"]["ok"] is False and doc["holidays"]["fetched_at"] == "2027-02-01T12:00:00Z"


def test_holidays_is_a_unit_of_its_own():
    assert "holidays" in now.SECTIONS and "holidays" in now.PLACE_SECTIONS
    assert "holidays" not in now.FEEDS_ALIAS
    assert now.HOLIDAY_CALENDARS == {"Asia/Bangkok": ("TH", "en.th"), "Europe/Oslo": ("NO", "en.norwegian")}  # web/src/lib/holiday-calendars.json
