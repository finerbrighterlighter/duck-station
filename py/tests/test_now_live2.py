"""now.json: Top artist (Koito, then ListenBrainz), Reading with CWA books and Audiobookshelf audiobooks,
and the cover lookup for items without a public cover (order, cache, placeholder detection)."""

from __future__ import annotations

import json
import sqlite3
import struct
import zlib
from datetime import datetime, timedelta, timezone

import httpx
import respx

from htb import now

T1 = datetime(2026, 12, 4, 10, 0, tzinfo=timezone.utc)
T2 = datetime(2026, 12, 4, 11, 0, tzinfo=timezone.utc)
KOITO_LOCAL = "http://127.0.0.1:3004/apis/web/v1/top/artists"
LB_STATS = "https://api.listenbrainz.org/1/stats/user/fibrili/artists"
ABS = "http://127.0.0.1:13378"
ANILIST = "https://graphql.anilist.co"
OL_SEARCH = "https://openlibrary.org/search.json"
GB = "https://www.googleapis.com/books/v1/volumes"


def png(w: int, h: int, pad: int = 2000) -> bytes:
    """A valid PNG header of size w x h, padded so it is not 'too few bytes'."""
    ihdr = struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)
    chunk = b"IHDR" + ihdr
    return (b"\x89PNG\r\n\x1a\n" + struct.pack(">I", len(ihdr)) + chunk + struct.pack(">I", zlib.crc32(chunk))
            + b"\0" * pad)


GIF_1x1 = b"GIF89a\x01\x00\x01\x00\x80\x00\x00" + b"\0" * 30


def jpeg(w: int, h: int) -> bytes:
    sof = b"\xff\xc0" + struct.pack(">HBHHB", 11, 8, h, w, 1) + b"\x01\x11\x00"
    return b"\xff\xd8" + b"\xff\xe0" + struct.pack(">H", 16) + b"JFIF\0" + b"\0" * 9 + sof + b"\0" * 2000


def koito_rows(names_counts):
    return {"items": [{"item": {"id": i, "name": n, "listen_count": c,
                                "image": {"small": f"/image/u{i}/128x128.webp", "medium": f"/image/u{i}/300x300.webp"}},
                       "rank": i + 1} for i, (n, c) in enumerate(names_counts)]}


# ---------------------------------------------------------------- Top artist


def test_top_artists_koito_local_first(tmp_path):
    with respx.mock(assert_all_called=False) as r:
        k = r.get(KOITO_LOCAL).mock(side_effect=lambda req: httpx.Response(200, json=koito_rows(
            [("QWER", 40), ("Ado", 30)] if req.url.params["period"] != "year" else [("Younha", 246)])))
        lb = r.get(LB_STATS)
        doc = now.update(tmp_path / "now.json", ("top_artists",), {}, client=httpx.Client(), now=T1)
    sec = doc["top_artists"]
    assert sec["ok"] is True and not lb.called
    assert [c.request.url.params["period"] for c in k.calls] == ["week", "month", "year"]
    assert all(c.request.url.params["limit"] == "5" for c in k.calls)
    d = sec["data"]
    assert d["source"] == "koito"
    assert d["week"][0] == {"name": "QWER", "count": 40, "href": "https://music.htunteza.com/artist/0",
                            "image": "https://music.htunteza.com/image/u0/300x300.webp"}
    assert [a["name"] for a in d["year"]] == ["Younha"]


def test_top_artists_env_overrides_koito_url(tmp_path):
    with respx.mock() as r:
        r.get("http://koito.test/apis/web/v1/top/artists").respond(json=koito_rows([("A", 1)]))
        doc = now.update(tmp_path / "now.json", ("top_artists",), {"HTB_KOITO_API": "http://koito.test/"},
                         client=httpx.Client(), now=T1)
    assert doc["top_artists"]["data"]["week"][0]["name"] == "A"


