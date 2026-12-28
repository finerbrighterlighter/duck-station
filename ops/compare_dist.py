#!/usr/bin/env python3
"""Byte-diff harness (localisation plan, stage S0 / R4): build two code versions of the site
from ONE database snapshot and compare every file in the two dist folders.

    python3 ops/compare_dist.py [--a REF] [--b REF|worktree] [--modes off,on]
                                [--source pb|fixtures] [--fixtures DIR]
                                [--ignore-line REGEX ...] [--keep] [--work DIR]

  --a      the base code: a git ref (default HEAD)
  --b      the code to compare: a git ref, or "worktree" (default: the working tree,
           uncommitted changes included)
  --modes  Burmese off and/or on (default "off,on"); each mode is one pair of builds
  --source pb (default): the live data, through a snapshot and a throwaway PocketBase per build.
           fixtures: a fixtures folder (HTB_SOURCE=fixtures), no PocketBase. The default folder is
           the fixture board (ops/fixture_board.py: every tile type at every size and view, on
           both layouts), so a refactor of a tile that the live board does not place gets a proof.
  --fixtures DIR  with --source fixtures: build this fixtures folder instead of the fixture board
  --pb-data DIR    with --source pb: snapshot this pb_data folder instead of the live one (read-only)
  --pb-data-b DIR  with --source pb: side B builds from a snapshot of this pb_data folder (default: the same
           snapshot as A). For an end-state check: A = main on the live data, B = the branch on a copy
           with the branch's data changes published.
  --ignore-line  drop lines that match this regex from text files before the compare
           (for an expected change, e.g. the off-mark line); may repeat
  --keep   keep the work folder (default: deleted when the run passes)
  --now    the clock of both builds (HTB_NOW, an ISO time; default: now). For a dated change, such as
           the dated roles of the profile (decisions.md "Dated roles"): build both sides on that day.
  --scope-ids  also normalise Astro's scoped-style ids (`data-astro-cid-<hash>` ->
           `data-astro-cid-~`, in HTML and CSS). Astro derives the id from the component's file
           path, so moving a component (localisation S5: page templates moved to
           web/src/templates/) renames it with no other change. Opt-in; the report says so.
  --css-per-page  compare the CSS each page loads, not how Astro splits it into files: in
           every HTML file the run of `_astro/*.css` stylesheet links becomes the text of those
           files in order, one rule per line (normalised as above), and the `_astro/*.css` files
           themselves are not compared. Moving or sharing a component (S5) changes Astro's CSS
           file names and grouping with no change to what a page gets. Opt-in.

Steps:
  1. Snapshot: `sqlite3 .backup` of pb/pb_data/data.db, a hard-link copy of pb/pb_data/storage,
     a copy of var/now.json and the build feeds, one fixed clock (HTB_NOW). The live
     database and the live PocketBase are only read.
  2. Code: each side is exported to <work>/src-<side>/ (`git archive` of a ref, or a copy of
     the working tree's tracked and untracked, not ignored files), with web/node_modules
     symlinked to the working tree (as py/htb/buildsrc.py does).
  3. Per side and mode: a copy of the snapshot, the Burmese switch set in the copy
     (settings.data.burmese_enabled, and the `mm` entry of settings.data.languages when the
     key exists; editable fields and the published snapshot), then a throwaway PocketBase
     on a free port with THAT side's pb/pb_migrations and pb/pb_hooks (so a side with a new
     migration runs it on its own copy), then `astro build` from that side, then the
     PocketBase stops.
  4. Compare dist A and dist B per mode, file by file, after normalisation.

Normalised before the compare (NORMALISE below):
  - Astro asset hashes: `_astro/<name>.<hash>.<ext>` -> `_astro/<name>.~.<ext>`, in file
    names and in file contents.
  - The clock: every build gets the same HTB_NOW, HTB_NOW_FILE and HTB_OPENALEX_FILE,
    so dates, "live" states and citation counts agree.
  - Nothing else. Any other difference is reported.

In --source fixtures the live feeds (var/now.json, openalex.json, github.json) are still copied
once and given to both sides, so the feed tiles draw real states; the fixtures hold the records.

A worktree (CLAUDE.md "Working") has no pb/pb_data and no releases/: the script reads both from the
main checkout (the folder of the git common dir), read-only.

Exit 0 when every mode has no difference, else 1. Report: <work>/report.txt (also printed).
Gate "A vs A" (the harness itself): `--a HEAD --b HEAD` must report no difference, for both sources:
    python3 ops/compare_dist.py --a HEAD --b HEAD
    python3 ops/compare_dist.py --a HEAD --b HEAD --source fixtures
"""

