"""Preview (htb.preview, pb/pb_hooks/preview.pb.js): request checks, link rewrite, lock, prune.

The real astro build is not run here (the manual end-to-end check builds it); `build`
gets a fake builder that writes the page.
"""

from __future__ import annotations

import json
import os
import subprocess
import threading
import time
from pathlib import Path

import httpx
import pytest

from htb import preview
from htb.publish import run, swap
from htb.cli.__main__ import build_parser
from htb.cli.common import CLIError
from htb.publish.checks import REPO
from test_publish import lock_holder

TOKEN = "A" * 32
BASE = f"/api/preview/{TOKEN}/"


def _req(tmp_path: Path, **over) -> Path:
    body = {"coll": "posts", "id": "aaaaaaaaaaaaaaa", "collectionId": "pbc_posts",
            "fields": {"title": "T", "url": "/posts/x/"}} | over
    p = tmp_path / "req.json"
    p.write_text(json.dumps(body))
    return p


def _fake_builder(out: Path, plan) -> None:
    req = json.loads(Path(os.environ["HTB_PREVIEW_FILE"]).read_text())
    page = out / req["fields"]["url"].strip("/") / "index.html"
    page.parent.mkdir(parents=True)
    page.write_text(f'<link href="/_astro/a.css"><h1>{req["fields"]["title"]}</h1>')
    (out / "_astro").mkdir()
    (out / "_astro" / "a.css").write_text("@font-face{src:url(/fonts/x.woff2)}")


# ------------------------------------------------------------------ pure helpers


def test_rewrite_prefixes_root_links_only():
    html = ('<a href="/posts/">x</a><img src="/posts/a/b.jpg" srcset="/a.jpg 1x, /b.jpg 2x">'
            '<a href="https://x.org/">e</a><script src="//cdn.x/y.js"></script>'
            f'<link href="{BASE}_astro/c.css"><div style="background:url(/i.png)"></div><a href="#top">t</a>')
    out = preview.rewrite(html, BASE)
    assert f'href="{BASE}posts/"' in out
    assert f'src="{BASE}posts/a/b.jpg"' in out
    assert f'srcset="{BASE}a.jpg 1x, {BASE}b.jpg 2x"' in out
    assert 'href="https://x.org/"' in out and 'src="//cdn.x/y.js"' in out
    assert f'href="{BASE}_astro/c.css"' in out  # already under base: unchanged
    assert f"url({BASE}i.png)" in out and 'href="#top"' in out
    assert preview.rewrite(out, BASE) == out  # a second run changes nothing
    assert preview.rewrite("a{src:url('/f.woff2')}", BASE, css=True) == f"a{{src:url('{BASE}f.woff2')}}"


def test_read_request_checks(tmp_path):
    assert preview.read_request(_req(tmp_path))["coll"] == "posts"
    assert preview.read_request(_req(tmp_path, id=None))["id"] is None
    for bad in ({"coll": "tiles"}, {"id": "../../etc"}, {"fields": []}):
        with pytest.raises(CLIError):
            preview.read_request(_req(tmp_path, **bad))
    assert preview.page_path({"fields": {"url": "/about"}}) == "/about/"
    for url in ("", "posts/x/", "/a/../b/"):
        with pytest.raises(CLIError, match="no page address"):
            preview.page_path({"fields": {"url": url}})


def test_cli_registers_preview_without_pocketbase():
    args = build_parser().parse_args(["preview", "--request", "r.json", "--token", TOKEN])
    assert args.func is preview.cmd_preview and args.no_pb is True


# ------------------------------------------------------------------ build


def test_build_writes_rewrites_and_keeps_only_the_newest(tmp_path):
    root = tmp_path / "root"
    old = root / "var" / "preview" / ("B" * 32)
    old.mkdir(parents=True)
    (root / "var" / "preview" / f"req-{'B' * 32}.json").write_text("{}")
    res = preview.build(root, _req(tmp_path, fields={"title": "Form title", "url": "/posts/x/"}), TOKEN,
                        builder=_fake_builder)
    assert res["path"] == "/posts/x/" and isinstance(res["ms"], int)
    out = root / "var" / "preview" / TOKEN
    html = (out / "posts" / "x" / "index.html").read_text()
    assert "Form title" in html and f'href="{BASE}_astro/a.css"' in html
    assert f"url({BASE}fonts/x.woff2)" in (out / "_astro" / "a.css").read_text()
    assert not old.exists() and not (root / "var" / "preview" / f"req-{'B' * 32}.json").exists()
    assert "HTB_PREVIEW_FILE" not in os.environ  # restored
    assert (root / "var" / "preview" / "current").is_symlink()  # live-release fallback for stored files


