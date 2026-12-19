"""Tile templates step 3: option checks in the CLI (check_options; web/src/lib/tile-options.ts
optionErrors). Options per template come from the real registry.json `schema`.

Throwaway PocketBase only (conftest pb_test)."""

from __future__ import annotations

import pytest

from htb.cli.__main__ import main
from htb.cli.common import CLIError
from htb.cli.tiles import check_options, parse_schedule, schema_of


@pytest.fixture
def real_registry(monkeypatch):
    monkeypatch.delenv("HTB_TILE_REGISTRY", raising=False)


@pytest.fixture
def ed(pb_test, real_registry):
    pb = pb_test["client"]("editor")
    before = {r["id"] for r in pb.list("tiles")}
    yield pb
    for r in pb.list("tiles"):
        if r["id"] not in before:
            pb.delete("tiles", r["id"])


def run(pb, *argv) -> int:
    return main(list(argv), pb=pb)


def newest(pb, tile_type):
    return pb.list("tiles", filter=f'type = "{tile_type}"', sort="-created")[0]


# ------------------------------------------------------------------ pure checks


def test_schema_adds_label_and_live_dot(real_registry):
    keys = {o["key"]: o for o in schema_of("Listening")}
    assert keys["label"]["kind"] == "text"
    assert keys["live_dot"]["kind"] == "bool" and keys["live_dot"]["default"] is True
    # the red dot rule (2026-12-04): the "Live dot" option only where a dot can show
    with_dot = {t for t in ("Listening", "WorkHours", "Watching", "Reading", "TopArtist", "Countdown")
                if "live_dot" in {o["key"] for o in schema_of(t)}}
    assert len(with_dot) == 6
    for t in ("NextStop", "FeaturedPaper", "Photos"):
        assert "live_dot" not in {o["key"] for o in schema_of(t)}
        assert "label" in {o["key"] for o in schema_of(t)}
    assert "live_dot" not in {o["key"] for o in schema_of("Works")}
    assert schema_of("Name") == []


def test_contact_entries(real_registry):
    # Contact `entries` (2026-12-14): contact ids, as a list or comma-separated on the command line
    assert check_options("Contact", {"entries": "em1, ph1"})["entries"] == ["em1", "ph1"]
    assert check_options("Contact", {"entries": ["ln2"]})["entries"] == ["ln2"]
    for bad in (",", ["em1", ""], 3):
        with pytest.raises(CLIError, match="not a list of contact ids"):
            check_options("Contact", {"entries": bad})


def test_select_and_view(real_registry):
    assert check_options("Works", {"sort": "cited"})["sort"] == "cited"
    assert check_options("Clock", {"view": "plain"})["view"] == "plain"
    assert check_options("FeaturedPaper", {"cited": ""})["cited"] == ""  # "" is an option value
    assert check_options("Clock", {"hours": 12})["hours"] == "12"  # --set hours=12 reads as a number
    with pytest.raises(CLIError, match="sort.*not one of newest, cited"):
        check_options("Works", {"sort": "oldest"})
    with pytest.raises(CLIError, match="view"):
        check_options("Clock", {"view": "grid"})


def test_legacy_view_big(real_registry):
    assert check_options("Watching", {"view": "big"})["view"] == "grid"
    assert check_options("Reading", {"view": "big"})["view"] == "grid"
    with pytest.raises(CLIError):
        check_options("Photos", {"view": "big"})


def test_bool(real_registry):
    assert check_options("Works", {"meta": False})["meta"] is False
    for text, want in (("on", True), ("off", False), ("true", True), ("false", False), ("ON", True)):
        assert check_options("Listening", {"artist": text})["artist"] is want
    with pytest.raises(CLIError, match="not on or off"):
        check_options("Listening", {"artist": "maybe"})
    with pytest.raises(CLIError, match="live_dot"):
        check_options("Listening", {"live_dot": 1})
    with pytest.raises(CLIError, match="NextStop no longer takes live_dot"):  # no red dot there (2026-12-04)
        check_options("NextStop", {"live_dot": False})
    assert check_options("NextStop", {"live_dot": False, "place": "X"}, {"place"})["place"] == "X"  # a stored key does not block