from __future__ import annotations

import argparse
import difflib
import json
import os
import re
import shutil
import socket
import sqlite3
import subprocess
import sys
import tempfile
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]


def main_checkout() -> Path:
    """The main checkout: REPO itself, or for a git worktree the folder that holds the common .git."""
    try:
        common = subprocess.run(["git", "-C", str(REPO), "rev-parse", "--path-format=absolute", "--git-common-dir"],
                                capture_output=True, text=True, check=True).stdout.strip()
        return Path(common).parent if common else REPO
    except (OSError, subprocess.CalledProcessError):
        return REPO


MAIN = REPO if (REPO / "pb" / "pb_data").is_dir() else main_checkout()
PB_BIN = REPO / "pb" / "pocketbase"
PB_DATA = MAIN / "pb" / "pb_data"
NODE = shutil.which("node") or "/usr/local/bin/node"
NICE = ["nice", "-n", "19"]
CODE_PATHS = ("web", "ops", "py", "pb/pb_migrations", "pb/pb_hooks", "check_urls.py", "url-inventory.txt")
SKIP_COPY = ("web/node_modules", "web/dist", "web/.astro", "web/.cache", "admin")
WEB_ENV = Path.home() / ".config" / "duck_station" / "web.env"

ASSET = re.compile(rb"_astro/([A-Za-z0-9_.@-]+?)\.[A-Za-z0-9_-]{8}\.(css|js|mjs|woff2?|svg|png|jpe?g|webp|avif|gif)")
NORMALISE = ["astro asset hashes: _astro/<name>.<hash>.<ext> -> _astro/<name>.~.<ext> (names and contents)"]
CID = re.compile(rb"data-astro-cid-[a-z0-9]+")
CSS_LINK = re.compile(rb'<link rel="stylesheet" href="/(_astro/[^"]+\.css)">\s*')
TEXT_EXT = {".html", ".css", ".js", ".mjs", ".json", ".xml", ".txt", ".md", ".svg", ".webmanifest", ".vcf", ""}


def log(msg: str) -> None:
    print(f"[compare] {msg}", flush=True)


# ------------------------------------------------------------------ snapshot


def snapshot(work: Path, pb_data: Path | None = None, name: str = "snapshot") -> Path:
    snap = work / name
    snap.mkdir(parents=True)
    (snap / "storage-from").write_text(str(pb_data or PB_DATA), encoding="utf-8")
    src = sqlite3.connect(f"file:{(pb_data or PB_DATA) / 'data.db'}?mode=ro", uri=True)
    dst = sqlite3.connect(snap / "data.db")
    src.backup(dst)
    dst.close()
    src.close()
    return snap


def pb_copy(snap: Path, dest: Path) -> Path:
    """A writable pb_data for one PocketBase: the snapshot db + a hard-link copy of storage."""
    dest.mkdir(parents=True)
    shutil.copy2(snap / "data.db", dest / "data.db")
    origin = snap / "storage-from"
    storage = (Path(origin.read_text(encoding="utf-8")) if origin.is_file() else PB_DATA) / "storage"
    if storage.is_dir():
        r = subprocess.run(["cp", "-al", str(storage), str(dest / "storage")], capture_output=True)
        if r.returncode != 0:
            # another file system (e.g. --work on tmpfs): cp -al left a partial tree
            shutil.rmtree(dest / "storage", ignore_errors=True)
            shutil.copytree(storage, dest / "storage")
    return dest


