"""site i18n missing <id>: catalog keys a language has no text for (localisation S4, R7).

The catalog is repo JSON: web/src/i18n/en.json holds every key (English is the fallback);
web/src/i18n/<id>.json holds one language's texts. A key that is absent or empty there shows
in English on that language's pages. The build prints the same list as a warning.
"""

from __future__ import annotations

import json
from pathlib import Path

from .common import CLIError

CATALOG = Path(__file__).resolve().parents[3] / "web" / "src" / "i18n"


def register(sub) -> None:
    p = sub.add_parser("i18n", help="the UI string catalog (web/src/i18n/<id>.json)")
    s = p.add_subparsers(dest="action", required=True)
    m = s.add_parser("missing", help="keys a language has no text for (English shows)")
    m.add_argument("id", help="language id, e.g. mm or nb")
    m.set_defaults(func=cmd_missing, no_pb=True)


def load(lang: str, root: Path = CATALOG) -> dict:
    path = root / f"{lang}.json"
    if not path.is_file():
        return {}
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise CLIError(f"{path}: not a JSON object")
    return data


def missing(lang: str, root: Path = CATALOG) -> tuple[list[str], list[str]]:
    """(keys of en.json the language lacks or leaves empty, keys it has that en.json does not)."""
    en = load("en", root)
    if not en:
        raise CLIError(f"no catalog at {root / 'en.json'}")
    own = load(lang, root)
    return [k for k in en if not own.get(k)], [k for k in own if k not in en]


def cmd_missing(pb, args, out) -> None:
    lang = args.id.strip()
    if not lang or "/" in lang or lang.startswith("."):
        raise CLIError(f"bad language id: {args.id!r}")
    miss, odd = missing(lang)
    has_file = (CATALOG / f"{lang}.json").is_file()
    total = len(load("en"))
    if not has_file:
        out.write(f"{lang}: no file web/src/i18n/{lang}.json; all {total} keys show in English\n")
    else:
        out.write(f"{lang}: {total - len(miss)} of {total} keys have text; {len(miss)} show in English\n")
    for k in miss:
        out.write(f"  {k}\n")
    if odd:
        out.write(f"{lang}.json keys that en.json does not have ({len(odd)}):\n")
        for k in odd:
            out.write(f"  {k}\n")
