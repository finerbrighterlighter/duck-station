"""Profile: one source for identity and contacts (2026-12-07). The data move (`site profile
migrate`), the contact rules (htb.contacts), the CV contact lines and the vCard (htb.vcard).

Fixtures: web/test/fixtures/pre-migration/profile.json is the profile before the move;
web/test/fixtures/profile.json is the same record after it; py/tests/fixtures/hteza-2026-12-07.vcf
is the hand-made vCard of 2026-12-07 with a short PHOTO.
"""

from __future__ import annotations

import base64
import copy
import io
import json
from pathlib import Path

import pytest

from htb import contacts as C
from htb import vcard as V
from htb.cli.__main__ import main
from htb.cli.profile import migrate, parse_vcard

ROOT = Path(__file__).resolve().parents[2]
FIX = ROOT / "web" / "test" / "fixtures"
OLD = json.loads((FIX / "pre-migration" / "profile.json").read_text())[0]["published"]["data"]
NEW = json.loads((FIX / "profile.json").read_text())[0]["published"]["data"]


def without_home(data: dict) -> dict:
    """The record after the move, less the old home page data (the web fixture has none since 2026-12-12)."""
    return {k: v for k, v in data.items() if k not in ("homepage", "homepage_mm")}
CARD = (Path(__file__).parent / "fixtures" / "hteza-2026-12-07.vcf").read_text()


def test_migrate_gives_the_checked_in_fixture():
    new, notes = migrate(OLD, CARD)
    assert without_home(new) == NEW
    assert any("placeholder" in n for n in notes)  # the CV phone "(+66) xxx-xxx-xxx" is not a number


def test_migrate_removes_the_old_fields_and_keeps_the_rest():
    new, _ = migrate(OLD, CARD)
    side = new["homepage"]["sidebar"]
    assert set(side) == {"area", "city", "cv", "cv_short", "location", "vcard"}
    assert new["homepage_mm"]["sidebar"]["name"] == OLD["homepage_mm"]["sidebar"]["name"]  # Burmese home keeps its name
    assert new["cv"] == {"show_qs_rankings": False}
    assert new["homepage"]["career_profile"] == OLD["homepage"]["career_profile"]
    assert OLD["homepage"]["sidebar"]["email"]  # the input is not changed


def test_start_picks_match_today():
    p = NEW["picks"]
    by = {c["id"]: c for c in NEW["contacts"]}
    val = lambda i: by[i]["value"]  # noqa: E731
    assert val(p["cv_full"]["email"]) == OLD["cv"]["contact"]["email"] and p["cv_full"]["phone"] == ""  # show_phone_number false
    assert [val(i) for i in p["cv_full"]["links"]] == ["htunteza.com", "0000-0002-1076-9513"]
    assert p["cv_short"] == p["cv_full"]
    assert val(p["about"]["email"]) == "htun.tez@mahidol.ac.th" and val(p["about"]["phone"]) == "(+66) 0-2201-0833"
    assert [by[i]["label"] for i in p["about"]["links"]] == ["ORCID", "Google Scholar"]
    assert [by[i]["kind"] for i in p["vcard"]] == ["email", "phone", "fax", "address", "link", "link", "link"]
    assert p["vcard_photo"] == "/general/vcard_photo.jpg" and [val(i) for i in p["tile"]] == ["htun.tez@mahidol.ac.th", "(+66) 0-2201-0833"]


def test_link_hrefs():
    assert C.link_href({"label": "ORCID", "value": "0000-0002-1076-9513"}) == "https://orcid.org/0000-0002-1076-9513"
    assert C.link_href({"label": "google scholar", "value": "7waEOqcAAAAJ"}) == "https://scholar.google.com/citations?user=7waEOqcAAAAJ"
    assert C.link_href({"label": "Website", "value": "htunteza.com"}) == "https://htunteza.com"
    assert C.link_href({"label": "ORCID", "value": "https://orcid.org/x"}) == "https://orcid.org/x"
    assert C.link_href({"label": "Work site", "value": "CEB", "href": "http://ceb-rama.org"}) == "http://ceb-rama.org"


def test_a_value_edit_keeps_every_pick():
    p = copy.deepcopy(NEW)
    em = p["picks"]["cv_full"]["email"]
    next(c for c in p["contacts"] if c["id"] == em)["value"] = "new@example.no"
    assert C.surface(p, "cv_full")["email"]["value"] == "new@example.no"
    assert C.surface(p, "cv_short")["email"]["value"] == "new@example.no"