def set_burmese(db: Path, on: bool) -> None:
    """Set the Burmese switch in a copy: legacy `burmese_enabled` and the registry's `mm` entry
    (when `languages` exists), in the editable `data` and in the published snapshot."""
    con = sqlite3.connect(db)
    for rid, data, pub in con.execute("select id, data, published from settings").fetchall():
        def patch(d: dict) -> dict:
            d = dict(d or {})
            d["burmese_enabled"] = on
            langs = d.get("languages")
            if isinstance(langs, list):
                for lang in langs:
                    if isinstance(lang, dict) and lang.get("id") == "mm":
                        lang["enabled"] = on
            return d
        data_j = patch(json.loads(data) if data else {})
        pub_j = json.loads(pub) if pub else None
        if isinstance(pub_j, dict):
            pub_j["data"] = patch(pub_j.get("data") or {})
        con.execute("update settings set data = ?, published = ? where id = ?",
                    (json.dumps(data_j, ensure_ascii=False), json.dumps(pub_j, ensure_ascii=False) if pub_j else pub, rid))
    con.commit()
    con.close()


def set_burmese_fixtures(folder: Path, on: bool) -> None:
    """The same switch in a fixtures folder (settings.json: `data` and the published snapshot)."""
    f = folder / "settings.json"
    recs = json.loads(f.read_text(encoding="utf-8"))
    for r in recs:
        for d in (r.get("data") if isinstance(r.get("data"), dict) else None,
                  (r.get("published") or {}).get("data") if isinstance(r.get("published"), dict) else None):
            if not isinstance(d, dict):
                continue
            d["burmese_enabled"] = on
            for lang in d.get("languages") or []:
                if isinstance(lang, dict) and lang.get("id") == "mm":
                    lang["enabled"] = on
    f.write_text(json.dumps(recs, ensure_ascii=False), encoding="utf-8")


# ------------------------------------------------------------------ code


def export(ref: str, dest: Path) -> str:
    """Export `ref` (or the working tree) into dest; returns a label for the report."""
    dest.mkdir(parents=True)
    if ref == "worktree":
        files = subprocess.run(["git", "-C", str(REPO), "ls-files", "-co", "--exclude-standard", "-z", "--", *CODE_PATHS],
                               capture_output=True, check=True).stdout.decode().split("\0")
        for rel in filter(None, files):
            if rel.startswith(SKIP_COPY) or not (REPO / rel).is_file():
                continue
            (dest / rel).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(REPO / rel, dest / rel)
        label = "worktree"
    else:
        sha = subprocess.run(["git", "-C", str(REPO), "rev-parse", "--verify", ref], capture_output=True, text=True,
                             check=True).stdout.strip()
        paths = [p for p in CODE_PATHS if subprocess.run(["git", "-C", str(REPO), "ls-tree", "--name-only", sha, "--", p],
                                                          capture_output=True, text=True).stdout.strip()]
        arch = subprocess.run(["git", "-C", str(REPO), "archive", "--format=tar", sha, "--", *paths], capture_output=True, check=True)
        subprocess.run(["tar", "-x", "-C", str(dest)], input=arch.stdout, check=True)
        label = f"{ref} ({sha[:12]})"
    (dest / "web" / "node_modules").symlink_to(REPO / "web" / "node_modules")
    return label


