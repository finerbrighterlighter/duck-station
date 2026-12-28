"""site profile migrate [--dry-run | --write] [--vcard FILE|URL]
site profile migrate-ui [--dry-run | --write]
site profile migrate-tile [--dry-run | --write]
site profile dated list | set | remove   (dated roles, 2026-12-18: htb.cli.profile_dated)

Moves the owner's identity and contacts to one place in the profile record (decisions.md
"Profile: one source for identity and contacts", 2026-12-07; docs/plans/done/2026-12-07-profile-contacts.md):

    profile.data.identity, profile.data.contacts, profile.data.picks

Sources: `homepage.sidebar` (name, job title, faculty, university, avatar, email, phone,
ORCID, Scholar, work site), `cv` (contact, show_phone_number, header) and today's hand-made
vCard (nickname, gender, department, fax, address, its links). Every pick starts as what the
surface shows today. The old fields go (`homepage.sidebar` and `homepage_mm.sidebar` keep
city, location, area, the CV and vCard paths; the Burmese sidebar keeps its name and job title).
Today's vCard photo is another picture than the site's profile photo: --write uploads it as the
Media file /general/vcard_photo.jpg (new, pending) and the vCard photo pick names it.

--dry-run (the default) prints the result. --write saves it as a pending edit (htb.cli.common.write);
it changes the site at the next publish.

`migrate-ui` (one data-entry system, 2026-12-07, docs/plans/done/2026-12-07-settings-ui.md) moves the
contacts to the shape of the new Contacts tab, once:

    phone, fax   value "(+66) 0-2201-0833" -> value "+6622010833" (E.164) and display "+66 2 201 0833",
                 read by the admin's rules (admin/scripts/read-phones.ts, libphonenumber-js) with the
                 country of Based in; a number it cannot read stays as it is (a note says so)
    address      the one text (one part per line) -> parts {unit, building, street, district, city, postcode, country}
    picks        sets: the links, the vCard and the tile picks in list order
    cv_short     same_as_full: true when it picks the same as the full CV

A second run finds nothing to move.

`migrate-tile` (Contact tile, 2026-12-07, docs/plans/done/2026-12-07-contact-tile.md) turns `picks.tile`
from a list of ids into one pick per kind, once:

    ["em1", "ph1", "ad1", "ln2"]  ->  {"email": "em1", "phone": "ph1", "address": "ad1", "links": ["ln2"]}

by the kind of each entry in the list: the first email, phone and address, and every link in list
order. An id that is not in the list, a fax, or a second email, phone or address is dropped (a note
names it). A second run finds nothing to move.
"""

from __future__ import annotations

import copy
import json
import re
from pathlib import Path
from typing import Any

from htb.contacts import link_href

from .common import CLIError, write

VCARD_URL = "https://htunteza.com/general/hteza.vcf"
# today's vCard photo (another picture than the site's profile.webp) becomes a Media file, so the
# made vCard keeps it (owner, 2026-12-07: the same image by default)
VCARD_PHOTO_PATH = "/general/vcard_photo.jpg"
SIDEBAR_OLD = ["email", "phone", "orcid", "scholar_profile", "job_title", "faculty", "university",
               "website", "websitename", "name", "avatar"]
# the Burmese home page keeps its own name and job title (web/src/templates/index.astro, admin "Burmese home page")
SIDEBAR_MM_OLD = [k for k in SIDEBAR_OLD if k not in ("name", "job_title")]


