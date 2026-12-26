"""Tile round 2: the publish layout check (ops/check_layout.js) fails when a
tile's content is taller than the tile, naming the tile, at 390 and 1440 px,
and a tile that fits is never named.

Runs the real check (Node + Puppeteer from web/node_modules) once, on a small fixture
release: a home page with a fixed-row tile grid, a Works tile with too many entries
and a Works tile that fits (one Chromium for both rules). Skips when Node or
Puppeteer is missing in the fast tier (HTB_TEST_TIER=fast); fails in the full tier, so the
nightly run never passes without the check."""

from __future__ import annotations

import os
import shutil
from pathlib import Path

import pytest

from htb.publish import checks

PUPPETEER = Path(__file__).resolve().parents[2] / "web" / "node_modules" / "puppeteer"
HAVE_TOOLS = bool(shutil.which("node") or Path("/usr/local/bin/node").exists()) and PUPPETEER.exists()


@pytest.fixture(autouse=True)
def _needs_node_and_puppeteer():
    if HAVE_TOOLS:
        return
    if os.environ.get("HTB_TEST_TIER") == "fast":
        pytest.skip("needs node and puppeteer")
    pytest.fail(f"needs node and puppeteer ({PUPPETEER}); the full tier does not skip this check")

CSS = """
* { box-sizing: border-box; margin: 0; padding: 0; }
body { font: 16px/1.4 sans-serif; }
.tiles { display: grid; grid-template-columns: repeat(4, 1fr); grid-auto-rows: 200px; gap: 0; }
.tile { overflow: hidden; padding: 16px; display: flex; flex-direction: column; justify-content: flex-start; }
.c-navy { background: #00205B; color: #fff; } .c-yellow { background: #FFDC00; } .c-light { background: #F2F2F2; }
.s-wide { grid-column: span 2; } .s-large { grid-column: span 2; grid-row: span 2; }
ul { list-style: none; } li { padding: 10px 0; border-top: 1px solid #ccc; }
@media (max-width: 760px) { .tiles { grid-template-columns: repeat(2, 1fr); grid-auto-rows: 150px; } }
"""


def _release(tmp_path: Path) -> Path:
    many = "".join(f"<li>Paper number {i} with a title</li>" for i in range(20))
    two = "".join(f"<li>Paper number {i} with a title</li>" for i in range(2))
    html = f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><title>t</title>
<style>{CSS}</style></head><body><main><div class="tiles">
<div class="tile s-large c-navy t-Works" data-tile-id="worksfixture001"><h2>Works</h2><ul>{many}</ul></div>
<div class="tile s-large c-light t-Works" data-tile-id="worksfits000001"><h2>Works</h2><ul>{two}</ul></div>
<div class="tile s-wide c-yellow t-Duck" data-tile-id="duckfixture0001"><p>Duck</p></div>
<div class="tile s-wide c-light t-Clock" data-tile-id="clockfixture001"><p>10:43</p></div>
</div></main></body></html>"""
    rel = tmp_path / "release"
    rel.mkdir()
    (rel / "index.html").write_text(html)
    return rel


def test_overflowing_tile_fails_named_and_a_tile_that_fits_passes(tmp_path):
    ctx = checks.Context(inventory=tmp_path / "inv.txt")
    fails = checks.check_layout(_release(tmp_path), ctx)
    over = [f for f in fails if "overflow" in f]
    assert any(f.startswith("390px: overflow: Works large (worksfixture001)") for f in over), fails
    assert any(f.startswith("1440px: overflow: Works large (worksfixture001)") for f in over), fails
    # the tile that fits (and every other tile) is never named; nothing else fails (no hole)
    assert fails == over and all("worksfixture001" in f for f in over), fails


def test_name_role_that_does_not_fit_tells_the_owner_to_make_the_tile_taller(tmp_path):
    """Name tile role line (2026-12-12): the name keeps its size, so an overflowing Name tile with
    a role line names the fix (one row taller, on the board of that width)."""
    tall = "<h1 style='font-size:120px;line-height:1'>Htun<br>Teza</h1>"
    html = f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><title>t</title>
<style>{CSS}</style></head><body><main><div class="tiles tiles-d">
<div class="tile s-wide c-yellow t-Name" data-tile-id="namerole0000001">{tall}<p class="line role">PhD Research Fellow</p></div>
<div class="tile s-wide c-yellow t-Name" data-tile-id="nameplain000001">{tall}</div>
</div></main></body></html>"""
    rel = tmp_path / "release"
    rel.mkdir()
    (rel / "index.html").write_text(html)
    fails = checks.check_layout(rel, checks.Context(inventory=tmp_path / "inv.txt"))
    role = [f for f in fails if "namerole0000001" in f]
    plain = [f for f in fails if "nameplain000001" in f]
    assert role and all("overflow: Role line does not fit. Make the Name tile one row taller on the Desktop board. Name wide" in f
                        for f in role), fails
    assert plain and not any("Role line" in f for f in plain), fails