def test_date(real_registry):
    assert check_options("NextStop", {"date": "2027-01-18"})["date"] == "2027-01-18"
    assert check_options("NextStop", {"date": "2027-01-18 00:00:00.000Z"})["date"] == "2027-01-18"
    for bad in ("2027-02-30", "18/01/2027", "2027-1-8", "soon"):
        with pytest.raises(CLIError, match="not a date"):
            check_options("NextStop", {"date": bad})


def test_text(real_registry):
    assert check_options("Works", {"label": 2027})["label"] == "2027"
    with pytest.raises(CLIError, match="not text"):
        check_options("Works", {"label": ["a"]})


def test_zones_are_iana_names(real_registry):
    # 2026-12-04: one key per zone, an IANA name; the city is free text beside it
    assert check_options("Clock", {"zone": " Europe/Paris ", "city": "Paris"}) == {"zone": "Europe/Paris", "city": "Paris"}
    assert check_options("Clock", {"zone": "Asia/Rangoon"})["zone"] == "Asia/Rangoon"  # an alias the browser knows
    assert check_options("Clock", {"offset_from": "Europe/Oslo", "offset_city": "Trondheim"})["offset_from"] == "Europe/Oslo"
    for bad in ("Mars/Olympus", "../etc/passwd"):
        with pytest.raises(CLIError, match="UTC"):
            check_options("Clock", {"zone": bad})
    with pytest.raises(CLIError, match="old preset name; zones are IANA names now: use Asia/Bangkok"):
        check_options("Daylight", {"zone": "bangkok"})
    with pytest.raises(CLIError, match="use Europe/Oslo"):
        check_options("Cities", {"zone3": "trondheim"})
    with pytest.raises(CLIError, match="old preset name"):
        check_options("Daylight", {"zone": "other"})
    with pytest.raises(CLIError, match="no longer takes timezone: set zone=NAME"):
        check_options("Clock", {"zone": "Europe/Paris", "timezone": "Europe/Paris"})
    with pytest.raises(CLIError, match="no longer takes timezone2"):
        check_options("Cities", {"timezone2": "Europe/Paris"})
    assert check_options("Cities", {"zone3": "none"}) == {"zone3": "none"}
    with pytest.raises(CLIError):
        check_options("Clock", {"zone": "none"})  # only Three cities city 3 may be none


def test_zone_drops_older_timezone_key(real_registry):
    # a record from before 2026-12-04 ("other" + timezone): setting the zone drops the older key
    out = check_options("Clock", {"zone": "Asia/Bangkok", "timezone": "Asia/Bangkok", "city": "Bangkok"}, changed={"zone"})
    assert out == {"zone": "Asia/Bangkok", "city": "Bangkok"}
    # a stored older key does not block other changes
    assert check_options("Clock", {"zone": "other", "timezone": "Europe/Paris", "hours": "12"}, changed={"hours"})["timezone"] == "Europe/Paris"


def test_based_in_zones(real_registry):
    # Based in (2026-12-05): Working hours has no zone or city; an empty value clears an older pin
    for k in ("zone", "city"):
        with pytest.raises(CLIError, match=f"WorkHours has no {k} of its own: it uses Based in"):
            check_options("WorkHours", {k: "Europe/Oslo"})
    assert check_options("WorkHours", {"zone": "", "city": "", "view": "clock"}) == {"view": "clock"}
    assert check_options("WorkHours", {"timezone": "", "view": "clock"}) == {"view": "clock"}
    with pytest.raises(CLIError, match="WorkHours no longer takes timezone: it uses Based in"):
        check_options("WorkHours", {"timezone": "Asia/Bangkok"})
    # a stored pin does not block other changes
    assert check_options("WorkHours", {"zone": "Asia/Bangkok", "ticks": "on"}, changed={"ticks"}) == {"zone": "Asia/Bangkok", "ticks": True}
    # Clock: empty or "auto" is Automatic (no zone stored); an IANA name pins it
    assert check_options("Clock", {"zone": "", "view": "plain"}) == {"view": "plain"}
    assert check_options("Clock", {"zone": "AUTO"}) == {}
    assert check_options("Clock", {"zone": "Europe/Oslo"}) == {"zone": "Europe/Oslo"}


