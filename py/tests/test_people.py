"""People model (htb.people), without PocketBase."""

from __future__ import annotations

from htb.people import aff_key, match_affiliation

RAMA = "Department of Clinical Epidemiology and Biostatistics, Faculty of Medicine Ramathibodi Hospital, Mahidol University, Bangkok, Thailand"
CHULA = "Research Affairs, Faculty of Medicine, Chulalongkorn University, Bangkok, Thailand"


def test_aff_key_same_rules_as_people_ts():
    assert aff_key(RAMA) == "rama"
    assert aff_key(CHULA) == "chula"
    assert aff_key("King Chulalongkorn Memorial Hospital, Bangkok, Thailand") == "kcmh"
    assert aff_key("Faculty of Medicine, Khon Kaen University, Khon Kaen, Thailand") == "khon-kaen"
    assert aff_key("Chulalongkorn University", ["chula"]) == "chula-2"


def test_match_affiliation():
    affs = [{"key": "rama", "text": RAMA}, {"key": "chula", "text": CHULA}]
    assert match_affiliation("Chulalongkorn University", affs) == ("chula", False)
    assert match_affiliation(RAMA + ".", affs) == ("rama", True)
    assert match_affiliation("Hunter Medical Research Institute, Newcastle, Australia", affs) == (None, False)
