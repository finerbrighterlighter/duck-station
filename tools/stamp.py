#!/usr/bin/env python3
"""Stamps: tell a consumer when a source's output changed (spec: tools/STAMP.md, format stamp/1).

Standard library only. Each repo keeps its own copy of this file; keep the copies the same.

    stamp.py make DIR [--out FILE] --source NAME [--input NAME=STAMP ...]
    stamp.py sync STAMP LOCKDIR
    stamp.py check PATH ...          (a lock file, a folder of locks, or a source stamp)

make   hashes every file under DIR (stamp.json files excluded) and writes the stamp (default DIR/stamp.json).
sync   copies a source's stamp into LOCKDIR/<source>.json and adds "synced": {from, at}.
check  a lock: compares it with the stamp at synced.from. A stamp: compares its inputs with their sources.
       Exit 0: in sync (or the source is not on this machine). Exit 1: behind or stale; the output says what to do.
"""
from __future__ import annotations

import datetime
import hashlib
import json
import os
import re
import sys
from pathlib import Path

FORMAT = "stamp/1"
NAME = re.compile(r"^[a-z0-9][a-z0-9-]*$")


def item_hash(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()[:16]


def stamp_hash(items: dict[str, str], inputs: dict[str, dict]) -> str:
    lines = [f"item:{n}:{items[n]}\n" for n in sorted(items)]
    lines += [f"input:{n}:{inputs[n]['hash']}\n" for n in sorted(inputs)]
    return item_hash("".join(lines).encode())


def short(path: Path) -> str:
    """A path with the home folder written as ~, so a stamp holds no user name."""
    p, home = str(Path(path).expanduser().resolve()), str(Path.home())
    return "~" + p[len(home):] if p == home or p.startswith(home + os.sep) else p


def read_stamp(path: Path) -> dict:
    """A stamp/1 file. Transition: a duck-mascot manifest.json with a "kit" block reads as a stamp
    (hash = kit.hash, items = the variant hashes) until the kit writes its own stamp.json."""
    data = json.loads(Path(path).expanduser().read_text())
    if data.get("format") == FORMAT:
        return data
    if isinstance(data.get("kit"), dict) and "variants" in data:
        items = {n: v.get("hash", "") for n, v in data["variants"].items()}
        return {"format": FORMAT, "source": "duck-mascot", "hash": data["kit"]["hash"],
                "count": data["kit"].get("count", len(items)), "items": items, "inputs": {}}
    raise SystemExit(f"{path}: not a {FORMAT} stamp")


def write_stamp(path: Path, source: str, items: dict[str, str], inputs: dict[str, Path] | None = None) -> dict:
    """Write a stamp. items: name -> item hash (use item_hash). inputs: upstream name -> its stamp file."""
    if not NAME.match(source):
        raise SystemExit(f"source name {source!r}: use a-z, 0-9 and -")
    ins = {}
    for name, p in (inputs or {}).items():
        ins[name] = {"hash": read_stamp(p)["hash"], "from": short(p)}
    stamp = {"format": FORMAT, "source": source, "hash": stamp_hash(items, ins), "count": len(items),
             "items": dict(sorted(items.items())), "inputs": ins}
    Path(path).write_text(json.dumps(stamp, indent=1) + "\n")
    return stamp


def make(folder: Path, out: Path, source: str, inputs: dict[str, Path]) -> dict:
    items = {p.relative_to(folder).as_posix(): item_hash(p.read_bytes())
             for p in sorted(folder.rglob("*")) if p.is_file() and p.name != "stamp.json"}
    return write_stamp(out, source, items, inputs)


def sync(stamp_path: Path, lockdir: Path) -> Path:
    stamp = read_stamp(stamp_path)
    lockdir.mkdir(parents=True, exist_ok=True)
    lock = dict(stamp, synced={"from": short(stamp_path), "at": datetime.date.today().isoformat()})
    out = lockdir / f"{stamp['source']}.json"
    out.write_text(json.dumps(lock, indent=1) + "\n")
    return out


def changes(old: dict, new: dict) -> dict[str, list[str]]:
    a, b = old.get("items") or {}, new.get("items") or {}
    return {"added": sorted(set(b) - set(a)), "removed": sorted(set(a) - set(b)),
            "replaced": sorted(n for n in set(a) & set(b) if a[n] != b[n])}


def stale_inputs(stamp: dict) -> list[str]:
    """Lines for each input whose source moved on since this stamp was made."""
    out = []
    for name, i in (stamp.get("inputs") or {}).items():
        p = Path(i.get("from", "")).expanduser()
        if p.is_file() and read_stamp(p)["hash"] != i["hash"]:
            out.append(f"  stale: {stamp['source']} was built from {name} {i['hash']}, now {read_stamp(p)['hash']}; "
                       f"rebuild {stamp['source']} first")
    return out


def check_one(path: Path) -> int:
    data = json.loads(path.read_text())
    if "synced" not in data:  # a source stamp: only its inputs can be stale
        stale = stale_inputs(read_stamp(path))
        print(f"{data.get('source')}: " + ("stale" if stale else f"built from current inputs ({data['hash']})"))
        print("\n".join(stale)) if stale else None
        return 1 if stale else 0
    src = Path(data["synced"]["from"]).expanduser()
    if not src.is_file():
        print(f"{data['source']}: skipped, {data['synced']['from']} is not on this machine")
        return 0
    cur = read_stamp(src)
    stale = stale_inputs(cur)
    if cur["hash"] == data["hash"] and not stale:
        print(f"{data['source']}: in sync ({cur['hash']})")
        return 0
    if cur["hash"] != data["hash"]:
        print(f"{data['source']}: behind ({data['hash']} -> {cur['hash']}, {cur.get('count', '?')} items); resync")
        for k, v in changes(data, cur).items():
            if v:
                print(f"  {k}: {', '.join(v)}")
    print("\n".join(stale)) if stale else None
    return 1


def check(paths: list[Path]) -> int:
    files = [f for p in paths for f in (sorted(p.glob("*.json")) if p.is_dir() else [p])]
    return max([check_one(f) for f in files] or [0])


def main(argv: list[str]) -> int:
    if not argv or argv[0] not in ("make", "sync", "check"):
        print(__doc__)
        return 2
    cmd, rest = argv[0], argv[1:]
    if cmd == "make":
        opts = {"--out": None, "--source": None}
        inputs, pos, it = {}, [], iter(rest)
        for a in it:
            if a in opts:
                opts[a] = next(it)
            elif a == "--input":
                n, _, p = next(it).partition("=")
                inputs[n] = Path(p).expanduser()
            else:
                pos.append(a)
        folder = Path(pos[0])
        s = make(folder, Path(opts["--out"] or folder / "stamp.json"), opts["--source"], inputs)
        print(f"{s['source']}: {s['count']} items, hash {s['hash']}")
        return 0
    if cmd == "sync":
        print(f"lock -> {sync(Path(rest[0]).expanduser(), Path(rest[1]))}")
        return 0
    return check([Path(p).expanduser() for p in rest])


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