def test_top_artists_fall_back_to_listenbrainz(tmp_path):
    def lb(req):
        rng = req.url.params["range"]
        if rng == "this_year":
            return httpx.Response(204)
        return httpx.Response(200, json={"payload": {"artists": [
            {"artist_name": f"LB {rng}", "listen_count": 9, "artist_mbid": "m-1"}, {"artist_name": "No id", "listen_count": 2}]}})

    with respx.mock() as r:
        r.get(KOITO_LOCAL).mock(side_effect=httpx.ConnectError("down"))
        s = r.get(LB_STATS).mock(side_effect=lb)
        doc = now.update(tmp_path / "now.json", ("top_artists",), {}, client=httpx.Client(), now=T1)
    d = doc["top_artists"]["data"]
    assert doc["top_artists"]["ok"] is True and d["source"] == "listenbrainz"
    assert [c.request.url.params["range"] for c in s.calls] == ["this_week", "this_month", "this_year"]
    assert d["week"] == [{"name": "LB this_week", "count": 9, "href": "https://listenbrainz.org/artist/m-1/"},
                         {"name": "No id", "count": 2, "href": "https://listenbrainz.org/user/fibrili/stats/"}]
    assert d["year"] == [] and "image" not in d["week"][0]


def test_top_artists_both_down_keeps_last_good(tmp_path):
    path = tmp_path / "now.json"
    with respx.mock() as r:
        r.get(KOITO_LOCAL).respond(json=koito_rows([("Old", 3)]))
        now.update(path, ("top_artists",), {}, client=httpx.Client(), now=T1)
    with respx.mock() as r:
        r.get(KOITO_LOCAL).respond(500)
        r.get(LB_STATS).respond(503)
        doc = now.update(path, ("top_artists",), {}, client=httpx.Client(), now=T2)
    sec = doc["top_artists"]
    assert sec["ok"] is False and sec["data"]["week"][0]["name"] == "Old"
    assert sec["fetched_at"] == "2026-12-04T10:00:00Z" and sec["tried_at"] == "2026-12-04T11:00:00Z"


def test_top_artists_koito_empty_uses_listenbrainz(tmp_path):
    with respx.mock() as r:
        r.get(KOITO_LOCAL).respond(json={"items": []})
        r.get(LB_STATS).respond(json={"payload": {"artists": [{"artist_name": "From LB", "listen_count": 1}]}})
        doc = now.update(tmp_path / "now.json", ("top_artists",), {}, client=httpx.Client(), now=T1)
    assert doc["top_artists"]["data"]["source"] == "listenbrainz"


# ---------------------------------------------------------------- Reading: audiobooks (Audiobookshelf)


def abs_mock(r, items, progress):
    r.get(f"{ABS}/api/me/items-in-progress").respond(json={"libraryItems": items})
    r.get(f"{ABS}/api/me").respond(json={"mediaProgress": progress})


NO_CWA = {"HTB_CWA_APP_DB": "/nonexistent/app.db"}


def test_audiobooks_need_key(tmp_path):
    """No ABS key: the audiobook source is ok=false; the other sources still fill Reading."""
    with respx.mock() as r:
        anilist_ok(r)
        doc = now.update(tmp_path / "now.json", ("reading",), NO_CWA, client=httpx.Client(), now=T1)
    d = doc["reading"]["data"]
    assert doc["reading"]["ok"] is True and d["sources"]["audiobook"] == {"ok": False, "fetched_at": None}
    assert "audiobook" not in doc  # the old separate section is gone


