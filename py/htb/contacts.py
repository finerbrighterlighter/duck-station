"""The owner's identity and contact list (decisions.md "Profile: one source for identity and
contacts", 2026-12-07). The Python twin of web/src/lib/contacts.ts, for the CV PDFs and
`site profile migrate`; both read the rules from web/src/lib/contacts.json.

    profile.data.identity  {name, nickname, gender, photo, job_title, department, faculty, affiliation}
    profile.data.contacts  [{id, kind, label, value, display?, href?, parts?}]   (list order = display order)
    profile.data.picks     {cv_full, cv_short, about: {email, phone, links}, vcard: [id], vcard_photo,
                            tile: {email, phone, address, links: [id]}}

Contact tile (2026-12-07, docs/plans/done/2026-12-07-contact-tile.md): `picks.tile` picks one entry per kind
and links in list order. The older list of ids reads by kind (tile_pick_of); `site profile migrate-tile`
writes the new form.

A pick whose entry is gone, or whose value is empty, is skipped. One data-entry system (2026-12-07,
docs/plans/done/2026-12-07-settings-ui.md): a phone or fax shows `display` (else `value`) and links
tel:+`value` (E.164); an address has `parts` (address_parts: an older one-text address still reads);
picks are sets, shown in list order; cv_short.same_as_full uses the full CV's picks. Python only reads
the stored fields: no phone library here.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any
from urllib.parse import quote

RULES_FILE = Path(__file__).resolve().parents[2] / "web" / "src" / "lib" / "contacts.json"
RULES: dict[str, Any] = json.loads(RULES_FILE.read_text(encoding="utf-8"))
KINDS = [k["kind"] for k in RULES["kinds"]]
SURFACES = [s["key"] for s in RULES["surfaces"]]
IDENTITY_KEYS = ["name", "nickname", "gender", "photo", "job_title", "department", "faculty", "affiliation"]

_SCHEME = re.compile(r"^[a-z][a-z0-9+.-]*://", re.I)
_HOST = re.compile(r"^[^\s/]+\.[a-z]{2,}(/\S*)?$", re.I)


def _s(v: Any) -> str:
    return "" if v is None else str(v)


def identity_of(profile: dict | None) -> dict[str, str]:
    raw = (profile or {}).get("identity") or {}
    return {k: _s(raw.get(k)).strip() for k in IDENTITY_KEYS}


ADDRESS_KEYS = ["unit", "building", "street", "district", "city", "postcode", "country"]


def address_parts(c: dict) -> dict[str, str]:
    """The parts of an address entry: stored `parts`, else the older one-text form (one part per line)."""
    if isinstance(c.get("parts"), dict):
        return {k: _s(c["parts"].get(k)).strip() for k in ADDRESS_KEYS}
    lines = [ln.strip() for ln in _s(c.get("value")).splitlines()]
    while len(lines) > 7 and lines[-1] == "":
        lines.pop()
    empty = dict.fromkeys(ADDRESS_KEYS, "")
    if len(lines) != 7:
        return {**empty, "street": ", ".join(x for x in lines if x)}
    box, ext, street, loc, region, postcode, country = lines
    return {"unit": "", "building": ", ".join(x for x in (box, ext) if x), "street": street, "district": loc,
            "city": region, "postcode": postcode, "country": country}


def address_text(a: dict) -> str:
    """One line: floor or room, building, street, district, city and postcode, country."""
    city = " ".join(x for x in (a["city"], a["postcode"]) if x)
    return ", ".join(x for x in (a.get("unit", ""), a["building"], a["street"], a["district"], city, a["country"]) if x)


def shown_value(c: dict) -> str:
    """What a reader shows: a phone's display, an address joined, else the value."""
    return (c.get("display") or c["value"]) if c["kind"] in ("phone", "fax") else c["value"]


def contacts_of(profile: dict | None) -> list[dict[str, Any]]:
    out = []
    for c in (profile or {}).get("contacts") or []:
        if not isinstance(c, dict) or not _s(c.get("id")) or c.get("kind") not in KINDS:
            continue
        e: dict[str, Any] = {"id": _s(c["id"]), "kind": c["kind"], "label": _s(c.get("label")).strip()}
        if c["kind"] == "address":
            parts = address_parts(c)
            e.update(value=address_text(parts), parts=parts)
        else:
            e["value"] = _s(c.get("value")).strip()
            if c["kind"] in ("phone", "fax") and _s(c.get("display")).strip():
                e["display"] = _s(c["display"]).strip()
            if _s(c.get("href")).strip():
                e["href"] = _s(c["href"]).strip()
        out.append(e)
    return out