def test_dead_keys(real_registry):
    with pytest.raises(CLIError, match="Listening no longer takes source, user"):
        check_options("Listening", {"user": "x", "source": "lb"})
    for t in ("Watching", "Reading", "Photos"):
        with pytest.raises(CLIError, match="no longer takes user"):
            check_options(t, {"user": "x"}, changed={"user"})
    # stored dead keys do not block other changes
    assert check_options("Listening", {"user": "x", "artist": "off"}, changed={"artist"}) == {"user": "x", "artist": False}


def test_unknown_keys_and_stored_invalid_values_pass(real_registry):
    assert check_options("Works", {"whatever": "x"})["whatever"] == "x"
    # a stored invalid value is not checked when the command does not touch it
    assert check_options("Works", {"sort": "oldest", "meta": "on"}, changed={"meta"}) == {"sort": "oldest", "meta": True}


def test_posts_lang_my_allowed(real_registry):
    assert check_options("Posts", {"lang": "my"})["lang"] == "my"


# ------------------------------------------------------------------ through the CLI


def test_cli_add_and_set(ed, capsys):
    assert run(ed, "tile", "add", "Listening", "--size", "small", "--set", "artist=off", "--set", "live_dot=on") == 0
    rec = newest(ed, "Listening")
    assert rec["settings"]["artist"] is False and rec["settings"]["live_dot"] is True

    assert run(ed, "tile", "set", rec["id"], "--set", "status_line=nope") != 0
    assert "not on or off" in capsys.readouterr().err
    assert run(ed, "tile", "add", "Listening", "--size", "small", "--set", "user=me") != 0
    assert "no longer takes user" in capsys.readouterr().err
    assert run(ed, "tile", "set", rec["id"], "--set", "source=lastfm") != 0

    # a record that still holds a dead key: other keys can be set
    ed.update("tiles", rec["id"], {"settings": rec["settings"] | {"user": "old", "source": "lastfm"}})
    assert run(ed, "tile", "set", rec["id"], "--set", "status_line=false") == 0
    s = ed.get("tiles", rec["id"])["settings"]
    assert s["status_line"] is False and s["user"] == "old"


def test_cli_clock(ed, capsys):
    assert run(ed, "tile", "add", "Clock", "--size", "small", "--set", "zone=other") != 0
    assert "old preset name" in capsys.readouterr().err
    assert run(ed, "tile", "add", "Clock", "--size", "small", "--set", "zone=Nowhere/City") != 0
    assert run(ed, "tile", "add", "Clock", "--size", "small", "--set", "zone=Europe/Paris", "--set", "city=Paris",
               "--set", "hours=12") == 0
    rec = newest(ed, "Clock")
    assert rec["settings"] == {"zone": "Europe/Paris", "city": "Paris", "hours": "12"}
    assert run(ed, "tile", "set", rec["id"], "--set", "zone=trondheim") != 0
    assert "use Europe/Oslo" in capsys.readouterr().err
    assert run(ed, "tile", "set", rec["id"], "--set", "zone=Europe/Oslo", "--set", "city=Trondheim") == 0
    assert ed.get("tiles", rec["id"])["settings"] == {"zone": "Europe/Oslo", "city": "Trondheim", "hours": "12"}