def register(sub) -> None:
    p = sub.add_parser("profile", help="the owner's profile record")
    s = p.add_subparsers(dest="action", required=True)
    m = s.add_parser("migrate", help="move identity and contacts to profile.data.identity, contacts, picks")
    g = m.add_mutually_exclusive_group()
    g.add_argument("--dry-run", action="store_true", help="print the result (the default)")
    g.add_argument("--write", action="store_true", help="save the result as a pending edit")
    m.add_argument("--vcard", default=VCARD_URL, help=f"today's vCard, a file or a URL (default {VCARD_URL})")
    m.set_defaults(func=cmd_migrate)
    u = s.add_parser("migrate-ui", help="phones to E.164 + display, address parts, picks as sets (2026-12-07)")
    g = u.add_mutually_exclusive_group()
    g.add_argument("--dry-run", action="store_true", help="print the result (the default)")
    g.add_argument("--write", action="store_true", help="save the result as a pending edit")
    u.set_defaults(func=cmd_migrate_ui)
    t = s.add_parser("migrate-tile", help="picks.tile: a list of ids -> one email, phone, address and links (2026-12-07)")
    g = t.add_mutually_exclusive_group()
    g.add_argument("--dry-run", action="store_true", help="print the result (the default)")
    g.add_argument("--write", action="store_true", help="save the result as a pending edit")
    t.set_defaults(func=cmd_migrate_tile)
    from .profile_dated import register as register_dated  # site profile dated (dated roles, 2026-12-18)

    register_dated(s)


# ------------------------------------------------------------------ vCard reading


def _unescape(s: str) -> str:
    return re.sub(r"\\([\\,;nN])", lambda m: "\n" if m.group(1) in "nN" else m.group(1), s)


def _split(s: str, sep: str) -> list[str]:
    """Split at `sep` that is not escaped."""
    return [_unescape(x) for x in re.split(rf"(?<!\\){re.escape(sep)}", s)]


def parse_vcard(text: str) -> list[tuple[str, dict[str, str], str]]:
    """[(NAME, {param: value}, raw value)], folded lines joined."""
    lines: list[str] = []
    for raw in text.replace("\r\n", "\n").split("\n"):
        if raw[:1] in (" ", "\t") and lines:
            lines[-1] += raw[1:]
        elif raw:
            lines.append(raw)
    out = []
    for ln in lines:
        head, _, value = ln.partition(":")
        name, *params = head.split(";")
        ps: dict[str, str] = {}
        for p in params:
            k, _, v = p.partition("=")
            ps[k.upper()] = v.upper() if v else k.upper()
        out.append((name.upper(), ps, value))
    return out


def _types(ps: dict[str, str]) -> set[str]:
    return set((ps.get("TYPE") or "").split(",")) - {""}


def _label(types: set[str], default: str = "") -> str:
    return "Work" if "WORK" in types else "Personal" if "HOME" in types else default


# ------------------------------------------------------------------ the move


