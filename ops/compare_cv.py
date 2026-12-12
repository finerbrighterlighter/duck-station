#!/usr/bin/env python3
"""CV and vCard diff harness (streamline plan, Phase 0): build the CV PDFs, the Markdown CV and the
vCard of two code versions from ONE input and compare them.

    python3 ops/compare_cv.py [--a REF] [--b REF|worktree] [--source fixtures,live]
                              [--today YYYY-MM-DD] [--keep] [--work DIR]

  --a, --b   as in ops/compare_dist.py (default HEAD and the working tree)
  --source   fixtures (the fixture board's records: web/test/fixtures with the work contacts),
             live (a read-only snapshot of the live database, as published), or both (default)
  --today    the CV date and the vCard REV (default 2026-12-08: a fixed date, so a run is repeatable)
  --pb-data DIR    with live: read this pb_data folder instead of the live one (read-only)
  --pb-data-b DIR  with live: side B reads this pb_data folder (default: the same input as A); an end-state
             check, e.g. A = main on the live data, B = the branch on a copy with its data changes published

compare_dist proves only the Astro build. The publish makes these files in Python
(py/htb/cvpdf/build.py, py/htb/vcard.py); this script runs that code of each side, the same way
`site publish` does (fetch=False: BibTeX from the cache only), and compares:
  - each PDF (full and one-page CV): page count, the text of each page and the link targets
    (pypdf); the bytes too, reported apart (SOURCE_DATE_EPOCH makes them repeatable)
  - cv_htunteza.md and hteza.vcf: the text, line by line
The live database and storage are only read (sqlite3 backup in read-only mode); nothing is
written outside the work folder (default var/compare-cv/<stamp>, deleted when the run passes).

Exit 0 when nothing differs, else 1. Gate "A vs A": `--a HEAD --b HEAD` reports no difference.
"""

from __future__ import annotations

import argparse
import difflib
import importlib.util
import json
import os
import shutil
import sqlite3
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location("compare_dist", REPO / "ops" / "compare_dist.py")
cd = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(cd)
sys.path.insert(0, str(REPO / "ops"))
import fixture_board  # noqa: E402

PY = REPO / "py" / ".venv" / "bin" / "python"
COLLECTIONS = ("works", "posts", "pages", "cv_entries", "tiles", "files", "redirects",
               "blood_centres", "institutions", "researchers", "profile", "settings")
PDFS = ("cv/cv_htunteza.pdf", "cv_short/cv_short_htunteza.pdf")
TEXTS = ("cv/cv_htunteza.md", "hteza.vcf")

# Runs inside each side's code (PYTHONPATH=<side>/py): the CV step and the vCard step of
# py/htb/publish/run.py (build_cv, build_vcard), from a fixtures-shaped folder.
DRIVER = r'''
import json, sys
from datetime import date
from pathlib import Path
from htb.cvpdf.build import build
from htb import vcard

src, out, files_dir, public, today = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3]), Path(sys.argv[4]), sys.argv[5]
build(src, out, today=date.fromisoformat(today), fetch=False)
flat = lambda r: dict(r.get("published") or {}, id=r["id"], collectionId=r.get("collectionId", ""))
profile = (json.loads((src / "profile.json").read_text())[:1] or [{}])[0]
files = [flat(r) for r in json.loads((src / "files.json").read_text()) if r.get("published")]
def fetch(rec):
    p = files_dir / rec["collectionId"] / rec["id"] / rec["file"]
    return p.read_bytes() if p.is_file() else None
for note in vcard.build((profile.get("published") or {}).get("data") or {}, files, fetch, out, today + "T00:00:00Z", public=public):
    print("vcard:", note)
'''


def log(msg: str) -> None:
    print(f"[compare-cv] {msg}", flush=True)


# ------------------------------------------------------------------ inputs


def live_snapshot(dest: Path, pb_data: Path | None = None) -> tuple[Path, Path]:
    """The live database as published, in the fixtures layout (one <collection>.json each, records
    {id, collectionId, collectionName, published, published_at}); the storage folder is read in place."""
    pb_data = pb_data or cd.PB_DATA
    dest.mkdir(parents=True)
    db = dest / "data.db"
    src = sqlite3.connect(f"file:{pb_data / 'data.db'}?mode=ro", uri=True)
    dst = sqlite3.connect(db)
    src.backup(dst)
    src.close()
    ids = dict(dst.execute("select name, id from _collections").fetchall())
    for coll in COLLECTIONS:
        rows = dst.execute(f"select id, published, published_at from {coll} order by id").fetchall()  # noqa: S608
        recs = [{"id": i, "collectionId": ids.get(coll, ""), "collectionName": coll,
                 "published": json.loads(p) if p else None, "published_at": at} for i, p, at in rows]
        (dest / f"{coll}.json").write_text(json.dumps(recs, ensure_ascii=False), encoding="utf-8")
    dst.close()
    db.unlink()
    return dest, pb_data / "storage"


def fixtures_input(dest: Path) -> tuple[Path, Path]:
    out = fixture_board.make(dest, REPO / "web" / "test" / "fixtures")
    return out, out / "files"


# ------------------------------------------------------------------ build + compare


def run_side(code: Path, src: Path, files: Path, out: Path, today: str, log_file: Path) -> None:
    env = {k: v for k, v in os.environ.items() if not k.startswith(("HTB_", "PB_", "SOURCE_DATE_EPOCH"))}
    env["PYTHONPATH"] = str(code / "py")
    with log_file.open("w") as fh:
        p = subprocess.run([*cd.NICE, str(PY), "-c", DRIVER, str(src), str(out), str(files), str(code / "web" / "public"), today],
                           cwd=code, env=env, stdout=fh, stderr=subprocess.STDOUT, timeout=900)
    if p.returncode != 0:
        tail = log_file.read_text(errors="replace").strip().splitlines()[-15:]
        raise RuntimeError(f"CV/vCard build exited {p.returncode} (log {log_file}):\n" + "\n".join(tail))