# ------------------------------------------------------------------ PocketBase + build


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class ThrowawayPB:
    def __init__(self, data: Path, code: Path, log_file: Path):
        self.port = free_port()
        self.url = f"http://127.0.0.1:{self.port}"
        public = data.parent / "pb_public"
        public.mkdir(exist_ok=True)
        args = [*NICE, str(PB_BIN), "serve", f"--http=127.0.0.1:{self.port}", f"--dir={data}",
                f"--migrationsDir={code / 'pb' / 'pb_migrations'}", f"--hooksDir={code / 'pb' / 'pb_hooks'}",
                f"--publicDir={public}"]
        self.fh = log_file.open("w")
        self.proc = subprocess.Popen(args, stdout=self.fh, stderr=subprocess.STDOUT)
        deadline = time.time() + 60
        while time.time() < deadline:
            if self.proc.poll() is not None:
                raise RuntimeError(f"throwaway PocketBase exited {self.proc.returncode} (log {log_file})")
            try:
                with urllib.request.urlopen(f"{self.url}/api/health", timeout=2) as r:
                    if r.status == 200:
                        return
            except OSError:
                time.sleep(0.3)
        self.stop()
        raise RuntimeError(f"throwaway PocketBase did not start (log {log_file})")

    def stop(self) -> None:
        if self.proc.poll() is None:
            self.proc.terminate()
            try:
                self.proc.wait(timeout=15)
            except subprocess.TimeoutExpired:
                self.proc.kill()
        self.fh.close()


def web_env() -> dict[str, str]:
    out: dict[str, str] = {}
    if WEB_ENV.is_file():
        for line in WEB_ENV.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, _, v = line.removeprefix("export ").partition("=")
                if k.strip().startswith("HTB_NOW_"):
                    out[k.strip()] = v.strip().strip("'\"")
    return out


def build(code: Path, pb_url: str, out: Path, fixed: dict[str, str], log_file: Path, fixtures: Path | None = None) -> None:
    """astro build of `code` into `out`: from the PocketBase at pb_url, or (fixtures) from that folder."""
    drop = {"HTB_PUBLISH_IDS", "HTB_PREVIEW_FILE", "HTB_SIMKL_CLIENT_ID", "HTB_SIMKL_TOKEN", "HTB_UNSPLASH_KEY",
            "PB_EDITOR_EMAIL", "PB_EDITOR_PASSWORD", "HTB_SOURCE", "HTB_FIXTURES_DIR", "PB_URL"}
    source = {"HTB_SOURCE": "fixtures", "HTB_FIXTURES_DIR": str(fixtures)} if fixtures else {"HTB_SOURCE": "pb", "PB_URL": pb_url}
    env = {k: v for k, v in os.environ.items() if k not in drop} | web_env() | fixed | source | {
        "ASTRO_TELEMETRY_DISABLED": "1", "UV_THREADPOOL_SIZE": "4"}
    with log_file.open("w") as fh:
        p = subprocess.run([*NICE, NODE, str(code / "web" / "node_modules" / "astro" / "bin" / "astro.mjs"),
                            "build", "--outDir", str(out)], cwd=code / "web", env=env, stdout=fh, stderr=subprocess.STDOUT,
                           timeout=1800)
    if p.returncode != 0:
        tail = log_file.read_text(errors="replace").strip().splitlines()[-15:]
        raise RuntimeError(f"astro build exited {p.returncode} (log {log_file}):\n" + "\n".join(tail))


# ------------------------------------------------------------------ compare


def norm_name(rel: str) -> str:
    return ASSET.sub(lambda m: b"_astro/" + m.group(1) + b".~." + m.group(2), rel.encode()).decode()


def tree(root: Path) -> dict[str, Path]:
    return {norm_name(p.relative_to(root).as_posix()): p for p in root.rglob("*") if p.is_file()}


def norm_bytes(b: bytes, ignore: list[re.Pattern], scope_ids: bool = False) -> bytes:
    b = ASSET.sub(lambda m: b"_astro/" + m.group(1) + b".~." + m.group(2), b)
    if scope_ids:
        b = CID.sub(b"data-astro-cid-~", b)
    if ignore:
        b = b"\n".join(ln for ln in b.split(b"\n") if not any(rx.search(ln.decode("utf-8", "replace")) for rx in ignore))
    return b


