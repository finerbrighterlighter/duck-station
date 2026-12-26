"""The owner's vCard /general/hteza.vcf, made at each publish (decisions.md "Profile: one source
for identity and contacts", 2026-12-07). It replaces the hand-made file at the same URL: the
publish copies it into the release after the site build, so it wins over the `files` record.

    vcard_text(profile, photo_b64, rev)   the vCard 3.0 text (identity + the vCard picks)
    photo_jpeg(image_bytes, crop)         the PHOTO: a square crop (fractions), 256 px, JPEG quality 80
    crop_box(crop, w, h)                  the crop math (twin of web/src/lib/crop.ts cropBox)
    build(profile, files, fetch, out)     writes out/hteza.vcf; returns notes for the publish log

Line order as the hand-made card: FN, N, NICKNAME, GENDER, EMAIL, PHOTO, TEL (voice, then fax),
ADR, TITLE (department, faculty), ROLE (job title), ORG (affiliation), URL / X-SOCIALPROFILE in
list order (a pick is a set, 2026-12-07), REV. TEL shows the phone's display form; ADR comes from the address parts. Lines end in LF and are not folded, as the old card was.
"""

from __future__ import annotations

import base64
import io
import math
from pathlib import Path
from typing import Any, Callable
from urllib.parse import urlparse

from htb.contacts import RULES, identity_of, link_href, missing_picks, picks_of, resolve, shown_value

PHOTO_PX = 256
PHOTO_QUALITY = 80


def _round(v: float) -> int:
    return math.floor(v + 0.5)  # as JavaScript Math.round, so the admin preview and the publish agree


def crop_of(raw: Any) -> dict | None:
    if not isinstance(raw, dict):
        return None
    vals = [raw.get(k) for k in ("x", "y", "size")]
    if not all(isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) for v in vals) or vals[2] <= 0:
        return None
    return {"x": float(vals[0]), "y": float(vals[1]), "size": float(vals[2])}


def crop_box(crop: dict | None, w: int, h: int) -> tuple[int, int, int]:
    """(left, top, side) of the square: inside the image, at least 1 px; no crop: the centred largest square."""
    short = min(w, h)
    if not crop:
        return _round((w - short) / 2), _round((h - short) / 2), short
    side = max(1, min(short, _round(crop["size"] * short)))
    left = max(0, min(w - side, _round(crop["x"] * w)))
    top = max(0, min(h - side, _round(crop["y"] * h)))
    return left, top, side


def photo_jpeg(data: bytes, crop: dict | None = None) -> bytes:
    from PIL import Image

    im = Image.open(io.BytesIO(data))
    im = im.convert("RGB")
    left, top, side = crop_box(crop, *im.size)
    im = im.crop((left, top, left + side, top + side)).resize((PHOTO_PX, PHOTO_PX), Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, "JPEG", quality=PHOTO_QUALITY, optimize=True)
    return buf.getvalue()


def _esc(s: str) -> str:
    return s.replace("\\", "\\\\").replace(",", "\\,").replace(";", "\\;").replace("\r\n", "\\n").replace("\n", "\\n")


def vcard_type(label: str) -> str:
    first = (label.strip().split() or [""])[0].lower()
    return RULES["vcard_type"].get(first, "")


def social_type(href: str) -> str:
    host = (urlparse(href).hostname or "").lower().removeprefix("www.")
    for h, t in RULES["social"].items():
        if host == h or host.endswith("." + h):
            return t
    return ""


def adr_parts(parts: dict) -> list[str]:
    """The 7 ADR parts from an address's parts (contacts.json "_address"): PO box empty, extended =
    floor or room and building ("4th Floor, Sukho Place Building"), street; locality = district and region = city when the district is set, else locality = city."""
    district, city = parts["district"], parts["city"]
    loc, region = (district, city) if district else (city, "")
    extended = ", ".join(x for x in (parts.get("unit", ""), parts["building"]) if x)
    return ["", extended, parts["street"], loc, region, parts["postcode"], parts["country"]]


