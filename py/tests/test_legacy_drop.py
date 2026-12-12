"""The last Hugo data (owner, 2026-12-08; audit B): `site cv from-profile` moves the two old home page
roles and the PIN document links onto the CV; `site profile drop-legacy` removes the rest. Both are dry
runs by default and write pending edits only. The data is the checked-in fixtures (web/test/fixtures)."""

from __future__ import annotations

import copy
import io
import json
from pathlib import Path

from htb.cli.__main__ import main
from htb.cli.legacy import plan_cv, proof_label

FIX = Path(__file__).resolve().parents[2] / "web" / "test" / "fixtures"


def _recs(name: str) -> list[dict]:
    """Fixture records as the API gives them: the editable fields equal the snapshot."""
    out = []
    for r in json.loads((FIX / name).read_text()):
        pub = copy.deepcopy(r.get("published") or {})
        out.append({**pub, "id": r["id"], "published": r.get("published"), "pending": False, "unpublish": False})
    return out


class FakePB:
    """An in-memory PocketBase with the calls the tools make; it records every write."""

    def __init__(self):
        self.db = {c: _recs(f"{c}.json") for c in ("profile", "cv_entries", "pages", "settings", "files", "works",
                                                    "blood_centres", "posts", "tiles")}
        # the old Hugo data the tools move or drop (live data and the web fixtures have none now)
        self.db["settings"][0]["data"]["themes"] = [{"id": "duck"}, {"id": "nord"}]
        old = json.loads((FIX / "pre-migration" / "profile.json").read_text())[0]["published"]["data"]
        self.db["profile"][0]["data"].update({k: copy.deepcopy(old[k]) for k in ("homepage", "homepage_mm")})
        for w in self.db["works"]:
            w.update(render=True, scholar="")
        self.db["works"][0]["scholar"] = "123"
        for b in self.db["blood_centres"]:
            b.update(city="", country="")
        self.writes: list[tuple] = []

    def list(self, coll, **kw):
        return copy.deepcopy(self.db.get(coll, []))

    def find_one(self, coll, filter):
        return None

    def create(self, coll, data, files=None):
        rec = {"id": f"new{len(self.writes)}", **data}
        self.db[coll].append(rec)
        self.writes.append(("create", coll, rec["id"], data))
        return rec

    def update(self, coll, rid, data, files=None):
        rec = next(r for r in self.db[coll] if r["id"] == rid)
        rec.update(copy.deepcopy(data))
        self.writes.append(("update", coll, rid, data))
        return rec


def run(pb, *argv) -> tuple[int, str, str]:
    out, err = io.StringIO(), io.StringIO()
    return main(list(argv), pb=pb, out=out, err=err), out.getvalue(), err.getvalue()


def test_plan_moves_the_two_roles_and_the_links_once():
    pb = FakePB()
    new, proofs, notes = plan_cv(pb.db["profile"][0]["data"], pb.db["cv_entries"])
    assert [(n["fields"]["role"], n["fields"]["time"], n["fields"]["institution"], n["fields"]["country"]) for n in new] == [
        ("Graduate Student Researcher", "2019 - 2021", "Mahidol University", "Thailand"),
        ("House Officer", "2018", "University of Dental Medicine Yangon", "Myanmar")]
    assert [n["fields"]["proof"] for n in new] == ["/general/msc-transcript/", "/general/udmy-service/"]
    assert all(len(n["fields"]["bullets"]) == 2 for n in new) and [n["order"] for n in new] == [2, 3]
    # the MSc row of the fixture has its link already (the fixture shows it on /cv/)
    assert {(p["name"], p["fields"]["proof"], p["fields"]["proof_label"]) for p in proofs} == {
        ("Dental Surgery", "/general/bds-transcript/", "Transcript"),
        ("Graduate Research Assistant", "/general/mahidol-employment/", "Certificate")}
    assert any("Undergraduate Research Assistant" in n for n in notes)
    assert proof_label("/general/msc-transcript/") == "Transcript" and proof_label("/general/udmy-service/") == "Certificate"


def test_cv_from_profile_dry_run_reads_only_then_write_is_pending_and_a_second_run_finds_nothing():
    pb = FakePB()
    rc, out, _ = run(pb, "cv", "from-profile")
    assert rc == 0 and pb.writes == [] and "dry run" in out and "House Officer" in out
    rc, out, _ = run(pb, "cv", "from-profile", "--write")
    assert rc == 0
    assert all(w[3]["pending"] is True for w in pb.writes) and len(pb.writes) == 4  # 2 new rows, 2 links
    assert not any("published" in w[3] for w in pb.writes)
    rc, out, _ = run(pb, "cv", "from-profile")
    assert "nothing to move" in out


