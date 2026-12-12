"""People model: one researcher record per person, a list of affiliations, and
per-work affiliation choices. Mirrors web/src/lib/people.ts (keep the two in step).

    researcher  {key, name, short_name, url, orcid, self,
                 affiliations: [{key: "rama", text: "Department of ..., Mahidol University, ..."}]}
    work author {person: <researcher key>, affiliations: [<affiliation key>, ...], highlight}

The old shape is still read everywhere: researcher affiliations as plain strings
(keys are made with `aff_key`), and work authors as `{id, highlight}` (the author
then has every affiliation of that researcher record).

    aff_key(text, taken)            short stable key ("rama", "chula", "khon-kaen")
    affiliations_of(researcher)     [{key, text}] for either shape
    author_parts(author, people)    (person key, [affiliation keys] or None = all, highlight)
    match_affiliation(text, affs)   (key, exact) of the best token match, or (None, False)
"""

from __future__ import annotations

import re
import unicodedata
from typing import Iterable

# Distinctive names first (King Chulalongkorn Memorial Hospital before Chulalongkorn).
KNOWN = (
    ("king chulalongkorn memorial", "kcmh"),
    ("chulalongkorn", "chula"),
    ("ramathibodi", "rama"),
    ("vajira", "vajira"),
)
ORG = (
    re.compile(r"\buniversity\b"),
    re.compile(r"\b(hospital|institute|academy|college)\b"),
    re.compile(r"\b(unit|centre|center|school|department|faculty|ministry)\b"),
)
KEY_STOP = {
    "of", "the", "and", "for", "in", "at", "university", "hospital", "institute", "academy", "college",
    "faculty", "department", "school", "centre", "center", "unit", "research", "ministry",
}
# Words that most affiliations share: they say nothing about which one matches.
MATCH_STOP = KEY_STOP | {
    "medicine", "medical", "health", "sciences", "science", "division", "program", "programme",
    "bangkok", "thailand", "myanmar", "australia", "uk", "usa", "a", "an", "on", "to", "with",
}


def _ascii(s: str) -> str:
    return unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode().lower().replace("'", "")


def words(s: str) -> list[str]:
    return re.findall(r"[a-z0-9]+", _ascii(s))


def aff_key(text: str, taken: Iterable[str] = ()) -> str:
    """Short stable key for an affiliation text, unique among `taken` (-2, -3, ...)."""
    plain = " ".join(words(text))
    base = next((k for name, k in KNOWN if name in plain), "")
    if not base:
        parts = [p.strip() for p in (text or "").split(",") if p.strip()]
        seg = next((p for rx in ORG for p in parts if rx.search(_ascii(p))), parts[0] if parts else "")
        keep = [w for w in words(seg) if w not in KEY_STOP][:2]
        base = "-".join(keep) or "aff"
    taken = set(taken)
    key, n = base, 2
    while key in taken:
        key, n = f"{base}-{n}", n + 1
    return key


def affiliations_of(r: dict | None) -> list[dict]:
    """A researcher's affiliations as [{key, text}], for the new and the old (string) shape."""
    out: list[dict] = []
    for a in (r or {}).get("affiliations") or []:
        if isinstance(a, dict):
            text = str(a.get("text") or "")
            key = str(a.get("key") or "") or aff_key(text, (x["key"] for x in out))
        else:
            text = str(a)
            key = aff_key(text, (x["key"] for x in out))
        out.append({"key": key, "text": text})
    return out


def author_person(a: dict) -> str:
    return str(a.get("person") or a.get("id") or "")


def author_parts(a: dict, people: dict[str, dict]) -> tuple[str, list[str], bool]:
    """(person key, affiliation keys, highlight) of a work author in either shape."""
    key = author_person(a)
    if "person" in a:
        affs = [str(k) for k in a.get("affiliations") or []]
    else:  # old shape: every affiliation of that researcher record
        affs = [x["key"] for x in affiliations_of(people.get(key))]
    return key, affs, bool(a.get("highlight"))


def _tokens(text: str) -> set[str]:
    return {w for w in words(text) if w not in MATCH_STOP and len(w) > 1}


def match_affiliation(text: str, affs: list[dict]) -> tuple[str | None, bool]:
    """Best affiliation for `text`: exact (same words) first, then most shared distinctive words."""
    norm = " ".join(words(text))
    for a in affs:
        if " ".join(words(a["text"])) == norm:
            return a["key"], True
    want = _tokens(text)
    best, score = None, 0.0
    for a in affs:
        have = _tokens(a["text"])
        if not want or not have:
            continue
        s = len(want & have) / len(want | have)
        if s > score:
            best, score = a["key"], s
    return (best, False) if score >= 0.2 else (None, False)