def test_audiobooks_in_reading_newest_first_with_public_cover(tmp_path):
    items = [
        {"id": "li1", "mediaType": "book", "media": {"metadata": {"title": "Older", "authorName": "A One", "isbn": "978-1"}}},
        {"id": "li2", "mediaType": "book", "media": {"metadata": {"title": "Newer", "authorName": "B Two"}}},
        {"id": "li3", "mediaType": "book", "media": {"metadata": {"title": "Done", "authorName": "C"}}},
        {"id": "li4", "mediaType": "book", "media": {"metadata": {"title": "By ASIN", "authorName": "D", "asin": "0316456861"}}},
        {"id": "li5", "mediaType": "book", "media": {"metadata": {"title": "Audible", "authorName": "E", "asin": "B0D1234567"}}},
        {"id": "pod", "mediaType": "podcast", "media": {"metadata": {"title": "Pod"}}},
    ]
    prog = [{"libraryItemId": "li1", "progress": 0.25, "lastUpdate": 1764800000000},
            {"libraryItemId": "li2", "progress": 0.5049, "lastUpdate": 1764840000000},
            {"libraryItemId": "li3", "progress": 1, "isFinished": True, "lastUpdate": 1764850000000},
            {"libraryItemId": "li4", "progress": 0.004, "lastUpdate": 1764700000000},
            {"libraryItemId": "li5", "progress": 0.9, "lastUpdate": 1764600000000}]
    with respx.mock() as r:
        anilist_ok(r, updated=(1764820000,))  # between "Newer" and "Older"
        abs_mock(r, items, prog)
        r.get("https://covers.openlibrary.org/b/isbn/9781-M.jpg").respond(200, content=jpeg(180, 270),
                                                                         headers={"content-type": "image/jpeg"})
        asin = r.get("https://covers.openlibrary.org/b/isbn/0316456861-M.jpg").respond(
            200, content=jpeg(180, 270), headers={"content-type": "image/jpeg"})
        r.get(OL_SEARCH).respond(json={"docs": []})
        r.get(GB).respond(json={})
        doc = now.update(tmp_path / "now.json", ("reading",), NO_CWA | {"HTB_ABS_TOKEN": "abs-secret"},
                         client=httpx.Client(), now=T1)
        assert all(c.request.headers["Authorization"] == "Bearer abs-secret" for c in r.calls if c.request.url.host == "127.0.0.1")
        assert asin.called
    d = doc["reading"]["data"]
    assert [(i["source"], i["title"]) for i in d["items"]] == [
        ("audiobook", "Newer"), ("anilist", "Manga 0"), ("audiobook", "Older"), ("audiobook", "By ASIN"), ("audiobook", "Audible")]
    newer = d["items"][0]
    assert newer == {"href": "", "image": "", "alt": "Cover: Newer", "title": "Newer", "meta": "50 % listened",
                     "source": "audiobook", "at": "2025-12-04T09:20:00Z"}
    assert d["items"][2]["image"] == "https://covers.openlibrary.org/b/isbn/9781-M.jpg?default=false"
    assert d["items"][3]["meta"] == "<1 % listened" and d["items"][3]["image"].endswith("0316456861-M.jpg?default=false")
    assert d["items"][4]["image"] == ""  # an Audible ASIN is no ISBN: title search only, nothing found
    assert d["sources"]["audiobook"] == {"ok": True, "fetched_at": "2026-12-04T10:00:00Z"}
    text = (tmp_path / "now.json").read_text()
    # no private URL and no key: ABS pages and covers need a login
    assert "abs-secret" not in text and "127.0.0.1" not in text and "13378" not in text and "/api/items" not in text
    assert "audiobooks.htunteza.com" not in text
    cache = json.loads((tmp_path / ".covers-cache.json").read_text())
    assert cache["isbn:9781"]["url"].startswith("https://covers.openlibrary.org/") and cache["t:newer|b two"]["url"] == ""


def test_audiobooks_abs_down_keeps_last_items(tmp_path):
    path = tmp_path / "now.json"
    env = NO_CWA | {"HTB_ABS_TOKEN": "k"}
    with respx.mock() as r:
        anilist_ok(r)
        abs_mock(r, [{"id": "x", "media": {"metadata": {"title": "Kept"}}}], [{"libraryItemId": "x", "progress": 0.1,
                                                                              "lastUpdate": 1764900000000}])
        r.get(OL_SEARCH).respond(json={"docs": []})
        r.get(GB).respond(json={})
        now.update(path, ("reading",), env, client=httpx.Client(), now=T1)
    with respx.mock() as r:
        anilist_ok(r, updated=(1764950000,))
        r.get(f"{ABS}/api/me/items-in-progress").respond(401)
        doc = now.update(path, ("reading",), env, client=httpx.Client(), now=T2)
    sec = doc["reading"]
    assert sec["ok"] is True
    assert [(i["source"], i["title"]) for i in sec["data"]["items"]] == [("anilist", "Manga 0"), ("audiobook", "Kept")]
    assert sec["data"]["sources"]["audiobook"] == {"ok": False, "fetched_at": "2026-12-04T10:00:00Z"}
    assert sec["data"]["sources"]["anilist"] == {"ok": True, "fetched_at": "2026-12-04T11:00:00Z"}


