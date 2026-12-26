"""One rule for CV date text, shared by the PDF CVs (htb.cvpdf) and the web CV page
(`web/src/lib/cvdates.ts` is the same rule in TypeScript; keep both in step).

    when("2021 - 2027")            -> ("2021–2027", "")
    when("2027 - Present")         -> ("2027–now", "")
    when("2021 to now")            -> ("2021–now", "")
    when("2027 -")                 -> ("2027", "")
    when("From 2027")              -> ("From 2027", "")
    when("2027 - 2030 (expected)") -> ("2027–2030", "(expected)")

A range takes an en dash with no spaces. The open end is "now". "(expected)" goes
on a second line of its own. The renderers keep each line on one line
(`white-space: nowrap`), so a date never breaks inside itself.
"""

from __future__ import annotations

import re
from typing import Any

EN_DASH = "–"
_HYPHENS = "(?:-|‐|‑|‒|–|—)"
_DASH = rf"(?:{_HYPHENS}|\bto\b)"
_OPEN_END = r"(?:present|now|today|current)"


def when(t: Any) -> tuple[str, str]:
    """(date line, note line). The note is "(expected)" or ""."""
    s = re.sub(r"\s+", " ", str(t if t is not None else "")).strip()
    note = ""
    if re.search(r"\bexpected\b", s, re.IGNORECASE):
        note = "(expected)"
        s = re.sub(r"\(?\s*\bexpected\b\s*\)?", "", s, flags=re.IGNORECASE).strip(" ,;")
    s = re.sub(rf"\s*{_DASH}\s*{_OPEN_END}$", f"{EN_DASH}now", s, flags=re.IGNORECASE)
    s = re.sub(rf"\s*{_HYPHENS}\s*$", "", s)  # "2027 -" -> "2027"
    s = re.sub(rf"(\w)\s*{_HYPHENS}\s*(\w)", rf"\1{EN_DASH}\2", s)
    s = re.sub(r"(\d) to (\d)", rf"\1{EN_DASH}\2", s)
    return s.strip(), note


def when_text(t: Any) -> str:
    """One-line form (Markdown): "2027–2030 (expected)"."""
    main, note = when(t)
    return f"{main} {note}".strip()
