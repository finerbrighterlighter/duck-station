/// <reference path="../pb_data/types.d.ts" />
// Old tile snapshots in `versions` get the current shape (pass-types, 2026-12-12). Live tiles
// already have it (1700000015, 1700000026, 1700000030 rewrote them); only the History kept
// the old shapes, so the site and the admin carried readers for them. This migration ADDS the
// current fields to each old snapshot and leaves every old key in place:
//   no layout_name        -> layout_name: the record's layout now (tiles row), else the first
//                            layout the snapshot is on (desktop unless its slot is hidden)
//   a phone snapshot with a valid settings.colour_phone -> settings.colour = colour_phone
//   label_mm, settings.title_my / text_my and no i18n.mm -> i18n.mm {label, title, text}
//                            (the rule of web/src/lib/tile-i18n.ts legacyToI18n)
//   type "Photo"           -> "Unsplash" (settings.source "unsplash"), else "MyPhoto"
// Each changed snapshot gets `_shape`: {"was": {<path>: old value}, "added": [<paths>]}. The
// admin History shows and restores only the fields a record has, so it never shows `_shape`.
// Only the `snapshot` column of the changed rows is written (no other column, no record).
// Down: each snapshot with `_shape` gets its old values back, the added paths go, `_shape` goes.

const LAYOUTS = ["desktop", "phone"]
const COLOURS = ["yellow", "navy", "light", "white"]
const PATHS = ["type", "layout_name", "settings.colour", "i18n"]

function parse(s) {
  if (!s || s === "null") return null
  try { return JSON.parse(s) } catch (_) { return null }
}
const str = (v) => (typeof v === "string" ? v : v === null || v === undefined ? "" : String(v))
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v)

function getPath(o, path) {
  const [a, b] = path.split(".")
  if (!b) return { has: a in o, value: o[a] }
  return isObj(o[a]) && b in o[a] ? { has: true, value: o[a][b] } : { has: false }
}
function setPath(o, path, value) {
  const [a, b] = path.split(".")
  if (!b) { o[a] = value; return }
  if (!isObj(o[a])) o[a] = {}
  o[a][b] = value
}
function dropPath(o, path) {
  const [a, b] = path.split(".")
  if (!b) { delete o[a]; return }
  if (isObj(o[a])) delete o[a][b]
}

// the Burmese texts of an old snapshot (tile-i18n.ts legacyMm), or null
function legacyMm(snap) {
  const s = isObj(snap.settings) ? snap.settings : {}
  const t = {}
  if (str(snap.label_mm).trim()) t.label = str(snap.label_mm)
  if (s.title_my !== undefined && str(s.title_my) !== "") t.title = str(s.title_my)
  if (s.text_my !== undefined && str(s.text_my) !== "") t.text = str(s.text_my)
  return Object.keys(t).length ? t : null
}

// the current-shape values of one snapshot: {path: new value}, empty when it has the shape
function changes(snap, ownLayout) {
  const out = {}
  const settings = isObj(snap.settings) ? snap.settings : {}
  if (snap.type === "Photo") out.type = settings.source === "unsplash" ? "Unsplash" : "MyPhoto"
  let which = LAYOUTS.indexOf(snap.layout_name) >= 0 ? snap.layout_name : ""
  if (!which) {
    const hidden = (w) => isObj(snap.layout) && isObj(snap.layout[w]) && snap.layout[w].hidden === true
    which = ownLayout || LAYOUTS.find((w) => !hidden(w)) || "desktop"
    out.layout_name = which
  }
  const phone = settings.colour_phone
  if (which === "phone" && COLOURS.indexOf(phone) >= 0 && settings.colour !== phone) out["settings.colour"] = phone
  const mm = legacyMm(snap)
  const i18n = isObj(snap.i18n) ? snap.i18n : null
  if (mm && !(i18n && isObj(i18n.mm))) out.i18n = Object.assign({}, i18n || {}, { mm: mm })
  return out
}

migrate((app) => {
  const own = {}
  const tiles = arrayOf(new DynamicModel({ id: "", layout_name: "" }))
  app.db().newQuery("SELECT id, layout_name FROM tiles").all(tiles)
  for (const t of tiles) own[t.id] = t.layout_name

  const rows = arrayOf(new DynamicModel({ id: "", record: "", snapshot: "" }))
  app.db().newQuery("SELECT id, record, COALESCE(snapshot, '') AS snapshot FROM versions WHERE coll = 'tiles'").all(rows)
  for (const r of rows) {
    const snap = parse(r.snapshot)
    if (!isObj(snap) || isObj(snap._shape)) continue
    const set = changes(snap, LAYOUTS.indexOf(own[r.record]) >= 0 ? own[r.record] : "")
    const paths = PATHS.filter((p) => p in set)
    if (!paths.length) continue
    const shape = { was: {}, added: [] }
    for (const p of paths) {
      const old = getPath(snap, p)
      if (old.has) shape.was[p] = old.value
      else shape.added.push(p)
      setPath(snap, p, set[p])
    }
    snap._shape = shape
    app.db().newQuery("UPDATE versions SET snapshot = {:snapshot} WHERE id = {:id}")
      .bind({ id: r.id, snapshot: JSON.stringify(snap) }).execute()
  }
}, (app) => {
  const rows = arrayOf(new DynamicModel({ id: "", snapshot: "" }))
  app.db().newQuery("SELECT id, COALESCE(snapshot, '') AS snapshot FROM versions WHERE coll = 'tiles'").all(rows)
  for (const r of rows) {
    const snap = parse(r.snapshot)
    if (!isObj(snap) || !isObj(snap._shape)) continue
    const shape = snap._shape
    delete snap._shape
    for (const p of shape.added || []) dropPath(snap, p)
    for (const p of Object.keys(shape.was || {})) setPath(snap, p, shape.was[p])
    app.db().newQuery("UPDATE versions SET snapshot = {:snapshot} WHERE id = {:id}")
      .bind({ id: r.id, snapshot: JSON.stringify(snap) }).execute()
  }
})
