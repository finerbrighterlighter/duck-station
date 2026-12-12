# Stamps (format `stamp/1`)

A stamp tells a consumer that a source's output changed, and what changed.
One small script, `stamp.py` (standard library only), makes and checks stamps.
Each repo keeps its own copy of `stamp.py` and this file. Keep the copies the same.

## Words

| Word | Meaning |
|---|---|
| Source | A repo or build step that makes output for others (the duck kit, the screensaver) |
| Consumer | A repo that copies a source's output (duck_station) |
| Item | One unit of a source's output: a file, or a duck. The source decides |
| Stamp | `stamp.json`, written by the source at each build: what the source offers now |
| Lock | A copy of a stamp, kept by the consumer at each sync: what the consumer copied last |

## Files

| File | Written by | Path | Content |
|---|---|---|---|
| Stamp | Source, at each build | `<output folder>/stamp.json`, beside the files a consumer copies | `format`, `source`, `hash`, `count`, `items`, `inputs` |
| Lock | Consumer, at each sync | `<consumer repo>/stamps/<source>.json` | The stamp, unchanged, plus `synced: {from, at}` |

```json
{
 "format": "stamp/1",
 "source": "duck-screens-saver",
 "hash": "a1b2c3d4e5f60718",
 "count": 28,
 "items": {"animation.html": "…", "animation/assets.js": "…"},
 "inputs": {"duck-mascot": {"hash": "8763a5a96f11a191", "from": "~/Sandbox/duck_mascot/out/manifest.json"}}
}
```

| Field | Meaning |
|---|---|
| `source` | The source name: `a-z`, `0-9` and `-`. The lock file name is `<source>.json` |
| `items` | Item name → item hash |
| `inputs` | Upstream source name → the `hash` of its stamp at build time, and `from`, the path of that stamp |
| `hash` | One hash over all items and inputs. It changes when any item or input changes |
| `synced` | Lock only. `from`: the path of the source's stamp. `at`: the sync date. Not part of `hash` |

Paths start with `~` for the home folder, so a stamp holds no user name.

## Hashes

1. An item hash is the SHA-256 of the item's bytes, cut to the first 16 hex characters.
2. The stamp `hash` is the same cut SHA-256 of these lines, joined: `item:<name>:<hash>\n` for each item, sorted by name, then `input:<name>:<hash>\n` for each input, sorted by name.
3. A source whose items are not files (one item per duck) computes its own item hashes and calls `write_stamp()`.

## Flow

```
SOURCE                                   CONSUMER
build ──► <output>/stamp.json
             │  sync: copy the files, then `stamp.py sync STAMP stamps/`
             └──────────────────────────► stamps/<source>.json  (lock)
                                              │
check: `stamp.py check stamps/` ── reads synced.from ──► current stamp, compares
```

A chain: a source can also be a consumer. It records each upstream stamp in its `inputs`, not in a lock.

```
duck_mascot out/stamp.json ──input──► saver web/animation/stamp.json ──sync──► duck_station stamps/
```

## Check results

| State | Test | Action | Exit |
|---|---|---|---|
| In sync | Lock `hash` = current `hash`, and no input is stale | Nothing | 0 |
| Behind | Lock `hash` ≠ current `hash` | Resync. The output lists added, removed and replaced items | 1 |
| Stale | An input `hash` in the current stamp ≠ that upstream's current `hash` | Rebuild the source first, then resync | 1 |
| Skipped | `synced.from` is not on this machine (a public clone) | Nothing | 0 |

`stamp.py check` takes lock files, folders of locks, or a source stamp (then it checks only the inputs).

## Commands

| Command | Use |
|---|---|
| `stamp.py make DIR [--out FILE] --source NAME [--input NAME=STAMP]` | A source whose items are the files under DIR |
| `write_stamp(path, source, items, inputs)` | A source with its own items (import `stamp.py`) |
| `stamp.py sync STAMP LOCKDIR` | A consumer, after it copies the files |
| `stamp.py check PATH ...` | A consumer build check, or a source checking its inputs |

## Transition

The duck kit writes `out/manifest.json` with a `kit` block, not a `stamp.json`, until the kit agent adds one.
`read_stamp()` reads that manifest as a stamp: `hash` = `kit.hash`, items = the variant hashes.
