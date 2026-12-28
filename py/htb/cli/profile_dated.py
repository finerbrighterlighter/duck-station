"""site profile dated list [--at YYYY-MM-DD]
site profile dated set ID --from YYYY-MM-DD [--note TEXT] [--identity KEY=VALUE ...] [--pick PLACE[.PART]=VALUE ...] [--dry-run | --write]
site profile dated remove ID [--dry-run | --write]

Dated roles (decisions.md "Dated roles", 2026-12-18; OPEN #15): profile.data.dated, the changes of the
job and of the picks that start on a date (htb.dated; web/src/lib/dated-profile.ts).

`list` prints each role (its date, whether it applies now, its fields and picks, its problems) and what the
site shows on a date (--at; default today, in the zone of Based in): job title, affiliation and the picks.

`set` makes the role ID, or changes it: --from sets the start date; each --identity sets one profile field
(job_title, affiliation, department, faculty, ...; an empty value clears it on that date); each --pick sets
one part of a place:

    --pick tile.email=em3          the Contact tile's email from that date ("" = none)
    --pick about.links=ln1,ln3     the About page links (a list)
    --pick vcard=em3,ln1,ln3       the vCard entries (a list)
    --pick cv_short.same_as_full=true
    --pick vcard_photo=/general/vcard_photo.jpg

A role keeps the parts it does not name. `remove` takes the role out of the list.

--dry-run (the default) prints the result. --write saves it as a pending edit (htb.cli.common.write);
it changes the site when you publish. The role is checked first (htb.dated.dated_problems): a role with a
problem is refused; a pick of an entry that is not in the contact list is a warning.
"""

from __future__ import annotations

import copy
import json
from datetime import date, datetime, time, timezone
from typing import Any

from htb.contacts import IDENTITY_KEYS, picks_of
from htb.dated import MISSING, PICK_KEYS, active_dated, dated_day, dated_problems, profile_at

from .common import CLIError, write

LIST_PARTS = {"links"}
OBJECT_PLACES = ("cv_full", "cv_short", "about", "tile")


def register(s) -> None:
    d = s.add_parser("dated", help="dated roles: job and picks that change on a date (2026-12-18)")
    ds = d.add_subparsers(dest="dated_cmd", required=True)
    ls = ds.add_parser("list", help="the dated roles, and what the site shows on a date")
    ls.add_argument("--at", help="the date to show (YYYY-MM-DD; default: today where you are based)")
    ls.set_defaults(func=cmd_list)
    st = ds.add_parser("set", help="make or change a dated role")
    st.add_argument("id", help="the role's ID, for example ntnu")
    st.add_argument("--from", dest="start", help="the start date, YYYY-MM-DD (needed for a new role)")
    st.add_argument("--note", help="a note for you (the site does not show it)")
    st.add_argument("--identity", action="append", default=[], metavar="KEY=VALUE", help="a profile field from that date")
    st.add_argument("--pick", action="append", default=[], metavar="PLACE[.PART]=VALUE", help="a pick from that date")
    _write_flags(st)
    st.set_defaults(func=cmd_set)
    rm = ds.add_parser("remove", help="take a dated role out of the list")
    rm.add_argument("id")
    _write_flags(rm)
    rm.set_defaults(func=cmd_remove)


def _write_flags(p) -> None:
    g = p.add_mutually_exclusive_group()
    g.add_argument("--dry-run", action="store_true", help="print the result (the default)")
    g.add_argument("--write", action="store_true", help="save the result as a pending edit")


def _records(pb) -> tuple[dict, dict]:
    recs = pb.list("profile")
    if not recs:
        raise CLIError("no profile record")
    try:
        settings = pb.list("settings")
    except Exception:  # noqa: BLE001 - no settings: Bangkok, as the site
        settings = []
    return recs[0], (settings[0].get("data") or {}) if settings else {}


# ------------------------------------------------------------------ the edit (pure)


def _value(place: str, part: str, raw: str) -> Any:
    if place == "vcard" or part in LIST_PARTS:
        return [x.strip() for x in raw.split(",") if x.strip()]
    if part == "same_as_full":
        if raw.lower() not in ("true", "false"):
            raise CLIError(f"--pick {place}.same_as_full: write true or false")
        return raw.lower() == "true"
    return raw.strip()


def set_role(data: dict, rid: str, start: str | None, note: str | None, identity: list[str], picks: list[str]) -> dict:
    """The profile data (a copy) with role `rid` made or changed. Raises CLIError on a bad argument."""
    data = copy.deepcopy(data or {})
    roles = data.get("dated") if isinstance(data.get("dated"), list) else []
    role = next((r for r in roles if isinstance(r, dict) and r.get("id") == rid), None)
    if role is None:
        if not start:
            raise CLIError(f"no dated role {rid}: give --from YYYY-MM-DD to make it")
        role = {"id": rid}
        roles.append(role)
    if start:
        role["from"] = start
    if note is not None:
        if note:
            role["note"] = note
        else:
            role.pop("note", None)
    for kv in identity:
        k, sep, v = kv.partition("=")
        if not sep or k.strip() not in IDENTITY_KEYS:
            raise CLIError(f"--identity {kv}: write KEY=VALUE with KEY one of {', '.join(IDENTITY_KEYS)}")
        role.setdefault("identity", {})[k.strip()] = v.strip()
    for kv in picks:
        k, sep, v = kv.partition("=")
        place, _, part = k.strip().partition(".")
        if not sep or place not in PICK_KEYS:
            raise CLIError(f"--pick {kv}: write PLACE[.PART]=VALUE with PLACE one of {', '.join(PICK_KEYS)}")
        p = role.setdefault("picks", {})
        if place in OBJECT_PLACES:
            if part not in ("email", "phone", "links", *(("address",) if place == "tile" else ()), *(("same_as_full",) if place == "cv_short" else ())):
                raise CLIError(f"--pick {kv}: {place} has the parts email, phone, links"
                               + (", address" if place == "tile" else "") + (", same_as_full" if place == "cv_short" else ""))
            cur = p.get(place) if isinstance(p.get(place), dict) else {}
            p[place] = {**cur, part: _value(place, part, v)}
        elif part:
            raise CLIError(f"--pick {kv}: {place} has no parts")
        elif place == "vcard_photo_crop":
            raise CLIError("--pick vcard_photo_crop: set the crop in Settings, Contacts (or in Advanced)")
        else:
            p[place] = _value(place, "", v)
    data["dated"] = roles
    return data


