"""Task 1: the PocketBase service answers on its local port."""

import httpx

PB_LOCAL = "http://127.0.0.1:8090"


def test_health_ok():
    r = httpx.get(f"{PB_LOCAL}/api/health", timeout=5)
    assert r.status_code == 200
    assert r.json()["code"] == 200
