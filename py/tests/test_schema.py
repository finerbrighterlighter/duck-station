"""Task 2: schema, snapshot rules, editor limits (throwaway instance). Thanks is removed."""

import uuid

import httpx

CONTENT = [
    "works", "posts", "pages", "cv_entries", "tiles", "files", "redirects",
    "blood_centres", "institutions", "researchers", "profile", "settings",
]
ALL = CONTENT + ["publishes", "editors"]
COMMON = {"pending", "published", "published_at", "unpublish"}


def test_collections_exist(pb_test):
    su = pb_test["client"]("superuser")
    cols = su._request("GET", "/api/collections", params={"perPage": 200}).json()["items"]
    by_name = {c["name"]: c for c in cols}
    for name in ALL:
        assert name in by_name, name
    for name in CONTENT:
        fields = {f["name"] for f in by_name[name]["fields"]}
        assert COMMON <= fields, (name, COMMON - fields)
    assert by_name["editors"]["type"] == "auth"
    # singletons: one record each
    for name in ("profile", "settings"):
        assert len(su.list(name)) == 1


def test_public_reads_only_snapshot(pb_test):
    ed = pb_test["client"]("editor")
    slug = uuid.uuid4().hex[:8]
    live = ed.create("posts", {
        "slug": slug, "url": f"/posts/{slug}/", "title": "New", "body": "draft body",
        "pending": True, "published": {"title": "Old"},
    })
    draft = ed.create("posts", {"slug": slug + "d", "url": f"/posts/{slug}d/", "title": "Draft only"})

    r = httpx.get(f"{pb_test['url']}/api/collections/posts/records", params={"perPage": 500})
    assert r.status_code == 200
    items = {i["id"]: i for i in r.json()["items"]}
    assert draft["id"] not in items
    assert all(i["published"] is not None for i in items.values())
    rec = items[live["id"]]
    assert rec["published"]["title"] == "Old"
    for hidden in ("title", "body", "slug", "pending", "url"):
        assert hidden not in rec, hidden

    one = httpx.get(f"{pb_test['url']}/api/collections/posts/records/{live['id']}").json()
    assert one["published"]["title"] == "Old" and "title" not in one
    assert httpx.get(f"{pb_test['url']}/api/collections/posts/records/{draft['id']}").status_code == 404

    # the editor still sees the draft fields
    assert ed.get("posts", live["id"])["title"] == "New"
    ed.delete("posts", live["id"])
    ed.delete("posts", draft["id"])


def test_guest_cannot_write(pb_test):
    r = httpx.post(f"{pb_test['url']}/api/collections/posts/records", json={"title": "x"})
    assert r.status_code in (400, 403)


def test_editor_cannot_change_schema(pb_test):
    ed = pb_test["client"]("editor")
    token = ed.auth()
    r = httpx.patch(
        f"{pb_test['url']}/api/collections/posts",
        headers={"Authorization": token},
        json={"listRule": ""},
    )
    assert r.status_code == 403


def test_thanks_removed(pb_test):
    """Thanks is removed as a concept: no collection, no hook route."""
    su = pb_test["client"]("superuser")
    names = {c["name"] for c in su._request("GET", "/api/collections", params={"perPage": 200}).json()["items"]}
    assert "thanks" not in names
    assert httpx.post(f"{pb_test['url']}/api/thanks/x").status_code == 404


def test_public_signup_closed(pb_test):
    """The default `users` auth collection is gone, so nobody can self-register."""
    r = httpx.post(
        f"{pb_test['url']}/api/collections/users/records",
        json={"email": "x@test.local", "password": "pass-12345678", "passwordConfirm": "pass-12345678"},
    )
    assert r.status_code in (400, 403, 404), r.text
    su = pb_test["client"]("superuser")
    names = {c["name"] for c in su._request("GET", "/api/collections", params={"perPage": 200}).json()["items"]}
    assert "users" not in names


def test_non_editor_auth_sees_only_snapshot(pb_test):
    """Any auth record that is not an editor (or superuser) gets the guest view."""
    su = pb_test["client"]("superuser")
    coll = "tmp_members_" + uuid.uuid4().hex[:6]
    su._request("POST", "/api/collections", json={
        "name": coll, "type": "auth", "createRule": "",
        "passwordAuth": {"enabled": True, "identityFields": ["email"]},
    })
    ed = pb_test["client"]("editor")
    slug = uuid.uuid4().hex[:8]
    live = ed.create("posts", {
        "slug": slug, "url": f"/posts/{slug}/", "title": "DRAFT SECRET", "body": "secret body",
        "pending": True, "published": {"title": "Old"},
    })
    try:
        email, pw = f"m{slug}@test.local", "member-pass-123"
        r = httpx.post(f"{pb_test['url']}/api/collections/{coll}/records",
                       json={"email": email, "password": pw, "passwordConfirm": pw})
        assert r.status_code == 200, r.text
        tok = httpx.post(f"{pb_test['url']}/api/collections/{coll}/auth-with-password",
                         json={"identity": email, "password": pw}).json()["token"]
        h = {"Authorization": tok}
        items = httpx.get(f"{pb_test['url']}/api/collections/posts/records",
                          params={"perPage": 500}, headers=h).json()["items"]
        rec = {i["id"]: i for i in items}[live["id"]]
        assert rec["published"]["title"] == "Old"
        for hidden in ("title", "body", "slug", "pending", "url"):
            assert hidden not in rec, hidden
        one = httpx.get(f"{pb_test['url']}/api/collections/posts/records/{live['id']}", headers=h).json()
        assert "title" not in one and "body" not in one
        # superuser still sees draft fields
        assert su.get("posts", live["id"])["title"] == "DRAFT SECRET"
    finally:
        ed.delete("posts", live["id"])
        su._request("DELETE", f"/api/collections/{coll}")


def test_one_researcher_per_orcid(pb_test):
    """1700000004_people: a second record with the same ORCID is refused; empty ORCIDs are fine."""
    import pytest

    from htb.pbclient import PBError

    su = pb_test["client"]("superuser")
    idx = [i for i in su._request("GET", "/api/collections/researchers").json()["indexes"] if "orcid" in i]
    assert idx and "UNIQUE" in idx[0]
    ed = pb_test["client"]("editor")
    orcid = f"0000-0000-{uuid.uuid4().hex[:4]}-0001"
    ed.create("researchers", {"key": f"p-{orcid}", "name": "P", "orcid": orcid,
                              "affiliations": [{"key": "rama", "text": "Ramathibodi Hospital"}]})
    with pytest.raises(PBError):
        ed.create("researchers", {"key": f"p2-{orcid}", "name": "P", "orcid": orcid})
    ed.create("researchers", {"key": f"n1-{orcid}", "name": "N1", "orcid": ""})
    ed.create("researchers", {"key": f"n2-{orcid}", "name": "N2", "orcid": ""})