def migrate(data: dict, vcard_text: str | None) -> tuple[dict, list[str]]:
    """The new profile data (a copy) and notes for the owner."""
    data = copy.deepcopy(data or {})
    notes: list[str] = []
    home = data.get("homepage") or {}
    side = home.get("sidebar") or {}
    cv = data.get("cv") or {}
    contact = cv.get("contact") or {}
    card = parse_vcard(vcard_text) if vcard_text else []
    if not card:
        notes.append("no vCard read: nickname, gender, department, fax, address and the vCard links stay empty")

    def first(name: str) -> tuple[dict[str, str], str] | None:
        return next(((ps, v) for n, ps, v in card if n == name), None)

    identity = {
        "name": side.get("name") or (cv.get("header") or {}).get("name") or "",
        "nickname": _unescape(first("NICKNAME")[1]) if first("NICKNAME") else "",
        "gender": first("GENDER")[1].strip() if first("GENDER") else "",
        "photo": side.get("avatar") or "",
        "job_title": side.get("job_title") or (_unescape(first("ROLE")[1]) if first("ROLE") else ""),
        "department": "",
        "faculty": side.get("faculty") or "",
        "affiliation": side.get("university") or (_unescape(first("ORG")[1]) if first("ORG") else ""),
    }
    if first("TITLE"):
        title = _unescape(first("TITLE")[1]).strip()
        fac = identity["faculty"]
        identity["department"] = title[: -len(fac)].rstrip(", ").strip() if fac and title.endswith(fac) else title
        if not (fac and title.endswith(fac)):
            notes.append(f"vCard TITLE does not end with the faculty; department = the whole TITLE: {title!r}")

    contacts: list[dict[str, str]] = []
    counters: dict[str, int] = {}
    prefix = {"email": "em", "phone": "ph", "fax": "fx", "address": "ad", "link": "ln"}

    def add(kind: str, label: str, value: str, href: str = "") -> str:
        value = (value or "").strip()
        if not value:
            return ""
        for c in contacts:
            if c["kind"] == kind and c["value"] == value and (kind != "link" or link_href(c) == (href or link_href({"label": label, "value": value}))):
                return c["id"]
        counters[kind] = counters.get(kind, 0) + 1
        e = {"id": f"{prefix[kind]}{counters[kind]}", "kind": kind, "label": label, "value": value}
        if kind == "link" and href and href != link_href({"label": label, "value": value}):
            e["href"] = href
        contacts.append(e)
        return e["id"]

    def bare(url: str) -> str:
        return re.sub(r"^https?://", "", url).rstrip("/")

    # emails and phones of the site and the CV
    work_email = add("email", "Work", side.get("email", ""))
    cv_email = add("email", "Personal" if contact.get("email") != side.get("email") else "Work", contact.get("email", ""))
    work_phone = add("phone", "Work", side.get("phone", ""))
    cv_phone = ""
    if re.search(r"x{3}", contact.get("phone") or "", re.I):
        notes.append(f"CV phone {contact['phone']!r} is a placeholder: not moved")
    else:
        cv_phone = add("phone", "Personal" if contact.get("phone") != side.get("phone") else "Work", contact.get("phone", ""))
    # vCard emails, phones, fax, address (the vCard order is kept for the vCard pick)
    vcard_ids: list[str] = []
    for n, ps, v in card:
        t = _types(ps)
        if n == "EMAIL":
            vcard_ids.append(add("email", _label(t, "Personal"), v))
        elif n == "TEL":
            vcard_ids.append(add("fax" if "FAX" in t else "phone", _label(t), v))
        elif n == "ADR":
            vcard_ids.append(add("address", _label(t), "\n".join(x.strip() for x in _split(v, ";"))))
    # links: the site, the work site (as the site shows it), ORCID, Scholar, then the vCard's
    site_url = contact.get("website") or ""
    website = add("link", "Website", bare(site_url), site_url.rstrip("/")) if site_url else ""
    work_site = ""
    if side.get("website"):
        w = side["website"]
        work_site = add("link", "Work site", side.get("websitename") or bare(w), w if re.match(r"^https?://", w) else f"https://{w}")
    orcid = add("link", "ORCID", side.get("orcid", ""))
    scholar = add("link", "Google Scholar", side.get("scholar_profile", ""))
    for n, ps, v in card:
        if n == "URL":
            label = "Work site" if "WORK" in _types(ps) else "Website"
            vcard_ids.append(add("link", label, bare(v), v))
        elif n == "X-SOCIALPROFILE":
            kind = (ps.get("TYPE") or "").lower()
            vcard_ids.append(add("link", {"linkedin": "LinkedIn", "github": "GitHub"}.get(kind, kind.title() or "Profile"), bare(v), v))
    vcard_ids = [i for i in dict.fromkeys(vcard_ids) if i]

    show_phone = bool(cv.get("show_phone_number", True))
    cv_pick = {"email": cv_email, "phone": cv_phone if show_phone else "", "links": [i for i in (website, orcid) if i]}
    picks = {
        "cv_full": cv_pick,
        "cv_short": copy.deepcopy(cv_pick),
        # About: what its JSON-LD shows today (sameAs ORCID and Scholar); the doc page asks by this email
        "about": {"email": work_email, "phone": work_phone, "links": [i for i in (orcid, scholar) if i]},
        "vcard": vcard_ids,
        "vcard_photo": VCARD_PHOTO_PATH if first("PHOTO") else "",
        "tile": [i for i in (work_email, work_phone) if i],
    }
    if work_site:
        notes.append(f"the work site entry {work_site} is in the list; no surface shows it today, so nothing picks it")

    # the old fields go
    for k in SIDEBAR_OLD:
        side.pop(k, None)
    mm_side = (data.get("homepage_mm") or {}).get("sidebar")
    if isinstance(mm_side, dict):
        for k in SIDEBAR_MM_OLD:
            mm_side.pop(k, None)
    for k in ("contact", "show_phone_number", "header"):
        cv.pop(k, None)
    data["identity"], data["contacts"], data["picks"] = identity, contacts, picks
    return data, notes


