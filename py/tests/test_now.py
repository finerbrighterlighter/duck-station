"""now.json fetcher (htb.now): sections, fallbacks, last good value, atomic write."""

from __future__ import annotations

import json
from datetime import datetime, timezone

import httpx
import pytest
import respx

from htb import now
from htb.pbclient import PBError

T1 = datetime(2026, 12, 3, 10, 0, tzinfo=timezone.utc)
T2 = datetime(2026, 12, 3, 10, 5, tzinfo=timezone.utc)
ENV = {"HTB_SIMKL_CLIENT_ID": "cid", "HTB_SIMKL_TOKEN": "tok", "HTB_UNSPLASH_KEY": "uk"}
KOITO = "https://music.htunteza.com/apis/web/v1"
LB = "https://api.listenbrainz.org/1/user/fibrili"


def _koito_ok(router, title="Song A"):
    router.get(f"{KOITO}/now-playing").respond(json={"currently_playing": False})
    router.get(f"{KOITO}/listens").respond(json={"items": [{"time": "2026-12-03T09:50:00Z",
                                                          "track": {"title": title, "artists": [{"name": "X"}, {"name": "Y"}]}}]})


def test_listening_koito_first(tmp_path):
    with respx.mock(assert_all_called=False) as r:
        _koito_ok(r)
        lb = r.get(f"{LB}/playing-now")
        doc = now.update(tmp_path / "now.json", ("listening",), ENV, client=httpx.Client(), now=T1)
    assert doc["listening"] == {"ok": True, "fetched_at": "2026-12-03T10:00:00Z", "tried_at": "2026-12-03T10:00:00Z",
                                "data": {"track": "Song A", "artist": "X, Y", "now_playing": False,
                                         "href": "https://music.htunteza.com", "at": "2026-12-03T09:50:00Z"}}
    assert not lb.called


def test_listening_falls_back_to_listenbrainz(tmp_path):
    with respx.mock() as r:
        r.get(f"{KOITO}/now-playing").respond(502)
        r.get(f"{LB}/playing-now").respond(json={"payload": {"listens": [
            {"track_metadata": {"track_name": "Live one", "artist_name": "Z"}}]}})
        doc = now.update(tmp_path / "now.json", ("listening",), ENV, client=httpx.Client(), now=T1)
    assert doc["listening"]["ok"] is True
    assert doc["listening"]["data"]["track"] == "Live one"
    assert doc["listening"]["data"]["now_playing"] is True
    assert "at" not in doc["listening"]["data"]  # playing now: now_playing and fetched_at tell


def test_listening_last_listen_time_from_listenbrainz(tmp_path):
    """Red dot (2026-12-04): the last song carries the time it was played (`at`)."""
    with respx.mock() as r:
        r.get(f"{KOITO}/now-playing").respond(502)
        r.get(f"{LB}/playing-now").respond(json={"payload": {"listens": []}})
        r.get(f"{LB}/listens").respond(json={"payload": {"listens": [
            {"listened_at": 1764755400, "track_metadata": {"track_name": "Old one", "artist_name": "Z"}}]}})
        doc = now.update(tmp_path / "now.json", ("listening",), ENV, client=httpx.Client(), now=T1)
    assert doc["listening"]["data"]["now_playing"] is False
    assert doc["listening"]["data"]["at"] == "2025-12-03T09:50:00Z"


def test_failing_source_keeps_last_good_value(tmp_path):
    path = tmp_path / "now.json"
    with respx.mock() as r:
        _koito_ok(r, "Old song")
        now.update(path, ("listening",), ENV, client=httpx.Client(), now=T1)
    with respx.mock() as r:
        r.get(f"{KOITO}/now-playing").respond(500)
        r.get(f"{LB}/playing-now").mock(side_effect=httpx.ConnectError("down"))
        doc = now.update(path, ("listening",), ENV, client=httpx.Client(), now=T2)
    sec = doc["listening"]
    assert sec["ok"] is False
    assert sec["data"]["track"] == "Old song"
    assert sec["fetched_at"] == "2026-12-03T10:00:00Z"
    assert sec["tried_at"] == "2026-12-03T10:05:00Z"
    assert json.loads(path.read_text())["listening"]["data"]["track"] == "Old song"


def test_sections_merge_and_missing_key(tmp_path):
    """The 5-minute job never drops the hourly sections; a missing key is a failed section, not a crash."""
    path = tmp_path / "now.json"
    with respx.mock() as r:
        r.post("https://graphql.anilist.co").respond(json={"data": {"manga": {"mediaList": [
            {"status": "CURRENT", "progress": 12, "media": {"siteUrl": "https://anilist.co/manga/1", "chapters": None,
                                                            "coverImage": {"large": "https://img/1.jpg"},
                                                            "title": {"romaji": "R", "english": "E"}}}]}}})
        doc = now.update(path, ("reading", "watching"), {"HTB_CWA_APP_DB": str(tmp_path / "none.db")}, client=httpx.Client(), now=T1)
    assert doc["reading"]["data"]["items"] == [{"href": "https://anilist.co/manga/1", "image": "https://img/1.jpg",
                                                "alt": "Cover: E", "title": "E", "meta": "Chapter 12",
                                                "source": "anilist"}]
    assert doc["reading"]["data"]["sources"]["book"]["ok"] is False  # no CWA database here
    assert doc["watching"] == {"ok": False, "fetched_at": None, "tried_at": "2026-12-03T10:00:00Z", "data": None}
    with respx.mock() as r:
        _koito_ok(r)
        doc = now.update(path, ("listening",), ENV, client=httpx.Client(), now=T2)
    assert doc["reading"]["ok"] is True and doc["listening"]["ok"] is True
    assert list(doc) == ["version", "updated_at", "listening", "watching", "reading"]


