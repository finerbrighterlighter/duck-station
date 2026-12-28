"""Dated roles (decisions.md "Dated roles", 2026-12-18): htb.dated, the Python twin of
web/src/lib/dated-profile.ts. The shared cases are fixtures/dated_profile_cases.json (web/test/dated-profile.test.ts)."""

import json
from datetime import datetime
from pathlib import Path

import pytest

from htb import dated

CASES = json.loads((Path(__file__).parent / "fixtures" / "dated_profile_cases.json").read_text(encoding="utf-8"))["cases"]


def _at(s: str) -> datetime:
    return datetime.fromisoformat(s.replace("Z", "+00:00"))


@pytest.mark.parametrize("c", CASES, ids=[c["name"] for c in CASES])
def test_shared_case(c):
    at = _at(c["at"])
    assert dated.dated_day(c["settings"], at) == c["day"]
    assert dated.active_dated(c["profile"], c["settings"], at) == c["active"]
    got = dated.profile_at(c["profile"], c["settings"], at)
    assert got["identity"] == c["identity"]
    assert got["picks"] == c["picks"]
    assert {str(k): v for k, v in dated.dated_problems(c["profile"]).items()} == c["problems"]
    # every other key stays; the saved data is never changed
    assert {k: v for k, v in got.items() if k not in ("identity", "picks")} == {k: v for k, v in c["profile"].items() if k not in ("identity", "picks")}


def test_no_entry_applies_gives_the_same_object():
    p = CASES[1]["profile"]
    assert dated.profile_at(p, {}, _at(CASES[1]["at"])) is p
    assert dated.profile_at(None, None, _at("2027-01-01T00:00:00Z")) == {}


def test_the_saved_data_does_not_change():
    c = CASES[2]
    before = json.dumps(c["profile"], sort_keys=True)
    dated.profile_at(c["profile"], c["settings"], _at(c["at"]))
    assert json.dumps(c["profile"], sort_keys=True) == before


# ------------------------------------------------------------------ the readers: CV and vCard

FIX = Path(__file__).resolve().parents[2] / "web" / "test" / "fixtures"


def _with_role(profile: dict) -> dict:
    """The fixture profile with an example role from 2027-01-19 and a new work email (examples only)."""
    import copy

    p = copy.deepcopy(profile)
    p["contacts"].append({"id": "emx", "kind": "email", "label": "Work", "value": "person@new.example"})
    p["dated"] = [{"id": "move", "from": "2027-01-19", "identity": {"job_title": "PhD Candidate", "affiliation": "New University",
                                                                   "faculty": "", "department": ""},
                   "picks": {"cv_full": {"email": "emx"}, "vcard": ["emx"]}}]
    return p


def test_cv_shows_the_role_of_its_date():
    import importlib

    B = importlib.import_module("htb.cvpdf.build")
    site = B._load_site(FIX)
    site = site | {"profile": _with_role(site["profile"])}
    before = B._cv_dict(site, at=_at("2027-01-18T16:00:00Z"))
    after = B._cv_dict(site, at=_at("2027-01-19T12:00:00Z"))
    assert before["identity"]["job_title"] == "Graduate Research Assistant"
    assert after["identity"]["job_title"] == "PhD Candidate" and after["identity"]["affiliation"] == "New University"
    assert before["contact"]["cv_full"]["email"]["id"] != "emx"
    assert after["contact"]["cv_full"]["email"]["value"] == "person@new.example"
    assert after["contact"]["cv_short"]["email"]["value"] == "owner@example.com"  # the role changes only the full CV
    # no `at`: 12:00 UTC of `today`
    assert B._cv_dict(site, B.date(2027, 1, 19))["identity"]["job_title"] == "PhD Candidate"


def test_vcard_shows_the_role_of_its_date(tmp_path):
    from htb import vcard as V

    data = json.loads((FIX / "profile.json").read_text())[0]["published"]["data"]
    p = _with_role(data)
    V.build(p, [], lambda r: None, tmp_path / "a", "2027-01-18T00:00:00Z")
    V.build(p, [], lambda r: None, tmp_path / "b", "2027-01-19T00:00:00Z")
    a, b = (tmp_path / "a" / "hteza.vcf").read_text(), (tmp_path / "b" / "hteza.vcf").read_text()
    assert "person@new.example" not in a and "person@new.example" in b
    assert "ROLE;CHARSET=UTF-8:PhD Candidate" in b and "ORG;CHARSET=UTF-8:New University" in b
    assert "ROLE;CHARSET=UTF-8:Graduate Research Assistant" in a
