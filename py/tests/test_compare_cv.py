"""ops/compare_cv.py (streamline plan, Phase 0): the CV PDF, Markdown CV and vCard diff."""

from __future__ import annotations

import importlib.util
import json
import sqlite3
from pathlib import Path

from pypdf import PdfWriter

REPO = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("compare_cv", REPO / "ops" / "compare_cv.py")
cc = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cc)


def out_dir(root: Path, pages: int = 1, md: str = "# CV\n", vcf: str = "BEGIN:VCARD\nEND:VCARD\n") -> Path:
    for rel in cc.PDFS:
        w = PdfWriter()
        for _ in range(pages):
            w.add_blank_page(width=595, height=842)
        (root / rel).parent.mkdir(parents=True, exist_ok=True)
        with (root / rel).open("wb") as fh:
            w.write(fh)
    (root / "cv" / "cv_htunteza.md").write_text(md, encoding="utf-8")
    (root / "hteza.vcf").write_text(vcf, encoding="utf-8")
    return root


def test_same_outputs_have_no_difference(tmp_path):
    diffs, notes = cc.compare(out_dir(tmp_path / "a"), out_dir(tmp_path / "b"))
    assert diffs == []
    assert any("cv_htunteza.pdf: 1 page(s), 0 link(s)" in n for n in notes)


def test_page_count_markdown_and_vcard_changes_are_reported(tmp_path):
    a = out_dir(tmp_path / "a")
    b = out_dir(tmp_path / "b", pages=2, md="# CV\nnew line\n", vcf="BEGIN:VCARD\nFN:x\nEND:VCARD\n")
    diffs, _ = cc.compare(a, b)
    heads = [d for d in diffs if not d.startswith("    ")]
    assert "differs: cv/cv_htunteza.pdf pages 1 -> 2" in heads
    assert "differs: cv/cv_htunteza.md" in heads
    assert "differs: hteza.vcf" in heads


def test_missing_output_is_a_difference(tmp_path):
    a = out_dir(tmp_path / "a")
    b = out_dir(tmp_path / "b")
    (b / "hteza.vcf").unlink()
    diffs, _ = cc.compare(a, b)
    assert diffs == ["missing: hteza.vcf (A True, B False)"]


def test_live_snapshot_is_read_only_and_published_shaped(tmp_path, monkeypatch):
    pb = tmp_path / "pb_data"
    pb.mkdir()
    con = sqlite3.connect(pb / "data.db")
    con.execute("create table _collections (id text, name text)")
    for coll in cc.COLLECTIONS:
        con.execute("insert into _collections values (?, ?)", (f"pbc_{coll}", coll))
        con.execute(f"create table {coll} (id text, published text, published_at text)")
    con.execute("insert into works values ('w1', ?, '2026-12-01 00:00:00.000Z')", (json.dumps({"title": "T"}),))
    con.execute("insert into works values ('w2', NULL, '')")
    con.commit()
    con.close()
    before = (pb / "data.db").read_bytes()
    monkeypatch.setattr(cc.cd, "PB_DATA", pb)
    out, storage = cc.live_snapshot(tmp_path / "snap")
    works = json.loads((out / "works.json").read_text())
    assert works[0] == {"id": "w1", "collectionId": "pbc_works", "collectionName": "works",
                        "published": {"title": "T"}, "published_at": "2026-12-01 00:00:00.000Z"}
    assert works[1]["published"] is None
    assert storage == pb / "storage"
    assert (pb / "data.db").read_bytes() == before
    assert not (out / "data.db").exists()