def inline_css(root: Path, html: bytes, scope_ids: bool) -> bytes:
    """--css-per-page: the page's _astro stylesheet links -> their CSS, one rule per line."""
    hrefs = CSS_LINK.findall(html)
    if not hrefs:
        return html
    css = b"".join((root / h.decode()).read_bytes() if (root / h.decode()).is_file() else b"/* missing " + h + b" */" for h in hrefs)
    css = ASSET.sub(lambda m: b"_astro/" + m.group(1) + b".~." + m.group(2), css)
    if scope_ids:
        css = CID.sub(b"data-astro-cid-~", css)
    rules = [r.strip() for r in css.replace(b"}", b"}\n").split(b"\n")]
    block = b"<!--css-->\n" + b"".join(r + b"\n" for r in rules if r) + b"<!--/css-->\n"  # file breaks drop out
    first = CSS_LINK.search(html)
    rest = CSS_LINK.sub(b"", html)
    return rest[: first.start()] + block + rest[first.start():]


def compare(a: Path, b: Path, ignore: list[re.Pattern], max_lines: int = 40, scope_ids: bool = False,
            css_per_page: bool = False) -> list[str]:
    ta, tb = tree(a), tree(b)
    if css_per_page:
        ta = {k: v for k, v in ta.items() if not (k.startswith("_astro/") and k.endswith(".css"))}
        tb = {k: v for k, v in tb.items() if not (k.startswith("_astro/") and k.endswith(".css"))}
    out: list[str] = []
    for rel in sorted(set(ta) - set(tb)):
        out.append(f"only in A: {rel}")
    for rel in sorted(set(tb) - set(ta)):
        out.append(f"only in B: {rel}")
    for rel in sorted(set(ta) & set(tb)):
        ba, bb = ta[rel].read_bytes(), tb[rel].read_bytes()
        if ba == bb:
            continue
        if css_per_page and rel.endswith(".html"):
            ba, bb = inline_css(a, ba, scope_ids), inline_css(b, bb, scope_ids)
        text = Path(rel).suffix.lower() in TEXT_EXT
        na, nb = (norm_bytes(ba, ignore, scope_ids), norm_bytes(bb, ignore, scope_ids)) if text else (ba, bb)
        if na == nb:
            continue
        out.append(f"differs: {rel}")
        if text:
            la = na.decode("utf-8", "replace").replace("><", ">\n<").splitlines()
            lb = nb.decode("utf-8", "replace").replace("><", ">\n<").splitlines()
            diff = list(difflib.unified_diff(la, lb, "A/" + rel, "B/" + rel, lineterm="", n=1))
            out.extend("    " + ln[:300] for ln in diff[:max_lines])
            if len(diff) > max_lines:
                out.append(f"    ... {len(diff) - max_lines} more diff lines")
    return out


