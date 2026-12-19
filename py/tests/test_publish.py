"""Task 11: publish pipeline.

The pipeline tests run against the throwaway PocketBase (conftest `pb_test`)
with a fake builder: it writes one index.html per record the release would
show, plus `_headers` and `_redirects`, the way the Astro build does. The real
Astro build, Puppeteer layout check and pa11y run are covered by a manual run
(see the Task 11 report), not here.
"""

from __future__ import annotations

import os
import subprocess
import sys
import uuid
from contextlib import contextmanager
from pathlib import Path

import pytest

from htb.pbclient import PBError
from htb.publish import checks, swap
from htb.publish.run import PublishResult, effective, publish

CSP = "/*\n  Content-Security-Policy: default-src 'self'\n"
# The fake builder does not add Burmese breaks; check_burmese has its own unit test.
TEST_CHECKS = ("urls", "headers")


def fake_builder(release: Path, plan) -> None:
    """Write what the Astro build would: pages for shown records, _headers, _redirects."""
    shown = effective(plan)
    release.mkdir(parents=True, exist_ok=True)
    for coll in ("posts", "works", "pages"):
        for rec in shown[coll]:
            url = rec.get("url") or ""
            if url.startswith("/"):
                page = release / url.lstrip("/") / "index.html"
                page.parent.mkdir(parents=True, exist_ok=True)
                page.write_text(f"<h1>{rec.get('title', '')}</h1>", encoding="utf-8")
    (release / "_headers").write_text(CSP, encoding="utf-8")
    rules = [f"{r['from']} {r['to']} {int(r.get('code') or 301)}" for r in shown["redirects"] if r.get("from")]
    (release / "_redirects").write_text("\n".join(rules) + "\n", encoding="utf-8")


def crashing_builder(release: Path, plan) -> None:
    release.mkdir(parents=True, exist_ok=True)
    (release / "half.html").write_text("half", encoding="utf-8")
    raise RuntimeError("astro crashed halfway")


@pytest.fixture
def root(tmp_path: Path) -> Path:
    (tmp_path / "releases").mkdir()
    return tmp_path


def slug() -> str:
    return "t11-" + uuid.uuid4().hex[:8]


def new_post(pb, *, published: bool, title: str = "New") -> dict:
    s = slug()
    url = f"/posts/{s}/"
    data = {"slug": s, "url": url, "title": title, "kind": "essay", "lang": "en", "pending": True}
    if published:
        data["published"] = {"slug": s, "url": url, "title": "Old", "kind": "essay", "lang": "en"}
        data["published_at"] = "2026-01-01 00:00:00.000Z"
    return pb.create("posts", data)


def inventory(root: Path, *paths: str) -> Path:
    inv = root / "inventory.txt"
    inv.write_text("\n".join(paths) + "\n", encoding="utf-8")
    return inv