def test_build_fails_in_plain_words_and_leaves_nothing(tmp_path):
    root = tmp_path / "root"

    def broken(out, plan):
        out.mkdir(parents=True)
        raise RuntimeError("astro build exited 1")

    with pytest.raises(CLIError, match="the site build failed: astro build exited 1"):
        preview.build(root, _req(tmp_path), TOKEN, builder=broken)
    assert not (root / "var" / "preview" / TOKEN).exists()
    with pytest.raises(CLIError, match="made no page at /posts/x/"):
        preview.build(root, _req(tmp_path), TOKEN, builder=lambda out, plan: out.mkdir(parents=True))


def test_one_build_at_a_time(tmp_path):
    root = tmp_path / "root"
    started, release = threading.Event(), threading.Event()

    def slow(out, plan):
        started.set()
        release.wait(10)
        _fake_builder(out, plan)

    t = threading.Thread(target=preview.build, args=(root, _req(tmp_path), TOKEN), kwargs={"builder": slow})
    t.start()
    try:
        assert started.wait(10)
        with pytest.raises(CLIError, match="busy: another preview is being built"):
            preview.build(root, _req(tmp_path), "C" * 32, builder=_fake_builder)
        with pytest.raises(swap.Locked, match="a preview build is running"):  # a publish waits, then refuses
            run._wait_for_preview(root, wait=0.2)
    finally:
        release.set()
        t.join()


def test_refuses_while_a_publish_runs(tmp_path):
    root = tmp_path / "root"
    (root / "releases").mkdir(parents=True)
    with lock_holder(root / "releases"):
        with pytest.raises(CLIError, match="busy: a publish is running"):
            preview.build(root, _req(tmp_path), TOKEN, builder=_fake_builder)
    assert not swap.held(root / "var" / "preview")  # the refused preview let its own lock go
    # the holder was killed: its lock is gone
    assert preview.build(root, _req(tmp_path), TOKEN, builder=_fake_builder)["path"] == "/posts/x/"


def test_bad_token_refused(tmp_path):
    with pytest.raises(CLIError, match="bad token"):
        preview.build(tmp_path, _req(tmp_path), "../x", builder=_fake_builder)


# ------------------------------------------------------------------ hook (no build is started)


def test_hook_refuses_guests_and_bad_bodies(pb_test):
    url = pb_test["url"]
    assert httpx.post(f"{url}/api/preview", json={"coll": "posts", "id": None, "fields": {}}).status_code == 401
    ed = pb_test["client"]("editor")
    h = {"Authorization": ed.auth()}
    for body in ({"coll": "tiles", "id": None, "fields": {}},
                 {"coll": "posts", "id": "../x", "fields": {}},
                 {"coll": "posts", "id": None, "fields": []}):
        assert httpx.post(f"{url}/api/preview", json=body, headers=h).status_code == 400


def test_hook_serves_nothing_for_unknown_tokens(pb_test):
    url = pb_test["url"]
    for path in ("short/x", f"{'Z' * 32}/", f"{'Z' * 32}/../../etc/passwd"):
        assert httpx.get(f"{url}/api/preview/{path}").status_code == 404


# ------------------------------------------------------------------ data path (throwaway PocketBase)

