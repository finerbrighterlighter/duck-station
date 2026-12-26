"""Dated roles (decisions.md "Dated roles", 2026-12-18; OPEN #15). The Python twin of
web/src/lib/dated-profile.ts: the profile data that the site shows at an instant. The CV PDFs, the CV
Markdown and the vCard (htb.publish.run build_cv, build_vcard) read this result, never the saved data.

    profile.data.dated  [{id, from: "YYYY-MM-DD", note?, identity?: {partial identity}, picks?: {partial picks}}]

    profile_at(profile, settings, at)   the resolved profile data (no entry applies: the same dict)
    active_dated(profile, settings, at) the ids of the entries that apply at `at`, in the order they apply
    dated_problems(profile)             {index: [text]} (the admin and `site profile dated` show them)

The rules are those of the TypeScript file; the shared cases are py/tests/fixtures/dated_profile_cases.json.
The date is the date in the zone where the owner is based at `at` (htb.now_common.place_at, the Based in
rule); entries whose `from` is on or before it apply in date order. identity keys replace; an object
output of picks (cv_full, cv_short, about, tile) takes the entry's keys over the saved ones; a list or a
text replaces. An entry with a problem is left out; a pick of a contact not in the list only warns.
"""

from __future__ import annotations

import re
from datetime import datetime
from typing import Any

from htb.contacts import IDENTITY_KEYS, tile_pick_of
from htb.now_common import day_in, place_at

PICK_KEYS = ("cv_full", "cv_short", "about", "tile", "vcard", "vcard_photo", "vcard_photo_crop")
MISSING = "Not in the contact list: "
_YMD = re.compile(r"\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])")


def _raw(profile: dict | None) -> list:
    d = (profile or {}).get("dated")
    return d if isinstance(d, list) else []


def pick_ids(picks: dict) -> list[str]:
    """The contact ids that a partial picks value names (emails, phones, addresses, links, the vCard list)."""
    ids: list[str] = []
    for k, v in picks.items():
        if k == "vcard" and isinstance(v, list):
            ids += [str(x) for x in v]
        elif k in ("cv_full", "cv_short", "about", "tile") and isinstance(v, dict):
            ids += [v[p] for p in ("email", "phone", "address") if isinstance(v.get(p), str) and v[p]]
            if isinstance(v.get("links"), list):
                ids += [str(x) for x in v["links"]]
    return list(dict.fromkeys(i for i in ids if i))


def dated_problems(profile: dict | None) -> dict[int, list[str]]:
    """What is wrong with each saved entry, by its place in the list; {} when all are fine."""
    out: dict[int, list[str]] = {}
    seen: set[str] = set()
    have = {str(c.get("id") or "") for c in (profile or {}).get("contacts") or [] if isinstance(c, dict)}
    for i, e in enumerate(_raw(profile)):
        if not isinstance(e, dict):
            out[i] = ["The change is not an object."]
            continue
        p: list[str] = []
        eid = e["id"].strip() if isinstance(e.get("id"), str) else ""
        if not eid:
            p.append("The change has no ID.")
        elif eid in seen:
            p.append(f"A second change has the ID “{eid}”.")
        seen.add(eid)
        if not _YMD.fullmatch(str(e.get("from") or "")):
            p.append("Write the start date as YYYY-MM-DD.")
        ident = e.get("identity")
        if ident is not None and not isinstance(ident, dict):
            p.append("identity is not an object.")
        for k, v in (ident if isinstance(ident, dict) else {}).items():
            if k not in IDENTITY_KEYS:
                p.append(f"identity.{k} is not a profile field.")
            elif not isinstance(v, str):
                p.append(f"identity.{k} is not a text.")
        picks = e.get("picks")
        if picks is not None and not isinstance(picks, dict):
            p.append("picks is not an object.")
        p += [f"picks.{k} is not an output." for k in (picks if isinstance(picks, dict) else {}) if k not in PICK_KEYS]
        if p:
            out[i] = p
        missing = [x for x in pick_ids(picks if isinstance(picks, dict) else {}) if x not in have]
        if missing:
            out.setdefault(i, []).append(MISSING + ", ".join(missing) + ".")
    return out


def dated_of(profile: dict | None) -> list[dict]:
    """The entries that apply on some date: no problem that leaves them out, in date order (stable)."""
    probs = dated_problems(profile)
    keep = [{**e, "id": e["id"].strip()} for i, e in enumerate(_raw(profile))
            if not any(not x.startswith(MISSING) for x in probs.get(i, []))]
    return sorted(keep, key=lambda e: e["from"])


def dated_day(settings: dict | None, at: datetime) -> str:
    """The date that the dated entries use at instant `at`: the date where the owner is based then."""
    return day_in(at, place_at((settings or {}).get("based_in") or {}, at)["zone"])


def active_dated(profile: dict | None, settings: dict | None, at: datetime) -> list[str]:
    day = dated_day(settings, at)
    return [e["id"] for e in dated_of(profile) if e["from"] <= day]


def apply_dated(profile: dict | None, ids: list[str]) -> dict:
    """The profile data with the entries `ids` applied in date order."""
    base = profile or {}
    want = set(ids)
    entries = [e for e in dated_of(base) if e["id"] in want]
    if not entries:
        return base
    identity = dict(base.get("identity") or {}) if isinstance(base.get("identity"), dict) else {}
    picks = dict(base.get("picks") or {}) if isinstance(base.get("picks"), dict) else {}
    for e in entries:
        if isinstance(e.get("identity"), dict):
            identity.update(e["identity"])
        for k, v in (e.get("picks") if isinstance(e.get("picks"), dict) else {}).items():
            old = tile_pick_of(picks["tile"], base) if k == "tile" and isinstance(picks.get("tile"), list) else picks.get(k)
            picks[k] = {**old, **v} if isinstance(old, dict) and isinstance(v, dict) and k != "vcard_photo_crop" else v
    return {**base, "identity": identity, "picks": picks}


def profile_at(profile: dict | None, settings: dict | None, at: datetime) -> dict:
    """The profile data that the site shows at instant `at` (settings: the settings data, for Based in)."""
    return apply_dated(profile, active_dated(profile, settings, at))