def test_a_removed_entry_is_skipped_and_reported():
    p = copy.deepcopy(NEW)
    orcid = next(c["id"] for c in p["contacts"] if c["label"] == "ORCID")
    p["contacts"] = [c for c in p["contacts"] if c["id"] != orcid]
    assert [c["label"] for c in C.surface(p, "about")["links"]] == ["Google Scholar"]
    assert ("cv_full.links", orcid) in C.missing_picks(p) and ("about.links", orcid) in C.missing_picks(p)
    assert C.missing_picks(NEW) == []


def test_an_empty_value_is_skipped():
    p = copy.deepcopy(NEW)
    for c in p["contacts"]:
        if c["kind"] == "fax":
            c["value"] = ""
    assert "FAX" not in V.vcard_text(p)


# ------------------------------------------------------------------ the CV contact lines


def test_cv_contact_lines():
    from htb.cvpdf import build as _  # noqa: F401
    import importlib

    B = importlib.import_module("htb.cvpdf.build")
    site = B._load_site(FIX)
    cv = B._cv_dict(site)
    assert B._contact(cv, "cv_full", False) == ["owner@example.com", "htunteza.com", "ORCID 0000-0002-1076-9513"]
    html = B._contact(cv, "cv_short", True)
    assert html[1] == '<a href="https://htunteza.com/">htunteza.com</a>'  # the end slash, as before
    assert html[2] == 'ORCID <a href="https://orcid.org/0000-0002-1076-9513">0000-0002-1076-9513</a>'
    assert B._position(cv) == "Graduate Research Assistant, Faculty of Medicine Ramathibodi Hospital, Mahidol University"
    # a phone picked for the one-page CV only
    prof = copy.deepcopy(site["profile"])
    prof["picks"]["cv_short"]["phone"] = next(c["id"] for c in prof["contacts"] if c["kind"] == "phone")
    cv2 = B._cv_dict(site | {"profile": prof})
    assert B._contact(cv2, "cv_short", False)[0] == "(+66) 0-2201-0833"
    assert B._contact(cv2, "cv_full", False)[0] == "owner@example.com"


# ------------------------------------------------------------------ vCard


def _fields(text: str) -> list[tuple[str, str]]:
    return [(n + ";" + ";".join(f"{k}={v}" for k, v in sorted(ps.items())), v.strip()) for n, ps, v in parse_vcard(text)]


def test_vcard_equals_the_hand_made_card():
    """Field by field, in order. Differences: REV (the publish time) and PHOTO (made from the
    profile photo); the old card's TEL value had a leading space, which the new card drops.
    Since the address parts (2026-12-07): the floor is part of the building (ADR extended), not the PO box."""
    old = [f for f in _fields(CARD) if not f[0].startswith(("PHOTO", "REV"))]
    new = [f for f in _fields(V.vcard_text(NEW, "", "")) if not f[0].startswith(("PHOTO", "REV"))]
    adr = "ADR;CHARSET=UTF-8;TYPE=WORK"
    assert dict(old)[adr] == "4th Floor;Sukho Place Building;Sukhothai Road;Dusit;Bangkok;10300;Thailand"
    assert dict(new)[adr] == ";4th Floor\\, Sukho Place Building;Sukhothai Road;Dusit;Bangkok;10300;Thailand"
    assert [f for f in new if f[0] != adr] == [f for f in old if f[0] != adr]
    text = V.vcard_text(NEW, "QUJD", "2026-12-07T10:00:00Z")
    lines = text.split("\n")
    assert lines[7] == "PHOTO;ENCODING=b;TYPE=JPEG:QUJD"  # after EMAIL, as before
    assert "TEL;TYPE=WORK,VOICE:(+66) 0-2201-0833" in lines
    assert lines[-3:] == ["REV:2026-12-07T10:00:00Z", "END:VCARD", ""]


