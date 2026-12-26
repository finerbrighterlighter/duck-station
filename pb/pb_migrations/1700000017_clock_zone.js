/// <reference path="../pb_data/types.d.ts" />
// Tile templates step 3 (2026-12-04, docs/plans/done/2026-12-04-tile-templates.md, decisions R1-Q4 /
// R2-Q5): the Clock tile picks its time zone from a checked list. settings.timezone (an IANA
// name) becomes settings.zone:
//   Asia/Yangon -> "yangon", Asia/Bangkok -> "bangkok", UTC -> "utc",
//   Europe/Oslo -> "trondheim" when the city says Trondheim, else "oslo";
//   any other zone -> "other", and `timezone` stays (the site checks it with Intl);
//   no timezone -> "bangkok" (the old default).
// A listed zone drops `timezone`. `city` stays exactly as stored ("BANGKOK"), so the label
// reads "Time in BANGKOK" as before: the published look does not change.
// (web/src/lib/tile-options.ts migrateClock does the same; the site still reads an older
// record without `zone` the same way.)
// Both the editable settings and the `published` snapshot are rewritten with SQL, so `pending`,
// `unpublish` and `updated` do not change and nothing becomes a pending change. Clock presets
// (tile_presets) get the same change. The down migration writes `timezone` back from `zone`.

const ZONES = { yangon: "Asia/Yangon", bangkok: "Asia/Bangkok", trondheim: "Europe/Oslo", oslo: "Europe/Oslo", utc: "UTC" }

function parse(s) {
  if (!s || s === "null") return null
  try { return JSON.parse(s) } catch (_) { return null }
}

function up(settings) {
  if (!settings || typeof settings !== "object") return settings
  if (settings.zone !== undefined && settings.zone !== "") return settings
  const tz = String(settings.timezone || "").trim()
  let zone = "bangkok"
  if (tz) {
    const hits = Object.keys(ZONES).filter((k) => ZONES[k] === tz)
    if (!hits.length) zone = "other"
    else {
      const city = String(settings.city || "").trim().toLowerCase()
      zone = hits.find((k) => k === city) || (hits.indexOf("oslo") >= 0 ? "oslo" : hits[0])
    }
  }
  const out = {}
  for (const k in settings) out[k] = settings[k]
  out.zone = zone
  if (zone !== "other") delete out.timezone
  return out
}

function down(settings) {
  if (!settings || typeof settings !== "object" || settings.zone === undefined) return settings
  const out = {}
  for (const k in settings) out[k] = settings[k]
  if (ZONES[out.zone]) out.timezone = ZONES[out.zone]
  delete out.zone
  return out
}

function rewrite(app, fn) {
  const rows = arrayOf(new DynamicModel({ id: "", settings: "", published: "" }))
  app.db().newQuery("SELECT id, COALESCE(settings, '') AS settings, COALESCE(published, '') AS published FROM tiles WHERE type = 'Clock'").all(rows)
  for (const r of rows) {
    const settings = parse(r.settings)
    const pub = parse(r.published)
    if (pub && typeof pub === "object" && pub.settings) pub.settings = fn(pub.settings)
    app.db().newQuery("UPDATE tiles SET settings = {:settings}, published = {:published} WHERE id = {:id}")
      .bind({ id: r.id, settings: settings ? JSON.stringify(fn(settings)) : r.settings || null, published: pub ? JSON.stringify(pub) : (r.published || null) })
      .execute()
  }
  let presets = []
  try { app.findCollectionByNameOrId("tile_presets") } catch (_) { return }
  presets = arrayOf(new DynamicModel({ id: "", settings: "" }))
  app.db().newQuery("SELECT id, COALESCE(settings, '') AS settings FROM tile_presets WHERE type = 'Clock'").all(presets)
  for (const r of presets) {
    const settings = parse(r.settings)
    if (!settings) continue
    app.db().newQuery("UPDATE tile_presets SET settings = {:settings} WHERE id = {:id}")
      .bind({ id: r.id, settings: JSON.stringify(fn(settings)) }).execute()
  }
}

migrate((app) => rewrite(app, up), (app) => rewrite(app, down))
