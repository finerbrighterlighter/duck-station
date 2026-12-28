"""Task 2: shared PocketBase client (throwaway instance)."""

from pathlib import Path

import pytest

from htb.pbclient import PB, PBError, read_env


def test_list_follows_pagination(pb_test):
    ed = pb_test["client"]("editor")
    marker = "pagination-test"
    ids = [ed.create("tiles", {"type": "Text", "pair": marker, "position": i})["id"] for i in range(250)]
    try:
        got = ed.list("tiles", filter=f'pair = "{marker}"', sort="position")
        assert len(got) == 250
        assert [g["position"] for g in got] == list(range(250))
    finally:
        for i in ids:
            ed.delete("tiles", i)


def test_update_with_file(pb_test, tmp_path: Path):
    ed = pb_test["client"]("editor")
    pdf = tmp_path / "one byte.pdf"
    pdf.write_bytes(b"%")
    rec = ed.create("files", {"path": "/docs/test one.pdf"})
    try:
        up = ed.update("files", rec["id"], {"pending": True, "published": {"path": "/docs/test one.pdf"}}, files={"file": pdf})
        assert up["file"].endswith(".pdf")
        assert up["pending"] is True and up["published"]["path"] == "/docs/test one.pdf"
        assert ed.find_one("files", 'path = "/docs/test one.pdf"')["id"] == rec["id"]
        assert ed.find_one("files", 'path = "/nope"') is None
    finally:
        ed.delete("files", rec["id"])


def test_errors_raise(pb_test):
    ed = pb_test["client"]("editor")
    with pytest.raises(PBError) as exc:
        ed.get("posts", "doesnotexist000")
    assert exc.value.status == 404


def test_from_env(pb_test, tmp_path: Path):
    env = tmp_path / "editor.env"
    env.write_text(f"PB_URL={pb_test['url']}\nPB_EDITOR_EMAIL={pb_test['editor'][0]}\nPB_EDITOR_PASSWORD='{pb_test['editor'][1]}'\n")
    assert read_env(env)["PB_EDITOR_PASSWORD"] == pb_test["editor"][1]
    pb = PB.from_env(env)
    assert pb.auth()
    pb.close()