def vcard_photo(vcard_text: str) -> bytes | None:
    """The PHOTO bytes of a vCard (base64), or None."""
    import base64

    ph = next((v for n, ps, v in parse_vcard(vcard_text) if n == "PHOTO" and ps.get("ENCODING") in ("B", "BASE64")), "")
    try:
        return base64.b64decode(ph, validate=True) if ph else None
    except ValueError:
        return None


def read_vcard(where: str) -> str:
    if re.match(r"^https?://", where):
        import httpx

        r = httpx.get(where, timeout=20, follow_redirects=True)
        if r.status_code != 200:
            raise CLIError(f"could not read the vCard at {where}: HTTP {r.status_code}")
        return r.text
    p = Path(where)
    if not p.is_file():
        raise CLIError(f"no vCard file {where}")
    return p.read_text(encoding="utf-8")


def summary(data: dict) -> dict[str, Any]:
    return {k: data.get(k) for k in ("identity", "contacts", "picks")}


def cmd_migrate(pb, args, out) -> None:
    recs = pb.list("profile")
    if not recs:
        raise CLIError("no profile record")
    rec = recs[0]
    if (rec.get("data") or {}).get("contacts") is not None:
        raise CLIError("the profile already has a contact list: nothing to move")
    card = read_vcard(args.vcard)
    new, notes = migrate(rec.get("data") or {}, card)
    photo = vcard_photo(card) if new["picks"]["vcard_photo"] else None
    if new["picks"]["vcard_photo"] and photo is None:
        new["picks"]["vcard_photo"] = ""
        notes.append("the vCard PHOTO cannot be read: the vCard uses identity.photo")
    elif photo is not None:
        notes.append(f"today's vCard photo ({len(photo)} B) becomes the Media file {VCARD_PHOTO_PATH} (new, pending)")
    out.write(json.dumps(summary(new), ensure_ascii=False, indent=1) + "\n")
    gone = sorted(set(_paths(rec.get("data") or {})) - set(_paths(new)))
    out.write("removed: " + (", ".join(gone) or "nothing") + "\n")
    for n in notes:
        out.write(f"note: {n}\n")
    if args.write:
        if photo is not None:
            if pb.find_one("files", f'path = "{VCARD_PHOTO_PATH}"') is None:
                import tempfile

                with tempfile.TemporaryDirectory() as tmp:
                    f = Path(tmp) / "vcard_photo.jpg"
                    f.write_bytes(photo)
                    write(pb, "files", None, {"path": VCARD_PHOTO_PATH}, files={"file": f})
                out.write(f"pending file {VCARD_PHOTO_PATH}\n")
            else:
                out.write(f"{VCARD_PHOTO_PATH} is in Media already: not uploaded again\n")
        write(pb, "profile", rec["id"], {"data": new})
        out.write(f"pending profile {rec['id']}: identity, contacts, picks (publish to apply)\n")
    else:
        out.write("dry run: nothing saved (--write saves it as a pending edit)\n")


def _paths(d: Any, pre: str = "") -> list[str]:
    """Leaf-ish paths of the sidebar and cv groups (what --write removes)."""
    out = []
    for top in ("homepage.sidebar", "homepage_mm.sidebar", "cv"):
        node = d
        for part in top.split("."):
            node = (node or {}).get(part) if isinstance(node, dict) else None
        if isinstance(node, dict):
            out += [f"{top}.{k}" for k in node]
    return out


# ------------------------------------------------------------------ migrate-ui (2026-12-07)

READ_PHONES = Path(__file__).resolve().parents[3] / "admin" / "scripts" / "read-phones.ts"
CALENDARS = Path(__file__).resolve().parents[3] / "web" / "src" / "lib" / "holiday-calendars.json"


def _node() -> str:
    import shutil

    found = shutil.which("node")
    if found:
        return found
    nvm = sorted(Path.home().glob(".config/nvm/versions/node/*/bin/node"))
    if nvm:
        return str(nvm[-1])
    raise CLIError("node is missing: migrate-ui reads the phone numbers with the admin's rules")


