"""Helpers shared by the `site` subcommands."""

from __future__ import annotations

import copy
import json
import re
from typing import Any, TextIO

from htb.pbclient import PB

# Editable fields per collection. JSON fields accept dotted keys (facts.show=a,b).
JSON_FIELDS = {
    "works": {"authors", "sources", "conditions", "datasource", "methods", "facts", "steps"},
    "posts": {"image_names"},
    "pages": {"data", "gallery"},
    "cv_entries": {"fields"},
    "tiles": {"settings", "i18n", "layout"},
    "files": set(),
    "profile": {"data"},
    "settings": {"data"},
    "researchers": {"affiliations"},
    "institutions": {"data"},
    "blood_centres": {"data"},
    "redirects": set(),
}
FIELDS = {
    "works": {"type", "subtype", "slug", "url", "url_locked", "title", "short_title", "exhibition_label", "venue",
              "date", "doi", "pmid", "institution", "abstract", "pdf_path"} | JSON_FIELDS["works"],  # `render`, `scholar`: dropped 2026-12-08
    "posts": {"slug", "url", "url_locked", "title", "short_title", "kind", "date", "body", "lang", "translation_of",
              "private", "math", "mermaid", "archive", "summary", "cover", "cover_alt", "company", "hide_duck", "duck"} | JSON_FIELDS["posts"],
    "pages": {"slug", "url", "lang", "title", "body"} | JSON_FIELDS["pages"],
    "cv_entries": {"section", "order", "fields"},
    # label_mm: moved to i18n.mm.label (2026-12-04); kept here so check_i18n names the new key
    "tiles": {"type", "size", "position", "settings", "i18n", "label_mm", "layout_name", "layout", "pair",
              "show_from", "show_until", "successor"},
    "profile": {"data"},
    "settings": {"data"},
    "researchers": {"name", "short_name", "url", "orcid", "self", "key", "affiliations"},
    "institutions": {"name", "short_name", "url", "country", "key", "data"},
    "blood_centres": {"name", "url", "order", "data"},
    "redirects": {"from", "to", "code"},
    "files": {"path"},
}
BOOL_FIELDS = {"url_locked", "private", "math", "mermaid", "archive", "hide_duck"}
NUM_FIELDS = {"position", "order"}
DATE_FIELDS = {"date", "show_from", "show_until"}
LIST_KEYS = {"facts.show", "conditions", "datasource", "methods"}
# Never writable from the CLI: publishing belongs to the publish pipeline.
FORBIDDEN = {"id", "published", "published_at", "pending", "unpublish", "publish_at", "created", "updated",
             "collectionId", "collectionName", "expand"}


class CLIError(Exception):
    """A refusal or bad input. Printed to stderr; exit code 1."""


def pb_date(s: str) -> str:
    s = s.strip()
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", s):
        raise CLIError(f"date must be YYYY-MM-DD, got {s!r}")
    return f"{s} 00:00:00.000Z"


def q(s: str) -> str:
    """Quote a string for a PocketBase filter."""
    return '"' + s.replace("\\", "\\\\").replace('"', '\\"') + '"'


def _value(path: str, raw: str) -> Any:
    top = path.split(".")[0]
    if top == "i18n" and path.count(".") >= 2:
        return raw  # a text per language (i18n.<id>.<key>) stays text: "2026", "true", "null"
    if path in LIST_KEYS:
        try:
            v = json.loads(raw)
            if isinstance(v, list):
                return v
        except ValueError:
            pass
        return [x.strip() for x in raw.split(",") if x.strip()]
    if "." not in path:
        if top in BOOL_FIELDS:
            if raw.lower() in ("true", "1", "yes"):
                return True
            if raw.lower() in ("false", "0", "no"):
                return False
            raise CLIError(f"{top} must be true or false")
        if top in NUM_FIELDS:
            try:
                return float(raw) if "." in raw else int(raw)
            except ValueError:
                raise CLIError(f"{top} must be a number") from None
        if top in DATE_FIELDS:
            return pb_date(raw) if raw else ""
        if top not in {f for j in JSON_FIELDS.values() for f in j}:
            return raw
    try:
        return json.loads(raw)
    except ValueError:
        return raw