def vcard_text(profile: dict, photo_b64: str = "", rev: str = "") -> str:
    ident = identity_of(profile)
    picked = resolve(profile, picks_of(profile)["vcard"])
    of = lambda k: [c for c in picked if c["kind"] == k]  # noqa: E731
    types = lambda label, *more: ",".join(x for x in (vcard_type(label), *more) if x)  # noqa: E731
    words = ident["name"].split()
    L = ["BEGIN:VCARD", "VERSION:3.0"]
    if ident["name"]:
        L.append(f"FN;CHARSET=UTF-8:{_esc(ident['name'])}")
        L.append(f"N;CHARSET=UTF-8:{_esc(words[-1])};{_esc(' '.join(words[:-1]))};;;")
    if ident["nickname"]:
        L.append(f"NICKNAME;CHARSET=UTF-8:{_esc(ident['nickname'])}")
    if ident["gender"]:
        L.append(f"GENDER:{ident['gender']}")
    L += [f"EMAIL;CHARSET=UTF-8;type={types(c['label'], 'INTERNET')}:{c['value']}" for c in of("email")]
    if photo_b64:
        L.append(f"PHOTO;ENCODING=b;TYPE=JPEG:{photo_b64}")
    # a phone shows its display form (+66 2 201 0833), as the site and the CVs (2026-12-07)
    L += [f"TEL;TYPE={types(c['label'], 'VOICE')}:{shown_value(c)}" for c in of("phone")]
    L += [f"TEL;TYPE={types(c['label'], 'FAX')}:{shown_value(c)}" for c in of("fax")]
    for c in of("address"):
        t = vcard_type(c["label"])
        L.append(f"ADR;CHARSET=UTF-8{';TYPE=' + t if t else ''}:" + ";".join(_esc(x) for x in adr_parts(c["parts"])))
    title = ", ".join(x for x in (ident["department"], ident["faculty"]) if x)
    if title:
        L.append(f"TITLE;CHARSET=UTF-8:{_esc(title)}")
    if ident["job_title"]:
        L.append(f"ROLE;CHARSET=UTF-8:{_esc(ident['job_title'])}")
    if ident["affiliation"]:
        L.append(f"ORG;CHARSET=UTF-8:{_esc(ident['affiliation'])}")
    for c in of("link"):
        href = link_href(c)
        social, t = social_type(href), vcard_type(c["label"])
        L.append(f"X-SOCIALPROFILE;TYPE={social}:{href}" if social else f"URL{';type=' + t if t else ''};CHARSET=UTF-8:{href}")
    if rev:
        L.append(f"REV:{rev}")
    L.append("END:VCARD")
    return "\n".join(L) + "\n"


def photo_paths(profile: dict) -> list[str]:
    """The PHOTO candidates, first choice first: the picked Media image, then identity.photo."""
    own, base = picks_of(profile)["vcard_photo"], identity_of(profile)["photo"]
    return list(dict.fromkeys(p for p in (own, base) if p))


def build(profile: dict, files: list[dict], fetch: Callable[[dict], bytes | None], out_dir: Path, rev: str,
          public: Path | None = None, settings: dict | None = None) -> list[str]:
    """Write out_dir/hteza.vcf. `profile`: the saved profile data; the card shows it as the site does at
    the instant `rev` (htb.dated.profile_at, dated roles; `settings`: the settings data, for Based in).
    `files`: the `files` records the release shows ({path, file, ...});
    `fetch(record)`: the stored bytes of a record, or None. `public`: web/public (a file there wins).
    The crop applies to the first choice (the image the admin cropper shows); a fallback takes the centred square.
    Returns notes (a picked image that is missing, a photo that cannot be read)."""
    from datetime import datetime, timezone

    from htb.dated import profile_at

    try:
        at = datetime.fromisoformat(rev.replace("Z", "+00:00"))
    except ValueError:  # a test stamp ("R"): now
        at = datetime.now(timezone.utc)
    profile = profile_at(profile, settings, at if at.tzinfo else at.replace(tzinfo=timezone.utc))
    notes: list[str] = [f"Contacts: {path} picks a removed entry ({i}); the site skips it" for path, i in missing_picks(profile)]
    picks = picks_of(profile)
    crop = crop_of((profile.get("picks") or {}).get("vcard_photo_crop"))
    by_path = {f.get("path"): f for f in files if f.get("path") and f.get("file")}
    photo = ""
    for i, path in enumerate(photo_paths(profile)):
        data = None
        local = (public / path.lstrip("/")) if public else None
        if local is not None and local.is_file():
            data = local.read_bytes()
        elif path in by_path:
            data = fetch(by_path[path])
        if data is None:
            notes.append(f"vCard photo {path}: not in Media" + ("; the profile photo is used" if i == 0 and picks["vcard_photo"] and len(photo_paths(profile)) > 1 else ""))
            continue
        try:
            jpeg = photo_jpeg(data, crop if i == 0 else None)
        except Exception as exc:  # noqa: BLE001 - a bad image never fails the publish
            notes.append(f"vCard photo {path}: cannot read the image ({type(exc).__name__})")
            continue
        photo = base64.b64encode(jpeg).decode("ascii")
        notes.append(f"vCard photo {path}: {PHOTO_PX} px JPEG, {len(jpeg) / 1024:.1f} KB")
        break
    else:
        if photo_paths(profile):
            notes.append("vCard: no photo")
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "hteza.vcf").write_text(vcard_text(profile, photo, rev), encoding="utf-8", newline="\n")
    return notes