def test_vcard_address_rules():
    seven = C.address_parts({"value": "a\nb\nc\nd\ne\nf\ng"})
    assert seven == {"unit": "", "building": "a, b", "street": "c", "district": "d", "city": "e", "postcode": "f", "country": "g"}
    assert V.adr_parts(seven) == ["", "a, b", "c", "d", "e", "f", "g"]
    other = C.address_parts({"value": "Gate 1\n7034 Trondheim\nNorway"})
    assert V.adr_parts(other) == ["", "", "Gate 1, 7034 Trondheim, Norway", "", "", "", ""]
    # parts (2026-12-07): no district: the city is the locality
    no = {"building": "", "street": "Høgskoleringen 1", "district": "", "city": "Trondheim", "postcode": "7034", "country": "Norway"}
    assert V.adr_parts(no) == ["", "", "Høgskoleringen 1", "Trondheim", "", "7034", "Norway"]
    # unit (floor or room, 2026-12-14) joins the building in the extended part
    room = {**no, "unit": "Room 2.104", "building": "Øya helsehus"}
    assert V.adr_parts(room)[1] == "Room 2.104, Øya helsehus"
    assert C.address_text(room) == "Room 2.104, Øya helsehus, Høgskoleringen 1, Trondheim 7034, Norway"
    assert C.address_text(no) == "Høgskoleringen 1, Trondheim 7034, Norway"
    assert C.address_text(seven) == "a, b, c, d, e f, g"
    assert V._esc("a, b; c") == "a\\, b\\; c"


@pytest.mark.parametrize(("crop", "w", "h", "box"), [
    (None, 400, 300, (50, 0, 300)),               # default: the centred largest square
    (None, 300, 400, (0, 50, 300)),
    ({"x": 0.25, "y": 0.1, "size": 0.5}, 400, 300, (100, 30, 150)),
    ({"x": 0.25, "y": 0.1, "size": 0.5}, 800, 600, (200, 60, 300)),  # the same fractions on a bigger copy
    ({"x": 0.9, "y": 0.9, "size": 0.5}, 400, 300, (250, 150, 150)),  # clamped inside the image
    ({"x": -1, "y": 0, "size": 3}, 400, 300, (0, 0, 300)),
    ({"x": 0, "y": 0, "size": 0.0001}, 400, 300, (0, 0, 1)),
])
def test_crop_box(crop, w, h, box):
    assert V.crop_box(crop, w, h) == box


def test_crop_of_rejects_bad_values():
    assert V.crop_of({"x": 0.1, "y": 0.2, "size": 0.5}) == {"x": 0.1, "y": 0.2, "size": 0.5}
    for bad in (None, {}, {"x": "1", "y": 0, "size": 1}, {"x": 0, "y": 0, "size": 0}, {"x": True, "y": 0, "size": 1}):
        assert V.crop_of(bad) is None


def _png(w: int, h: int, colour=(200, 30, 30)) -> bytes:
    from PIL import Image

    buf = io.BytesIO()
    Image.new("RGB", (w, h), colour).save(buf, "PNG")
    return buf.getvalue()


def _photo_of(out: Path):
    from PIL import Image

    line = next(ln for ln in (out / "hteza.vcf").read_text().split("\n") if ln.startswith("PHOTO"))
    return Image.open(io.BytesIO(base64.b64decode(line.split(":", 1)[1])))


def test_vcard_photo_default_uses_identity_photo(tmp_path):
    files = [{"path": "/general/profile.webp", "file": "p.png", "id": "f1"}]
    p = copy.deepcopy(NEW)
    p["picks"]["vcard_photo"] = ""
    notes = V.build(p, files, lambda r: _png(324, 324), tmp_path, "R")
    im = _photo_of(tmp_path)
    assert im.size == (256, 256) and im.format == "JPEG"
    assert any("/general/profile.webp: 256 px JPEG" in n for n in notes)


def test_vcard_photo_picked_and_cropped(tmp_path):
    p = copy.deepcopy(NEW)
    p["picks"]["vcard_photo"] = "/docs/home/me.webp"
    p["picks"]["vcard_photo_crop"] = {"x": 0.5, "y": 0, "size": 1}  # the right (blue) half of a 400 x 200 image

    from PIL import Image

    im = Image.new("RGB", (400, 200), (255, 0, 0))
    im.paste((0, 0, 255), (200, 0, 400, 200))
    buf = io.BytesIO()
    im.save(buf, "PNG")
    files = [{"path": "/docs/home/me.webp", "file": "m.png", "id": "f2"}, {"path": "/general/profile.webp", "file": "p.png", "id": "f1"}]
    seen = []
    V.build(p, files, lambda r: seen.append(r["path"]) or buf.getvalue(), tmp_path, "R")
    assert seen == ["/docs/home/me.webp"]
    r, g, b = _photo_of(tmp_path).convert("RGB").getpixel((128, 128))
    assert b > 200 and r < 50


