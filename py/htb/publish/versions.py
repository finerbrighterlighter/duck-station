"""Version history (admin upgrade Round B): one `versions` row per published snapshot.

    site versions backfill     one "initial" version per published record that has none

A successful publish calls `record()` after commit: each record it published
(new or edited, not removed) gets a row {coll, record, label, snapshot,
published_at, publish, kind: "publish"}. The admin History panel lists these
rows per record, shows a field diff against the current editable state, and
"Restore this version" saves the snapshot fields as a pending change.
The backfill only creates `versions` rows; it never changes a content record.
When a publish deletes a removed record (run.delete_removed), `record_removed()`
first stores its last published snapshot as kind "removed"."""

from __future__ import annotations

from htb.pbclient import PB

COLLECTION = "versions"


def record(pb: PB, written: list[dict], publish_id: str, when: str) -> int:
    """Store the snapshot of each published record. `written` holds {coll, id, label, snapshot}."""
    for w in written:
        pb.create(COLLECTION, {
            "coll": w["coll"], "record": w["id"], "label": str(w.get("label") or "")[:500],
            "snapshot": w["snapshot"], "published_at": when, "publish": publish_id or "", "kind": "publish",
        })
    return len(written)


def record_removed(pb: PB, coll: str, rec_id: str, label: str, snapshot: dict | None,
                   publish_id: str, when: str) -> dict:
    """Store the last published snapshot of a record that a publish removes, just before
    the record is deleted (run.delete_removed). The History panel can still show it."""
    return pb.create(COLLECTION, {
        "coll": coll, "record": rec_id, "label": str(label or "")[:500], "snapshot": snapshot,
        "published_at": when, "publish": publish_id or "", "kind": "removed",
    })


def backfill(pb: PB, collections: tuple[str, ...] | list[str] | None = None) -> list[tuple[str, str]]:
    """One "initial" version per currently published record without a version. Idempotent."""
    from .run import CONTENT, _label

    have = {(v["coll"], v["record"]) for v in pb.list(COLLECTION)}
    made = []
    for coll in collections or CONTENT:
        for r in pb.list(coll):
            snap = r.get("published")
            if not isinstance(snap, dict) or (coll, r["id"]) in have:
                continue
            pb.create(COLLECTION, {
                "coll": coll, "record": r["id"], "label": _label(coll, snap | {"id": r["id"]})[:500],
                "snapshot": snap, "published_at": r.get("published_at") or "", "kind": "initial",
            })
            made.append((coll, r["id"]))
    return made


# ------------------------------------------------------------------ CLI


def register(sub) -> None:
    p = sub.add_parser("versions", help="version history of published records")
    vs = p.add_subparsers(dest="versions_cmd", required=True)
    b = vs.add_parser("backfill", help="store one 'initial' version per published record that has none "
                                        "(creates versions rows only; content is not changed)")
    b.set_defaults(func=cmd_backfill)


def cmd_backfill(pb: PB, args, out) -> None:
    made = backfill(pb)
    per: dict[str, int] = {}
    for coll, _ in made:
        per[coll] = per.get(coll, 0) + 1
    for coll, n in sorted(per.items()):
        out.write(f"{coll}: {n}\n")
    out.write(f"{len(made)} initial version(s) stored\n")