def test_reading_merges_three_sources_newest_first(tmp_path):
    """AniList, CWA and ABS in one list, ordered by their own activity times across sources."""
    env = make_cwa(tmp_path, BOOKS[1:2]) | {"HTB_ABS_TOKEN": "k"}  # Tokyo Dreaming at 2026-12-04 09:00
    with respx.mock() as r:
        anilist_ok(r, updated=(1796292000, 1793491200))  # 2026-12-03 10:00, 2026-11-01
        abs_mock(r, [{"id": "a", "media": {"metadata": {"title": "Joe Country", "authorName": "Mick Herron"}}},
                     {"id": "b", "media": {"metadata": {"title": "Old listen", "authorName": "Z"}}}],
                 [{"libraryItemId": "a", "progress": 0.45, "lastUpdate": 1796376600000},  # 2026-12-04 09:30
                  {"libraryItemId": "b", "progress": 0.1, "lastUpdate": 1795996800000}])
        r.get(OL_SEARCH).respond(json={"docs": []})
        r.get(GB).respond(json={})
        doc = now.update(tmp_path / "now.json", ("reading",), env, client=httpx.Client(), now=T1)
    d = doc["reading"]["data"]
    assert [(i["source"], i["title"]) for i in d["items"]] == [
        ("audiobook", "Joe Country"), ("book", "Tokyo Dreaming"), ("anilist", "Manga 0"),
        ("audiobook", "Old listen"), ("anilist", "Manga 1")]
    assert d["items"][0]["meta"] == "45 % listened"
    assert all(v["ok"] for v in d["sources"].values()) and set(d["sources"]) == {"anilist", "book", "audiobook"}


def test_old_audiobook_section_is_dropped(tmp_path):
    path = tmp_path / "now.json"
    path.write_text(json.dumps({"version": 1, "audiobook": {"ok": True, "data": {"items": []}}}))
    with respx.mock() as r:
        anilist_ok(r)
        doc = now.update(path, ("reading",), NO_CWA, client=httpx.Client(), now=T1)
    assert list(doc) == ["version", "updated_at", "reading"]


# ---------------------------------------------------------------- covers


def test_image_size_and_placeholders():
    assert now.image_size(png(300, 450)) == (300, 450)
    assert now.image_size(GIF_1x1) == (1, 1)
    assert now.image_size(jpeg(128, 192)) == (128, 192)
    assert now.image_size(b"nope") is None
    with respx.mock() as r:
        r.get("https://x/1x1.gif").respond(200, content=GIF_1x1, headers={"content-type": "image/gif"})
        r.get("https://x/html").respond(200, content=b"<html>" * 400, headers={"content-type": "text/html"})
        r.get("https://x/404").respond(404)
        r.get("https://x/tiny.png").respond(200, content=png(10, 10), headers={"content-type": "image/png"})
        r.get("https://x/ok.png").respond(200, content=png(128, 190), headers={"content-type": "image/png"})
        c = httpx.Client()
        assert [now.real_image(c, f"https://x/{n}") for n in ("1x1.gif", "html", "404", "tiny.png", "ok.png")] == \
            [False, False, False, False, True]


def test_cover_lookup_order_and_cache(tmp_path):
    cache_file = tmp_path / ".covers-cache.json"
    with respx.mock() as r:
        isbn = r.get("https://covers.openlibrary.org/b/isbn/9780316-M.jpg").respond(404)
        ols = r.get(OL_SEARCH).respond(json={"docs": [{"cover_i": None}, {"cover_i": 77}]})
        olc = r.get("https://covers.openlibrary.org/b/id/77-M.jpg").respond(
            200, content=GIF_1x1, headers={"content-type": "image/gif"})  # a placeholder: rejected
        gb = r.get(GB).respond(json={"items": [{"volumeInfo": {"imageLinks": {
            "thumbnail": "http://books.google.com/books/content?id=Z&printsec=frontcover&img=1&zoom=1&edge=curl"}}}]})
        img = r.get("https://books.google.com/books/content").respond(200, content=png(128, 196),
                                                                      headers={"content-type": "image/png"})
        cc = now.CoverCache(cache_file, T1)
        url = cc.cover(httpx.Client(), "978-0316", "Mickey7", "Edward Ashton")
        cc.save()
        assert [isbn.called, ols.called, olc.called, gb.called, img.called] == [True] * 5
        assert ols.calls[0].request.url.params["title"] == "Mickey7"
        assert 'inauthor:"Edward Ashton"' in gb.calls[0].request.url.params["q"]
    assert url == "https://books.google.com/books/content?id=Z&printsec=frontcover&img=1&zoom=1"
    # second run: the cache answers, no request at all
    with respx.mock() as r:
        again = now.CoverCache(cache_file, T2).cover(httpx.Client(), "978-0316", "Mickey7", "Edward Ashton")
        assert not r.calls
    assert again == url