def test_vcard_photo_missing_warns_and_falls_back(tmp_path):
    p = copy.deepcopy(NEW)
    p["picks"]["vcard_photo"] = "/docs/home/gone.webp"
    files = [{"path": "/general/profile.webp", "file": "p.png", "id": "f1"}]
    notes = V.build(p, files, lambda r: _png(100, 100), tmp_path, "R")
    assert any("gone.webp: not in Media; the profile photo is used" in n for n in notes)
    assert _photo_of(tmp_path).size == (256, 256)


def test_vcard_without_any_photo(tmp_path):
    notes = V.build(NEW, [], lambda r: None, tmp_path, "R")
    assert "PHOTO" not in (tmp_path / "hteza.vcf").read_text() and "vCard: no photo" in notes


# ------------------------------------------------------------------ the CLI


class FakePB:
    def __init__(self, data):
        self.rec = {"id": "p1", "data": copy.deepcopy(data)}
        self.updates = []
        self.created = []

    def find_one(self, coll, filter):
        return None

    def create(self, coll, data, files=None):
        self.created.append((coll, data, {k: Path(v).read_bytes() for k, v in (files or {}).items()}))
        return {"id": "new1", **data}

    def list(self, coll, **kw):
        assert coll == "profile"
        return [self.rec]

    def update(self, coll, rid, data, files=None):
        self.updates.append((coll, rid, data))
        return {"id": rid}


def test_cli_dry_run_writes_nothing(tmp_path):
    card = tmp_path / "card.vcf"
    card.write_text(CARD)
    pb, out = FakePB(OLD), io.StringIO()
    assert main(["profile", "migrate", "--vcard", str(card)], pb=pb, out=out) == 0
    assert pb.updates == []
    text = out.getvalue()
    assert '"identity"' in text and "removed: " in text and "homepage.sidebar.email" in text and "dry run" in text


def test_cli_write_makes_a_pending_edit(tmp_path):
    card = tmp_path / "card.vcf"
    card.write_text(CARD)
    pb = FakePB(OLD)
    assert main(["profile", "migrate", "--write", "--vcard", str(card)], pb=pb, out=io.StringIO()) == 0
    [(coll, rid, data)] = pb.updates
    assert coll == "profile" and rid == "p1" and data["pending"] is True and without_home(data["data"]) == NEW
    # today's vCard photo becomes a pending Media file that the vCard photo pick names
    [(fcoll, fdata, fbytes)] = pb.created
    assert fcoll == "files" and fdata == {"path": "/general/vcard_photo.jpg", "pending": True}
    assert fbytes["file"] == bytes.fromhex("ffd8ff")  # the fixture PHOTO "/9j/" (a JPEG start)
    # a second run refuses: the list is there
    pb.rec["data"] = NEW
    err = io.StringIO()
    assert main(["profile", "migrate", "--vcard", str(card)], pb=pb, out=io.StringIO(), err=err) == 1
    assert "already has a contact list" in err.getvalue()


# ------------------------------------------------------------------ publish


def _plan(data, files=()):
    from htb.publish.run import Plan

    raw = {"profile": [{"id": "p1", "published": {"data": data}}],
           "files": [{"id": f"f{i}", "published": f} for i, f in enumerate(files)]}
    return Plan(raw=raw, ids=set(), changes=[], pb=None)


def test_publish_builds_the_vcard_from_the_release_profile(tmp_path):
    from htb.publish.run import build_vcard

    live = tmp_path / "live"
    (live / "general").mkdir(parents=True)
    (live / "general" / "vcard_photo.jpg").write_bytes(_png(300, 300))
    notes = build_vcard(_plan(NEW, [{"path": "/general/vcard_photo.jpg", "file": "v.jpg"}]), tmp_path / "out", live)
    text = (tmp_path / "out" / "hteza.vcf").read_text()
    assert text.startswith("BEGIN:VCARD\nVERSION:3.0\nFN;CHARSET=UTF-8:Htun Teza\n") and "PHOTO;ENCODING=b;TYPE=JPEG:" in text
    assert any("vcard_photo.jpg: 256 px JPEG" in n for n in notes)


