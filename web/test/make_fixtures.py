"""Build web/test/fixtures/*.json for HTB_SOURCE=fixtures builds and tests.

Base data: a guest read of every content collection from a PocketBase that holds
the Task 3 import (default the live beta instance, read only). A guest sees only
`{id, collectionId, collectionName, published, published_at}`, which is exactly
what `src/lib/pb.ts` consumes, so fixture builds match real builds.

Overlays (fixture-only, so Group C pages have something to render):
  - works: facts and steps from ROOT/facts-draft.md copied into `published`
    (on the live instance they are still pending, Task 3).
  - tiles: the launch board from the mockups (v2-desktop, metro-phone), incl. a
    dated tile with a successor.
  - redirects: two sample records.
  - cv_entries: NTNU entry with `fields.until` (project entries come from the import).
  - posts: a published post with a pending edit (Review Focus 2), a draft with no
    snapshot, and one private post.
  - files/<collectionId>/<recordId>/<name>: placeholder blobs for every file
    record, post image and page gallery image, laid out like PocketBase storage.

Run (reads PocketBase; writes only web/test/fixtures/):
    uv run --project py python web/test/make_fixtures.py [--pb http://127.0.0.1:8090]
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import shutil
from pathlib import Path

import httpx
import yaml

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "web" / "test" / "fixtures"
FACTS = ROOT / "facts-draft.md"
PUBLISHED_AT = "2026-12-03 00:00:00.000Z"
COLLECTIONS = [
    "works", "posts", "pages", "cv_entries", "tiles", "files", "redirects",
    "blood_centres", "institutions", "researchers", "profile", "settings",
]
IMAGE_EXT = {"png", "webp", "jpg", "jpeg", "gif"}
# 1x1 transparent PNG: placeholder blob for every image.
PIXEL = bytes.fromhex(
    "89504e470d0a1a0a0000000d4948445200000001000000010806000000"
    "1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082"
)


def rid(coll: str, key: str) -> str:
    """Deterministic 15-char PocketBase-style id for fixture-only records."""
    return hashlib.sha1(f"fixture:{coll}:{key}".encode()).hexdigest()[:15]


def record(coll: str, key: str, fields: dict | None, **extra) -> dict:
    rec = {
        "id": rid(coll, key),
        "collectionId": coll_ids.get(coll, f"pbc_{coll}"),
        "collectionName": coll,
        "published": fields,
        "published_at": PUBLISHED_AT if fields is not None else "",
    }
    rec.update(extra)
    return rec


coll_ids: dict[str, str] = {}


def guest_dump(pb: str) -> dict[str, list]:
    out = {}
    with httpx.Client(base_url=pb, timeout=30) as c:
        for coll in COLLECTIONS:
            items, page = [], 1
            while True:
                r = c.get(f"/api/collections/{coll}/records",
                          params={"page": page, "perPage": 500, "skipTotal": 1, "sort": "created"})
                r.raise_for_status()
                batch = r.json()["items"]
                items += batch
                if len(batch) < 500:
                    break
                page += 1
            out[coll] = items
            if items:
                coll_ids[coll] = items[0]["collectionId"]
    return out


def parse_facts() -> dict[str, dict]:
    """facts-draft.md: one ```yaml block per work, keyed by the work file stem."""
    text = FACTS.read_text(encoding="utf-8")
    out = {}
    for m in re.finditer(r"File: `content/works/[^/]+/([^`]+)\.md`.*?```yaml\n(.*?)```", text, flags=re.S):
        block = yaml.safe_load(m.group(2))
        facts = block.get("facts") or {}
        clean = {}
        for k in ("period", "subjects", "outcome", "analysis"):
            v = facts.get(k)
            clean[k] = {"value": str(v["value"]), "label": v["label"]} if v else None
        clean["show"] = facts.get("show", [])
        out[m.group(1)] = {"facts": clean, "steps": block.get("steps") or []}
    return out


def urlize(stem: str) -> str:
    return re.sub(r"[^a-z0-9_\-]", "", stem.lower().replace(" ", "-"))


def overlay(data: dict[str, list]) -> None:
    # settings: the fixtures build the Burmese site (on); test/burmese-off.test.ts turns it off
    for r in data["settings"]:
        for d in (r.get("published") or {}).get("data"), r.get("data"):
            if isinstance(d, dict):
                d["burmese_enabled"] = True

    # works: facts and steps into the snapshot
    facts = {urlize(k): v for k, v in parse_facts().items()}
    for w in data["works"]:
        p = w["published"]
        f = facts.get(p.get("slug", ""))
        if f:
            p["facts"], p["steps"] = f["facts"], f["steps"]
        p.setdefault("facts", None)
        p.setdefault("steps", [])
        p.setdefault("short_title", "")
    missing = [k for k in facts if k not in {w["published"].get("slug") for w in data["works"]}]
    if missing:
        raise SystemExit(f"facts-draft works not found in works: {missing}")

    # tiles: the launch board
    def tile(key, typ, size, pos, settings, label_mm, show_from="", show_until="", successor=""):
        return record("tiles", key, {
            "type": typ, "size": size, "position": pos, "settings": settings, "label_mm": label_mm,
            "show_from": show_from, "show_until": show_until, "successor": successor,
        })

    rendered = data["works"]  # every work has a page (`render` dropped 2026-12-08)
    latest = max(rendered, key=lambda w: w["published"]["date"])
    data["tiles"] = [
        tile("name", "Name", "large", 10, {
            "name": "Htun Teza",
            "line": "I check when hospital records can answer an epidemiology question, and when they cannot.",
            "hint": "Something on this page is looking at you.",
        }, "ထွန်းတေဇ"),
        tile("works", "Works", "tall", 20, {"count": 4}, "စာတမ်းများ"),
        tile("posts", "Posts", "wide", 30, {"count": 1}, "ပို့စ်များ"),
        tile("clock", "Clock", "small", 40, {"timezone": "Asia/Bangkok", "city": "BANGKOK"}, "အချိန်"),
        tile("nextstop", "NextStop", "wide", 50,
             {"place": "TRONDHEIM", "when": "JAN 2027", "status": "Boarding soon"}, "နောက်ဘူတာ",
             "", "2027-01-15 00:00:00.000Z", rid("tiles", "arrived")),
        tile("arrived", "WorkingOn", "wide", 50, {"text": "TRONDHEIM", "status": "Arrived"}, "ရောက်ပြီ",
             "2027-01-15 00:00:00.000Z", ""),
        tile("workingon", "WorkingOn", "small", 60,
             {"text": "DEMENTIA", "detail": "Dementia cohort, three hospitals", "status": "Steady"}, "လုပ်နေတာ"),
        tile("listening", "Listening", "wide", 70,
             {"source": "listenbrainz", "user": "fibrili", "fallback": "https://music.htunteza.com"}, "နားထောင်နေတာ"),
        tile("latest", "Works", "small", 80, {"work": latest["id"], "status": "Arrived"}, "နောက်ဆုံးစာတမ်း"),
        tile("duck", "Duck", "small", 100, {"line": "The duck runs this station."}, "ဘဲ"),
    ]

    # redirects
    data["redirects"] = [
        record("redirects", "dschc", {"from": "/posts/dschc/", "to": "/posts/DScHc/", "code": 301}),
        record("redirects", "thaihai", {"from": "/posts/thaihai_datathon/", "to": "/posts/thahai_datathon/", "code": 301}),
    ]

    # cv: NTNU (live dot until fields.until) and usable project entries
    cv = list(data["cv_entries"])
    for r in cv:
        if r["published"]["section"] == "experience":
            r["published"]["order"] = r["published"]["order"] + 1
    cv.append(record("cv_entries", "ntnu", {"section": "experience", "order": 0, "fields": {
        "role": "PhD candidate", "institution": "NTNU, Norwegian Centre for Headache Research",
        "place": "Trondheim, Norway", "time": "2027 -",
        "summary": "Causal machine learning on registry data. Starts January 2027.",
        "until": "2027-01-15", "next": True,
    }}))
    data["cv_entries"] = cv

    # posts: pending edit, draft without snapshot, private post
    for p in data["posts"]:
        if p["published"].get("url") == "/posts/learning_html/":
            p.update({k: v for k, v in p["published"].items()})
            p["title"] = "Learning HTML (pending edit)"
            p["pending"] = True
            p["unpublish"] = False
    data["posts"].append(record("posts", "draft", None, pending=True, unpublish=False,
                                slug="unpublished_draft", url="/posts/unpublished_draft/",
                                title="Unpublished draft", kind="essay", lang="en",
                                date="2026-12-01 00:00:00.000Z", body="Not yet."))
    data["posts"].append(record("posts", "private", {
        "slug": "example_slug", "url": "/posts/example_slug/", "url_locked": False,
        "title": "A private note", "short_title": "Private note", "kind": "life",
        "date": "2026-01-01 00:00:00.000Z", "lang": "en", "translation_of": "",
        "body": "Only people with the link see this page.\n\n## Why\n\nIt is a test post.",
        "images": [], "private": True, "math": False, "summary": "A private test post.",
        "company": "Personal update", "cover": "", "mermaid": False, "archive": False,
    }))


def write_blobs(data: dict[str, list]) -> int:
    base = OUT / "files"
    shutil.rmtree(base, ignore_errors=True)
    n = 0
    for coll, field in (("files", "file"), ("posts", "images"), ("pages", "images")):
        for rec in data[coll]:
            names = (rec.get("published") or {}).get(field) or []
            for name in [names] if isinstance(names, str) else names:
                p = base / rec["collectionId"] / rec["id"] / name
                p.parent.mkdir(parents=True, exist_ok=True)
                p.write_bytes(PIXEL if name.rsplit(".", 1)[-1].lower() in IMAGE_EXT else b"fixture\n")
                n += 1
    return n


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--pb", default="http://127.0.0.1:8090", help="PocketBase URL (read as guest)")
    a = ap.parse_args()
    data = guest_dump(a.pb)
    overlay(data)
    OUT.mkdir(parents=True, exist_ok=True)
    for name in COLLECTIONS:
        (OUT / f"{name}.json").write_text(
            json.dumps(data[name], ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        print(f"{name:14} {len(data[name])}")
    print(f"blobs          {write_blobs(data)}")


if __name__ == "__main__":
    main()
