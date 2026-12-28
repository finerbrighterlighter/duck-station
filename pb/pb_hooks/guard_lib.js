/// <reference path="../pb_data/types.d.ts" />
// Write-boundary guard helpers (backend pass 2026-12-27).
// Loaded by guard.pb.js inside each Goja handler runtime.

const NOT_EDITABLE = {
  id: 1,
  collectionId: 1,
  collectionName: 1,
  created: 1,
  updated: 1,
  expand: 1,
  pending: 1,
  published: 1,
  published_at: 1,
  unpublish: 1,
  publish_at: 1,
}

const OBJECT_FIELDS = {
  profile: ["data"],
  settings: ["data"],
  pages: ["data"],
  institutions: ["data"],
  blood_centres: ["data"],
  tiles: ["settings", "layout", "i18n"],
  cv_entries: ["fields"],
  posts: ["image_names"],
  works: ["facts"],
}

// Match admin/src/live.ts FALSE_IS_EMPTY: only cv_entries.fields treats nested false as empty.
const FALSE_IS_EMPTY = {
  cv_entries: { fields: 1 },
}

function parseJson(raw) {
  if (raw === null || raw === undefined) return null
  if (typeof raw !== "string") return raw
  const s = raw.trim()
  if (!s || s === "null") return null
  try {
    return JSON.parse(s)
  } catch (_) {
    return undefined
  }
}

function isPlainObject(v) {
  return !!v && typeof v === "object" && !Array.isArray(v)
}

function isEmpty(v) {
  if (v === null || v === undefined || v === "" || v === false) return true
  if (Array.isArray(v)) return v.length === 0
  if (typeof v === "object") return Object.keys(v).length === 0
  return false
}

function trimmed(v, offIsEmpty) {
  if (Array.isArray(v)) return v.map((x) => trimmed(x, offIsEmpty))
  if (v && typeof v === "object") {
    const out = {}
    for (const k in v) {
      const t = trimmed(v[k], offIsEmpty)
      if (!isEmpty(t) || (t === false && !offIsEmpty)) out[k] = t
    }
    return out
  }
  return v
}

function stable(v) {
  if (Array.isArray(v)) return "[" + v.map(stable).join(",") + "]"
  if (v && typeof v === "object") {
    const keys = Object.keys(v).sort()
    return "{" + keys.map((k) => JSON.stringify(k) + ":" + stable(v[k])).join(",") + "}"
  }
  return JSON.stringify(v)
}

function deepSame(a, b, offIsEmpty) {
  const ta = trimmed(a, !!offIsEmpty)
  const tb = trimmed(b, !!offIsEmpty)
  if (isEmpty(ta) && isEmpty(tb)) return true
  return stable(ta) === stable(tb)
}

function fieldValue(rec, f) {
  const name = f.getName()
  const typ = typeof f.type === "function" ? f.type() : ""
  if (typ === "json") {
    return parseJson(rec.getString(name))
  }
  if (typ === "bool") {
    return rec.getBool(name)
  }
  if (typ === "number") {
    return rec.getFloat(name)
  }
  if (typ === "file") {
    const v = rec.get(name)
    return Array.isArray(v) ? v.slice() : v
  }
  return rec.getString(name)
}

function loadTileTypes(hooksDir) {
  const key = "htb.guard.tileTypes"
  try {
    const cached = $app.store().get(key)
    if (cached) return JSON.parse(cached)
  } catch (_) {}
  const root = $filepath.dir($filepath.dir(hooksDir))
  const path = root + "/web/src/components/tiles/registry.json"
  try {
    const reg = JSON.parse(toString($os.readFile(path)))
    const map = {}
    if (Array.isArray(reg)) {
      for (const item of reg) {
        if (item && item.type) map[item.type] = 1
      }
    } else if (isPlainObject(reg)) {
      for (const k in reg) map[k] = 1
    }
    if (Object.keys(map).length > 0) {
      try { $app.store().set(key, JSON.stringify(map)) } catch (_) {}
      return map
    }
  } catch (_) {}
  return null
}

function validateShapes(rec, hooksDir) {
  const coll = rec.collection().name
  const objFields = OBJECT_FIELDS[coll]
  if (objFields) {
    for (const name of objFields) {
      const raw = rec.getString(name)
      if (!raw || raw.trim() === "" || raw.trim() === "null") continue
      const parsed = parseJson(raw)
      if (!isPlainObject(parsed)) {
        throw new BadRequestError(coll + "." + name + " must be a JSON object")
      }
    }
  }
  if (coll === "tiles") {
    const t = rec.getString("type")
    if (t) {
      const types = loadTileTypes(hooksDir)
      if (types && !types[t]) {
        throw new BadRequestError("tiles.type is not in registry: " + t)
      }
    }
  }
}

function matchesPublished(rec, pub) {
  const coll = rec.collection().name
  const offMap = FALSE_IS_EMPTY[coll] || {}
  for (const f of rec.collection().fields) {
    const name = f.getName()
    if (NOT_EDITABLE[name]) continue
    if (!deepSame(fieldValue(rec, f), pub[name], !!offMap[name])) return false
  }
  return true
}

function editableChanged(rec, orig) {
  const coll = rec.collection().name
  const offMap = FALSE_IS_EMPTY[coll] || {}
  for (const f of rec.collection().fields) {
    const name = f.getName()
    if (NOT_EDITABLE[name]) continue
    if (!deepSame(fieldValue(rec, f), fieldValue(orig, f), !!offMap[name])) return true
  }
  return false
}

function onCreate(rec, hooksDir) {
  validateShapes(rec, hooksDir)
  // Empty seeded singletons (profile/settings during migrations) stay pending=false until edited.
  const coll = rec.collection().name
  if (coll === "profile" || coll === "settings") {
    const d = parseJson(rec.getString("data"))
    if (!isPlainObject(d) || Object.keys(d).length === 0) return
  }
  // A never-published draft must be pending so it cannot become an invisible zombie record.
  // Records created with published_at set (e.g. removed historical rows) are left untouched.
  const pub = parseJson(rec.getString("published"))
  if (!isPlainObject(pub) && !rec.getString("published_at") && !rec.getBool("pending")) {
    rec.set("pending", true)
  }
}

function onUpdate(rec, hooksDir) {
  validateShapes(rec, hooksDir)
  // Publish commits and fixture updates write `published` or `published_at`: never override `pending`.
  const orig = rec.original()
  if (rec.getString("published") !== orig.getString("published")) return
  if (rec.getString("published_at") !== orig.getString("published_at")) return
  if (rec.getBool("pending") || rec.getBool("unpublish")) return
  const pub = parseJson(rec.getString("published"))
  if (!isPlainObject(pub)) return
  if (!editableChanged(rec, orig)) return
  if (!matchesPublished(rec, pub)) {
    rec.set("pending", true)
  }
}

module.exports = { onCreate, onUpdate, deepSame }
