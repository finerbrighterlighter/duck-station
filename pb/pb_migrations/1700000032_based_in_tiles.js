/// <reference path="../pb_data/types.d.ts" />
// Based in (2026-12-05, owner: "One setting is better. I cannot think of a situation where my
// location and my working hours clock would be different. Except the multiclock tile, which needs
// manual setting for each."). One site-wide setting, settings.data.based_in (web/src/lib/based-in.ts).
// Working hours tiles always follow it; a Clock tile follows it while its zone is empty (Automatic).
// This migration moves the tiles that already show the base onto it:
//   Working hours and Clock: when the tile's zone (empty: Asia/Bangkok, the old default) is the
//   base zone and the city it shows (its city, else the zone's last part) is the base city, the
//   zone, the city and an older `timezone` key go, and a label that names that city literally
//   ("Bangkok (usually)") names {city} instead ("{city} (usually)"), so it shows the same text now
//   and the new city after a move.
//   Any other tile stays pinned: an empty zone is written as Asia/Bangkok (the old default is gone).
// The base: the settings record's based_in, else its older duck_rules.base, else Asia/Bangkok; its
// city, else the zone's last part. The moves are not read (the base zone as stored): run it before
// the first move date (2027-01-19); after it, a matching tile would show the new place at once.
// The editable settings and the published snapshot change together (each through the same rule),
// so no tile becomes pending and the site output stays the same. Tile presets get the same change.
// Down: a tile with no zone gets the base zone and city back, and {city} in its label becomes the
// base city (the same text on the site; a label that had {city} before also gets the city), and
// the settings record gets the zones of based_in back as duck_rules.base when it has duck_rules
// without a base (the older code reads only that key for the Name tile rules).

const TYPES = ["WorkHours", "Clock"]
const OLD_DEFAULT = "Asia/Bangkok"

function parse(s) {
  if (!s || s === "null") return null
  try { return JSON.parse(s) } catch (_) { return null }
}
const str = (v) => (v === undefined || v === null ? "" : String(v)).trim()
const lastPart = (tz) => tz.split("/").pop().replace(/_/g, " ")
function copy(o) { const out = {}; for (const k in o) out[k] = o[k]; return out }

function baseOf(app) {
  const rows = arrayOf(new DynamicModel({ data: "" }))
  try {
    app.db().newQuery("SELECT COALESCE(data, '') AS data FROM settings ORDER BY created LIMIT 1").all(rows)
  } catch (_) { /* no settings collection */ }
  const data = rows.length ? parse(rows[0].data) : null
  let b = data && typeof data === "object" ? data.based_in : null
  if (!b || typeof b !== "object") b = data && data.duck_rules && typeof data.duck_rules === "object" ? data.duck_rules.base : null
  const zone = b && typeof b === "object" && str(b.zone) ? str(b.zone) : OLD_DEFAULT
  return { zone, city: (b && typeof b === "object" && str(b.city)) || lastPart(zone) }
}

function up(settings, base) {
  if (!settings || typeof settings !== "object") return settings
  const zone = str(settings.zone) || OLD_DEFAULT
  const shown = str(settings.city) || lastPart(zone)
  const out = copy(settings)
  if (zone === base.zone && shown === base.city) {
    delete out.zone
    delete out.city
    delete out.timezone
    const label = str(settings.label)
    if (label && label.indexOf("{city}") < 0 && label.indexOf(shown) >= 0) out.label = label.split(shown).join("{city}")
  } else if (!str(settings.zone)) out.zone = OLD_DEFAULT
  return out
}

function down(settings, base) {
  if (!settings || typeof settings !== "object" || str(settings.zone)) return settings
  const out = copy(settings)
  out.zone = base.zone
  out.city = base.city
  if (typeof settings.label === "string" && settings.label.indexOf("{city}") >= 0) out.label = settings.label.split("{city}").join(base.city)
  return out
}

/** Down: the zones of based_in back into duck_rules.base (editable and published), when it has none. */
function restoreBase(app) {
  const rows = arrayOf(new DynamicModel({ id: "", data: "", published: "" }))
  try {
    app.db().newQuery("SELECT id, COALESCE(data, '') AS data, COALESCE(published, '') AS published FROM settings").all(rows)
  } catch (_) { return }
  const back = (d) => {
    if (!d || typeof d !== "object" || !d.based_in || typeof d.based_in !== "object") return d
    const dr = d.duck_rules && typeof d.duck_rules === "object" ? copy(d.duck_rules) : null
    // no duck_rules: the older code shows the seed rules; an empty list there would turn them off,
    // so the base is not written (that code then uses Bangkok, the same before the first move)
    if (!dr || dr.base) return d
    const b = d.based_in
    const out = copy(d)
    const base = { zone: b.zone }
    if (Array.isArray(b.moves)) base.moves = b.moves.map((m) => ({ from: m && m.from, zone: m && m.zone }))
    out.duck_rules = dr
    out.duck_rules.base = base
    return out
  }
  for (const r of rows) {
    const data = parse(r.data)
    const pub = parse(r.published)
    if (pub && typeof pub === "object" && pub.data) pub.data = back(pub.data)
    app.db().newQuery("UPDATE settings SET data = {:data}, published = {:published} WHERE id = {:id}")
      .bind({ id: r.id, data: data ? JSON.stringify(back(data)) : r.data || null, published: pub ? JSON.stringify(pub) : (r.published || null) })
      .execute()
  }
}

function rewrite(app, fn) {
  const base = baseOf(app)
  const types = TYPES.map((t) => `'${t}'`).join(", ")
  const rows = arrayOf(new DynamicModel({ id: "", settings: "", published: "" }))
  app.db().newQuery(`SELECT id, COALESCE(settings, '') AS settings, COALESCE(published, '') AS published FROM tiles WHERE type IN (${types})`).all(rows)
  for (const r of rows) {
    const settings = parse(r.settings)
    const pub = parse(r.published)
    if (pub && typeof pub === "object" && pub.settings) pub.settings = fn(pub.settings, base)
    app.db().newQuery("UPDATE tiles SET settings = {:settings}, published = {:published} WHERE id = {:id}")
      .bind({ id: r.id, settings: settings ? JSON.stringify(fn(settings, base)) : r.settings || null, published: pub ? JSON.stringify(pub) : (r.published || null) })
      .execute()
  }
  try { app.findCollectionByNameOrId("tile_presets") } catch (_) { return }
  const presets = arrayOf(new DynamicModel({ id: "", settings: "" }))
  app.db().newQuery(`SELECT id, COALESCE(settings, '') AS settings FROM tile_presets WHERE type IN (${types})`).all(presets)
  for (const r of presets) {
    const settings = parse(r.settings)
    if (!settings) continue
    app.db().newQuery("UPDATE tile_presets SET settings = {:settings} WHERE id = {:id}")
      .bind({ id: r.id, settings: JSON.stringify(fn(settings, base)) }).execute()
  }
}

migrate((app) => rewrite(app, up), (app) => { rewrite(app, down); restoreBase(app) })