# Stands in for `astro build`: the same loader (web/src/lib/pb.ts) and the same file copy as
# web/src/pages/[...postAsset].ts write each post page and its images. (A full astro build
# needs a whole site in PocketBase.) Node runs the .ts files directly (type stripping).
_LOADER = """
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileLocation, loadAll } from "%(web)s/src/lib/pb.ts";
import { storedBytes } from "%(web)s/src/lib/live-release.ts";
const out = process.argv[process.argv.indexOf("--outDir") + 1];
const site = await loadAll();
for (const p of site.posts) {
  const dir = join(out, p.url);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "index.html"), `<h1>${p.title}</h1>`);
  for (const f of p.images ?? []) writeFileSync(join(dir, f), (await storedBytes(fileLocation(p, f), p.url + f)).bytes);
}
"""


def test_never_published_post_shows_its_stored_images(pb_test, tmp_path, monkeypatch):
    """A pending post that was never published: guests cannot read it, so the preview
    reads it as a publish does (its id + the editor login, in the build's environment).
    Its stored images, also one added after the form was opened (the form never sends
    `images`), are in the output; the form fields still win; nothing is committed."""
    from PIL import Image

    ed = pb_test["client"]("editor")
    imgs = []
    for name in ("one", "two"):
        p = tmp_path / f"{name}.webp"
        Image.new("RGB", (8, 8), (200, 30, 30)).save(p, "WEBP")
        imgs.append(p)
    rec = ed.create("posts", {"url": "/posts/preview_imgs/", "title": "Stored", "lang": "en",
                              "date": "2026-12-01 00:00:00.000Z", "pending": True}, files={"images": imgs[:1]})
    req = _req(tmp_path, id=rec["id"], collectionId=rec["collectionId"],
               fields={"title": "Form title", "url": "/posts/preview_imgs/", "lang": "en",
                       "date": "2026-12-01 00:00:00.000Z", "body": "Hello."})
    rec = ed.update("posts", rec["id"], {}, files={"images+": imgs[1:]})  # uploaded while the form is open
    assert rec["published"] is None and len(rec["images"]) == 2
    assert httpx.get(f"{pb_test['url']}/api/collections/posts/records/{rec['id']}").status_code == 404  # guests

    script = tmp_path / "loader.mjs"
    script.write_text(_LOADER % {"web": REPO / "web"})
    seen: dict = {}
    real_run = subprocess.run

    def fake_run(cmd, cwd, env, stdout, stderr, timeout):
        seen.update(env=env, argv=cmd)
        return real_run([run.NODE, str(script), *cmd[cmd.index("--outDir"):]], cwd=cwd, env=env,
                              stdout=stdout, stderr=stderr, timeout=timeout)

    monkeypatch.setattr(run.subprocess, "run", fake_run)
    root = tmp_path / "root"
    editor = pb_test["PB"](pb_test["url"], *pb_test["editor"], collection="editors")
    try:
        res = preview.build(root, req, TOKEN, pb_url=pb_test["url"], editor=editor)
    finally:
        editor.close()
    page = root / "var" / "preview" / TOKEN / "posts" / "preview_imgs"
    assert res["path"] == "/posts/preview_imgs/"
    assert "Form title" in (page / "index.html").read_text()
    ft = ed.post_json("/api/files/token", {})["token"]
    for name in rec["images"]:
        # Protected file: unauthenticated fetch is rejected, tokenized editor fetch matches preview bytes.
        assert httpx.get(f"{pb_test['url']}/api/files/{rec['collectionId']}/{rec['id']}/{name}").status_code == 404
        assert (page / name).read_bytes() == httpx.get(
            f"{pb_test['url']}/api/files/{rec['collectionId']}/{rec['id']}/{name}", params={"token": ft}).content, name
    assert seen["env"]["HTB_PUBLISH_IDS"] == rec["id"] and seen["env"]["PB_EDITOR_EMAIL"] == pb_test["editor"][0]
    assert pb_test["editor"][1] not in " ".join(map(str, seen["argv"]))  # never in argv
    after = ed.get("posts", rec["id"])
    assert after["published"] is None and after["pending"] is True and after["title"] == "Stored"


def test_new_record_preview_stays_guest(tmp_path):
    seen = {}

    def capture(out, plan):
        seen["plan"] = plan
        _fake_builder(out, plan)

    preview.build(tmp_path / "root", _req(tmp_path, id=None), TOKEN, builder=capture, editor=object())
    assert seen["plan"].ids == set() and seen["plan"].pb is None