def remove_role(data: dict, rid: str) -> dict:
    data = copy.deepcopy(data or {})
    roles = data.get("dated") if isinstance(data.get("dated"), list) else []
    if not any(isinstance(r, dict) and r.get("id") == rid for r in roles):
        raise CLIError(f"no dated role {rid}")
    data["dated"] = [r for r in roles if not (isinstance(r, dict) and r.get("id") == rid)]
    if not data["dated"]:
        del data["dated"]
    return data


# ------------------------------------------------------------------ output


def _entry(data: dict, cid: str) -> str:
    for c in data.get("contacts") or []:
        if isinstance(c, dict) and c.get("id") == cid:
            v = c.get("display") or c.get("value") or ", ".join(x for x in (c.get("parts") or {}).values() if x)
            return f"{cid} ({c.get('label') or c.get('kind')}: {v})"
    return f"{cid} (not in the contact list)"


def _shown(data: dict, out) -> None:
    """Job title, affiliation and each place's picks of a resolved profile."""
    ident = data.get("identity") or {}
    for k in ("job_title", "affiliation", "department", "faculty"):
        out.write(f"  {k:12} {ident.get(k, '')}\n")
    picks = picks_of(data)
    for place in ("about", "cv_full", "cv_short", "tile"):
        p = picks[place]
        if place == "cv_short" and p.get("same_as_full"):
            out.write(f"  {place:12} same as cv_full\n")
            continue
        parts = [f"{part} {_entry(data, p[part]) if p.get(part) else '-'}" for part in ("email", "phone", "address") if part in p]
        parts.append("links " + (", ".join(_entry(data, i) for i in p["links"]) or "-"))
        out.write(f"  {place:12} " + "; ".join(parts) + "\n")
    out.write(f"  {'vcard':12} " + (", ".join(_entry(data, i) for i in picks["vcard"]) or "-") + "\n")


def _report(data: dict, settings: dict, out) -> list[str]:
    """Print the roles with their problems; return the problems that refuse a write."""
    probs = dated_problems(data)
    now = active_dated(data, settings, datetime.now(timezone.utc))
    refuse: list[str] = []
    for i, r in enumerate(data.get("dated") or []):
        rid = r.get("id") if isinstance(r, dict) else None
        state = "applies now" if rid in now else "coming up"
        out.write(f"role {rid or '?'}: from {r.get('from') if isinstance(r, dict) else '?'} ({state})"
                  + (f": {r['note']}" if isinstance(r, dict) and r.get("note") else "") + "\n")
        if isinstance(r, dict):
            body = {k: v for k, v in r.items() if k in ("identity", "picks")}
            out.write("  " + json.dumps(body, ensure_ascii=False) + "\n")
        for p in probs.get(i, []):
            out.write(f"  {'warning' if p.startswith(MISSING) else 'problem'}: {p}\n")
            if not p.startswith(MISSING):
                refuse.append(f"role {i + 1}: {p}")
    return refuse


def cmd_list(pb, args, out) -> None:
    rec, settings = _records(pb)
    data = rec.get("data") or {}
    if not data.get("dated"):
        out.write("no dated roles\n")
    else:
        _report(data, settings, out)
    if args.at:
        try:
            day = date.fromisoformat(args.at)
        except ValueError as exc:
            raise CLIError(f"--at {args.at}: write the date as YYYY-MM-DD") from exc
        at = datetime.combine(day, time(12), tzinfo=timezone.utc)
    else:
        at = datetime.now(timezone.utc)
    out.write(f"the site on {dated_day(settings, at)} (saved data, not yet published; roles: "
              f"{', '.join(active_dated(data, settings, at)) or 'none'}):\n")
    _shown(profile_at(data, settings, at), out)


def _finish(pb, rec: dict, new: dict, settings: dict, args, out, what: str) -> None:
    refuse = _report(new, settings, out)
    if refuse:
        raise CLIError("the dated roles have a problem; nothing saved:\n  " + "\n  ".join(refuse))
    if args.write:
        write(pb, "profile", rec["id"], {"data": new})
        out.write(f"pending profile {rec['id']}: {what} (publish to apply)\n")
    else:
        out.write("dry run: nothing saved (--write saves it as a pending edit)\n")


def cmd_set(pb, args, out) -> None:
    rec, settings = _records(pb)
    new = set_role(rec.get("data") or {}, args.id, args.start, args.note, args.identity, args.pick)
    _finish(pb, rec, new, settings, args, out, f"dated role {args.id}")


def cmd_remove(pb, args, out) -> None:
    rec, settings = _records(pb)
    new = remove_role(rec.get("data") or {}, args.id)
    _finish(pb, rec, new, settings, args, out, f"dated role {args.id} removed")
