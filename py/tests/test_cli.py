"""Task 4: `site` CLI (throwaway PocketBase; Crossref/OpenAlex mocked with respx)."""

from __future__ import annotations

import json
from pathlib import Path

import httpx
import pytest
import respx

from htb.cli.__main__ import main

FIX = Path(__file__).parent / "fixtures"
DOI = "10.5646/ch.2026.32.e5"
CONTENT = ["works", "posts", "pages", "cv_entries", "tiles", "files", "redirects", "researchers", "institutions"]


@pytest.fixture
def ed(pb_test, monkeypatch):
    monkeypatch.setenv("HTB_TILE_REGISTRY", str(FIX / "registry.json"))
    pb = pb_test["client"]("editor")
    before = {c: {r["id"] for r in pb.list(c)} for c in CONTENT}
    yield pb
    # remove every record this test created
    for c in reversed(CONTENT):
        for r in pb.list(c):
            if r["id"] not in before[c]:
                pb.delete(c, r["id"])


@pytest.fixture
def apis():
    with respx.mock(assert_all_called=False) as mock:
        mock.get(f"https://api.crossref.org/works/{DOI}").mock(
            return_value=httpx.Response(200, json=json.loads((FIX / f"crossref_{DOI.split('/')[1]}.json").read_text()))
        )
        mock.get(f"https://api.openalex.org/works/doi:{DOI}").mock(
            return_value=httpx.Response(200, json=json.loads((FIX / f"openalex_{DOI.split('/')[1]}.json").read_text()))
        )
        mock.route(host="127.0.0.1").pass_through()
        yield mock


def run(pb, *argv) -> int:
    return main(list(argv), pb=pb)


def snapshots(pb) -> dict[tuple[str, str], object]:
    return {(c, r["id"]): r.get("published") for c in CONTENT for r in pb.list(c)}


def test_crossref_lookup(apis):
    from htb.crossref import lookup

    w = lookup(DOI)
    assert w.title.startswith("Incidence and prognosis")
    assert w.venue == "Clinical Hypertension"
    assert w.date == "2026-01-01"
    assert w.authors[0]["given"] == "Htun" and w.authors[0]["family"] == "Teza"
    assert w.authors[0]["orcid"] == "0000-0002-1076-9513"
    assert w.authors[0]["affiliations"][0].startswith("Department of Clinical Epidemiology")
    assert w.abstract and len(w.abstract) > 100  # from OpenAlex; Crossref has none
    assert w.pmid == ""  # esearch is not mocked and this OpenAlex fixture has no ids: best effort, no error


def test_crossref_lookup_pmid_from_esearch(apis):
    from htb.crossref import ESEARCH, lookup

    apis.get(ESEARCH).mock(return_value=httpx.Response(200, json={"esearchresult": {"idlist": ["123"]}}))
    assert lookup(DOI).pmid == "123"


def test_work_add_from_doi_creates_pending_draft(ed, apis, capsys):
    assert run(ed, "work", "add", "--doi", DOI) == 0
    rec = ed.find_one("works", f'doi = "{DOI}"')
    assert rec["title"].startswith("Incidence and prognosis")
    assert rec["pending"] is True
    assert rec["published"] is None
    assert rec["slug"] == "2026_incidence_and_prognosis_of_apparent_treatment_resistant_hypertension"
    assert rec["url"] == f"/works/journal/{rec['slug']}/"
    assert rec["url"] in capsys.readouterr().out
    assert len(rec["authors"]) == 9
    # authors join on the researcher `key` (one record per person), with the
    # person's affiliations chosen for this paper
    people = {r["key"]: r for r in ed.list("researchers")}
    assert all(a["person"] in people for a in rec["authors"])
    for a in rec["authors"]:
        keys = [x["key"] for x in people[a["person"]]["affiliations"]]
        assert a["affiliations"] and set(a["affiliations"]) <= set(keys), a
    # second add of the same DOI is refused
    assert run(ed, "work", "add", "--doi", DOI) != 0


