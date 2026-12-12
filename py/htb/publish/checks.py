"""Checks that gate a release. Each check returns a list of failures (empty = pass).

    name      what it checks
    urls      check_urls.py prints "0 missing" for the inventory
    layout    ops/check_layout.js: no hole in the tile grid at 7 widths (390 to 1920 px,
              WIDTHS there), and no tile whose content is taller than the tile (named by type, size and id)
    pdfs      every shown work's pdf_path exists in the release
    burmese   every page with Myanmar text (any language: 8 English pages carry Burmese
              text) has line-break opportunities, none inside a syllable cluster
    a11y      ops/a11y.js --dark: pa11y (axe + htmlcs), light and dark mode, on the sampled pages at phone (390 px) and
              desktop (1440 px) width; each failure names its width ("390px /: ...")
    headers   _headers exists and sets Content-Security-Policy
    weight    HTML+CSS+JS gzip of every page (ops/page_weight.py) within PAGE_BUDGETS: the home
              page, the heaviest post, every other page (owner, 2026-12-05)
    stamps    synced copies behind their source (warnings only)
    images    new or changed image files over IMAGE_MAX_KB, one line each; older ones as one line (warnings only)
    exhibition  exhibition labels: missing, over 18 characters, duplicate; too many works in a
              period for the poster (EXHIBITION_LIMITS; warnings only)

Order (owner-efficiency plan, 2026-12-05): the quick checks run first, one after another
(urls, pdfs, burmese, headers, weight: about a second together), then layout and a11y run at the
same time, two node processes that share one ops/serve_static.js server (A2). Each browser
check opens a few pages at once in its one Chromium (A1). Stop early (A3): when urls failed,
a11y does not start; when layout fails while a11y still runs, a11y stops. Either way a11y
counts as skipped ("urls failed first", "layout failed first"); the publish fails anyway.

A language switched off (the release's _redirects has "# lang off: <id>"; decisions.md
2026-12-03, localisation R8): check_layout.js and
a11y.js leave its prefix out, and check_urls.py accepts a 302 out of the prefix for its paths.
The burmese check runs by script, not by language (R1): it scans every page, so it still
covers the English pages with Burmese text while /mm/ is off.
"""

from __future__ import annotations

import os
import re
import select
import shutil
import signal
import subprocess
import sys
import tempfile
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass, field
from html.parser import HTMLParser
from pathlib import Path
from typing import Callable

REPO = Path(__file__).resolve().parents[3]  # this copy of the code (an export of HEAD for a publish: htb.buildsrc)
ROOT = Path(os.environ.get("HTB_ROOT") or REPO)  # the data root: releases/, var/ (the working tree)
NODE = shutil.which("node") or "/usr/local/bin/node"
NICE = ["nice", "-n", "19"]

ZWSP = "​"
MYANMAR = re.compile(r"[က-႟]")
DEPENDENT = "ါ-ှၖ-ၙၞ-ၠၢ-ၤၧ-ၭၱ-ၴႂ-ႍႏႚ-ႝ"
# A break before a dependent sign, after a virama, or before a consonant that asat kills.
BAD_BREAK = re.compile(rf"{ZWSP}(?=[{DEPENDENT}])|(?<=္){ZWSP}|{ZWSP}(?=[က-အ]့?်)")
# A syllable boundary with no break yet (web/src/lib/burmese.ts BOUNDARY): the build's rule left it out.
BOUNDARY = re.compile(
    "(?<=[\u1000-\u1038\u103A-\u109F])"
    "(?=[\u1000-\u1021\u1023-\u102A\u103F\u104C-\u104F](?![\u103A\u1039]|\u1037\u103A)"
    "|(?<![\u1040-\u1049])[\u1040-\u1049])"
)
URL_TOKEN = re.compile(r"((?:https?://|www\.)\S+)")
# Elements whose text never gets breaks (burmese.ts SKIP); also KaTeX and the nowrap syllable spans.
BREAK_SKIP = {"head", "title", "script", "style", "code", "pre", "kbd", "samp", "textarea", "template", "svg",
              "math", "noscript", "option", "iframe"}
VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"}


