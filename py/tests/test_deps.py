"""Select publish: dependency rules (htb.publish.deps) and `site publish --only` with them.

The rule cases live in fixtures/deps_cases.json; admin/test/publish-deps.test.ts
runs the same file against admin/src/screens/Publish/deps.ts.
"""

from __future__ import annotations

import io
import json
import uuid
from pathlib import Path

import pytest

from htb.publish import deps
from htb.publish.run import publish

from test_publish import TEST_CHECKS, fake_builder, inventory, previous_release

CASES = json.loads((Path(__file__).parent / "fixtures" / "deps_cases.json").read_text())["cases"]


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
def test_rule_cases(case):
    items = case["records"]
    if "closure" in case:
        assert deps.closure_of(items, case["closure"]["ids"]) == case["closure"]["expect"]
    if "dependents" in case:
        assert deps.dependents_of(items, case["dependents"]["ids"]) == case["dependents"]["expect"]
    if "refusals" in case:
        got = [[b, refs] for b, refs in deps.refusals_of(items, case["refusals"]["ids"])]
        assert got == case["refusals"]["expect"]


def test_every_table_row_has_a_case():
    names = " ".join(c["name"] for c in CASES)
    for words in ("successor", "FeaturedPaper", "Works tile", "PDF", "researcher author", "affiliation",
                  "translation_of", "redirect", "removing"):
        assert words in names, words


@pytest.fixture
def root(tmp_path: Path) -> Path:
    (tmp_path / "releases").mkdir()
    return tmp_path


MADE: list[tuple] = []  # (pb, coll, id) to delete after each test: the PocketBase is shared


@pytest.fixture(autouse=True)
def _cleanup():
    yield
    while MADE:
        pb, coll, rid = MADE.pop()
        try:
            pb.delete(coll, rid)
        except Exception:  # noqa: BLE001 - already gone
            pass


def _tile(pb, **kw) -> dict:
    data = {"type": "Clock", "size": "small", "position": 900, "pending": True, "published": None} | kw
    rec = pb.create("tiles", data)
    MADE.append((pb, "tiles", rec["id"]))
    return rec


def _work(pb, published: bool) -> dict:
    s = "deps-" + uuid.uuid4().hex[:8]
    data = {"type": "journal", "slug": s, "url": f"/works/journal/{s}/", "title": "Paper " + s,
            "render": True, "pending": True}
    if published:
        data["published"] = {k: data[k] for k in ("type", "slug", "url", "title", "render")}
    rec = pb.create("works", data)
    MADE.append((pb, "works", rec["id"]))
    return rec


def test_closure_and_dependents_read_pocketbase(pb_test):
    pb = pb_test["client"]("editor")
    work = _work(pb, published=False)
    tile = _tile(pb, type="FeaturedPaper", settings={"work": work["id"]})
    assert deps.closure(pb, [tile["id"]]) == sorted([tile["id"], work["id"]])
    assert deps.dependents(pb, [work["id"]]) == sorted([tile["id"], work["id"]])


def test_only_adds_what_the_selection_needs(pb_test, root):
    pb = pb_test["client"]("editor")
    previous_release(root)
    work = _work(pb, published=False)
    tile = _tile(pb, type="FeaturedPaper", size="wide", settings={"work": work["id"]})
    other = _tile(pb, type="Duck")
    res = publish(pb, root, builder=fake_builder, checks=TEST_CHECKS, inventory=inventory(root, work["url"]),
                  cv=False, only={tile["id"]})
    assert res.ok is True, res.failed
    assert [c["id"] for c in res.added] == [work["id"]]
    assert {c["id"] for c in res.changes} == {tile["id"], work["id"]}
    for coll, rec in (("tiles", tile), ("works", work)):
        got = pb.get(coll, rec["id"])
        assert got["pending"] is False and got["published"] is not None
    assert pb.get("tiles", other["id"])["pending"] is True


def test_only_refuses_a_removal_still_referenced(pb_test, root):
    pb = pb_test["client"]("editor")
    old = previous_release(root)
    gone = _tile(pb, type="Clock", published={"type": "Clock", "size": "small"}, unpublish=True)
    user = _tile(pb, type="Duck", successor=gone["id"], published={"type": "Duck", "size": "small"})
    res = publish(pb, root, builder=fake_builder, checks=TEST_CHECKS, inventory=inventory(root),
                  cv=False, only={gone["id"]})
    assert res.ok is False
    assert any("needs" in f and user["id"] in f for f in res.failed), res.failed
    assert (root / "releases" / "current").resolve() == old.resolve()
    assert pb.get("publishes", res.publish_id)["checks"]["only"]
    assert pb.get("tiles", gone["id"])["unpublish"] is True
    # together they go through
    res = publish(pb, root, builder=fake_builder, checks=TEST_CHECKS, inventory=inventory(root),
                  cv=False, only={gone["id"], user["id"]})
    assert res.ok is True, res.failed
    assert pb.get("tiles", gone["id"])["published"] is None


def test_cli_prints_what_only_added(pb_test, root, monkeypatch):
    from htb.publish import run

    pb = pb_test["client"]("editor")
    previous_release(root)
    work = _work(pb, published=False)
    tile = _tile(pb, type="FeaturedPaper", settings={"work": work["id"]})
    real = run.publish
    monkeypatch.setattr(run, "publish", lambda pb, _root, **kw: real(
        pb, root, builder=fake_builder, checks=TEST_CHECKS, inventory=inventory(root, work["url"]), cv=False,
        only=kw["only"]))

    class Args:
        skip: list = []
        only = tile["id"]
        rebuild_only = False
        no_fetch = True
        publish_id = None
        no_deploy = True

    out = io.StringIO()
    run.cmd_publish(pb, Args(), out)
    assert f"added (needed): works {work['url']} ({work['id']})" in out.getvalue()
    assert "published:" in out.getvalue()