def test_publish_refuses_a_profile_without_the_contact_list(tmp_path):
    from htb.publish.run import build_cv

    with pytest.raises(RuntimeError, match="site profile migrate --write"):
        build_cv(_plan(OLD), tmp_path, fetch=False)


# ------------------------------------------------------------------ migrate-ui (2026-12-07)

import importlib  # noqa: E402

from htb.cli.profile import based_country, migrate_ui, read_phones  # noqa: E402


def _fake_read(numbers):
    table = {"(+66) 0-2201-0833": ("+6622010833", "+66 2 201 0833"), "(+66) 0-2201-1284": ("+6622011284", "+66 2 201 1284")}
    return [{"ok": True, "value": table[n][0], "display": table[n][1], "country": "TH", "type": "landline"} if n in table
            else {"ok": False, "problem": "Not a phone number."} for n in numbers]


def test_migrate_ui_moves_phones_address_and_picks_once():
    new, changes = migrate_ui(NEW, _fake_read)
    by = {c["id"]: c for c in new["contacts"]}
    ph = next(c for c in new["contacts"] if c["kind"] == "phone")
    assert ph["value"] == "+6622010833" and ph["display"] == "+66 2 201 0833"
    ad = next(c for c in new["contacts"] if c["kind"] == "address")
    assert "value" not in ad and ad["parts"] == {"unit": "", "building": "4th Floor, Sukho Place Building", "street": "Sukhothai Road",
                                                  "district": "Dusit", "city": "Bangkok", "postcode": "10300", "country": "Thailand"}
    assert new["picks"]["cv_short"]["same_as_full"] is True
    assert any("cv_short" in c for c in changes) and len(by) == len(NEW["contacts"])
    assert NEW["contacts"][2]["value"] == "(+66) 0-2201-0833"  # the input is not changed
    again, more = migrate_ui(new, _fake_read)
    assert more == [] and again == new


def test_migrate_ui_keeps_a_number_it_cannot_read_and_sorts_picks():
    data = copy.deepcopy(NEW)
    data["contacts"].append({"id": "zz", "kind": "phone", "label": "Home", "value": "call me"})
    data["picks"]["about"]["links"] = list(reversed(data["picks"]["about"]["links"]))
    new, changes = migrate_ui(data, _fake_read)
    assert next(c for c in new["contacts"] if c["id"] == "zz") == {"id": "zz", "kind": "phone", "label": "Home", "value": "call me"}
    assert any("not read" in c for c in changes)
    labels = {c["id"]: c["label"] for c in new["contacts"]}
    assert [labels[i] for i in new["picks"]["about"]["links"]] == ["ORCID", "Google Scholar"]


def test_migrate_ui_output_changes_only_the_phone_text():
    """The owner's output after the move: the CVs and About the same; the vCard TEL shows the display form."""
    new, _ = migrate_ui(NEW, _fake_read)
    for k in ("cv_full", "cv_short"):
        assert C.surface(new, k) == C.surface(NEW, k)
    assert C.surface(new, "about")["links"] == C.surface(NEW, "about")["links"]
    old_lines, new_lines = V.vcard_text(NEW, "", "R").split("\n"), V.vcard_text(new, "", "R").split("\n")
    diff = [(a, b) for a, b in zip(old_lines, new_lines) if a != b]
    assert diff == [("TEL;TYPE=WORK,VOICE:(+66) 0-2201-0833", "TEL;TYPE=WORK,VOICE:+66 2 201 0833"),
                    ("TEL;TYPE=WORK,FAX:(+66) 0-2201-1284", "TEL;TYPE=WORK,FAX:+66 2 201 1284")]
    ph = next(c for c in C.contacts_of(new) if c["kind"] == "phone")
    assert C.tel_href(ph) == "tel:+6622010833" and C.shown_value(ph) == "+66 2 201 0833"


def test_cv_phone_shows_display_linked_tel():
    B = importlib.import_module("htb.cvpdf.build")
    site = B._load_site(FIX)
    new, _ = migrate_ui(site["profile"], _fake_read)
    new["picks"]["cv_full"]["phone"] = next(c["id"] for c in new["contacts"] if c["kind"] == "phone")
    cv = B._cv_dict(site | {"profile": new})
    assert B._contact(cv, "cv_full", False)[0] == "+66 2 201 0833"
    assert B._contact(cv, "cv_full", True)[0] == '<a href="tel:+6622010833">+66 2 201 0833</a>'
    assert B._contact(cv, "cv_short", False)[0] == "+66 2 201 0833"  # the One-page CV follows the full CV


