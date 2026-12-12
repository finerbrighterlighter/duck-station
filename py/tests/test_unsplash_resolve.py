"""htb.unsplash (docs/plans/done/2026-12-05-portrait-tile.md P8): link parsing, what the tiles need,
the lookups into the cache, and the last-good fallback."""
from __future__ import annotations

import json

import pytest

from htb import unsplash as U

PHOTO = {"urls": {"raw": "https://images.unsplash.com/photo-1?ixid=x"}, "links": {"html": "https://unsplash.com/photos/abcdefghijk"},
         "alt_description": "a red boat", "created_at": "2024-05-01T00:00:00Z", "width": 3000, "height": 2000,
         "user": {"username": "jane", "name": "Jane Doe", "links": {"html": "https://unsplash.com/@jane"}}}


@pytest.mark.parametrize("url,want", [
    ("https://unsplash.com/photos/abcdefghijk", "abcdefghijk"),
    ("https://unsplash.com/photos/a-red-boat-on-a-lake-Q1E2TH9lXj0", "Q1E2TH9lXj0"),
    ("https://www.unsplash.com/photos/a-b-ab_d-fghijk/", "ab_d-fghijk"),
    ("https://unsplash.com/de/fotos/ein-boot-Q1E2TH9lXj0", "Q1E2TH9lXj0"),
    ("https://unsplash.com/photos/short", None),
    ("https://unsplash.com/@jane", None),
    ("https://example.com/photos/abcdefghijk", None),
    ("javascript:alert(1)", None),
    ("", None),
])
def test_photo_id(url, want):
    assert U.photo_id(url) == want


@pytest.mark.parametrize("url,want", [
    ("https://unsplash.com/@finerbrighterlighter", "finerbrighterlighter"),
    ("https://unsplash.com/@jane_doe/", "jane_doe"),
    ("https://unsplash.com/@jane/likes", None),
    ("https://unsplash.com/photos/abcdefghijk", None),
    ("https://unsplash.com/jane", None),
    ("https://evil.com/@jane", None),
])
def test_user_name(url, want):
    assert U.user_name(url) == want


def test_wanted_skips_the_owner_and_other_types():
    tiles = [
        {"type": "Unsplash", "settings": {"photo_url": "https://unsplash.com/photos/abcdefghijk"}},
        {"type": "Unsplash", "settings": {"source": "unsplash", "user_url": "https://unsplash.com/@jane"}},
        {"type": "Unsplash", "settings": {"source": "unsplash", "user_url": "https://unsplash.com/@finerbrighterlighter"}},
        {"type": "Unsplash", "settings": {"source": "unsplash"}},
        {"type": "MyPhoto", "settings": {"photo_url": "https://unsplash.com/photos/zzzzzzzzzzz"}},
    ]
    assert U.wanted(tiles) == ({"abcdefghijk"}, {"jane"})


def fake(routes: dict):
    calls = []

    def get(url, params):
        calls.append(url)
        v = routes[url]
        if isinstance(v, Exception):
            raise v
        return v
    return get, calls


def test_resolve_writes_photo_and_user(tmp_path):
    get, _ = fake({f"{U.API}/photos/abcdefghijk": PHOTO, f"{U.API}/users/jane": PHOTO["user"], f"{U.API}/users/jane/photos": [PHOTO, {"urls": {}}]})
    tiles = [{"type": "Unsplash", "settings": {"photo_url": "https://unsplash.com/photos/abcdefghijk"}},
             {"type": "Unsplash", "settings": {"source": "unsplash", "user_url": "https://unsplash.com/@jane"}}]
    path = tmp_path / "c.json"
    assert U.resolve_tiles(tiles, get=get, path=path) == []
    c = json.loads(path.read_text())
    p = c["photos"]["abcdefghijk"]
    assert p["alt"] == "A red boat" and p["user"] == {"username": "jane", "name": "Jane Doe", "profile": "https://unsplash.com/@jane"}
    assert [x["raw"] for x in c["users"]["jane"]["photos"]] == ["https://images.unsplash.com/photo-1?ixid=x"]
    assert "user" not in c["users"]["jane"]["photos"][0]


def test_failure_keeps_the_last_good_entry(tmp_path):
    path = tmp_path / "c.json"
    path.write_text(json.dumps({"photos": {"abcdefghijk": {"raw": "old"}}, "users": {}}))
    get, _ = fake({f"{U.API}/photos/abcdefghijk": RuntimeError("503"), f"{U.API}/photos/zzzzzzzzzzz": RuntimeError("404")})
    tiles = [{"type": "Unsplash", "settings": {"photo_url": f"https://unsplash.com/photos/{i}"}} for i in ("abcdefghijk", "zzzzzzzzzzz")]
    warns = U.resolve_tiles(tiles, get=get, path=path)
    assert json.loads(path.read_text())["photos"] == {"abcdefghijk": {"raw": "old"}}
    assert any("abcdefghijk" in w and "keeps the last good" in w for w in warns)
    assert any("zzzzzzzzzzz" in w and "shows no photo" in w for w in warns)


def test_no_key_warns_and_keeps_the_cache(tmp_path):
    path = tmp_path / "c.json"
    tiles = [{"type": "Unsplash", "settings": {"photo_url": "https://unsplash.com/photos/abcdefghijk"}}]
    warns = U.resolve_tiles(tiles, key=None, path=path)
    assert len(warns) == 1 and "no HTB_UNSPLASH_KEY" in warns[0] and "photo abcdefghijk" in warns[0]
    assert U.resolve_tiles([], key=None, path=tmp_path / "none.json") == []
    assert not (tmp_path / "none.json").exists()


def test_api_values_must_be_https_unsplash():
    bad = {**PHOTO, "links": {"html": "javascript:alert(1)"}}
    assert U.photo_row(bad) is None
    assert U.photo_row({**PHOTO, "urls": {"raw": "http://images.unsplash.com/x"}}) is None
    odd = U.photo_row({**PHOTO, "user": {"username": "jane", "name": "J", "links": {"html": "https://evil.example/@jane"}}})
    assert odd["user"]["profile"] == "https://unsplash.com/@jane"