def picks_of(profile: dict | None) -> dict[str, Any]:
    raw = (profile or {}).get("picks") or {}

    def one(p: Any) -> dict[str, Any]:
        p = p if isinstance(p, dict) else {}
        out = {"email": _s(p.get("email")), "phone": _s(p.get("phone")),
               "links": [_s(x) for x in p.get("links") or [] if _s(x)]}
        if p.get("same_as_full") is True:
            out["same_as_full"] = True
        return out

    ids = lambda v: [_s(x) for x in v or [] if _s(x)]  # noqa: E731
    return {**{k: one(raw.get(k)) for k in SURFACES}, "vcard": ids(raw.get("vcard")),
            "vcard_photo": _s(raw.get("vcard_photo")).strip(), "tile": tile_pick_of(raw.get("tile"), profile)}


def tile_pick_of(v: Any, profile: dict | None) -> dict[str, Any]:
    """{email, phone, address, links} of the Contact tile; an older list of ids reads by kind (the first
    email, phone and address of the list, every link). Same rule as web/src/lib/contacts.ts tilePickOf."""
    if isinstance(v, list):
        kind = {_s(c.get("id")): _s(c.get("kind")) for c in (profile or {}).get("contacts") or [] if isinstance(c, dict)}
        ids = [_s(x) for x in v if _s(x)]
        first = lambda k: next((i for i in ids if kind.get(i) == k), "")  # noqa: E731
        return {"email": first("email"), "phone": first("phone"), "address": first("address"),
                "links": [i for i in ids if kind.get(i) == "link"]}
    p = v if isinstance(v, dict) else {}
    return {"email": _s(p.get("email")), "phone": _s(p.get("phone")), "address": _s(p.get("address")),
            "links": [_s(x) for x in p.get("links") or [] if _s(x)]}


def is_web_address(v: str) -> bool:
    return bool(_SCHEME.match(v) or _HOST.match(v))


def link_href(c: dict) -> str:
    """The stored href; else an id link (ORCID, Google Scholar) by label; else the value as a URL."""
    if c.get("href"):
        return c["href"]
    v = _s(c.get("value")).strip()
    if not v:
        return ""
    if not is_web_address(v):
        for r in RULES["id_links"]:
            if r["label"].lower() == _s(c.get("label")).strip().lower():
                return r["href"].replace("{value}", quote(v, safe=""))
    return v if _SCHEME.match(v) else f"https://{v}"


def resolve(profile: dict | None, ids: list[str]) -> list[dict]:
    """The entries of `ids` in list order (a pick is a set); a missing id or an empty value is skipped."""
    want = set(ids)
    return [c for c in contacts_of(profile) if c["id"] in want and c["value"]]


def pick_of(picks: dict, key: str) -> dict:
    """The pick a surface uses: the One-page CV with "Same as the full CV" uses the full CV's."""
    return picks["cv_full"] if key == "cv_short" and picks["cv_short"].get("same_as_full") else picks[key]


def tel_href(c: dict) -> str:
    """tel: + the E.164 value (only + and digits)."""
    return "tel:" + re.sub(r"[^\d+]", "", c["value"])


def surface(profile: dict | None, key: str) -> dict[str, Any]:
    """{email: entry|None, phone: entry|None, links: [entry]} of a surface (cv_full, cv_short, about)."""
    p = pick_of(picks_of(profile), key)
    first = lambda i: (resolve(profile, [i]) or [None])[0] if i else None  # noqa: E731
    return {"email": first(p["email"]), "phone": first(p["phone"]), "links": resolve(profile, p["links"])}


def missing_picks(profile: dict | None) -> list[tuple[str, str]]:
    """Picks that name an entry not in the list: [(path, id)], e.g. ("cv_full.email", "x1")."""
    have = {c["id"] for c in contacts_of(profile)}
    p = picks_of(profile)
    out = []
    for s in SURFACES:
        if s == "cv_short" and p["cv_short"].get("same_as_full"):
            continue  # it uses the full CV's picks
        for part in ("email", "phone"):
            if p[s][part] and p[s][part] not in have:
                out.append((f"{s}.{part}", p[s][part]))
        out += [(f"{s}.links", i) for i in p[s]["links"] if i not in have]
    out += [("vcard", i) for i in p["vcard"] if i not in have]
    for part in ("email", "phone", "address"):
        if p["tile"][part] and p["tile"][part] not in have:
            out.append((f"tile.{part}", p["tile"][part]))
    out += [("tile.links", i) for i in p["tile"]["links"] if i not in have]
    return out
