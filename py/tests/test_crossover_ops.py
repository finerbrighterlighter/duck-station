"""Switch tooling (crossover plan R2, R8, step 4): ops/attach_domain.py with a fake API (never
Cloudflare), the now.json CORS origins (expose_now.py and the Caddyfile agree), and the
targets of ops/compare_beta.py."""

from __future__ import annotations

import ast
import importlib.util
import io
import re
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]


def load(name: str):
    spec = importlib.util.spec_from_file_location(name, REPO / "ops" / f"{name}.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


ad = load("attach_domain")


class FakeApi:
    """The account's Workers domains; records every call."""

    def __init__(self, domains: list[dict], put_moves: bool = True):
        self.domains, self.calls, self.put_moves = domains, [], put_moves

    def __call__(self, method, path, body=None):
        self.calls.append((method, path, body))
        if method == "GET":
            host = re.search(r"hostname=([^&]+)", path).group(1)
            return {"result": [d for d in self.domains if d["hostname"] == host]}
        if method == "DELETE":
            did = path.rsplit("/", 1)[1]
            self.domains = [d for d in self.domains if d["id"] != did]
            return {"result": None}
        if method == "PUT":
            if self.put_moves:
                self.domains = [d for d in self.domains if d["hostname"] != body["hostname"]]
            self.domains.append({"id": "new1", "hostname": body["hostname"], "service": body["service"]})
            return {"result": {"id": "new1"}}
        raise AssertionError(method)


HUGO = {"id": "d1", "hostname": "htunteza.com", "service": "hugo-between"}


def test_dry_run_sends_nothing():
    api, out = FakeApi([dict(HUGO)]), io.StringIO()
    assert ad.attach(api, "htunteza.com", "htunteza-main", "z1", out=out) == 0
    assert [c[0] for c in api.calls] == ["GET"]
    assert "now on hugo-between" in out.getvalue() and "would PUT" in out.getvalue()


def test_apply_puts_on_the_account_endpoint_without_override_scope():
    api, out = FakeApi([dict(HUGO)]), io.StringIO()
    assert ad.attach(api, "htunteza.com", "htunteza-main", "z1", apply=True, out=out) == 0
    put = [c for c in api.calls if c[0] == "PUT"]
    assert put == [("PUT", "/workers/domains",
                    {"hostname": "htunteza.com", "service": "htunteza-main", "zone_id": "z1", "environment": "production"})]
    assert all("override_scope" not in str(c) for c in api.calls)
    assert "check: htunteza.com is on htunteza-main" in out.getvalue()


def test_already_attached_is_a_no_op():
    api = FakeApi([{"id": "d2", "hostname": "archive.htunteza.com", "service": "hugo-between"}])
    assert ad.attach(api, "archive.htunteza.com", "hugo-between", "z1", apply=True, out=io.StringIO()) == 0
    assert [c[0] for c in api.calls] == ["GET"]


def test_a_put_that_does_not_move_fails_the_check():
    api, out = FakeApi([dict(HUGO)], put_moves=False), io.StringIO()
    assert ad.attach(api, "htunteza.com", "htunteza-main", "z1", apply=True, out=out) == 1
    assert "CHECK FAILED" in out.getvalue()


def test_delete_first_deletes_then_puts():
    api = FakeApi([dict(HUGO)], put_moves=False)
    assert ad.attach(api, "htunteza.com", "htunteza-main", "z1", apply=True, delete_first=True, out=io.StringIO()) == 0
    assert [c[0] for c in api.calls] == ["GET", "DELETE", "PUT", "GET"]
    assert api.calls[1][1] == "/workers/domains/d1"


def test_remove_detaches_only_from_the_named_worker():
    api, out = FakeApi([{"id": "t1", "hostname": "xover-test.htunteza.com", "service": "htunteza-main"}]), io.StringIO()
    assert ad.remove(api, "xover-test.htunteza.com", "hugo-between", apply=True, out=out) == 0
    assert [c[0] for c in api.calls] == ["GET"] and "not on hugo-between" in out.getvalue()
    assert ad.remove(api, "xover-test.htunteza.com", "htunteza-main", out=out) == 0  # dry run
    assert [c[0] for c in api.calls] == ["GET", "GET"]
    assert ad.remove(api, "xover-test.htunteza.com", "htunteza-main", apply=True, out=out) == 0
    assert api.calls[-1] == ("DELETE", "/workers/domains/t1", None) and api.domains == []


def test_delete_first_with_a_failing_put_says_how_to_recover():
    api = FakeApi([dict(HUGO)], put_moves=False)
    real = api.__call__

    def failing(method, path, body=None):
        if method == "PUT":
            raise SystemExit("PUT /workers/domains: HTTP 500")
        return real(method, path, body)

    out = io.StringIO()
    with pytest.raises(SystemExit, match="HTTP 500"):
        ad.attach(failing, "htunteza.com", "htunteza-main", "z1", apply=True, delete_first=True, out=out)
    assert "PUT FAILED: htunteza.com is detached" in out.getvalue() and "hugo-between" in out.getvalue()


def test_other_zones_are_refused():
    with pytest.raises(SystemExit, match="not a hostname of htunteza.com"):
        ad.attach(FakeApi([]), "example.com", "htunteza-main", "z1", apply=True, out=io.StringIO())
    with pytest.raises(SystemExit):
        ad.attach(FakeApi([]), "evilhtunteza.com", "htunteza-main", "z1", apply=True, out=io.StringIO())


def test_now_origin_serves_only_the_data_files():
    """Since 2026-12-20 the Worker now-edge (now_board cf/) serves the pages and sets CORS; the origin serves data."""
    caddy = (REPO / "ops" / "oslo-now" / "Caddyfile").read_text()
    body = caddy[caddy.index(":8080"):]
    served = set(re.findall(r"/[a-z]+\.json", body))
    assert served == {"/now.json", "/openalex.json", "/github.json", "/status.json", "/board.json", "/events.json"}
    for gone in ("Access-Control", "/hall.html", "/station.js", "handle / {", "index.html"):
        assert gone not in body, gone
    tree = ast.parse((REPO / "ops" / "oslo-now" / "expose_now.py").read_text())
    refs = next(ast.literal_eval(n.value) for n in ast.walk(tree)
                if isinstance(n, ast.Assign) and getattr(n.targets[0], "id", "") == "CORS_REFS")
    assert refs == ("now_cors_allow", "now_cors_strip")


def test_compare_beta_reads_the_targets_release(tmp_path):
    cb = load("compare_beta")
    rel = tmp_path / "releases"
    rel.mkdir()
    for n in ("20260101-000000", "20260102-000000"):
        (rel / n).mkdir()
    (rel / "current").symlink_to("20260102-000000")
    assert cb.target_release(tmp_path, "beta").name == "20260102-000000"  # falls back to current
    with pytest.raises(SystemExit, match="no release for main"):
        cb.target_release(tmp_path, "main")
    (rel / "current-main").symlink_to("20260101-000000")
    assert cb.target_release(tmp_path, "main").name == "20260101-000000"
    assert cb.TARGETS["main"] == {"base": "https://htunteza.com", "link": "current-main",
                                  "config": "ops/wrangler-main.jsonc", "access": False}