def test_cli_watching_big_and_nextstop_date(ed, capsys):
    assert run(ed, "tile", "add", "Watching", "--size", "wide", "--set", "view=big") == 0
    assert newest(ed, "Watching")["settings"]["view"] == "grid"
    assert run(ed, "tile", "add", "NextStop", "--size", "small", "--set", "date=2027-13-01") != 0
    assert "not a date" in capsys.readouterr().err
    assert run(ed, "tile", "add", "NextStop", "--size", "small", "--set", "date=2027-01-18", "--set", "format=countdown") == 0
    assert newest(ed, "NextStop")["settings"]["date"] == "2027-01-18"


def test_step5_number(real_registry):
    assert check_options("Daylight", {"lat": "59.91", "lon": "10.75"}) == {"lat": 59.91, "lon": 10.75}
    assert check_options("Daylight", {"lat": 63})["lat"] == 63
    for bad in ("north", 91, "-200", True):
        with pytest.raises(CLIError, match="not a number"):
            check_options("Daylight", {"lat": bad} if bad != "-200" else {"lon": bad})


def test_step5_zones(real_registry):
    assert check_options("Daylight", {"zone": "Europe/Paris"})["zone"] == "Europe/Paris"
    with pytest.raises(CLIError, match="not a time zone"):
        check_options("Cities", {"zone2": "Mars/Base"})
    assert check_options("Countdown", {"date": "2027-01-18", "after": "hide"}) == {"date": "2027-01-18", "after": "hide"}
    with pytest.raises(CLIError):
        check_options("Countdown", {"after": "vanish"})
    assert check_options("CitedBy", {"scope": "first"}) == {"scope": "first"}


# ------------------------------------------------------------------ Working hours (2026-12-04)

DEFAULT_WEEK = {**{d: {"start": "09:00", "end": "17:00"} for d in ("mon", "tue", "wed", "thu", "fri")},
                "sat": {"off": True}, "sun": {"off": True}}


def test_workhours_schedule_and_hours_moved_to_settings(real_registry):
    # 2026-12-07 (docs/plans/done/2026-12-07-work-dayplan.md): the week and the hours are global (settings.data.work)
    for k, v in (("days", "mon=09:00-17:00"), ("hours", "12")):
        with pytest.raises(CLIError, match=f"WorkHours no longer takes {k}"):
            check_options("WorkHours", {k: v})
    # parse_schedule stays for the "schedule" kind
    got = parse_schedule("X", "days", "Working days", "mon-thu=08:30-16:30/12:00-12:45; fri=09:00-13:00; sat,sun=off")
    assert got["mon"] == {"start": "08:30", "end": "16:30", "break_start": "12:00", "break_end": "12:45"}
    assert got["thu"] == got["mon"] and got["fri"] == {"start": "09:00", "end": "13:00"} and got["sat"] == {"off": True}
    with pytest.raises(CLIError, match="Monday: start '9' is not a time"):
        parse_schedule("X", "days", "Working days", "mon=9-17")


def test_workhours_other_options(real_registry):
    assert check_options("WorkHours", {"ticks": "on", "next": "off", "view": "compact"}) == {
        "ticks": True, "next": False, "view": "compact"}
    with pytest.raises(CLIError):
        check_options("WorkHours", {"view": "pie"})
    # the clock view (2026-12-04, the default for new tiles) and its day bar switch
    assert check_options("WorkHours", {"view": "clock", "day_bar": "off"}) == {"view": "clock", "day_bar": False}
    assert check_options("WorkHours", {"text_off": "Weekend.", "label": "Office, {city}"})["text_off"] == "Weekend."


def test_cli_workhours(ed, capsys):
    assert run(ed, "tile", "add", "WorkHours", "--size", "wide", "--set", "text_off=Weekend.") == 0
    rec = newest(ed, "WorkHours")
    assert rec["settings"]["text_off"] == "Weekend." and "zone" not in rec["settings"]
    # Based in (2026-12-05): no zone or city of its own
    assert run(ed, "tile", "add", "WorkHours", "--size", "wide", "--set", "zone=Europe/Oslo") == 1
    assert "WorkHours has no zone of its own: it uses Based in" in capsys.readouterr().err
    assert run(ed, "tile", "add", "WorkHours", "--size", "wide", "--set", "days=mon=09:00-17:00") == 1
    assert "WorkHours no longer takes days" in capsys.readouterr().err
    assert run(ed, "tile", "add", "WorkHours", "--size", "small", "--set", "view=clock", "--set", "label=Bangkok (usually)") == 0
    assert newest(ed, "WorkHours")["settings"]["view"] == "clock"


