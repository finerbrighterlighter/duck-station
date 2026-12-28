"""Hugo tiles plan H7, H8 (2026-12-05): now.htunteza.com serves exactly four public files (status.json since 2026-12-19), and
fib mirrors each one on its own (a failed file keeps its old copy and does not stop the others)."""

import json
import re
import subprocess
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]


def test_caddy_serves_exactly_the_four_public_files():
    caddy = (REPO / "ops" / "oslo-now" / "Caddyfile").read_text()
    paths = re.search(r"@now path (.+)", caddy).group(1).split()
    assert paths == ["/now.json", "/openalex.json", "/github.json", "/status.json"]  # status.json: 2026-12-19, feeds status.py
    assert "/feeds" not in caddy  # never Glance's folder


def test_mirror_copies_each_file_and_keeps_old_copies(tmp_path):
    src = tmp_path / "src"
    src.mkdir()
    good = {"version": 1, "updated_at": "2026-12-05T06:00:00Z"}
    (src / "now.json").write_text(json.dumps({**good, "version": 2}))  # now.json v2 (2026-12-06)
    (src / "openalex.json").write_text(json.dumps({**good, "per_work": {}}))
    (src / "github.json").write_text("{not json")  # broken: keep the old copy
    out = tmp_path / "var"
    out.mkdir()
    (out / "github.json").write_text('{"old": true}')
    env = {"PATH": "/usr/bin:/bin", "HTB_NOW_URL": f"file://{src}/now.json", "HTB_NOW_FILE": str(out / "now.json"),
           "HTB_OPENALEX_FILE": str(out / "openalex.json"), "HTB_GITHUB_FILE": str(out / "github.json")}
    r = subprocess.run(["bash", str(REPO / "ops" / "now_mirror.sh")], env=env, capture_output=True, text=True)
    assert r.returncode == 1, r.stderr  # propagates failure when any mirrored file fails while keeping others updated
    assert json.loads((out / "now.json").read_text()) == {**good, "version": 2}
    assert "per_work" in json.loads((out / "openalex.json").read_text())
    assert (out / "github.json").read_text() == '{"old": true}'
    assert "kept the old" in r.stderr
    assert sorted(p.name for p in out.iterdir()) == ["github.json", "now.json", "openalex.json"]  # no temp files