@contextmanager
def lock_holder(folder: Path):
    """Another process holds folder/.lock (swap.lock, owner "other") until the block ends;
    then it is killed with SIGKILL, so it never cleans up (a dead holder)."""
    code = "import sys; from pathlib import Path; from htb.publish import swap\n" \
           "with swap.lock(Path(sys.argv[1]), 'other'):\n print('held', flush=True); sys.stdin.read()"
    p = subprocess.Popen([sys.executable, "-c", code, str(folder)], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
    try:
        assert p.stdout.readline().strip() == "held"
        yield p
    finally:
        p.kill()
        p.wait()


def run(pb, root: Path, inv: Path, builder=fake_builder) -> PublishResult:
    return publish(pb, root, builder=builder, checks=TEST_CHECKS, inventory=inv, cv=False)


def previous_release(root: Path) -> Path:
    old = root / "releases" / "20260101-000000"
    old.mkdir()
    (old / "index.html").write_text("old build", encoding="utf-8")
    swap.point_current(root / "releases", old)
    return old


# ------------------------------------------------------------------ pipeline


def test_failed_check_keeps_old_build_and_pending(pb_test, root):
    pb = pb_test["client"]("editor")
    old = previous_release(root)
    post = new_post(pb, published=True, title="Edited")
    inv = inventory(root, post["url"], "/posts/t11-never-built/")

    res = run(pb, root, inv)

    assert res.ok is False
    assert any("t11-never-built" in f for f in res.failed)
    assert (root / "releases" / "current").resolve() == old.resolve()
    assert not (root / "releases" / res.release).exists()  # failed release removed
    rec = pb.get("posts", post["id"])
    assert rec["pending"] is True and rec["published"]["title"] == "Old"
    row = pb.get("publishes", res.publish_id)
    assert row["release"] == res.release and row["ok"] is False and row["finished"]
    assert any("t11-never-built" in str(v) for v in row["checks"].values())


def test_build_crash_keeps_old_build_and_pending(pb_test, root):
    pb = pb_test["client"]("editor")
    old = previous_release(root)
    post = new_post(pb, published=True, title="Edited")
    res = run(pb, root, inventory(root, post["url"]), builder=crashing_builder)
    assert res.ok is False and any("astro crashed" in f for f in res.failed)
    assert (root / "releases" / "current").resolve() == old.resolve()
    assert not (root / "releases" / res.release).exists()
    assert pb.get("posts", post["id"])["pending"] is True


def test_success_moves_snapshot_and_swaps(pb_test, root):
    pb = pb_test["client"]("editor")
    previous_release(root)
    edited = new_post(pb, published=True, title="Edited")
    fresh = new_post(pb, published=False, title="Brand new")

    res = run(pb, root, inventory(root, edited["url"], fresh["url"]))

    assert res.ok is True, res.failed
    current = root / "releases" / "current"
    assert current.is_symlink() and current.resolve() == (root / "releases" / res.release).resolve()
    assert (current / fresh["url"].lstrip("/") / "index.html").read_text() == "<h1>Brand new</h1>"
    for rec, title in ((edited, "Edited"), (fresh, "Brand new")):
        got = pb.get("posts", rec["id"])
        assert got["pending"] is False
        assert got["published"]["title"] == title
        assert got["published_at"]
        assert "pending" not in got["published"] and "published" not in got["published"]
    row = pb.get("publishes", res.publish_id)
    assert row["ok"] is True
    assert {c["id"] for c in row["changes"]} >= {edited["id"], fresh["id"]}


def test_lock_prevents_parallel_publish(pb_test, root):
    pb = pb_test["client"]("editor")
    post = new_post(pb, published=False)
    with lock_holder(root / "releases"):
        assert swap.held(root / "releases")
        res = run(pb, root, inventory(root, post["url"]))
    assert res.ok is False and res.failed == ["locked: another publish is running"]
    assert pb.get("posts", post["id"])["pending"] is True
    assert [p.name for p in (root / "releases").iterdir()] == [".lock"]


def test_dead_holder_does_not_block(pb_test, root):
    pb = pb_test["client"]("editor")
    post = new_post(pb, published=False)
    with lock_holder(root / "releases") as p:
        pid = p.pid
    assert (root / "releases" / ".lock").read_text() == f"{pid} other"  # killed: its note stays
    assert not swap.held(root / "releases")
    res = run(pb, root, inventory(root, post["url"]))
    assert res.ok is True, res.failed
    assert (root / "releases" / ".lock").read_text() == ""  # emptied when the lock is let go


def test_unpublish_removes_page_but_url_check_fails_unless_redirected(pb_test, root):
    pb = pb_test["client"]("editor")
    post = new_post(pb, published=True)
    pb.update("posts", post["id"], {"unpublish": True, "pending": True})
    inv = inventory(root, post["url"])

    res = run(pb, root, inv)
    assert res.ok is False and any(post["url"] in f for f in res.failed)
    assert pb.get("posts", post["id"])["published"] is not None

    redirect = pb.create("redirects", {"from": post["url"], "to": "/posts/", "code": 301, "pending": True})
    res = run(pb, root, inv)
    assert res.ok is True, res.failed
    # Q4 (2026-12-03): a published removal is deleted; its last snapshot stays in `versions`
    with pytest.raises(PBError) as exc:
        pb.get("posts", post["id"])
    assert exc.value.status == 404
    kept = pb.list("versions", filter=f'record = "{post["id"]}"')
    assert [v["kind"] for v in kept] == ["removed"] and kept[0]["snapshot"] == post["published"]
    assert pb.get("redirects", redirect["id"])["published"]["to"] == "/posts/"
    assert not (root / "releases" / "current" / post["url"].lstrip("/")).exists()


def test_edit_during_build_stays_pending(pb_test, root):
    pb = pb_test["client"]("editor")
    post = new_post(pb, published=False, title="Before")

    def builder(release, plan):
        fake_builder(release, plan)
        pb.update("posts", post["id"], {"title": "During", "pending": True})

    res = run(pb, root, inventory(root, post["url"]), builder=builder)
    assert res.ok is True, res.failed
    got = pb.get("posts", post["id"])
    assert got["published"]["title"] == "Before"  # what was built
    assert got["pending"] is True  # the later edit waits for the next publish


def test_publish_id_row_is_reused(pb_test, root):
    pb = pb_test["client"]("editor")
    post = new_post(pb, published=False)
    row = pb.create("publishes", {"started": "2026-12-03 00:00:00.000Z"})
    res = publish(pb, root, builder=fake_builder, checks=TEST_CHECKS,
                  inventory=inventory(root, post["url"]), cv=False, publish_id=row["id"])
    assert res.ok is True and res.publish_id == row["id"]
    got = pb.get("publishes", row["id"])
    assert got["ok"] is True and got["release"] == res.release and got["finished"]


# ------------------------------------------------------------------ pure parts


def test_effective_uses_editable_fields_only_for_publish_ids():
    from htb.publish.run import Plan

    raw = {"posts": [
        {"id": "a", "title": "draft", "published": {"title": "snap"}, "pending": True},
        {"id": "b", "title": "draft", "published": {"title": "snap"}, "pending": True},
        {"id": "c", "title": "draft", "published": None},
        {"id": "d", "title": "gone", "published": {"title": "snap"}, "unpublish": True},
    ]}
    plan = Plan(raw=raw, ids={"a", "d"}, changes=[])
    got = {r["id"]: r["title"] for r in effective(plan)["posts"]}
    assert got == {"a": "draft", "b": "snap"}


def test_prune_keeps_last_five_and_current(tmp_path):
    names = [f"2026010{i}-000000" for i in range(1, 9)]
    for n in names:
        (tmp_path / n).mkdir()
    swap.point_current(tmp_path, tmp_path / names[0])
    swap.prune(tmp_path, keep=5)
    left = sorted(p.name for p in tmp_path.iterdir() if not p.is_symlink())
    assert left == [names[0], *names[-5:]]


def test_point_current_links_now_json(tmp_path, monkeypatch):
    """Every release served gets a relative now.json symlink to the live tile data (htb.now)."""
    data = tmp_path / "var" / "now.json"
    data.parent.mkdir()
    data.write_text('{"version": 1}')
    monkeypatch.setenv("HTB_NOW_FILE", str(data))
    rel = tmp_path / "releases"
    (rel / "20260101-000000").mkdir(parents=True)
    swap.point_current(rel, rel / "20260101-000000")
    link = rel / "current" / "now.json"
    assert link.is_symlink() and not os.path.isabs(os.readlink(link))
    assert link.read_text() == '{"version": 1}'
    swap.link_now(rel / "20260101-000000")  # idempotent
    assert sorted(p.name for p in (rel / "20260101-000000").iterdir()) == ["now.json"]


def test_check_pdfs(tmp_path):
    (tmp_path / "docs").mkdir()
    (tmp_path / "docs" / "a b.pdf").write_bytes(b"%PDF")
    works = [{"url": "/works/x/", "pdf_path": "/docs/a b.pdf"}, {"url": "/works/y/", "pdf_path": "/docs/no.pdf"},
             {"url": "/works/z/", "pdf_path": ""}]
    assert checks.check_pdfs(tmp_path, works) == ["/works/y/: pdf_path /docs/no.pdf is not in the release"]


def test_check_headers(tmp_path):
    assert checks.check_headers(tmp_path) == ["_headers is missing"]
    (tmp_path / "_headers").write_text("/*\n  X-Frame-Options: DENY\n")
    assert checks.check_headers(tmp_path) == ["_headers has no Content-Security-Policy"]
    (tmp_path / "_headers").write_text(CSP)
    assert checks.check_headers(tmp_path) == []


def test_check_burmese(tmp_path):
    zw = "​"
    page = tmp_path / "mm" / "x" / "index.html"
    page.parent.mkdir(parents=True)
    page.write_text(f"<p>မြန်{zw}မာ</p>", encoding="utf-8")
    assert checks.check_burmese(tmp_path) == []
    page.write_text(f"<p>မ{zw}ြန်</p>", encoding="utf-8")
    assert checks.check_burmese(tmp_path) == ["/mm/x/: line break inside a syllable cluster (1)"]
    page.write_text("<p>မြန်မာ</p>", encoding="utf-8")
    assert checks.check_burmese(tmp_path) == ["/mm/x/: Burmese text has no line-break opportunities"]


def test_burmese_check_runs_by_script_whatever_language_is_off(tmp_path):
    """Localisation R1: the check scans every page with Myanmar text, also English pages,
    and runs while the Burmese site is off."""
    zw = checks.ZWSP
    en = tmp_path / "posts" / "x" / "index.html"
    en.parent.mkdir(parents=True)
    en.write_text("<p>မြန်မာ</p>", encoding="utf-8")  # no break opportunities
    (tmp_path / "index.html").write_text("<p>English only</p>", encoding="utf-8")
    for mark in ("/a /b 301", checks.lang_off_mark("mm")):
        (tmp_path / "_redirects").write_text(f"{mark}\n/mm/* /:splat 302\n", encoding="utf-8")
        ctx = checks.Context(inventory=tmp_path / "inv.txt")
        assert checks.run_all(tmp_path, ctx, ["burmese"]) == {"burmese": ["/posts/x/: Burmese text has no line-break opportunities"]}
        assert ctx.skipped == {}
    en.write_text(f"<p>မြန်{zw}မာ</p>", encoding="utf-8")
    assert checks.check_burmese(tmp_path) == []


def test_off_languages_reads_the_marks(tmp_path):
    f = tmp_path / "_redirects"
    f.write_text("/a /b 301\n", encoding="utf-8")
    assert checks.off_languages(tmp_path) == set()
    f.write_text(f"{checks.lang_off_mark('mm')}\n", encoding="utf-8")
    assert checks.off_languages(tmp_path) == {"mm"}
    f.write_text("# lang off: mm\n# lang off: nb\n", encoding="utf-8")
    assert checks.off_languages(tmp_path) == {"mm", "nb"}


def _check_urls(release: Path, inventory: str, redirects: str) -> subprocess.CompletedProcess:
    (release / "_redirects").write_text(redirects, encoding="utf-8")
    inv = release / "inv.txt"
    inv.write_text(inventory, encoding="utf-8")
    script = Path(checks.REPO) / "check_urls.py"
    return subprocess.run(["python3", str(script), str(release), str(inv)], capture_output=True, text=True)


def test_check_urls_burmese_off_needs_302_to_english(tmp_path):
    mark = "# lang off: mm"
    (tmp_path / "about").mkdir()
    (tmp_path / "about" / "index.html").write_text("x")
    inv = "/about/\n/mm/about/\n/mm/posts/x/\n"
    # on (no mark): /mm/ paths must be built or redirected as always
    assert "2 missing" in _check_urls(tmp_path, inv, "/a /b 301\n").stdout
    # off: a 302 to an English page passes, the splat covers the rest
    r = _check_urls(tmp_path, inv, f"{mark}\n/mm/about/ /about/ 302\n/mm/* / 302\n")
    assert r.returncode == 0 and "0 missing" in r.stdout
    # off: a 301 or a target under /mm/ does not pass
    r = _check_urls(tmp_path, inv, f"{mark}\n/mm/about/ /about/ 301\n/mm/* /mm/ 302\n")
    assert "MISSING /mm/about/" in r.stdout and "MISSING /mm/posts/x/" in r.stdout
    # off: English paths are checked as always
    r = _check_urls(tmp_path, "/about/\n/gone/\n", f"{mark}\n/mm/* / 302\n")
    assert r.stdout.splitlines() == ["MISSING /gone/", "1 missing"]


def test_check_urls_any_language_off_and_exact_before_splat(tmp_path):
    (tmp_path / "about").mkdir()
    (tmp_path / "about" / "index.html").write_text("x")
    inv = "/about/\n/nb/\n/nb/about/\n/mm/about/\n"
    # nb off: its paths need a 302 out of /nb; mm is not off, so /mm/about/ must exist
    r = _check_urls(tmp_path, inv, "# lang off: nb\n/nb/* /:splat 302\n/nb/ / 302\n")
    assert r.stdout.splitlines() == ["MISSING /mm/about/", "1 missing"]
    # the exact line wins over a splat above it (the Worker applies static rules first)
    r = _check_urls(tmp_path, "/nb/about/\n", "# lang off: nb\n/nb/* /nb/ 302\n/nb/about/ /about/ 302\n")
    assert "0 missing" in r.stdout


def test_check_urls_matches_as_cloudflare_and_serve_static(tmp_path):
    """One rule with ops/serve_static.js: a static source is the exact path (the trailing
    slash counts), a :placeholder is one segment."""
    r = _check_urls(tmp_path, "/old\n/old/\n", "/old /new/ 301\n")
    assert r.stdout.splitlines() == ["MISSING /old/", "1 missing"]
    r = _check_urls(tmp_path, "/movies/a/\n/movies/a/b/\n", "/movies/:title/ /m/:title/ 301\n")
    assert r.stdout.splitlines() == ["MISSING /movies/a/b/", "1 missing"]


def test_only_publishes_listed_records_and_keeps_others_pending(pb_test, root):
    pb = pb_test["client"]("editor")
    previous_release(root)
    chosen = new_post(pb, published=False, title="Chosen")
    edited = new_post(pb, published=True, title="Edited, not chosen")
    waiting = new_post(pb, published=False, title="Waiting")
    inv = inventory(root, chosen["url"], edited["url"])

    res = publish(pb, root, builder=fake_builder, checks=TEST_CHECKS, inventory=inv, cv=False,
                  only={chosen["id"]})

    assert res.ok is True, res.failed
    assert [c["id"] for c in res.changes] == [chosen["id"]]
    got = pb.get("posts", chosen["id"])
    assert got["pending"] is False and got["published"]["title"] == "Chosen"
    still = pb.get("posts", edited["id"])
    assert still["pending"] is True and still["published"]["title"] == "Old"
    left = pb.get("posts", waiting["id"])
    assert left["pending"] is True and left["published"] is None
    current = root / "releases" / "current"
    # the release shows the snapshot of the unchosen edit and leaves out the never-published one
    assert (current / edited["url"].lstrip("/") / "index.html").read_text() == "<h1>Old</h1>"
    assert not (current / waiting["url"].lstrip("/")).exists()


def test_only_refuses_ids_that_are_not_pending(pb_test, root):
    pb = pb_test["client"]("editor")
    old = previous_release(root)
    post = new_post(pb, published=False, title="Pending")
    res = publish(pb, root, builder=fake_builder, checks=TEST_CHECKS, inventory=inventory(root), cv=False,
                  only={post["id"], "notarealid0000"})
    assert res.ok is False and any("notarealid0000" in f for f in res.failed)
    assert (root / "releases" / "current").resolve() == old.resolve()
    assert pb.get("posts", post["id"])["pending"] is True


def test_web_env_reads_key_values(tmp_path):
    from htb.publish.run import web_env

    f = tmp_path / "web.env"
    f.write_text("# keys\nHTB_SIMKL_TOKEN=abc\nexport HTB_UNSPLASH_KEY='k=1'\n\n", encoding="utf-8")
    assert web_env(f) == {"HTB_SIMKL_TOKEN": "abc", "HTB_UNSPLASH_KEY": "k=1"}
    assert web_env(tmp_path / "missing.env") == {}


def test_cli_registers_publish():
    from htb.cli.__main__ import build_parser

    args = build_parser().parse_args(["publish", "--publish-id", "abc"])
    assert args.command == "publish" and args.publish_id == "abc"
    assert build_parser().parse_args(["publish", "--only", "a,b"]).only == "a,b"


# ------------------------------------------------------------------ hook


def test_old_publish_page_removed(pb_test):
    """The admin Publish screen is the only publish page (owner, 2026-12-03)."""
    import httpx

    r = httpx.get(f"{pb_test['url']}/publish")
    assert r.status_code == 404


def test_publish_endpoint_needs_editor(pb_test):
    # Only the refusal is tested: an accepted POST would start the real `site publish`.
    import httpx

    r = httpx.post(f"{pb_test['url']}/api/publish")
    assert r.status_code == 401


def test_split_warnings():
    fails, warns = checks.split_warnings(["warning: 390px: example warning", "1440px: 1 hole(s)"])
    assert fails == ["1440px: 1 hole(s)"]
    assert warns == ["390px: example warning"]


def test_check_warnings_do_not_fail_the_publish(pb_test, root, monkeypatch):
    def warn_only(release, ctx):
        ctx.warnings.append("check_layout.js: 1440px: example warning")
        return []

    monkeypatch.setitem(checks.CHECKS, "layout", warn_only)
    pb = pb_test["client"]("editor")
    post = new_post(pb, published=False, title="Warned")
    res = publish(pb, root, builder=fake_builder, checks=("urls", "layout"), inventory=inventory(root, post["url"]), cv=False)
    assert res.ok is True, res.failed
    assert res.warnings == ["check_layout.js: 1440px: example warning"]
    row = pb.get("publishes", res.publish_id)
    assert row["ok"] is True
    assert row["checks"]["warnings"] == res.warnings
    assert row["checks"]["layout"] == []
    assert pb.get("posts", post["id"])["pending"] is False


def test_astro_build_sets_live_release(tmp_path, monkeypatch):
    from htb.publish import run as run_mod

    releases = tmp_path / "releases"
    old = releases / "20260101-000000"
    old.mkdir(parents=True)
    (releases / "current").symlink_to(old.name)
    seen: dict = {}

    def fake_run(cmd, cwd, env, stdout, stderr, timeout):
        seen.update(env)
        return subprocess.CompletedProcess(cmd, 0)

    monkeypatch.setattr(run_mod.subprocess, "run", fake_run)
    monkeypatch.setattr(run_mod, "web_env", lambda: {})
    plan = run_mod.Plan(raw={}, ids=set(), changes=[])
    run_mod.astro_build(releases / "20260102-000000", plan)
    assert seen["HTB_LIVE_RELEASE"] == str(old.resolve())

    (releases / "current").unlink()
    seen.clear()
    monkeypatch.setenv("HTB_LIVE_RELEASE", "/stale")
    run_mod.astro_build(releases / "20260103-000000", plan)
    assert "HTB_LIVE_RELEASE" not in seen

    # now.json: the build gets the HTB_NOW_* settings, never the API keys
    seen.clear()
    monkeypatch.setattr(run_mod, "web_env", lambda: {"HTB_SIMKL_TOKEN": "t", "HTB_UNSPLASH_KEY": "k",
                                                     "HTB_NOW_URL": "https://now.example/now.json"})
    monkeypatch.setenv("HTB_UNSPLASH_KEY", "from-shell")
    run_mod.astro_build(releases / "20260104-000000", plan)
    assert seen["HTB_NOW_URL"] == "https://now.example/now.json"
    assert seen["HTB_NOW_FILE"].endswith("now.json")
    assert not {"HTB_SIMKL_TOKEN", "HTB_UNSPLASH_KEY"} & set(seen)
    # the mirrored build feeds come from the working tree's var/, also for an exported build (hugo-tiles H8)
    monkeypatch.delenv("HTB_OPENALEX_FILE", raising=False)
    monkeypatch.delenv("HTB_GITHUB_FILE", raising=False)
    seen.clear()
    run_mod.astro_build(releases / "20260105-000000", plan)
    assert seen["HTB_OPENALEX_FILE"] == str(run_mod.ROOT / "var" / "openalex.json")
    assert seen["HTB_GITHUB_FILE"] == str(run_mod.ROOT / "var" / "github.json")


def test_burmese_check_counts_only_text_the_break_rule_handles(tmp_path):
    """Myanmar only in <title>, meta, alt, aria-label, code or pre, or one syllable, needs no
    break; a built page (syllables in span.my-w, ZWSP between) passes."""
    page = tmp_path / "posts" / "x" / "index.html"
    page.parent.mkdir(parents=True)
    ok = [
        '<html><head><title>မြန်မာ</title><meta property="og:title" content="မြန်မာ"></head><body><p>English</p></body></html>',
        '<p>A <img alt="မြန်မာ" src="a.png"> <a aria-label="မြန်မာ" href="/">x</a></p>',
        "<pre>မြန်မာ</pre><p><code>မြန်မာ</code></p>",
        "<p>Read in မြန် today</p>",
        '<p><span class="my-w">မြန်</span>​<span class="my-w">မာ</span></p>',
        '<p><span class="katex">မြန်မာ</span></p>',
    ]
    for html in ok:
        page.write_text(html, encoding="utf-8")
        assert checks.check_burmese(tmp_path) == [], html
    page.write_text("<html><head><title>x</title></head><body><p><b>မြန်မာ</b></p></body></html>", encoding="utf-8")
    assert checks.check_burmese(tmp_path) == ["/posts/x/: Burmese text has no line-break opportunities"]


def test_publish_writes_work_json_and_a_failed_copy_is_only_a_warning(pb_test, root):
    pb = pb_test["client"]("editor")
    post = new_post(pb, published=False)
    target = root / "oslo" / "work.json"
    res = publish(pb, root, builder=fake_builder, checks=TEST_CHECKS, inventory=inventory(root, post["url"]),
                  cv=False, work={"target": str(target)})
    assert res.ok is True and res.warnings == []
    assert (target.stat().st_mode & 0o777) == 0o600 and set(__import__("json").loads(target.read_text())) == {"version", "written_at", "work", "based_in"}
    assert not any(p.name == "work.json" for p in (root / "releases" / res.release).rglob("*"))  # never in a release

    def down(cmd, **kw):
        raise subprocess.CalledProcessError(255, cmd)

    post2 = new_post(pb, published=False)
    res = publish(pb, root, builder=fake_builder, checks=TEST_CHECKS, inventory=inventory(root, post["url"], post2["url"]),
                  cv=False, work={"target": "nohost:x/work.json", "run": down})
    assert res.ok is True and res.warnings == ["work.json not copied to oslo (it keeps the last copy): CalledProcessError"]
