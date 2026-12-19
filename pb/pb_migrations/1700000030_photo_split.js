/// <reference path="../pb_data/types.d.ts" />
// Photo tile split (2026-12-05, docs/plans/done/2026-12-05-portrait-tile.md P8): the one "Photo" tile
// type becomes two types (web/src/lib/photo-type.ts):
//   "Photo" with settings.source "unsplash"  -> "Unsplash"
//   any other "Photo"                       -> "MyPhoto"
// Only the type changes; the settings stay as they are (lossless). Both the `type` column and the
// `published` snapshot's type are rewritten with SQL, so `pending`, `unpublish` and `updated` do not
// change and nothing becomes a pending change. Photo presets (tile_presets) get the same change.
// `versions` rows keep their old snapshots: the site and the admin read an old "Photo" as its new
// type (fromLegacyPhoto). The down migration writes "Photo" back.

function parse(s) {
  if (!s || s === "null") return null
  try { return JSON.parse(s) } catch (_) { return null }
}

const upType = (type, settings) =>
  type !== "Photo" ? type : (settings && settings.source === "unsplash" ? "Unsplash" : "MyPhoto")
const downType = (type) => (type === "MyPhoto" || type === "Unsplash" ? "Photo" : type)

function rewrite(app, fn, types) {
  const where = "type IN (" + types.map((t) => "'" + t + "'").join(", ") + ")"
  const rows = arrayOf(new DynamicModel({ id: "", type: "", settings: "", published: "" }))
  // every tile (a few dozen rows): a record's editable type and its published type can differ
  app.db().newQuery("SELECT id, type, COALESCE(settings, '') AS settings, COALESCE(published, '') AS published FROM tiles").all(rows)
  for (const r of rows) {
    const type = fn(r.type, parse(r.settings))
    const pub = parse(r.published)
    let pubText = r.published || null
    if (pub && typeof pub === "object" && typeof pub.type === "string") {
      const t2 = fn(pub.type, pub.settings)
      if (t2 !== pub.type) { pub.type = t2; pubText = JSON.stringify(pub) }
    }
    if (type === r.type && pubText === (r.published || null)) continue // nothing to change: no write at all
    app.db().newQuery("UPDATE tiles SET type = {:type}, published = {:published} WHERE id = {:id}")
      .bind({ id: r.id, type: type, published: pubText }).execute()
  }
  try { app.findCollectionByNameOrId("tile_presets") } catch (_) { return }
  const presets = arrayOf(new DynamicModel({ id: "", type: "", settings: "" }))
  app.db().newQuery("SELECT id, type, COALESCE(settings, '') AS settings FROM tile_presets WHERE " + where).all(presets)
  for (const r of presets) {
    const type = fn(r.type, parse(r.settings))
    if (type !== r.type) app.db().newQuery("UPDATE tile_presets SET type = {:type} WHERE id = {:id}").bind({ id: r.id, type: type }).execute()
  }
}

migrate((app) => rewrite(app, upType, ["Photo"]), (app) => rewrite(app, downType, ["MyPhoto", "Unsplash"]))
