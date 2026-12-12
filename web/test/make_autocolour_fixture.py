"""Copy the live boards (desktop and phone tile records) into test/fixtures/auto-colour-boards.json.

Reads PocketBase read-only. Keeps only the fields the auto colour tests need (no text content).
Run from the repository root: python3 web/test/make_autocolour_fixture.py
"""
import json
import sqlite3

KEEP = ("colour", "colour_pin", "source", "style", "tint", "live_dot", "filler", "blank", "on_end", "view")
db = sqlite3.connect("file:pb/pb_data/data.db?mode=ro", uri=True)
db.row_factory = sqlite3.Row
out = []
for r in db.execute("select * from tiles where unpublish = 0 order by layout_name, position"):
    s = json.loads(r["settings"] or "{}")
    out.append({
        "id": r["id"], "type": r["type"], "size": r["size"], "position": r["position"],
        "layout_name": r["layout_name"], "layout": json.loads(r["layout"] or "{}"),
        "settings": {k: v for k, v in s.items() if k in KEEP},
        "show_from": r["show_from"] or None, "show_until": r["show_until"] or None,
        "successor": r["successor"] or "",
        "collectionId": "", "collectionName": "tiles", "published_at": None, "label_mm": "",
    })
with open("web/test/fixtures/auto-colour-boards.json", "w") as f:
    json.dump({"source": "live PocketBase, 2026-12-06", "tiles": out}, f, indent=1)
    f.write("\n")
print(len(out), "tiles")
