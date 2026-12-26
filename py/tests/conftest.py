"""Shared fixtures.

`pb_test` starts a throwaway PocketBase for the whole test session:
same binary, a temp --dir, the repo migrations and hooks, a free port.
It never touches the live instance on :8090.

    def test_x(pb_test):
        pb = pb_test["client"]("editor")      # or "superuser"
        pb.create("posts", {...})
"""

from __future__ import annotations

import shutil
import socket
import subprocess
import tempfile
import time
from pathlib import Path

import httpx
import pytest

ROOT = Path(__file__).resolve().parents[2]
PB_DIR = ROOT / "pb"
PB_BIN = PB_DIR / "pocketbase"

SUPERUSER = ("superuser@test.local", "superuser-pass-123")
EDITOR = ("editor@test.local", "editor-pass-123")


@pytest.fixture(autouse=True)
def _no_admin_build(monkeypatch):
    """`site publish` rebuilds the admin when its sources changed (htb.publish.admin_build): never in a test."""
    monkeypatch.setenv("HTB_ADMIN_BUILD", "0")


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def _wait_healthy(url: str, proc: subprocess.Popen, timeout: float = 30) -> None:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if proc.poll() is not None:
            raise RuntimeError(f"test PocketBase exited with code {proc.returncode}")
        try:
            if httpx.get(f"{url}/api/health", timeout=1).status_code == 200:
                return
        except httpx.HTTPError:
            pass
        time.sleep(0.2)
    raise RuntimeError("test PocketBase did not become healthy")


@pytest.fixture(scope="session")
def pb_test():
    tmp = Path(tempfile.mkdtemp(prefix="htb_pb_test_"))
    data_dir = tmp / "pb_data"
    common = [f"--dir={data_dir}", f"--migrationsDir={PB_DIR / 'pb_migrations'}"]
    subprocess.run(
        [str(PB_BIN), "superuser", "upsert", *SUPERUSER, *common],
        check=True, capture_output=True,
    )
    port = _free_port()
    url = f"http://127.0.0.1:{port}"
    log = open(tmp / "pocketbase.log", "w")
    # not under `nice -n 19`: the tests wait on this server (plan B3); the runner sets the priority
    proc = subprocess.Popen(
        [
            str(PB_BIN), "serve", f"--http=127.0.0.1:{port}",
            *common, f"--hooksDir={PB_DIR / 'pb_hooks'}", "--hooksWatch=false",
            "--automigrate=false",  # tests create temp collections; never write migration files
        ],
        stdout=log, stderr=subprocess.STDOUT,
    )
    clients = []
    try:
        _wait_healthy(url, proc)

        from htb.pbclient import PB

        su = PB(url, *SUPERUSER, collection="_superusers")
        su.create("editors", {
            "email": EDITOR[0], "password": EDITOR[1], "passwordConfirm": EDITOR[1], "verified": True,
        })
        clients.append(su)

        def client(role: str = "editor") -> PB:
            if role == "superuser":
                c = PB(url, *SUPERUSER, collection="_superusers")
            elif role == "editor":
                c = PB(url, *EDITOR, collection="editors")
            else:
                raise ValueError(role)
            clients.append(c)
            return c

        yield {
            "url": url,
            "superuser": SUPERUSER,
            "editor": EDITOR,
            "client": client,
            "PB": PB,
            "data_dir": data_dir,
        }
    finally:
        for c in clients:
            c.close()
        proc.terminate()
        try:
            proc.wait(timeout=10)
        except subprocess.TimeoutExpired:
            proc.kill()
        log.close()
        shutil.rmtree(tmp, ignore_errors=True)


# ops/test.sh fast runs `-m "not slow"`. Slow: the CV PDFs (WeasyPrint) and the browser
# layout check. Marked here so one list names them.
SLOW_MODULES = {"test_cvpdf", "test_layout_overflow"}


def pytest_collection_modifyitems(config, items):
    for item in items:
        if item.module.__name__.split(".")[-1] in SLOW_MODULES:
            item.add_marker(pytest.mark.slow)