def apply_sets(coll: str, record: dict, sets: list[str] | None, default_json: str | None = None) -> dict:
    """Turn `--set key=value` items into a PATCH dict, merging into JSON fields.

    Keys that are not fields of `coll` go into `default_json` when given
    (tiles -> settings, cv_entries -> fields), else they are an error.
    """
    patch: dict[str, Any] = {}
    for item in sets or []:
        if "=" not in item:
            raise CLIError(f"--set needs key=value, got {item!r}")
        key, raw = item.split("=", 1)
        key = key.strip()
        top = key.split(".")[0]
        if top in FORBIDDEN:
            raise CLIError(f"{top} cannot be set from the CLI (publishing does that)")
        if top == "url":
            raise CLIError("change a URL with `site url change OLD NEW`")
        if top not in FIELDS[coll]:
            if default_json is None:
                raise CLIError(f"{coll} has no field {top!r}")
            key = f"{default_json}.{key}"
            top = default_json
        value = _value(key, raw)
        parts = key.split(".")
        if len(parts) == 1:
            patch[top] = value
            continue
        if top not in JSON_FIELDS[coll]:
            raise CLIError(f"{top} is not a JSON field; dotted keys work only on JSON fields")
        base = patch[top] if top in patch else copy.deepcopy(record.get(top))
        if not isinstance(base, dict):
            base = {}
        node = base
        for p in parts[1:-1]:
            if not isinstance(node.get(p), dict):
                node[p] = {}
            node = node[p]
        node[parts[-1]] = value
        patch[top] = base
    return patch


FALSE_IS_EMPTY: dict[str, set[str]] = {"cv_entries": {"fields"}}


def _empty(v: Any) -> bool:
    return v is None or v == "" or v is False or v == [] or v == {}


def _trimmed(v: Any, off_is_empty: bool) -> Any:
    if isinstance(v, list):
        return [_trimmed(x, off_is_empty) for x in v]
    if isinstance(v, dict):
        out: dict[str, Any] = {}
        for k, x in v.items():
            t = _trimmed(x, off_is_empty)
            if not _empty(t) or (t is False and not off_is_empty):
                out[k] = t
        return out
    return v


def _same(a: Any, b: Any, off_is_empty: bool = False) -> bool:
    """Deep equality matching admin/src/live.ts and pb/pb_hooks/guard_lib.js."""
    ta = _trimmed(a, off_is_empty)
    tb = _trimmed(b, off_is_empty)
    if _empty(ta) and _empty(tb):
        return True
    return json.dumps(ta, sort_keys=True) == json.dumps(tb, sort_keys=True)


def _same_as_live(rec: dict, coll: str = "") -> bool:
    pub = rec.get("published")
    if not isinstance(pub, dict) or rec.get("unpublish") or rec.get("publish_at"):
        return False
    cname = coll or str(rec.get("collectionName") or "")
    off = FALSE_IS_EMPTY.get(cname, set())
    for k, v in rec.items():
        if k in FORBIDDEN:
            continue
        if not _same(v, pub.get(k), k in off):
            return False
    return True


def write(pb: PB, coll: str, record_id: str | None, data: dict, files: dict | None = None) -> dict:
    """Create or update a record as a pending draft. Never touches `published`.

    When an update brings a published record back to its published snapshot (no files uploaded,
    not unpublish), settles `pending` to False so CLI matches Admin's sameAsLive rule."""
    data = {k: v for k, v in data.items() if k not in ("published", "published_at")}
    data["pending"] = True
    if record_id is None:
        return pb.create(coll, data, files=files)
    rec = pb.update(coll, record_id, data, files=files)
    if not files and not data.get("unpublish") and _same_as_live(rec, coll):
        rec = pb.update(coll, record_id, {"pending": False})
    return rec


def mark_remove(pb: PB, coll: str, rec: dict) -> str:
    """Mark a live record for removal at the next publish, or delete a never-published draft."""
    if rec.get("published") is None:
        pb.delete(coll, rec["id"])
        return "deleted draft"
    write(pb, coll, rec["id"], {"unpublish": True})
    return "pending removal"


def by_url(pb: PB, coll: str, url: str) -> dict:
    rec = pb.find_one(coll, f"url = {q(url)}")
    if rec is None:
        raise CLIError(f"no {coll} record with url {url}")
    return rec


def get(pb: PB, coll: str, record_id: str) -> dict:
    rec = pb.find_one(coll, f"id = {q(record_id)}")
    if rec is None:
        raise CLIError(f"no {coll} record with id {record_id}")
    return rec


def table(out: TextIO, header: list[str], rows: list[list[Any]]) -> None:
    cells = [[str(c) if c is not None else "" for c in r] for r in [header, *rows]]
    widths = [max(len(r[i]) for r in cells) for i in range(len(header))]
    for r in cells:
        out.write("  ".join(c.ljust(w) for c, w in zip(r, widths)).rstrip() + "\n")