def test_cover_miss_is_cached_then_retried_after_30_days(tmp_path):
    cache_file = tmp_path / ".covers-cache.json"
    with respx.mock() as r:
        r.get(OL_SEARCH).respond(json={"docs": []})
        r.get(GB).respond(json={"items": []})
        cc = now.CoverCache(cache_file, T1)
        assert cc.cover(httpx.Client(), "", "Obscure", "Nobody") == ""
        cc.save()
    with respx.mock() as r:
        assert now.CoverCache(cache_file, T1 + timedelta(days=29)).cover(httpx.Client(), "", "Obscure", "Nobody") == ""
        assert not r.calls
    with respx.mock() as r:
        s = r.get(OL_SEARCH).respond(json={"docs": []})
        r.get(GB).respond(json={})
        now.CoverCache(cache_file, T1 + timedelta(days=31)).cover(httpx.Client(), "", "Obscure", "Nobody")
        assert s.called


# ---------------------------------------------------------------- Reading: AniList + CWA books


def make_cwa(tmp_path, rows):
    """A minimal CWA app.db and library metadata.db (the columns now.cwa_books reads)."""
    app, lib = tmp_path / "app.db", tmp_path / "metadata.db"
    a = sqlite3.connect(app)
    a.executescript("""
        CREATE TABLE user (id INTEGER PRIMARY KEY, name TEXT);
        CREATE TABLE book_read_link (id INTEGER PRIMARY KEY, book_id INT, user_id INT, read_status INT,
            last_modified DATETIME, last_time_started_reading DATETIME, times_started_reading INT);
        CREATE TABLE kobo_reading_state (id INTEGER PRIMARY KEY, user_id INT, book_id INT, last_modified DATETIME);
        CREATE TABLE kobo_bookmark (id INTEGER PRIMARY KEY, kobo_reading_state_id INT, last_modified DATETIME,
            progress_percent FLOAT);
        CREATE TABLE kosync_progress (id INTEGER PRIMARY KEY, user_id INT, document TEXT, progress TEXT,
            percentage FLOAT, device TEXT, device_id TEXT, timestamp TIMESTAMP);
        INSERT INTO user VALUES (1, 'Finer'), (2, 'Guest'), (3, 'athene1');
    """)
    m = sqlite3.connect(lib)
    m.executescript("""
        CREATE TABLE books (id INTEGER PRIMARY KEY, title TEXT);
        CREATE TABLE authors (id INTEGER PRIMARY KEY, name TEXT);
        CREATE TABLE books_authors_link (id INTEGER PRIMARY KEY, book INT, author INT);
        CREATE TABLE identifiers (id INTEGER PRIMARY KEY, book INT, type TEXT, val TEXT);
    """)
    for i, r in enumerate(rows, 1):
        a.execute("INSERT INTO book_read_link VALUES (?,?,?,?,?,?,1)",
                  (i, r["book"], r.get("user", 3), r.get("status", 2), r["read_at"], r["read_at"]))
        if "kobo" in r:
            a.execute("INSERT INTO kobo_reading_state VALUES (?,?,?,?)", (i, r.get("user", 3), r["book"], r["kobo"][1]))
            a.execute("INSERT INTO kobo_bookmark VALUES (?,?,?,?)", (i, i, r["kobo"][1], r["kobo"][0]))
        if "kosync" in r:
            a.execute("INSERT INTO kosync_progress VALUES (?,?,?,?,?,?,?,?)",
                      (i, r.get("user", 3), str(r["book"]), "/x", r["kosync"][0], "eink", None, r["kosync"][1]))
        m.execute("INSERT INTO books VALUES (?,?)", (r["book"], r["title"]))
        m.execute("INSERT INTO authors VALUES (?,?)", (r["book"], r["author"]))
        m.execute("INSERT INTO books_authors_link VALUES (?,?,?)", (r["book"], r["book"], r["book"]))
        for t, v in r.get("ids", {}).items():
            m.execute("INSERT INTO identifiers (book, type, val) VALUES (?,?,?)", (r["book"], t, v))
    a.commit(); m.commit(); a.close(); m.close()
    return {"HTB_CWA_APP_DB": str(app), "HTB_CWA_LIBRARY_DB": str(lib)}