def test_set_parses_dotted_json_keys(ed):
    w = ed.create("works", {"url": "/works/journal/cli_set/", "title": "T", "type": "journal"})
    assert run(ed, "work", "edit", "/works/journal/cli_set/", "--set", "facts.show=subjects,outcome",
               "--set", "facts.subjects.value=114,364", "--set", "short_title=Short") == 0
    rec = ed.get("works", w["id"])
    assert rec["facts"]["show"] == ["subjects", "outcome"]
    assert rec["facts"]["subjects"]["value"] == "114,364"
    assert rec["short_title"] == "Short"
    assert rec["pending"] is True


def test_commands_never_publish(ed, apis, tmp_path):
    snap = {"title": "Old"}
    ed.create("works", {"url": "/works/journal/cli_pub/", "title": "Old", "type": "journal", "published": snap})
    ed.create("posts", {"url": "/posts/cli_pub/", "title": "Old", "lang": "en", "published": snap})
    t1 = ed.create("tiles", {"type": "Clock", "size": "small", "position": 1, "published": {"type": "Clock"}})
    ed.create("tiles", {"type": "Clock", "size": "small", "position": 2, "published": {"type": "Clock"}})
    cv = ed.create("cv_entries", {"section": "awards", "order": 1, "fields": {"name": "A"}, "published": {"fields": {"name": "A"}}})
    md = tmp_path / "hello-world.md"
    md.write_text("---\ntitle: Hello\ndate: 2026-12-01\nsummary: s\n---\nBody text.\n")
    mm = tmp_path / "hello-world.mm.md"
    mm.write_text("---\ntitle: မင်္ဂလာပါ\ndate: 2026-12-01\n---\nမြန်မာ\n")
    pdf = tmp_path / "x.pdf"
    pdf.write_bytes(b"%PDF-1.4\n%")
    before = snapshots(ed)

    cmds = [
        ["work", "add", "--doi", DOI, "--pdf", str(pdf)],
        ["work", "edit", "/works/journal/cli_pub/", "--set", "title=New"],
        ["post", "new", str(md), "--mm", str(mm), "--kind", "essay"],
        ["post", "edit", "/posts/cli_pub/", "--body", str(md), "--set", "summary=x"],
        ["tile", "add", "Clock", "--size", "wide"],
        ["tile", "set", t1["id"], "--set", "i18n.mm.label=နာရီ", "--set", "tz=Europe/Oslo"],
        ["tile", "move", t1["id"], "2"],
        ["tile", "remove", t1["id"]],
        ["tile", "list"],
        ["cv", "add", "awards", "--set", "name=B"],
        ["cv", "edit", cv["id"], "--set", "name=A2"],
        ["cv", "remove", cv["id"]],
        ["file", "add", str(pdf), "--as", "/docs/cli new.pdf"],
        ["url", "change", "/posts/cli_pub/", "/posts/cli_pub_2/"],
        ["status"],
    ]
    for argv in cmds:
        assert run(ed, *argv) == 0, argv

    after = snapshots(ed)
    for key, value in before.items():
        assert after[key] == value, key
    for key in after.keys() - before.keys():
        assert after[key] is None, key

    post = ed.find_one("posts", 'url = "/posts/hello-world/"')
    assert post["title"] == "Hello" and post["body"].strip() == "Body text." and post["kind"] == "essay"
    mmp = ed.find_one("posts", 'url = "/mm/posts/hello-world/"')
    assert mmp["lang"] == "mm" and mmp["translation_of"] == post["id"]
    assert ed.get("tiles", t1["id"])["unpublish"] is True
    assert ed.get("tiles", t1["id"])["settings"]["tz"] == "Europe/Oslo"
    assert ed.get("cv_entries", cv["id"])["unpublish"] is True
    work = ed.find_one("works", f'doi = "{DOI}"')
    assert ed.find_one("files", f'path = "{work["pdf_path"]}"')["file"]


def test_locked_url_change_refused_then_redirect_with_force(ed, capsys):
    rec = ed.create("posts", {"url": "/posts/cli_locked/", "url_locked": True, "lang": "en", "published": {"title": "x"}})
    assert run(ed, "url", "change", "/posts/cli_locked/", "/posts/cli_moved/") != 0
    assert "locked" in capsys.readouterr().err
    assert ed.get("posts", rec["id"])["url"] == "/posts/cli_locked/"
    assert ed.find_one("redirects", 'from = "/posts/cli_locked/"') is None

    assert run(ed, "url", "change", "/posts/cli_locked/", "/posts/cli_moved/", "--force") == 0
    got = ed.get("posts", rec["id"])
    assert got["url"] == "/posts/cli_moved/" and got["pending"] is True
    red = ed.find_one("redirects", 'from = "/posts/cli_locked/"')
    assert red["to"] == "/posts/cli_moved/" and red["code"] == 301 and red["pending"] is True