# ------------------------------------------------------------------ tiles A (2026-12-05)


def test_tiles_a_types_and_day_n(real_registry):
    for t in ("Aurora", "Blood", "NextH", "Watch", "Ord", "Places", "Quack"):
        assert "label" in {o["key"] for o in schema_of(t)}, t
    assert "duck" not in {o["key"] for o in schema_of("Quack")}
    assert "duck" in {o["key"] for o in schema_of("Aurora")}
    s = check_options("Countdown", {"after": "count", "count_text": "DAY {n}", "count_sub": "in Trondheim"})
    assert s["after"] == "count"
    with pytest.raises(CLIError):
        check_options("Countdown", {"after": "up"})


def test_day_n_count_text_fits_the_flaps(real_registry):
    from htb.cli.tiles import check_flap
    check_flap("Countdown", {"count_text": "DAY {n}"})
    with pytest.raises(CLIError, match="split-flap"):
        check_flap("Countdown", {"count_text": "TRONDHEIM {n}"})


def test_cli_adds_a_tiles_a_tile(ed):
    assert run(ed, "tile", "add", "Places", "--size", "wide") == 0
    assert newest(ed, "Places")["size"] == "wide"
    assert run(ed, "tile", "add", "Aurora", "--size", "wide") != 0  # small only
    assert run(ed, "tile", "add", "Countdown", "--size", "small", "--set", "after=count", "--set", "count_text=TRONDHEIM {n}") != 0


# ------------------------------------------------------------------ tiles B (2026-12-05)


def test_tiles_b_options(real_registry):
    """The eight live tiles (plan docs/plans/done/2026-12-05-tiles-b.md): the registry options and the CLI checks."""
    from htb.cli.tiles import registry as sizes

    reg = sizes()
    for t in ("Climates", "LightsOut", "MlbTeam", "Kroner", "AirToday", "PhotoReach", "NewPaper", "Bots"):
        assert t in reg, t
        keys = {o["key"] for o in schema_of(t)}
        assert {"label", "duck"} <= keys and "live_dot" not in keys, t
    assert reg["Climates"] == ["wide"] and reg["Bots"] == ["small"]
    assert check_options("MlbTeam", {"team": "SF"})["team"] == "SF"
    assert check_options("LightsOut", {"time": "base"})["time"] == "base"
    for t, bad in (("MlbTeam", {"team": "XXX"}), ("LightsOut", {"time": "moon"})):
        with pytest.raises(CLIError):
            check_options(t, bad)


def test_cli_name_ticks_store_booleans(ed):
    """Name tile ticks (owner 2026-12-12): `--set show_role=false` stores a boolean false, as the
    admin check box does; `true` turns it back on. Name has no registry schema (schema_of is
    empty), so the plain --set value parse makes the boolean."""
    names = ed.list("tiles", filter='type = "Name"')
    if names:
        rec = names[0]
    else:
        assert run(ed, "tile", "add", "Name", "--size", "large", "--set", "name=Test") == 0
        rec = newest(ed, "Name")
    assert run(ed, "tile", "set", rec["id"], "--set", "role=Graduate Research Assistant", "--set", "show_role=false",
               "--set", "show_line=false") == 0
    s = ed.get("tiles", rec["id"])["settings"]
    assert s["show_role"] is False and s["show_line"] is False and s["role"] == "Graduate Research Assistant"
    assert run(ed, "tile", "set", rec["id"], "--set", "show_role=true") == 0
    assert ed.get("tiles", rec["id"])["settings"]["show_role"] is True
