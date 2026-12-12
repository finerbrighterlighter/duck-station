"""Task 9: split-flap limits from web/src/components/tiles/registry.json reach the CLI."""

from __future__ import annotations

import pytest

from htb.cli.common import CLIError
from htb.cli.tiles import REGISTRY, check_flap


def test_flap_limit_from_real_registry(monkeypatch):
    monkeypatch.delenv("HTB_TILE_REGISTRY", raising=False)
    assert REGISTRY.is_file()
    check_flap("NextStop", {"place": "TRONDHEIM", "when": "JAN 2027"})
    check_flap("Listening", {"user": "a" * 40})  # no split-flap fields
    with pytest.raises(CLIError, match="12"):
        check_flap("NextStop", {"place": "TRONDHEIM CENTRAL"})
    with pytest.raises(CLIError, match="12"):
        check_flap("WorkingOn", {"text": "DEMENTIA COHORT"})


# ---- round 2: Show count, FeaturedPaper, no new "Latest paper" Works tiles

from htb.cli import tiles as tiles_mod  # noqa: E402
from htb.cli.tiles import check_settings, cut_words  # noqa: E402


def test_count_must_fit_the_size(monkeypatch):
    monkeypatch.delenv("HTB_TILE_REGISTRY", raising=False)
    assert check_settings(None, "Works", "large", {"count": "3"}) == {"count": 3}
    assert check_settings(None, "Posts", "tall", {}) == {}
    # round 3: Show goes up to the larger of the phone and desktop maxima
    assert check_settings(None, "Works", "large", {"count": 6}) == {"count": 6}
    with pytest.raises(CLIError, match="1 to 6"):
        check_settings(None, "Works", "large", {"count": 7})
    with pytest.raises(CLIError, match="1 to 5"):
        check_settings(None, "Posts", "tall", {"count": "6"})
    with pytest.raises(CLIError, match="1 to 1"):
        check_settings(None, "Works", "small", {"count": 0})
    with pytest.raises(CLIError, match="no list"):
        check_settings(None, "Clock", "small", {"count": 2})


def test_works_tile_no_longer_takes_one_work(monkeypatch):
    monkeypatch.delenv("HTB_TILE_REGISTRY", raising=False)
    with pytest.raises(CLIError, match="FeaturedPaper"):
        check_settings(None, "Works", "small", {"work": "abc"})
    # an old record that already has `work` can still be edited (only new values are refused)
    assert check_settings(None, "Works", "small", {"work": "abc", "status": "x"}, changed={"status"})["work"] == "abc"


def test_featured_paper_needs_a_work_and_prefills_the_headline(monkeypatch):
    monkeypatch.delenv("HTB_TILE_REGISTRY", raising=False)
    works = {"w1": {"id": "w1", "title": "A very long title about blood pressure in Thai adults with diabetes", "short_title": ""},
             "w2": {"id": "w2", "title": "Long", "short_title": "Short one"}}

    def fake_get(pb, coll, rid):
        if rid not in works:
            raise CLIError(f"no {coll} record {rid}")
        return works[rid]

    monkeypatch.setattr(tiles_mod, "get", fake_get)
    with pytest.raises(CLIError, match="work=ID"):
        check_settings(object(), "FeaturedPaper", "small", {})
    with pytest.raises(CLIError, match="no works record"):
        check_settings(object(), "FeaturedPaper", "small", {"work": "nope"})
    assert check_settings(object(), "FeaturedPaper", "wide", {"work": "w2"})["headline"] == "Short one"
    h = check_settings(object(), "FeaturedPaper", "wide", {"work": "w1"})["headline"]
    assert h.endswith("…") and len(h) <= 48 and works["w1"]["title"].startswith(h[:-1])
    assert check_settings(object(), "FeaturedPaper", "wide", {"work": "w1", "headline": "Mine"})["headline"] == "Mine"


def test_cut_words_matches_the_site():
    t = "Incidence and Prognosis of Apparent Treatment-Resistant Hypertension"
    assert cut_words(t, 40) == "Incidence and Prognosis of Apparent…"
    assert cut_words("Short", 40) == "Short"