class _BreakTexts(HTMLParser):
    """The text nodes the build's break rule handles (burmese.ts eligibleTexts): not in
    BREAK_SKIP, KaTeX or a span.my-w; attributes (alt, aria-label, meta) are never text."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.stack: list[bool] = []  # per open element: does it skip its text?
        self.texts: list[str] = []

    def handle_starttag(self, tag, attrs):
        if tag in VOID:
            return
        cls = (dict(attrs).get("class") or "").split()
        skip = tag in BREAK_SKIP or any(c.startswith("katex") for c in cls) or (tag == "span" and "my-w" in cls)
        self.stack.append(skip or (bool(self.stack) and self.stack[-1]))

    def handle_startendtag(self, tag, attrs):
        pass

    def handle_endtag(self, tag):
        if tag not in VOID and self.stack:
            self.stack.pop()

    def handle_data(self, data):
        if not (self.stack and self.stack[-1]) and MYANMAR.search(data):
            self.texts.append(data)


def unbroken_texts(html: str) -> int:
    """Eligible text nodes with a syllable boundary that has no break (0 on a built page)."""
    p = _BreakTexts()
    p.feed(html)
    p.close()
    return sum(1 for t in p.texts
               if any(BOUNDARY.search(part) for i, part in enumerate(URL_TOKEN.split(t)) if i % 2 == 0))


@dataclass
class Context:
    inventory: Path
    works: list[dict] = field(default_factory=list)  # works the release shows (effective fields)
    warnings: list[str] = field(default_factory=list)  # never fail the publish (run.py records them)
    skipped: dict[str, str] = field(default_factory=dict)  # check name -> reason it did not run
    server_url: str = ""  # run_all: the shared ops/serve_static.js for layout and a11y ("" = own server)
    stop: threading.Event = field(default_factory=threading.Event)  # run_all: stop a11y (layout failed)


# Off-marks (web/src/i18n/languages.ts langOffMark; check_urls.py, ops/serve_static.js read them too)
LANG_OFF = re.compile(r"^# lang off: ([a-z][a-z0-9-]*)$")


def lang_off_mark(lang_id: str) -> str:
    return f"# lang off: {lang_id}"


def off_languages(release: Path) -> set[str]:
    """Ids of the languages the release was built with switched off (marks in its _redirects)."""
    f = release / "_redirects"
    out: set[str] = set()
    if not f.is_file():
        return out
    for line in f.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        m = LANG_OFF.match(line)
        if m:
            out.add(m.group(1))
    return out


WARN = "warning:"


def split_warnings(lines: list[str]) -> tuple[list[str], list[str]]:
    """(failures, warnings): lines that start with "warning:" are warnings, without the prefix."""
    fails, warns = [], []
    for ln in lines:
        (warns if ln.startswith(WARN) else fails).append(ln[len(WARN):].strip() if ln.startswith(WARN) else ln)
    return fails, warns


class Stopped(Exception):
    """A browser check was stopped because the run already failed (run_all, plan A3)."""


def _end(p: subprocess.Popen, grace: float = 15) -> None:
    """SIGTERM first: puppeteer then closes its Chromium. Puppeteer starts Chromium in its own
    process group, so after `grace` seconds a SIGKILL goes to node's group and to any
    Chromium group whose leader node started (best effort)."""
    if p.poll() is not None:
        return
    kids = _child_groups(p.pid)
    p.terminate()
    try:
        p.wait(timeout=grace)
        return
    except subprocess.TimeoutExpired:
        pass
    for pgid in {p.pid, *kids}:
        try:
            os.killpg(pgid, signal.SIGKILL)
        except (ProcessLookupError, PermissionError):
            pass
    p.wait()


def _child_groups(pid: int) -> set[int]:
    """Process groups led by direct children of `pid` (Chromium, started detached by puppeteer)."""
    out: set[int] = set()
    try:
        kids = Path(f"/proc/{pid}/task/{pid}/children").read_text().split()
    except OSError:
        return out
    for k in kids:
        try:
            if os.getpgid(int(k)) == int(k):
                out.add(int(k))
        except (ProcessLookupError, ValueError):
            pass
    return out


def _node(script: str, release: Path, timeout: int, ctx: Context | None = None,
          args: list[str] | tuple[str, ...] = (), stop: threading.Event | None = None) -> list[str]:
    """Run ops/<script> <release> [args]; its failure lines (warnings go to ctx.warnings).
    Raises Stopped when `stop` is set while it runs."""
    env = os.environ | {"UV_THREADPOOL_SIZE": "4"}
    with tempfile.TemporaryFile("w+") as out, tempfile.TemporaryFile("w+") as err:
        p = subprocess.Popen([*NICE, NODE, str(REPO / "ops" / script), str(release), *args],
                             stdout=out, stderr=err, text=True, env=env, cwd=REPO / "web",
                             start_new_session=True)
        deadline = time.monotonic() + timeout
        try:
            while p.poll() is None:
                if stop is not None and stop.is_set():
                    raise Stopped(script)
                if time.monotonic() > deadline:
                    return [f"{script} timed out after {timeout} s"]
                time.sleep(0.05)
        finally:
            _end(p)
        out.seek(0)
        err.seek(0)
        stdout, stderr = out.read(), err.read()
    lines, warns = split_warnings([ln for ln in stdout.splitlines() if ln.strip()])
    if ctx is not None:
        ctx.warnings.extend(f"{script}: {w}" for w in warns)
    if p.returncode == 0:
        return []
    return lines or [f"{script} exited {p.returncode}: {stderr.strip()[-500:]}"]


def _url_args(ctx: Context) -> list[str]:
    return ["--url", ctx.server_url] if ctx.server_url else []


class Server:
    """ops/serve_static.js on a free port, shared by layout and a11y (plan A2)."""

    def __init__(self, release: Path, timeout: float = 30):
        # it prints its URL once and nothing per request, so the pipe never fills
        self.p = subprocess.Popen([*NICE, NODE, str(REPO / "ops" / "serve_static.js"), str(release)],
                                  stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, cwd=REPO / "web")
        ready, _, _ = select.select([self.p.stdout], [], [], timeout)
        line = self.p.stdout.readline().strip() if ready else ""
        if not line.startswith("http://"):
            self.close()
            raise RuntimeError(f"ops/serve_static.js did not start (got {line!r})")
        self.url = line

    def close(self) -> None:
        _end(self.p)
        if self.p.stdout:
            self.p.stdout.close()


def check_urls(release: Path, ctx: Context) -> list[str]:
    p = subprocess.run([sys.executable, str(REPO / "check_urls.py"), str(release), str(ctx.inventory)],
                       capture_output=True, text=True, timeout=120)
    out = p.stdout.splitlines()
    if p.returncode == 0 and "0 missing" in out:
        return []
    missing = [f"missing URL: {ln[len('MISSING '):]}" for ln in out if ln.startswith("MISSING ")]
    return missing or [f"check_urls.py exited {p.returncode}: {(p.stdout + p.stderr).strip()[-500:]}"]


def check_layout(release: Path, ctx: Context) -> list[str]:
    return _node("check_layout.js", release, timeout=300, args=_url_args(ctx))


def check_a11y(release: Path, ctx: Context) -> list[str]:
    # --dark: a second pass in dark mode (docs/plans/done/2026-12-05-dark-mode.md)
    return _node("a11y.js", release, timeout=600, args=[*_url_args(ctx), "--dark"], stop=ctx.stop)


def check_pdfs(release: Path, works: list[dict]) -> list[str]:
    bad = []
    for w in works:
        path = (w.get("pdf_path") or "").strip()
        if path and not (release / path.lstrip("/")).is_file():
            bad.append(f"{w.get('url') or w.get('id')}: pdf_path {path} is not in the release")
    return bad


def check_headers(release: Path) -> list[str]:
    f = release / "_headers"
    if not f.is_file():
        return ["_headers is missing"]
    if "Content-Security-Policy" not in f.read_text(encoding="utf-8"):
        return ["_headers has no Content-Security-Policy"]
    return []


def _page_url(release: Path, f: Path) -> str:
    rel = f.relative_to(release).as_posix()
    return "/" + (rel[: -len("index.html")] if rel.endswith("index.html") else rel)


def check_burmese(release: Path) -> list[str]:
    """Every built page with Myanmar text, in any language (R1)."""
    bad = []
    for f in sorted(release.rglob("*.html")):
        html = f.read_text(encoding="utf-8")
        if not MYANMAR.search(html):
            continue
        url = _page_url(release, f)
        n = len(BAD_BREAK.findall(html))
        if n:
            bad.append(f"{url}: line break inside a syllable cluster ({n})")
        elif unbroken_texts(html):
            # only text the break rule handles counts: Myanmar in <title>, meta, alt, code or
            # a single syllable needs no break (burmese.ts eligibleTexts)
            bad.append(f"{url}: Burmese text has no line-break opportunities")
    return bad


# Download budgets, HTML+CSS+JS gzip -9 in KB of 1024 B, as ops/page_weight.py measures (owner,
# 2026-12-05; replaces the 35/15 KB budgets). "home": / and each language's home (/<prefix>/);
# "post": the heaviest post (/posts/<slug>/, /<prefix>/posts/<slug>/); "page": any other page.
PAGE_BUDGETS = {"home": 38, "post": 24, "page": 25}
# Opt-in showcase pages with their own budget (owner request 2026-12-06): the duck screensaver,
# a static page from duck_screens (ops/sync_screens.py) that carries every kit duck (~258 KB gzip).
# Nothing links visitors there by default; the budget stops it from growing unnoticed.
# The exhibition (owner request 2026-12-09, ops/sync_exhibition.py): the duck_exhibition poster that the home
# page shows first visits (35.0 KB on 2026-12-09; fonts and marks not counted, as for every page).
SHOWCASE_BUDGETS = {"/animation.html": 300, "/exhibition/": 45}  # first load (duck_screens loads more ducks on demand since a87cc08; 350 stopgap ended 2026-12-06)
POST_URL = re.compile(r"^(?:/[a-z][a-z0-9-]*)?/posts/[^/]+/$")


def _page_weight():
    """ops/page_weight.py of this copy of the code (ops/ is not a package)."""
    import importlib.util

    spec = importlib.util.spec_from_file_location("htb_page_weight", REPO / "ops" / "page_weight.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def check_weight(release: Path, budgets: dict[str, float] | None = None) -> list[str]:
    """Every built page within its budget; one line per page over it (the posts: the heaviest one)."""
    b = budgets or PAGE_BUDGETS
    pw = _page_weight()
    homes = {"/"} | {f"/{d.name}/" for d in release.iterdir()
                     if d.is_dir() and (d / "index.html").is_file() and (d / "404.html").is_file()}
    fix = "remove bytes or raise the budget in py/htb/publish/checks.py (PAGE_BUDGETS)"
    kb = lambda n: n / 1024  # noqa: E731
    bad: list[str] = []
    heaviest = ("", 0)
    for f in sorted(release.rglob("*.html")):
        url = _page_url(release, f)
        total = pw.page(release, url)["total"]
        if url in SHOWCASE_BUDGETS:
            if kb(total) > SHOWCASE_BUDGETS[url]:
                bad.append(f"Showcase {url} {kb(total):.1f} KB, budget {SHOWCASE_BUDGETS[url]:g} KB: {fix} (SHOWCASE_BUDGETS)")
        elif url in homes:
            if kb(total) > b["home"]:
                bad.append(f"Home page {url} {kb(total):.1f} KB, budget {b['home']:g} KB: {fix}")
        elif POST_URL.match(url):
            if total > heaviest[1]:
                heaviest = (url, total)
        elif kb(total) > b["page"]:
            bad.append(f"Page {url} {kb(total):.1f} KB, budget {b['page']:g} KB: {fix}")
    if kb(heaviest[1]) > b["post"]:
        bad.append(f"Heaviest post {heaviest[0]} {kb(heaviest[1]):.1f} KB, budget {b['post']:g} KB: {fix}")
    return bad


# One image a page loads (owner, 2026-12-12): the "Leaving CEB" post loaded an 801 KB photo. A warning, not a
# failure. Only images that this publish adds or changes are named, one line each: an image file whose path is not
# in the live release (releases/current), or whose size differs. The old posts still carry many camera originals;
# they get ONE summary line, and their full list goes to releases/logs/<release>-images.txt (not to the warnings,
# so the owner does not learn to skip them).
IMAGE_MAX_KB = 300
IMAGE_EXT = {".jpg", ".jpeg", ".png", ".webp", ".avif", ".gif", ".svg"}


def _kb(n: int) -> str:
    return f"{n / 1024 / 1024:.1f} MB" if n >= 1024 * 1024 else f"{n / 1024:.1f} KB"


def big_images(release: Path, max_kb: float = IMAGE_MAX_KB) -> list[tuple[int, str]]:
    """(bytes, url) of every image file over max_kb (KB = 1024 bytes, as the page budgets), largest first."""
    return sorted(((f.stat().st_size, "/" + f.relative_to(release).as_posix()) for f in release.rglob("*")
                   if f.suffix.lower() in IMAGE_EXT and f.is_file() and f.stat().st_size > max_kb * 1024),
                  key=lambda x: (-x[0], x[1]))


def image_warnings(release: Path, live: Path | None, max_kb: float = IMAGE_MAX_KB) -> tuple[list[str], list[str]]:
    """(warning lines, old list): one line per new or changed image over max_kb, then one summary line for
    the images the live release already serves the same; the old list names each of those. No live
    release: every image counts as old (a first build gives one line)."""
    new, old = [], []
    for size, url in big_images(release, max_kb):
        was = live / url[1:] if live is not None else None
        same = was is None or (was.is_file() and was.stat().st_size == size)
        (old if same else new).append((size, url))
    lines = [f"{url} {_kb(size)}, over {max_kb:g} KB: make a smaller copy" for size, url in new]
    if old:
        lines.append(f"{len(old)} older image(s) over {max_kb:g} KB already on the site "
                     f"(largest: {old[0][1]} {_kb(old[0][0])})")
    return lines, [f"{url} {_kb(size)}" for size, url in old]


def check_images(release: Path, ctx: Context) -> list[str]:
    """Image files over IMAGE_MAX_KB (image_warnings) against the live release, releases/current next to
    `release`: warnings only, never a failure."""
    from . import swap

    lines, old = image_warnings(release, swap.current(release.parent))
    if old:
        logs = release.parent / "logs"
        logs.mkdir(exist_ok=True)
        listing = logs / f"{release.name}-images.txt"
        listing.write_text("\n".join(old) + "\n", encoding="utf-8")
        lines[-1] += f"; list: releases/logs/{listing.name}"
    ctx.warnings.extend(f"images: {ln}" for ln in lines)
    return []


def _skip(ctx: Context, name: str, reason: str) -> list[str]:
    ctx.skipped[name] = reason
    return []


def check_stamps(release: Path, ctx: Context) -> list[str]:
    """Change stamps (stamp/1, tools/STAMP.md): `tools/stamp.py check stamps/` compares each lock with its source's
    current stamp. Exit 1 (behind or stale) is a warning, never a failure: the site still has its synced copies.
    No stamps/ folder: skipped. A source that is not on this machine (a public clone) reports "skipped" itself."""
    # the working tree (ROOT): a publish builds from an export of the code, which carries neither stamps/ nor tools/
    locks = ROOT / "stamps"
    if not locks.is_dir() or not any(locks.glob("*.json")):
        return _skip(ctx, "stamps", "no stamps/ folder")
    r = subprocess.run([sys.executable, str(ROOT / "tools" / "stamp.py"), "check", str(locks)], capture_output=True, text=True)
    if r.returncode == 1:
        ctx.warnings.extend(f"stamps: {ln.strip()}" for ln in r.stdout.splitlines() if ln.strip())
    elif r.returncode:
        return _skip(ctx, "stamps", f"stamp check could not run (exit {r.returncode})")
    return []


# The exhibition (owner, 2026-12-09; decisions.md "Exhibition data and switches"): the build writes one
# label per published work into /exhibition/ (web/src/lib/exhibition.ts): exhibition_label, else
# short_title, else title. The poster places each work in its city's period.
EXHIBITION_LABEL_MAX = 18  # the works field max (migration 1700000044)
EXHIBITION_PERIODS = (("yangon", "", "2019-01-01"), ("bangkok", "2019-01-01", "2027-01-01"), ("trondheim", "2027-01-01", "9999"))
# phone capacity at 390 px, measured in duck_exhibition tools/verify.mjs; update with the board
EXHIBITION_LIMITS = {"yangon": 6, "bangkok": 20, "trondheim": 8}


def _exhibition_label(w: dict) -> str:
    return next((str(w.get(k) or "").strip() for k in ("exhibition_label", "short_title", "title")
                 if str(w.get(k) or "").strip()), "")


def exhibition_warnings(works: list[dict]) -> list[str]:
    """Warning lines for the exhibition: works without exhibition_label, labels over 18 characters,
    duplicate labels, and periods with more works than the poster holds (EXHIBITION_LIMITS).
    Works without a date are not on the poster (lib/exhibition.ts), so they are not counted."""
    out: list[str] = []
    dated = sorted((w for w in works if str(w.get("date") or "")[:10]), key=lambda w: str(w["date"])[:10])
    for w in dated:
        if not str(w.get("exhibition_label") or "").strip():
            out.append(f"{w.get('url') or w.get('id')}: no exhibition label; the poster shows “{_exhibition_label(w)}”")
    for w in dated:
        label = _exhibition_label(w)
        if len(label) > EXHIBITION_LABEL_MAX:
            out.append(f"{w.get('url') or w.get('id')}: label “{label}” has {len(label)} characters; the poster holds {EXHIBITION_LABEL_MAX}")
    seen: dict[str, tuple[str, list[str]]] = {}
    for w in dated:
        label = _exhibition_label(w)
        seen.setdefault(label.casefold(), (label, []))[1].append(str(w.get("url") or w.get("id")))
    for label, urls in seen.values():
        if len(urls) > 1:
            out.append(f"label “{label}” is on {len(urls)} works: {', '.join(urls)}")
    for name, start, end in EXHIBITION_PERIODS:
        n = sum(1 for w in dated if start <= str(w["date"])[:10] < end)
        if n > EXHIBITION_LIMITS[name]:
            out.append(f"{name}: {n} works; the poster holds {EXHIBITION_LIMITS[name]} on a phone")
    return out


def check_exhibition(release: Path, ctx: Context) -> list[str]:
    """Exhibition labels and crowding (exhibition_warnings): warnings only, never a failure."""
    ctx.warnings.extend(f"exhibition: {ln}" for ln in exhibition_warnings(ctx.works))
    return []


CHECKS: dict[str, Callable[[Path, Context], list[str]]] = {
    "urls": check_urls,
    "pdfs": lambda release, ctx: check_pdfs(release, ctx.works),
    "burmese": lambda release, ctx: check_burmese(release),
    "headers": lambda release, ctx: check_headers(release),
    "stamps": check_stamps,
    "exhibition": check_exhibition,
    "weight": lambda release, ctx: check_weight(release),
    "images": check_images,
    "layout": check_layout,
    "a11y": check_a11y,
}
ALL = tuple(CHECKS)
BROWSER = ("layout", "a11y")  # the slow checks: they run at the same time, after the others


def run_order(names: tuple[str, ...] | list[str]) -> list[str]:
    """The order run_all starts the named checks in: the quick ones in the given order, then
    layout and a11y (together). The publish progress steps follow it."""
    return [n for n in names if n not in BROWSER] + [n for n in BROWSER if n in names]


def run_all(release: Path, ctx: Context, names: tuple[str, ...] | list[str] = ALL,
            on_check: Callable[[str, list[str] | None], None] | None = None) -> dict[str, list[str]]:
    """Run the named checks (order: run_order); a check that raises counts as failed. on_check
    (optional) is called as (name, None) when a check starts and (name, failures) when it ends,
    always from this thread; layout and a11y both start before either ends.
    a11y is skipped (ctx.skipped, failures []) when urls failed, and stopped when layout fails first."""
    out: dict[str, list[str]] = {}
    tell = on_check or (lambda name, msgs: None)

    def call(name: str) -> list[str]:
        try:
            return CHECKS[name](release, ctx)
        except Stopped:
            raise
        except Exception as exc:  # noqa: BLE001 - any crash fails the gate
            return [f"{name} check crashed: {exc}"]

    def skip(name: str, reason: str) -> None:
        ctx.skipped[name] = reason
        out[name] = []

    order = run_order(names)
    slow = [n for n in order if n in BROWSER]
    for name in order:
        if name in slow:
            continue
        tell(name, None)
        out[name] = call(name)
        tell(name, out[name])
    if "a11y" in slow and out.get("urls"):
        slow.remove("a11y")
        tell("a11y", None)
        skip("a11y", "urls failed first")
        tell("a11y", out["a11y"])
    if not slow:
        return out
    server = None
    try:
        if len(slow) > 1:
            try:
                server = Server(release)
                ctx.server_url = server.url
            except Exception:  # noqa: BLE001 - each script then starts its own server
                ctx.server_url = ""
        for name in slow:
            tell(name, None)
        with ThreadPoolExecutor(max_workers=len(slow)) as pool:
            futures = {pool.submit(call, name): name for name in slow}
            try:
                for fut in as_completed(futures):
                    name = futures[fut]
                    try:
                        out[name] = fut.result()
                    except Stopped:
                        skip(name, "layout failed first")
                    if name == "layout" and out[name]:
                        ctx.stop.set()
                    tell(name, out[name])
            finally:  # leaving early (an error here, Ctrl-C): stop a11y before the pool waits for it
                ctx.stop.set()
    finally:
        ctx.server_url = ""
        if server is not None:
            server.close()
    return {name: out[name] for name in order}