def read_phones(numbers: list[str], country: str) -> list[dict]:
    """[{ok, value, display, country, type} | {ok: False, problem}] by admin/scripts/read-phones.ts."""
    import subprocess

    if not numbers:
        return []
    p = subprocess.run([_node(), str(READ_PHONES)], input=json.dumps({"country": country, "numbers": numbers}),
                       capture_output=True, text=True, timeout=60, cwd=READ_PHONES.parents[1])
    if p.returncode != 0:
        raise CLIError(f"could not read the phone numbers: {p.stderr.strip()[-300:]}")
    return json.loads(p.stdout)


def based_country(settings_data: dict | None, now: Any = None) -> str:
    """The country (ISO code) of where the owner is based now: settings.data.based_in, the holiday table."""
    from datetime import datetime, timezone

    from htb.now_common import place_at

    based = (settings_data or {}).get("based_in") or {"zone": "Asia/Bangkok"}
    zone = place_at(based, now or datetime.now(timezone.utc))["zone"]
    return (json.loads(CALENDARS.read_text(encoding="utf-8")).get(zone) or {}).get("country", "")


def migrate_ui(data: dict, read: Any) -> tuple[dict, list[str]]:
    """The profile data in the 2026-12-07 contact shape (a copy) and the changes, one line each.
    `read(numbers)`: read_phones with the default country."""
    from htb.contacts import address_parts

    data = copy.deepcopy(data or {})
    changes: list[str] = []
    contacts = [c for c in data.get("contacts") or [] if isinstance(c, dict)]
    phones = [c for c in contacts if c.get("kind") in ("phone", "fax") and str(c.get("value") or "").strip() and not str(c.get("display") or "").strip()]
    for c, r in zip(phones, read([str(c["value"]).strip() for c in phones])):
        if r.get("ok"):
            changes.append(f"{c['id']} {c['kind']}: {c['value']!r} -> value {r['value']}, display {r['display']!r} ({r.get('country', '')} {r.get('type', '')})".rstrip())
            c["value"], c["display"] = r["value"], r["display"]
        else:
            changes.append(f"{c['id']} {c['kind']}: {c['value']!r} not read ({r.get('problem', '')}); it stays as it is")
    for c in contacts:
        if c.get("kind") == "address" and not isinstance(c.get("parts"), dict):
            c["parts"] = address_parts(c)
            c.pop("value", None)
            changes.append(f"{c['id']} address: parts {json.dumps(c['parts'], ensure_ascii=False)}")
    order = [str(c.get("id")) for c in contacts]
    picks = data.get("picks")
    if isinstance(picks, dict):
        def sort(ids: Any) -> list[str]:
            ids = [str(x) for x in ids or []]
            return [i for i in order if i in ids] + [i for i in ids if i not in order]

        for key in ("cv_full", "cv_short", "about"):
            p = picks.get(key)
            if isinstance(p, dict) and sort(p.get("links")) != list(p.get("links") or []):
                changes.append(f"picks.{key}.links in list order: {sort(p.get('links'))}")
                p["links"] = sort(p.get("links"))
        for key in ("vcard", "tile"):
            if not isinstance(picks.get(key), (list, type(None))):
                continue  # the tile pick in its 2026-12-07 form (migrate-tile): links already in list order
            if sort(picks.get(key)) != list(picks.get(key) or []):
                changes.append(f"picks.{key} in list order: {sort(picks.get(key))}")
                picks[key] = sort(picks.get(key))
        full, short = picks.get("cv_full"), picks.get("cv_short")
        same = lambda a, b: (a.get("email", ""), a.get("phone", ""), set(a.get("links") or [])) == (b.get("email", ""), b.get("phone", ""), set(b.get("links") or []))  # noqa: E731
        if isinstance(full, dict) and isinstance(short, dict) and not short.get("same_as_full") and same(full, short):
            short["same_as_full"] = True
            changes.append("picks.cv_short: same_as_full (it picks the same as the full CV)")
    return data, changes


