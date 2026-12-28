"""Cross-language contract parity tests (backend pass 2026-12-27):
keeps CONTENT, NOT_EDITABLE/FORBIDDEN, owner.json, and zones.json in lockstep across
Python, PocketBase JS hooks, Astro web/src, and Preact admin/src."""

from __future__ import annotations

import json
import re
from pathlib import Path

from htb import now as now_mod
from htb import now_common, unsplash
from htb.cli import common as cli_common
from htb.publish import run as run_mod

ROOT = Path(__file__).resolve().parents[2]
EXPECTED_CONTENT = set(run_mod.CONTENT)
EXPECTED_NON_EDITABLE = set(run_mod.NOT_EDITABLE)


def _quoted_strings(text: str) -> set[str]:
    return set(re.findall(r'"([A-Za-z0-9_]+)"', text))


def test_content_collections_match_across_python_hooks_web_and_admin():
    pending_js = (ROOT / "pb/pb_hooks/pending.pb.js").read_text(encoding="utf-8")
    snapshot_js = (ROOT / "pb/pb_hooks/snapshot.pb.js").read_text(encoding="utf-8")
    guard_js = (ROOT / "pb/pb_hooks/guard.pb.js").read_text(encoding="utf-8")
    pb_ts = (ROOT / "web/src/lib/pb.ts").read_text(encoding="utf-8")
    admin_data = (ROOT / "admin/src/data.ts").read_text(encoding="utf-8")

    pending_block = re.search(r"const CONTENT = \[(.*?)\]", pending_js, re.S).group(1)
    assert _quoted_strings(pending_block) == EXPECTED_CONTENT

    snap_block = snapshot_js.split("},")[-1]
    assert _quoted_strings(snap_block) == EXPECTED_CONTENT

    guard_blocks = re.findall(r"onRecord(?:Create|Update)\(.*?},\s*(.*?)\)", guard_js, re.S)
    assert len(guard_blocks) == 2
    for b in guard_blocks:
        assert _quoted_strings(b) == EXPECTED_CONTENT

    pb_block = re.search(r"export const COLLECTIONS = \[(.*?)\] as const", pb_ts, re.S).group(1)
    assert _quoted_strings(pb_block) == EXPECTED_CONTENT

    adm_block = re.search(r"export const CONTENT = \[(.*?)\] as const", admin_data, re.S).group(1)
    assert _quoted_strings(adm_block) == EXPECTED_CONTENT


def test_not_editable_matches_across_python_cli_pb_ts_guard_and_admin():
    assert cli_common.FORBIDDEN == EXPECTED_NON_EDITABLE

    pb_ts = (ROOT / "web/src/lib/pb.ts").read_text(encoding="utf-8")
    meta = _quoted_strings(re.search(r"const META = new Set\(\[(.*?)\]\)", pb_ts).group(1))
    rest = _quoted_strings(re.search(r"const NOT_EDITABLE = new Set\(\[\.\.\.META,(.*?)\]\)", pb_ts).group(1))
    assert (meta | rest) == EXPECTED_NON_EDITABLE

    guard_lib = (ROOT / "pb/pb_hooks/guard_lib.js").read_text(encoding="utf-8")
    g_block = re.search(r"const NOT_EDITABLE = \{(.*?)\}", guard_lib, re.S).group(1)
    assert set(re.findall(r"([A-Za-z_]+)\s*:\s*1", g_block)) == EXPECTED_NON_EDITABLE


def test_owner_and_zones_single_source_match_python_and_ts():
    owner = json.loads((ROOT / "web/src/lib/owner.json").read_text(encoding="utf-8"))
    assert unsplash.OWNER == owner["unsplash"]
    assert now_mod.UNSPLASH_USER == owner["unsplash"]
    assert now_mod.KOITO == owner["koito"].rstrip("/")
    assert now_mod.ANILIST_USER == owner["anilist"].rstrip("/").split("/")[-1]

    zones = json.loads((ROOT / "web/src/lib/zones.json").read_text(encoding="utf-8"))
    assert now_common.DEFAULT_PLACE == zones["default_place"]
    assert now_mod.AURORA_MIN_LAT == zones["aurora_min_lat"]
    assert now_mod.PLACE_SEED["moves"] == [zones["seed_move"]]


def test_same_as_live_cases_match_python_cli():
    cases = json.loads((ROOT / "py/tests/fixtures/same_as_live_cases.json").read_text(encoding="utf-8"))
    for case in cases:
        assert cli_common._same_as_live(case["rec"], case["coll"]) is case["same"], case["name"]


def test_yaml_record_protected_includes_all_not_editable():
    yaml_rec = (ROOT / "admin/src/screens/Text/yamlRecord.ts").read_text(encoding="utf-8")
    excl = _quoted_strings(re.search(r"export const EDITABLE_EXCLUDE = \[(.*?)\]", yaml_rec, re.S).group(1))
    assert (excl | {"expand"}) == EXPECTED_NON_EDITABLE


def test_now_limits_match_why_py():
    from htb.cli import why as why_mod
    limits = json.loads((ROOT / "web/src/lib/now-limits.json").read_text(encoding="utf-8"))
    for section, hours in limits["sections"].items():
        assert why_mod.PART_LIMIT[section] == hours * why_mod.HOUR, section