def test_simkl_and_unsplash_shapes(tmp_path):
    lib = {"shows": [{"last_watched_at": "2026-12-01T00:00:00Z", "last_watched": "S05E06",
                      "show": {"title": "Show", "poster": "ab/cd", "ids": {"simkl": 7, "slug": "show"}}}],
           "anime": [{"last_watched_at": "2026-12-02T00:00:00Z", "last_watched": "S1E3",
                      "show": {"title": "Romaji", "poster": "ef", "ids": {"simkl": 9}}}]}
    with respx.mock() as r:
        sk = r.get("https://api.simkl.com/sync/all-items").respond(json=lib)
        r.get("https://api.simkl.com/anime/9").respond(json={"en_title": "English"})
        r.get("https://api.unsplash.com/users/finerbrighterlighter/photos").respond(json=[
            {"urls": {"raw": "https://images.unsplash.com/p1"}, "links": {"html": "https://unsplash.com/photos/p1"},
             "alt_description": "a duck", "created_at": "2026-04-30T10:00:00Z", "width": 30, "height": 40,
             "location": {"city": "Oslo", "country": "Norway"}}, {"urls": {}}])
        doc = now.update(tmp_path / "now.json", ("watching", "photos"), ENV, client=httpx.Client(), now=T1)
    assert sk.calls[0].request.headers["Authorization"] == "Bearer tok"
    w = doc["watching"]["data"]["items"]
    assert [i["title"] for i in w] == ["English", "Show"]
    assert w[0]["meta"] == "Episode 3" and w[1]["meta"] == "Season 5, episode 6"
    assert [i["at"] for i in w] == ["2026-12-02T00:00:00Z", "2026-12-01T00:00:00Z"]  # red dot: last watched
    assert w[1]["href"] == "https://simkl.com/tv/7/show" and w[1]["image"] == "https://simkl.in/posters/ab/cd_c.webp"
    assert doc["photos"]["data"]["items"] == [{"raw": "https://images.unsplash.com/p1", "href": "https://unsplash.com/photos/p1",
                                              "alt": "A duck", "date": "2026-04-30", "width": 30, "height": 40,
                                              "loc": "Oslo, Norway"}]


def test_no_key_in_file(tmp_path):
    with respx.mock() as r:
        r.get("https://api.unsplash.com/users/finerbrighterlighter/photos").respond(json=[
            {"urls": {"raw": "https://images.unsplash.com/p1"}}])
        now.update(tmp_path / "now.json", ("photos",), {"HTB_UNSPLASH_KEY": "secret-key-xyz"}, client=httpx.Client())
    assert "secret-key-xyz" not in (tmp_path / "now.json").read_text()


def test_write_atomic_leaves_no_tmp(tmp_path):
    p = tmp_path / "d" / "now.json"
    now.write_atomic(p, {"a": 1})
    now.write_atomic(p, {"a": 2})
    assert json.loads(p.read_text()) == {"a": 2}
    assert [x.name for x in p.parent.iterdir()] == ["now.json"]
    assert oct(p.stat().st_mode & 0o777) == "0o644"


def test_standalone_main_needs_no_pocketbase(tmp_path, capsys):
    """The oslo run (ops/oslo-now): python now.py --env FILE --file FILE --only SECTIONS."""
    out = tmp_path / "now.json"
    env = ["--env", str(tmp_path / "none.env"), "--file", str(out)]
    with respx.mock() as r:
        _koito_ok(r)
        assert now.main(["--only", "listening", *env]) == 0
    assert json.loads(out.read_text())["listening"]["ok"] is True
    with pytest.raises(SystemExit):
        now.main(["--only", "bogus", *env])


def test_admin_reads_photos_from_api_now(pb_test):
    """The admin board reads the Unsplash photos from GET /api/now (pb_hooks/now.pb.js); the old
    GET /api/unsplash-photos copy is gone (A-F12)."""
    pb = pb_test["client"]("editor")
    body = pb._request("GET", "/api/now").json()
    assert isinstance(body, dict)
    items = ((body.get("photos") or {}).get("data") or {}).get("items", [])
    assert isinstance(items, list)
    with pytest.raises(PBError) as e:
        pb._request("GET", "/api/unsplash-photos")
    assert e.value.status == 404