def cmd_migrate_ui(pb, args, out) -> None:
    recs = pb.list("profile")
    if not recs:
        raise CLIError("no profile record")
    rec = recs[0]
    if (rec.get("data") or {}).get("contacts") is None:
        raise CLIError("the profile has no contact list: run `site profile migrate` first")
    settings = pb.list("settings")
    country = based_country((settings[0].get("data") if settings else None))
    new, changes = migrate_ui(rec.get("data") or {}, lambda nums: read_phones(nums, country))
    out.write(f"default country (Based in): {country or 'none'}\n")
    if not changes:
        out.write("nothing to move: the contacts have the new shape\n")
        return
    for c in changes:
        out.write(f"change: {c}\n")
    out.write(json.dumps({"contacts": new.get("contacts"), "picks": new.get("picks")}, ensure_ascii=False, indent=1) + "\n")
    if args.write:
        write(pb, "profile", rec["id"], {"data": new})
        out.write(f"pending profile {rec['id']}: contacts, picks (publish to apply)\n")
    else:
        out.write("dry run: nothing saved (--write saves it as a pending edit)\n")


# ------------------------------------------------------------------ migrate-tile (Contact tile, 2026-12-07)


def migrate_tile(data: dict) -> tuple[dict, list[str]]:
    """The profile data with picks.tile as {email, phone, address, links} (a copy) and the changes, one line each.
    Nothing to do (no change lines) when the pick has the new form already or there are no picks."""
    from htb.contacts import tile_pick_of

    data = copy.deepcopy(data or {})
    picks = data.get("picks")
    if not isinstance(picks, dict) or not isinstance(picks.get("tile"), list):
        return data, []
    old = [str(x) for x in picks["tile"]]
    new = tile_pick_of(old, data)
    by = {str(c.get("id")): c for c in data.get("contacts") or [] if isinstance(c, dict)}
    order = [str(c.get("id")) for c in data.get("contacts") or [] if isinstance(c, dict)]
    new["links"] = [i for i in order if i in new["links"]]
    kept = {new["email"], new["phone"], new["address"], *new["links"]}
    changes = [f"picks.tile {json.dumps(old)} -> {json.dumps(new, ensure_ascii=False)}"]
    for i in old:
        if i in kept:
            continue
        c = by.get(i)
        why = "not in the contact list" if c is None else f"a {c.get('kind')}" if c.get("kind") not in ("email", "phone", "address") else f"a second {c.get('kind')}"
        changes.append(f"dropped {i}: {why}")
    picks["tile"] = new
    return data, changes


def cmd_migrate_tile(pb, args, out) -> None:
    recs = pb.list("profile")
    if not recs:
        raise CLIError("no profile record")
    rec = recs[0]
    if (rec.get("data") or {}).get("contacts") is None:
        raise CLIError("the profile has no contact list: run `site profile migrate` first")
    new, changes = migrate_tile(rec.get("data") or {})
    if not changes:
        out.write("nothing to move: picks.tile has the new form (or there is no tile pick)\n")
        return
    for c in changes:
        out.write(f"change: {c}\n")
    by = {c.get("id"): c for c in new.get("contacts") or [] if isinstance(c, dict)}
    t = new["picks"]["tile"]
    for part in ("email", "phone", "address"):
        c = by.get(t[part])
        out.write(f"  {part:8} {t[part] or '-':8} {_entry_text(c)}\n")
    for i in t["links"]:
        out.write(f"  {'link':8} {i:8} {_entry_text(by.get(i))}\n")
    if args.write:
        write(pb, "profile", rec["id"], {"data": new})
        out.write(f"pending profile {rec['id']}: picks.tile (publish to apply)\n")
    else:
        out.write("dry run: nothing saved (--write saves it as a pending edit)\n")


def _entry_text(c: dict | None) -> str:
    from htb.contacts import address_parts, address_text

    if not c:
        return "(none)"
    v = address_text(address_parts(c)) if c.get("kind") == "address" else (c.get("display") or c.get("value") or "")
    return f"{c.get('label') or c.get('kind')}: {v}"
