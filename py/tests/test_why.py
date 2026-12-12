"""site why and site weight (streamline 2026-12-08, audit C Q3 and Q7): read-only causes and headroom."""

from __future__ import annotations

import io
import json
from datetime import datetime, timezone
from pathlib import Path

from htb.cli import weight, why

NOW = datetime(2026, 12, 8, 5, 0, tzinfo=timezone.utc)
MAIN = "20261207-174828"


def root_with(tmp_path: Path, pages: tuple[str, ...] = ("posts/a/",), now_json: dict | None = None) -> Path:
    rel = tmp_path / "releases" / MAIN
    for p in pages:
        (rel / p).mkdir(parents=True, exist_ok=True)
        (rel / p / "index.html").write_text("<!doctype html><title>x</title>")
    (rel / "index.html").write_text("<!doctype html><title>home</title>")
    for link in ("current", "current-beta", "current-main"):
        (tmp_path / "releases" / link).symlink_to(MAIN)
    (tmp_path / "var").mkdir()
    (tmp_path / "var" / "now.json").write_text(json.dumps(now_json or {}))
    return tmp_path


def codes(coll, r, root, **kw):
    kw.setdefault("settings", {})
    kw.setdefault("all_tiles", [])
    kw.setdefault("publishes", [])
    return [c["code"] for c in why.causes(coll, r, root=root, now=NOW, **kw)]


def post(**over):
    snap = {"url": "/posts/a/", "lang": "en", "private": False}
    r = {"id": "p1", "pending": False, "unpublish": False, "published": snap, "published_at": "2026-12-07 10:00:00.000Z", **over}
    return r


def test_order_of_causes_for_posts(tmp_path):
    root = root_with(tmp_path)
    assert codes("posts", post(), root) == ["live"]
    assert codes("posts", post(pending=True), root) == ["changed"]
    assert codes("posts", post(unpublish=True), root)[0] == "leaving"
    assert codes("posts", post(published=None, url="/posts/b/", lang="en"), root) == ["new"]
    sched = why.causes("posts", post(published=None, publish_at="2026-12-09 01:00:00.000Z"), root=root, now=NOW,
                       settings={}, all_tiles=[], publishes=[])
    assert "scheduled for 9 Dec 2026, 08:00 (Bangkok time)" in sched[0]["text"]
    mm = post(published={"url": "/mm/posts/x/", "lang": "mm", "private": False})
    assert codes("posts", mm, root, settings={"languages": [{"id": "mm", "enabled": False}]})[:2] == ["language", "not-built"]
    assert codes("posts", post(published={"url": "/posts/a/", "private": True}), root) == ["private"]


def test_beta_only(tmp_path):
    root = root_with(tmp_path)
    assert codes("posts", post(published_at="2026-12-08 01:00:00.000Z"), root) == ["beta-only"]


def test_tiles_dates_waiting_and_live_data(tmp_path):
    root = root_with(tmp_path, now_json={"listening": {"ok": True, "fetched_at": "2026-12-07T20:00:00Z"}})
    tile = lambda **s: {"id": "t1", "pending": False, "published": {"type": "Text", "layout_name": "desktop",  # noqa: E731
                                                                    "layout": {"desktop": {"position": 1, "size": "small"}}, **s},
                        "published_at": "2026-12-07 10:00:00.000Z"}
    assert codes("tiles", tile(), root) == ["live"]
    assert codes("tiles", tile(show_from="2026-12-20 00:00:00.000Z"), root) == ["starts"]
    assert codes("tiles", tile(show_until="2026-12-01 00:00:00.000Z"), root) == ["ended"]
    hidden = tile(layout={"desktop": {"position": 1, "size": "small", "hidden": True}})
    assert codes("tiles", hidden, root) == ["not-placed"]
    pred = {"id": "ns", "published": {"type": "NextStop", "successor": "t1", "show_until": "2027-01-18 00:00:00.000Z"}}
    assert codes("tiles", tile(), root, all_tiles=[pred]) == ["waiting"]
    assert codes("tiles", tile(type="Listening"), root) == ["data-age"]  # 9 h old, the limit is 3 h


def test_work_copy_failure_on_settings(tmp_path):
    root = root_with(tmp_path)
    r = {"id": "s1", "pending": False, "published": {"data": {}}, "published_at": "2026-12-07 10:00:00.000Z"}
    pubs = [{"log": [{"text": "work.json not copied to oslo (it keeps the last copy): CalledProcessError"}]}]
    assert codes("settings", r, root, publishes=pubs) == ["work-copy"]
    assert codes("settings", r, root, publishes=[{"log": [{"text": "work.json copied to oslo:x"}]}]) == ["live"]


def test_language_on():
    assert why.language_on({}, "en")
    assert why.language_on({"burmese_enabled": True}, "mm")
    assert not why.language_on({"languages": [{"id": "mm", "enabled": False}], "burmese_enabled": True}, "mm")


def test_weight_of_a_release(tmp_path):
    root = root_with(tmp_path, pages=("posts/a/", "posts/b/"))
    w = weight.weights(weight.release_dir(root))
    assert w["release"] == MAIN
    assert w["budgets"] == {"home": 38, "post": 24, "page": 25}
    assert set(w["posts"]) == {"/posts/a/", "/posts/b/"}
    assert w["home"]["bytes"] > 0 and w["heaviest_post"]["url"] in w["posts"]


def test_weight_cli_json(tmp_path, monkeypatch):
    root = root_with(tmp_path)
    monkeypatch.setattr(why.checks, "ROOT", root)
    from htb.cli.__main__ import main
    out = io.StringIO()
    assert main(["weight", "--json"], pb=object(), out=out) == 0
    assert json.loads(out.getvalue())["home"]["url"] == "/"
