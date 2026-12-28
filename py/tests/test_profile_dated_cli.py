"""Dated roles (decisions.md "Dated roles", 2026-12-18): `site profile dated` (htb.cli.profile_dated).
A stand-in client: nothing reaches a PocketBase. Example values only."""

from __future__ import annotations

import copy
import io
import json
from pathlib import Path

from htb.cli.__main__ import main
from htb.cli.profile_dated import remove_role, set_role

FIX = Path(__file__).resolve().parents[2] / "web" / "test" / "fixtures"
DATA = json.loads((FIX / "profile.json").read_text())[0]["published"]["data"]
SEED = {"based_in": {"zone": "Asia/Bangkok", "moves": [{"from": "2027-01-19", "zone": "Europe/Oslo"}]}}


class FakePB:
    def __init__(self, data):
        self.rec = {"id": "p1", "data": copy.deepcopy(data)}
        self.updates: list = []

    def list(self, coll, **kw):
        return [self.rec] if coll == "profile" else [{"id": "s1", "data": SEED}]

    def update(self, coll, rid, data, files=None):
        self.updates.append((coll, rid, data))
        return {"id": rid}


def _with_email(data):
    d = copy.deepcopy(data)
    d["contacts"].append({"id": "emx", "kind": "email", "label": "Work", "value": "person@new.example"})
    return d


def test_set_role_makes_then_changes_a_role():
    d = set_role(_with_email(DATA), "move", "2027-01-19", "The move", ["job_title=PhD Candidate", "affiliation=New University"],
                 ["tile.email=emx", "tile.links=ln1,ln3", "vcard=emx,ln1", "cv_short.same_as_full=true"])
    assert d["dated"] == [{"id": "move", "from": "2027-01-19", "note": "The move",
                           "identity": {"job_title": "PhD Candidate", "affiliation": "New University"},
                           "picks": {"tile": {"email": "emx", "links": ["ln1", "ln3"]}, "vcard": ["emx", "ln1"],
                                     "cv_short": {"same_as_full": True}}}]
    d2 = set_role(d, "move", None, "", ["department="], ["tile.phone="])
    assert d2["dated"][0]["identity"]["department"] == "" and d2["dated"][0]["picks"]["tile"] == {"email": "emx", "links": ["ln1", "ln3"], "phone": ""}
    assert "note" not in d2["dated"][0]
    assert "dated" not in DATA  # the input stays as it was
    assert "dated" not in remove_role(d2, "move")


def test_cli_dry_run_then_write_then_list():
    pb = FakePB(_with_email(DATA))
    out = io.StringIO()
    args = ["profile", "dated", "set", "move", "--from", "2027-01-19", "--identity", "job_title=PhD Candidate", "--pick", "tile.email=emx"]
    assert main(args, pb=pb, out=out) == 0
    assert pb.updates == [] and "dry run" in out.getvalue() and "role move: from 2027-01-19 (coming up)" in out.getvalue()
    assert main([*args, "--write"], pb=pb, out=io.StringIO()) == 0
    [(coll, rid, data)] = pb.updates
    assert coll == "profile" and rid == "p1" and data["pending"] is True and data["data"]["dated"][0]["id"] == "move"
    pb.rec["data"] = data["data"]
    out = io.StringIO()
    assert main(["profile", "dated", "list", "--at", "2027-01-19"], pb=pb, out=out) == 0
    text = out.getvalue()
    assert "the site on 2027-01-19" in text and "roles: move" in text and "PhD Candidate" in text and "emx (Work: person@new.example)" in text
    out = io.StringIO()
    assert main(["profile", "dated", "list", "--at", "2027-01-18"], pb=pb, out=out) == 0
    assert "roles: none" in out.getvalue() and "Graduate Research Assistant" in out.getvalue()


def test_cli_refuses_a_bad_role_and_warns_on_a_missing_entry():
    pb = FakePB(DATA)
    err = io.StringIO()
    assert main(["profile", "dated", "set", "x", "--from", "2027-1-19", "--write"], pb=pb, out=io.StringIO(), err=err) == 1
    assert "start date" in err.getvalue() and pb.updates == []
    out = io.StringIO()
    assert main(["profile", "dated", "set", "x", "--from", "2027-01-19", "--pick", "tile.email=nope"], pb=pb, out=out) == 0
    assert "warning: Not in the contact list: nope." in out.getvalue()
    err = io.StringIO()
    assert main(["profile", "dated", "set", "x", "--pick", "tile.email=em1"], pb=pb, out=io.StringIO(), err=err) == 1
    assert "--from" in err.getvalue()
    assert main(["profile", "dated", "set", "x", "--from", "2027-01-19", "--pick", "about.address=ad1"], pb=pb,
                out=io.StringIO(), err=io.StringIO()) == 1