# ------------------------------------------------------------------ main


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--a", default="HEAD")
    ap.add_argument("--b", default="worktree")
    ap.add_argument("--modes", default="off,on")
    ap.add_argument("--source", choices=("pb", "fixtures"), default="pb")
    ap.add_argument("--fixtures", type=Path, help="with --source fixtures: this folder (default: the fixture board)")
    ap.add_argument("--pb-data", type=Path, help="with --source pb: this pb_data folder instead of the live one")
    ap.add_argument("--pb-data-b", type=Path, help="with --source pb: side B builds from this pb_data folder")
    ap.add_argument("--ignore-line", action="append", default=[])
    ap.add_argument("--keep", action="store_true")
    ap.add_argument("--scope-ids", action="store_true")
    ap.add_argument("--css-per-page", action="store_true")
    ap.add_argument("--work")
    ap.add_argument("--now", help="the build clock HTB_NOW of both sides (ISO time; default: now)")
    args = ap.parse_args(argv)
    modes = [m.strip() for m in args.modes.split(",") if m.strip()]
    if any(m not in ("off", "on") for m in modes):
        ap.error("--modes takes off and/or on")
    ignore = [re.compile(rx) for rx in args.ignore_line]

    stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    work = Path(args.work) if args.work else REPO / "var" / "compare" / stamp
    work.mkdir(parents=True, exist_ok=False)
    log(f"work folder {work}")
    if args.source == "fixtures":
        snap = work / "snapshot"
        snap.mkdir(parents=True)
        fixtures = work / "fixtures"
        if args.fixtures:
            shutil.copytree(args.fixtures, fixtures)
        else:
            sys.path.insert(0, str(REPO / "ops"))
            import fixture_board  # noqa: PLC0415 - ops/ is not a package
            fixture_board.make(fixtures, REPO / "web" / "test" / "fixtures")
    else:
        snap = snapshot(work, args.pb_data)
        fixtures = None
    snaps = {"A": snap, "B": snapshot(work, args.pb_data_b, "snapshot-b") if args.pb_data_b and fixtures is None else snap}
    now_src = REPO / "var" / "now.json"
    if now_src.is_file():
        shutil.copy2(now_src, snap / "now.json")
    else:
        (snap / "now.json").write_text("{}", encoding="utf-8")
    # the mirrored build feeds (2026-12-05, plan 2026-12-05-hugo-tiles H8): an exported side looks in its own var/
    for name in ("openalex.json", "github.json"):
        src = REPO / "var" / name
        if src.is_file():
            shutil.copy2(src, snap / f"feed-{name}")
    fixed = {
        "HTB_NOW": args.now or datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z"),
        "HTB_NOW_FILE": str(snap / "now.json"),
        "HTB_OPENALEX_FILE": str(snap / "feed-openalex.json"),
        "HTB_GITHUB_FILE": str(snap / "feed-github.json"),
    }
    live = MAIN / "releases" / "current"
    if live.exists():
        fixed["HTB_LIVE_RELEASE"] = str(live.resolve())

    labels = {}
    for side, ref in (("A", args.a), ("B", args.b)):
        labels[side] = export(ref, work / f"src-{side}")
        log(f"{side} = {labels[side]}")

    report = [f"compare_dist {stamp}", f"A = {labels['A']}", f"B = {labels['B']}",
              "source: " + (f"fixtures ({args.fixtures or 'the fixture board, ops/fixture_board.py'})" if fixtures else
                            f"pb (snapshot of {args.pb_data or PB_DATA}"
                            + (f"; side B: snapshot of {args.pb_data_b})" if args.pb_data_b else ")")),
              f"clock HTB_NOW = {fixed['HTB_NOW']}", "normalised: " + "; ".join(NORMALISE)]
    if ignore:
        report.append("ignored lines: " + ", ".join(args.ignore_line))
    if args.scope_ids:
        report.append("normalised (--scope-ids): Astro scoped-style ids data-astro-cid-<hash> -> data-astro-cid-~")
    if args.css_per_page:
        report.append("compared (--css-per-page): the CSS each page loads, inlined one rule per line; _astro/*.css files not compared")
    total = 0
    for mode in modes:
        dists = {}
        for side in ("A", "B"):
            run = work / f"{side}-{mode}"
            t = time.time()
            if fixtures is not None:
                run.mkdir(parents=True)
                fx = run / "fixtures"
                shutil.copytree(fixtures, fx)
                set_burmese_fixtures(fx, mode == "on")
                build(work / f"src-{side}", "", run / "dist", fixed, run / "build.log", fixtures=fx)
            else:
                data = pb_copy(snaps[side], run / "pb_data")
                set_burmese(data / "data.db", mode == "on")
                pb = ThrowawayPB(data, work / f"src-{side}", run / "pocketbase.log")
                try:
                    build(work / f"src-{side}", pb.url, run / "dist", fixed, run / "build.log")
                finally:
                    pb.stop()
            log(f"built {side} Burmese {mode} in {time.time() - t:.0f} s")
            dists[side] = run / "dist"
        diff = compare(dists["A"], dists["B"], ignore, scope_ids=args.scope_ids, css_per_page=args.css_per_page)
        n = sum(1 for ln in diff if not ln.startswith("    "))
        total += n
        files = len(tree(dists["A"]))
        report.append(f"\n== Burmese {mode}: {files} files in A, {n} difference(s)")
        report.extend(diff)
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