def test_file_add_refuses_overwrite(ed, tmp_path, capsys):
    pdf = tmp_path / "a.pdf"
    pdf.write_bytes(b"%PDF-1.4\n%")
    ed.create("files", {"path": "/docs/cli exists.pdf", "published": {"path": "/docs/cli exists.pdf"}})
    assert run(ed, "file", "add", str(pdf), "--as", "/docs/cli exists.pdf") != 0
    assert "--replace" in capsys.readouterr().err
    rec = ed.find_one("files", 'path = "/docs/cli exists.pdf"')
    assert not rec["file"]
    assert run(ed, "file", "add", str(pdf), "--as", "/docs/cli exists.pdf", "--replace") == 0
    rec = ed.find_one("files", 'path = "/docs/cli exists.pdf"')
    assert rec["file"] and rec["pending"] is True


def test_tile_add_rejects_unsupported_size(ed, capsys):
    assert run(ed, "tile", "add", "Clock", "--size", "large") != 0
    assert "large" in capsys.readouterr().err
    assert run(ed, "tile", "add", "nosuchtile", "--size", "small") != 0
    assert run(ed, "tile", "add", "Clock", "--size", "tall", "--until", "2026-12-31", "--then", "missing") != 0
    assert run(ed, "tile", "add", "Clock", "--size", "small") == 0
    first = [t for t in ed.list("tiles", filter='type = "Clock"', sort="-created")][0]
    assert run(ed, "tile", "add", "Clock", "--size", "tall", "--until", "2026-12-31", "--then", first["id"]) == 0
    second = ed.list("tiles", filter='type = "Clock"', sort="-created")[0]
    assert second["successor"] == first["id"] and second["show_until"].startswith("2026-12-31")


def test_tile_on_end(ed, capsys):
    """"When it ends" (decisions 2026-12-04): --on-end sets settings.on_end; other values are refused."""
    assert run(ed, "tile", "add", "Clock", "--size", "small", "--until", "2026-12-31", "--on-end", "none") == 0
    t = ed.list("tiles", filter='type = "Clock"', sort="-created")[0]
    assert t["settings"]["on_end"] == "none"
    assert run(ed, "tile", "set", t["id"], "--on-end", "duck") == 0
    assert ed.get("tiles", t["id"])["settings"]["on_end"] == "duck"
    assert run(ed, "tile", "set", t["id"], "--set", "on_end=gone") != 0
    assert "on_end" in capsys.readouterr().err
    assert ed.get("tiles", t["id"])["settings"]["on_end"] == "duck"


def test_status_lists_pending(ed, capsys):
    ed.create("posts", {"url": "/posts/cli_new/", "lang": "en", "pending": True})
    ed.create("works", {"url": "/works/journal/cli_edit/", "pending": True, "published": {"title": "a"}})
    ed.create("tiles", {"type": "Clock", "pending": True, "unpublish": True, "published": {"type": "Clock"}})
    ed.create("posts", {"url": "/posts/cli_clean/", "lang": "en", "pending": False, "published": {"title": "c"}})
    assert run(ed, "status") == 0
    out = capsys.readouterr().out
    lines = {ln.split()[1]: ln.split()[-1] for ln in out.splitlines() if ln.startswith(("posts", "works", "tiles"))}
    assert lines["/posts/cli_new/"] == "new"
    assert lines["/works/journal/cli_edit/"] == "edited"
    assert "unpublish" in lines.values()
    assert "/posts/cli_clean/" not in out