def anilist_ok(r, updated=(1764838800, 1764500000)):
    r.post(ANILIST).respond(json={"data": {"manga": {"mediaList": [
        {"status": "CURRENT", "progress": 50 + k, "updatedAt": u,
         "media": {"siteUrl": f"https://anilist.co/manga/{k}", "chapters": None,
                   "coverImage": {"large": f"https://s4.anilist.co/{k}.jpg"}, "title": {"english": f"Manga {k}"}}}
        for k, u in enumerate(updated)]}}})


BOOKS = [
    {"book": 38, "title": "Mickey7", "author": "Edward Ashton", "read_at": "2026-12-01 11:35:01.019185",  # same second
     "kobo": (1.44, "2026-12-01 11:35:01.027114"), "kosync": (1.44, "2026-12-01 11:35:01.006873"),
     "ids": {"hardcover-slug": "mickey7", "isbn": "9781250275035"}},
    {"book": 5, "title": "Tokyo Dreaming", "author": "Emiko Jean", "read_at": "2026-11-20 08:00:00",
     "kosync": (34.6, "2026-12-04 09:00:00")},
    {"book": 9, "title": "Finished one", "author": "X", "read_at": "2026-12-04 09:30:00", "status": 1},
    {"book": 11, "title": "Guest book", "author": "Y", "read_at": "2026-12-04 09:30:00", "user": 2},
]


def test_reading_merges_manga_and_books_newest_first(tmp_path):
    env = make_cwa(tmp_path, BOOKS)
    with respx.mock(assert_all_called=False) as r:
        anilist_ok(r)  # Manga 0 at 2025-12-04T09:00Z... (unix 1764838800), Manga 1 older
        r.get("https://covers.openlibrary.org/b/isbn/9781250275035-M.jpg").respond(
            200, content=jpeg(180, 280), headers={"content-type": "image/jpeg"})
        r.get(OL_SEARCH).respond(json={"docs": []})
        r.get(GB).respond(json={})
        doc = now.update(tmp_path / "now.json", ("reading",), env, client=httpx.Client(), now=T1)
    d = doc["reading"]["data"]
    assert [(i["source"], i["title"]) for i in d["items"]] == [
        ("book", "Tokyo Dreaming"), ("book", "Mickey7"), ("anilist", "Manga 0"), ("anilist", "Manga 1")]
    tokyo, mickey = d["items"][0], d["items"][1]
    assert tokyo == {"href": "", "image": "", "alt": "Cover: Tokyo Dreaming", "title": "Tokyo Dreaming",
                     "meta": "35 %", "source": "book", "at": "2026-12-04T09:00:00Z"}
    assert mickey["href"] == "https://hardcover.app/books/mickey7" and mickey["meta"] == "1 %"
    assert mickey["image"].startswith("https://covers.openlibrary.org/b/isbn/9781250275035")
    assert d["items"][2]["at"] == "2025-12-04T09:00:00Z"
    assert d["sources"] == {"anilist": {"ok": True, "fetched_at": "2026-12-04T10:00:00Z"},
                            "book": {"ok": True, "fetched_at": "2026-12-04T10:00:00Z"},
                            "audiobook": {"ok": False, "fetched_at": None}}  # no ABS key here


def test_reading_cwa_down_keeps_old_books_and_new_manga(tmp_path):
    path = tmp_path / "now.json"
    env = make_cwa(tmp_path, BOOKS[:2])
    with respx.mock(assert_all_called=False) as r:
        anilist_ok(r)
        r.get(url__startswith="https://covers.openlibrary.org/").respond(404)
        r.get(OL_SEARCH).respond(json={"docs": []})
        r.get(GB).respond(json={})
        now.update(path, ("reading",), env, client=httpx.Client(), now=T1)
    (tmp_path / "app.db").unlink()  # CWA gone
    with respx.mock() as r:
        anilist_ok(r, updated=(1764900000,))
        doc = now.update(path, ("reading",), env, client=httpx.Client(), now=T2)
    sec = doc["reading"]
    assert sec["ok"] is True and sec["fetched_at"] == "2026-12-04T11:00:00Z"
    assert [i["title"] for i in sec["data"]["items"]] == ["Tokyo Dreaming", "Mickey7", "Manga 0"]
    assert sec["data"]["sources"] == {"anilist": {"ok": True, "fetched_at": "2026-12-04T11:00:00Z"},
                                      "book": {"ok": False, "fetched_at": "2026-12-04T10:00:00Z"},
                                      "audiobook": {"ok": False, "fetched_at": None}}