def test_read_phones_by_the_admin_rules():
    import shutil

    if not shutil.which("node") and not list(Path.home().glob(".config/nvm/versions/node/*/bin/node")):
        pytest.skip("no node")
    if not (ROOT / "admin" / "node_modules" / "libphonenumber-js").exists():
        pytest.skip("admin/node_modules has no libphonenumber-js")
    got = read_phones(["(+66) 0-2201-0833", "02-201-0833", "+66 2 201 0833", "02-201-08"], "TH")
    assert [g.get("value") for g in got[:3]] == ["+6622010833"] * 3
    assert got[0]["display"] == "+66 2 201 0833" and got[0]["type"] == "landline"
    assert got[3]["ok"] is False
    assert based_country({"based_in": {"zone": "Europe/Oslo"}}) == "NO"
    assert based_country(None) == "TH"


# ------------------------------------------------------------------ migrate-tile (Contact tile, 2026-12-07)

from htb.cli.profile import migrate_tile  # noqa: E402

# the live record's list on 2026-12-07 (work email, work phone, work address, the work site), on the fixture list
LIVE_TILE = ["em1", "ph1", "ad1", "ln5"]


def _with_tile(tile):
    data = copy.deepcopy(NEW)
    data["picks"]["tile"] = tile
    return data


def test_tile_pick_reads_both_forms():
    want = {"email": "em1", "phone": "ph1", "address": "ad1", "links": ["ln5"]}
    assert C.picks_of(_with_tile(LIVE_TILE))["tile"] == want
    assert C.picks_of(_with_tile(want))["tile"] == want
    assert C.picks_of(_with_tile(None))["tile"] == {"email": "", "phone": "", "address": "", "links": []}
    gone = _with_tile({"email": "zz", "phone": "", "address": "", "links": ["yy"]})
    assert C.missing_picks(gone) == [("tile.email", "zz"), ("tile.links", "yy")]


def test_migrate_tile_by_kind_once():
    new, changes = migrate_tile(_with_tile(LIVE_TILE))
    assert new["picks"]["tile"] == {"email": "em1", "phone": "ph1", "address": "ad1", "links": ["ln5"]}
    assert changes == ['picks.tile ["em1", "ph1", "ad1", "ln5"] -> {"email": "em1", "phone": "ph1", "address": "ad1", "links": ["ln5"]}']
    assert {k: v for k, v in new.items() if k != "picks"} == {k: v for k, v in NEW.items() if k != "picks"}
    again, more = migrate_tile(new)
    assert more == [] and again == new


def test_migrate_tile_drops_what_has_no_slot_and_sorts_links():
    new, changes = migrate_tile(_with_tile(["ln6", "em2", "fx1", "em1", "gone", "ln1"]))
    assert new["picks"]["tile"] == {"email": "em2", "phone": "", "address": "", "links": ["ln1", "ln6"]}
    assert "dropped fx1: a fax" in changes and "dropped em1: a second email" in changes and "dropped gone: not in the contact list" in changes


def test_cli_migrate_tile_dry_run_and_write():
    pb, out = FakePB(_with_tile(LIVE_TILE)), io.StringIO()
    assert main(["profile", "migrate-tile"], pb=pb, out=out) == 0
    assert pb.updates == [] and "dry run" in out.getvalue() and "address  ad1" in out.getvalue()
    assert main(["profile", "migrate-tile", "--write"], pb=pb, out=io.StringIO()) == 0
    [(coll, rid, data)] = pb.updates
    assert coll == "profile" and rid == "p1" and data["pending"] is True
    assert data["data"]["picks"]["tile"] == {"email": "em1", "phone": "ph1", "address": "ad1", "links": ["ln5"]}
    pb.rec["data"] = data["data"]
    out = io.StringIO()
    assert main(["profile", "migrate-tile", "--write"], pb=pb, out=out) == 0
    assert "nothing to move" in out.getvalue() and len(pb.updates) == 1


def test_migrate_ui_leaves_the_new_tile_pick():
    data = _with_tile({"email": "em1", "phone": "", "address": "", "links": ["ln6", "ln1"]})
    new, changes = migrate_ui(data, _fake_read)
    assert new["picks"]["tile"] == data["picks"]["tile"] and not any("picks.tile" in c for c in changes)
