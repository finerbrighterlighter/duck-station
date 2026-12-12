/// <reference path="../pb_data/types.d.ts" />
// Reading with audiobooks (2026-12-04, owner: "add all ABS, CWA and AniList in one Reading tile").
// settings.sources was one text value (a select): "both", "manga" or "books". It becomes a list of
// checkboxes: "manga", "books", "audiobooks".
//   "both"  -> ["manga", "books", "audiobooks"]  ("both" meant everything there was; the owner wants all in one)
//   "manga" -> ["manga"]
//   "books" -> ["books"]
// A record without `sources` stays without it: the default is all three.
// (web/src/lib/tile-options.ts legacyValue reads an older text value the same way.)
// Both the editable settings and the `published` snapshot are rewritten with SQL, so `pending`,
// `unpublish` and `updated` do not change and nothing becomes a pending change. Reading presets
// (tile_presets) get the same change. The down migration writes a text value back.

const UP = { both: ["manga", "books", "audiobooks"], manga: ["manga"], books: ["books"] }

function parse(s) {
  if (!s || s === "null") return null
  try { return JSON.parse(s) } catch (_) { return null }
}

function copy(settings) {
  const out = {}
  for (const k in settings) out[k] = settings[k]
  return out
}

function up(settings) {
  if (!settings || typeof settings !== "object" || typeof settings.sources !== "string") return settings
  const out = copy(settings)
  if (UP[out.sources]) out.sources = UP[out.sources].slice()
  else delete out.sources // an unknown text value: the default (all three), as the site already showed
  return out
}

function down(settings) {
  if (!settings || typeof settings !== "object" || !Array.isArray(settings.sources)) return settings
  const out = copy(settings)
  const has = (v) => out.sources.indexOf(v) >= 0
  if (has("manga") && has("books")) out.sources = "both"
  else if (has("manga")) out.sources = "manga"
  else if (has("books")) out.sources = "books"
  else delete out.sources
  return out
}

function rewrite(app, fn) {
  const rows = arrayOf(new DynamicModel({ id: "", settings: "", published: "" }))
  app.db().newQuery("SELECT id, COALESCE(settings, '') AS settings, COALESCE(published, '') AS published FROM tiles WHERE type = 'Reading'").all(rows)
  for (const r of rows) {
    const settings = parse(r.settings)
    const pub = parse(r.published)
    const s2 = settings ? fn(settings) : settings
    const p2 = pub && typeof pub === "object" && pub.settings ? fn(pub.settings) : null
    if (s2 === settings && (!p2 || p2 === pub.settings)) continue // nothing to change: no write at all
    if (p2) pub.settings = p2
    app.db().newQuery("UPDATE tiles SET settings = {:settings}, published = {:published} WHERE id = {:id}")
      .bind({ id: r.id, settings: settings ? JSON.stringify(s2) : r.settings || null, published: pub ? JSON.stringify(pub) : (r.published || null) })
      .execute()
  }
  try { app.findCollectionByNameOrId("tile_presets") } catch (_) { return }
  const presets = arrayOf(new DynamicModel({ id: "", settings: "" }))
  app.db().newQuery("SELECT id, COALESCE(settings, '') AS settings FROM tile_presets WHERE type = 'Reading'").all(presets)
  for (const r of presets) {
    const settings = parse(r.settings)
    if (!settings) continue
    const s2 = fn(settings)
    if (s2 === settings) continue
    app.db().newQuery("UPDATE tile_presets SET settings = {:settings} WHERE id = {:id}")
      .bind({ id: r.id, settings: JSON.stringify(s2) }).execute()
  }
}

migrate((app) => rewrite(app, up), (app) => rewrite(app, down))