def test_reading_anilist_down_keeps_old_manga(tmp_path):
    path = tmp_path / "now.json"
    # an old file from before the merge: AniList items have no source and no time
    path.write_text(json.dumps({"version": 1, "reading": {"ok": True, "fetched_at": "2026-12-03T10:00:00Z",
                                                          "data": {"items": [{"title": "Old manga", "image": "i", "href": "h"}]}}}))
    env = make_cwa(tmp_path, BOOKS[1:2])
    with respx.mock() as r:
        r.post(ANILIST).respond(500)
        r.get(OL_SEARCH).respond(json={"docs": []})
        r.get(GB).respond(json={})
        doc = now.update(path, ("reading",), env, client=httpx.Client(), now=T1)
    items = doc["reading"]["data"]["items"]
    assert [i["title"] for i in items] == ["Tokyo Dreaming", "Old manga"]
    assert doc["reading"]["data"]["sources"]["anilist"] == {"ok": False, "fetched_at": None}


def test_reading_both_down_keeps_section(tmp_path):
    path = tmp_path / "now.json"
    env = {"HTB_CWA_APP_DB": str(tmp_path / "missing.db")}
    with respx.mock() as r:
        anilist_ok(r)
        now.update(path, ("reading",), env, client=httpx.Client(), now=T1)
    with respx.mock() as r:
        r.post(ANILIST).mock(side_effect=httpx.ConnectError("down"))
        doc = now.update(path, ("reading",), env, client=httpx.Client(), now=T2)
    assert doc["reading"]["ok"] is False and len(doc["reading"]["data"]["items"]) == 2


def test_cwa_is_read_only(tmp_path):
    env = make_cwa(tmp_path, BOOKS[:1])
    before = (tmp_path / "app.db").read_bytes()
    now.cwa_books(env)
    assert (tmp_path / "app.db").read_bytes() == before
    assert not (tmp_path / "app.db-journal").exists()


def test_sections_and_size(tmp_path):
    """Every section at its largest stays far below 40 KB."""
    env = make_cwa(tmp_path, BOOKS[:2]) | {"HTB_ABS_TOKEN": "k"}
    big = koito_rows([(f"Artist name number {i}", 100 - i) for i in range(5)])
    with respx.mock(assert_all_called=False) as r:
        anilist_ok(r, updated=tuple(1764838800 - i for i in range(10)))
        r.get(KOITO_LOCAL).respond(json=big)
        abs_mock(r, [{"id": f"i{k}", "media": {"metadata": {"title": f"Audiobook title {k}", "authorName": "Someone"}}}
                     for k in range(10)], [{"libraryItemId": f"i{k}", "progress": 0.3, "lastUpdate": 1764800000000 + k}
                                           for k in range(10)])
        r.get(url__startswith="https://covers.openlibrary.org/").respond(404)
        r.get(OL_SEARCH).respond(json={"docs": []})
        r.get(GB).respond(json={})
        doc = now.update(tmp_path / "now.json", ("reading", "top_artists"), env,
                         client=httpx.Client(), now=T1)
    assert list(doc) == ["version", "updated_at", "reading", "top_artists"]
    assert sum(i["source"] == "audiobook" for i in doc["reading"]["data"]["items"]) == 10
    assert (tmp_path / "now.json").stat().st_size < 40_000


def test_main_cache_outside_the_served_folder(tmp_path):
    """oslo: --cache cache/covers.json keeps the cover lookups out of public/ (Caddy's root)."""
    env = tmp_path / "web.env"
    env.write_text("HTB_ABS_TOKEN=k\nHTB_CWA_APP_DB=/nonexistent/app.db\n")
    out, cache = tmp_path / "public" / "now.json", tmp_path / "cache" / "covers.json"
    with respx.mock() as r:
        abs_mock(r, [{"id": "x", "media": {"metadata": {"title": "T", "authorName": "A"}}}], [{"libraryItemId": "x", "progress": 0.2}])
        r.get(OL_SEARCH).respond(json={"docs": []})
        r.get(GB).respond(json={})
        r.post(ANILIST).respond(500)
        assert now.main(["--only", "reading", "--env", str(env), "--file", str(out), "--cache", str(cache)]) == 0
    assert json.loads(cache.read_text())["t:t|a"]["url"] == ""
    assert sorted(p.name for p in out.parent.iterdir()) == [".now.lock", "now.json"]