def test_list_remove_and_same_as_live_settlement(ed, tmp_path, capsys):
    """Backend pass 2026-12-27: list/remove for work/post/file and sameAsLive settling on revert."""
    snap = {"url": "/works/journal/cli_settle/", "title": "Orig", "type": "journal", "slug": "cli_settle"}
    w = ed.create("works", {**snap, "published": snap, "pending": False})
    assert run(ed, "work", "edit", snap["url"], "--set", "title=Changed") == 0
    assert ed.get("works", w["id"])["pending"] is True
    assert run(ed, "work", "edit", snap["url"], "--set", "title=Orig") == 0
    assert ed.get("works", w["id"])["pending"] is False  # reverted to published -> settled

    assert run(ed, "work", "list") == 0
    assert snap["url"] in capsys.readouterr().out
    assert run(ed, "work", "remove", snap["url"]) == 0
    assert ed.get("works", w["id"])["unpublish"] is True

    # Draft post and draft file are deleted on remove
    md = tmp_path / "rm-draft.md"
    md.write_text("---\ntitle: Draft\ndate: 2026-12-27\n---\nHi\n")
    assert run(ed, "post", "new", str(md)) == 0
    assert run(ed, "post", "list") == 0
    assert "/posts/rm-draft/" in capsys.readouterr().out
    assert run(ed, "post", "remove", "/posts/rm-draft/") == 0
    assert ed.find_one("posts", 'url = "/posts/rm-draft/"') is None

    pdf = tmp_path / "rm.pdf"
    pdf.write_bytes(b"%PDF-1.4\n%")
    assert run(ed, "file", "add", str(pdf), "--as", "/docs/cli-rm.pdf") == 0
    assert run(ed, "file", "list") == 0
    assert "/docs/cli-rm.pdf" in capsys.readouterr().out
    assert run(ed, "file", "remove", "/docs/cli-rm.pdf") == 0
    assert ed.find_one("files", 'path = "/docs/cli-rm.pdf"') is None


def test_post_images_uploaded_and_appended(ed, tmp_path):
    png = bytes.fromhex("89504e470d0a1a0a0000000d4948445200000001000000010806000000"
                        "1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082")
    (tmp_path / "a.png").write_bytes(png)
    (tmp_path / "b.png").write_bytes(png)
    md = tmp_path / "index.md"
    md.write_text("---\ntitle: Pics\ndate: 2026-12-02\n---\n![a](a.png)\n<img src=\"https://x.org/y.png\">\n")
    assert run(ed, "post", "new", str(md), "--slug", "cli_pics") == 0
    rec = ed.find_one("posts", 'url = "/posts/cli_pics/"')
    assert len(rec["images"]) == 1
    body = tmp_path / "new.md"
    body.write_text("![b](b.png)\n")
    assert run(ed, "post", "edit", "/posts/cli_pics/", "--body", str(body)) == 0
    assert len(ed.get("posts", rec["id"])["images"]) == 2
    # a URL change goes through `site url change`, never --set
    assert run(ed, "post", "edit", "/posts/cli_pics/", "--set", "url=/posts/x/") != 0


def test_post_new_points_body_and_cover_at_stored_names(ed, tmp_path):
    """PocketBase renames uploads (a-b.png -> a_b_<rand>.png); the body and the cover
    must name the stored file, as the admin Image button and Duplicate do."""
    png = bytes.fromhex("89504e470d0a1a0a0000000d4948445200000001000000010806000000"
                        "1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082")
    (tmp_path / "cover-pic.png").write_bytes(png)
    (tmp_path / "in-body.png").write_bytes(png)
    md = tmp_path / "index.md"
    md.write_text('---\ntitle: Pics\ndate: 2026-12-02\nimage: "cover-pic.png"\ncompany: "Personal update"\n---\n'
                  'Text.\n\n![Alt words](in-body.png "A caption")\n\n![Again](in-body.png)\n')
    assert run(ed, "post", "new", str(md), "--slug", "cli_stored") == 0
    rec = ed.find_one("posts", 'url = "/posts/cli_stored/"')
    assert len(rec["images"]) == 2
    stored_body = next(n for n in rec["images"] if n.startswith("in_body"))
    stored_cover = next(n for n in rec["images"] if n.startswith("cover_pic"))
    assert rec["body"] == f'Text.\n\n![Alt words]({stored_body} "A caption")\n\n![Again]({stored_body})'
    assert rec["cover"] == stored_cover
    assert rec["company"] == "Personal update"
    assert run(ed, "post", "edit", "/posts/cli_stored/", "--set", "cover_alt=People in a row") == 0
    assert ed.get("posts", rec["id"])["cover_alt"] == "People in a row"