def pdf_facts(path: Path) -> dict:
    from pypdf import PdfReader  # in py/.venv (the script runs with that interpreter)

    r = PdfReader(str(path))
    pages, links = [], []
    for i, page in enumerate(r.pages, 1):
        pages.append(page.extract_text() or "")
        for a in page.get("/Annots") or []:
            a = a.get_object()
            uri = (a.get("/A") or {}).get("/URI")
            if uri:
                links.append(f"p{i} {uri}")
    return {"pages": len(r.pages), "text": pages, "links": links}


def diff_lines(name: str, a: list[str], b: list[str], max_lines: int = 40) -> list[str]:
    d = list(difflib.unified_diff(a, b, "A/" + name, "B/" + name, lineterm="", n=1))
    out = ["    " + ln[:300] for ln in d[:max_lines]]
    if len(d) > max_lines:
        out.append(f"    ... {len(d) - max_lines} more diff lines")
    return out


def compare(a: Path, b: Path) -> tuple[list[str], list[str]]:
    """(differences, notes). A byte difference with equal pages, text and links is a note only."""
    diffs: list[str] = []
    notes: list[str] = []
    for rel in PDFS:
        pa, pb = a / rel, b / rel
        if not pa.is_file() or not pb.is_file():
            diffs.append(f"missing: {rel} (A {pa.is_file()}, B {pb.is_file()})")
            continue
        fa, fb = pdf_facts(pa), pdf_facts(pb)
        if fa["pages"] != fb["pages"]:
            diffs.append(f"differs: {rel} pages {fa['pages']} -> {fb['pages']}")
        ta = "\n".join(fa["text"]).splitlines()
        tb = "\n".join(fb["text"]).splitlines()
        if ta != tb:
            diffs.append(f"differs: {rel} text")
            diffs.extend(diff_lines(rel + " (text)", ta, tb))
        if fa["links"] != fb["links"]:
            diffs.append(f"differs: {rel} links")
            diffs.extend(diff_lines(rel + " (links)", fa["links"], fb["links"]))
        same_bytes = pa.read_bytes() == pb.read_bytes()
        notes.append(f"{rel}: {fa['pages']} page(s), {len(fa['links'])} link(s), bytes {'identical' if same_bytes else 'differ'}")
    for rel in TEXTS:
        pa, pb = a / rel, b / rel
        if not pa.is_file() or not pb.is_file():
            diffs.append(f"missing: {rel} (A {pa.is_file()}, B {pb.is_file()})")
            continue
        la = pa.read_text(encoding="utf-8").splitlines()
        lb = pb.read_text(encoding="utf-8").splitlines()
        if la != lb:
            diffs.append(f"differs: {rel}")
            diffs.extend(diff_lines(rel, la, lb))
        else:
            notes.append(f"{rel}: {len(la)} lines identical")
    return diffs, notes


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--a", default="HEAD")
    ap.add_argument("--b", default="worktree")
    ap.add_argument("--source", default="fixtures,live")
    ap.add_argument("--today", default="2026-12-08")
    ap.add_argument("--keep", action="store_true")
    ap.add_argument("--work")
    ap.add_argument("--pb-data", type=Path)
    ap.add_argument("--pb-data-b", type=Path)
    args = ap.parse_args(argv)
    sources = [s.strip() for s in args.source.split(",") if s.strip()]
    if not sources or any(s not in ("fixtures", "live") for s in sources):
        ap.error("--source takes fixtures and/or live")

    stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    work = Path(args.work) if args.work else REPO / "var" / "compare-cv" / stamp
    work.mkdir(parents=True, exist_ok=False)
    log(f"work folder {work}")
    labels = {side: cd.export(ref, work / f"src-{side}") for side, ref in (("A", args.a), ("B", args.b))}
    report = [f"compare_cv {stamp}", f"A = {labels['A']}", f"B = {labels['B']}", f"today = {args.today} (CV date, vCard REV)"]
    if args.pb_data or args.pb_data_b:
        report.append(f"live input: A {args.pb_data or cd.PB_DATA}, B {args.pb_data_b or args.pb_data or cd.PB_DATA}")
    total = 0
    for source in sources:
        if source == "live":
            inputs = {"A": live_snapshot(work / "input-live", args.pb_data)}
            inputs["B"] = live_snapshot(work / "input-live-b", args.pb_data_b) if args.pb_data_b else inputs["A"]
        else:
            inputs = dict.fromkeys(("A", "B"), fixtures_input(work / f"input-{source}"))
        outs = {}
        for side in ("A", "B"):
            src, files = inputs[side]
            out = work / f"{side}-{source}"
            out.mkdir()
            run_side(work / f"src-{side}", src, files, out, args.today, work / f"{side}-{source}.log")
            outs[side] = out
            log(f"built {side} from {source}")
        diffs, notes = compare(outs["A"], outs["B"])
        n = sum(1 for ln in diffs if not ln.startswith("    "))
        total += n
        report.append(f"\n== {source}: {n} difference(s)")
        report.extend(diffs)
        report.extend("  " + x for x in notes)
    report.append(f"\nRESULT: {'no difference' if total == 0 else f'{total} difference(s)'}")
    text = "\n".join(report) + "\n"
    (work / "report.txt").write_text(text, encoding="utf-8")
    print(text)
    if total == 0 and not args.keep:
        shutil.rmtree(work, ignore_errors=True)
    else:
        log(f"kept {work}")
    return 0 if total == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