def test_drop_legacy_refuses_before_the_cv_move_then_drops_everything_old():
    pb = FakePB()
    rc, _, err = run(pb, "profile", "drop-legacy")
    assert rc == 1 and "from-profile" in err
    run(pb, "cv", "from-profile", "--write")
    n = len(pb.writes)
    rc, out, _ = run(pb, "profile", "drop-legacy")
    assert rc == 0 and len(pb.writes) == n, "a dry run writes nothing"
    for text in ("profile.data.homepage (whole)", "profile.data.homepage_mm (whole)", "settings.data.themes: 2 themes: duck, nord",
                 "/works/ data.cascade", "/posts/ data.cascade", "the old /posts/ description:", "/general/ data.outputs",
                 "works.scholar: 1 of", "works.render:", "blood_centres.city: 0 of", "dry run"):
        assert text in out, text
    rc, out, _ = run(pb, "profile", "drop-legacy", "--write")
    assert rc == 0
    prof = pb.db["profile"][0]
    assert prof["pending"] is True and not {"homepage", "homepage_mm"} & set(prof["data"])
    assert {"identity", "contacts", "picks", "cv"} <= set(prof["data"])
    assert "themes" not in pb.db["settings"][0]["data"] and pb.db["settings"][0]["pending"] is True
    pages = {p["url"]: p for p in pb.db["pages"]}
    assert "cascade" not in pages["/works/"]["data"] and "cascade" not in pages["/posts/"]["data"]
    assert "outputs" not in pages["/general/"]["data"] and pages["/general/"]["data"]["private"] is True
    removed = {f["path"] for f in pb.db["files"] if f.get("unpublish")}
    assert removed <= {"/general/hteza.vcf", "/general/cv/cv_htunteza.pdf", "/general/cv/cv_htunteza.md",
                       "/general/cv_short/cv_short_htunteza.pdf", "/docs/home/leaf.webp"}
    assert "/general/hteza.vcf" in removed
    assert not any(f.get("unpublish") for f in pb.db["files"] if f["path"] not in removed)
    rc, out, _ = run(pb, "profile", "drop-legacy")
    assert "nothing to drop" in out or "dry run: nothing saved (0 edit(s), 0 file" in out


def test_drop_legacy_moves_the_burmese_name_to_the_mm_page_title():
    pb = FakePB()
    mm = next((p for p in pb.db["pages"] if p["url"] == "/mm/"), None)
    if mm is None:
        mm = {"id": "mmhome", "url": "/mm/", "lang": "mm", "data": {}, "pending": False, "unpublish": False, "published": {}}
        pb.db["pages"].append(mm)
    mm["title"] = "old"
    name = pb.db["profile"][0]["data"]["homepage_mm"]["sidebar"]["name"]
    # default: the title keeps its spelling (the owner picks); the old spelling is printed
    rc, out, _ = run(pb, "profile", "drop-legacy", "--force")
    assert rc == 0 and f"/mm/ title stays 'old'; homepage_mm.sidebar.name spells it {name!r}" in out
    rc, out, _ = run(pb, "profile", "drop-legacy", "--force", "--write")
    mm = next(p for p in pb.db["pages"] if p["url"] == "/mm/")
    assert rc == 0 and mm["title"] == "old" and not mm.get("pending")
    rc, out, _ = run(pb, "profile", "drop-legacy", "--force", "--write", "--mm-name", name)
    assert rc == 0 and f"/mm/ title: 'old' -> {name!r} (--mm-name)" in out
    mm = next(p for p in pb.db["pages"] if p["url"] == "/mm/")
    assert mm["title"] == name and mm["pending"] is True


def test_an_unused_file_that_a_record_names_stays():
    pb = FakePB()
    if not any(f["path"] == "/docs/home/leaf.webp" for f in pb.db["files"]):
        pb.db["files"].append({"id": "leaf", "path": "/docs/home/leaf.webp", "unpublish": False, "published": {}})
    pb.db["posts"][0]["body"] = "![a leaf](/docs/home/leaf.webp)"
    rc, out, _ = run(pb, "profile", "drop-legacy", "--force")
    assert "keep /docs/home/leaf.webp: named by posts" in out
