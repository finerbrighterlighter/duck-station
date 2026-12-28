/// <reference path="../pb_data/types.d.ts" />
// Time zones as IANA names (2026-12-04, owner request: "For tiles that show a clock, make it take
// an IANA time zone name and a city name, instead of presets"). Clock (zone, offset_from), Three
// cities (zone1..zone3), Daylight (zone) and Working hours (zone) keep one key per zone, an IANA
// name, and a free-text city beside it:
//   a preset (yangon, bangkok, trondheim, oslo, utc) -> its IANA name; trondheim also writes the
//     city "Trondheim" when the city is empty (Europe/Oslo alone reads "Oslo");
//   "other" -> the typed `timezone` (empty: "UTC", as the site showed); the "other" key goes;
//   a Clock from before step 3 (`timezone`, no `zone`) -> zone = timezone.
// web/src/lib/tile-options.ts migrateZones does the same (the site reads an unmigrated record
// the same way). The editable settings and the published snapshot change together, so no tile
// becomes pending and the site output stays the same. Tile presets get the same change.
// The down migration writes "other" + `timezone` back (a listed IANA name stays "other").

const PRESETS = {
  yangon: ["Asia/Yangon", "Yangon"], bangkok: ["Asia/Bangkok", "Bangkok"], trondheim: ["Europe/Oslo", "Trondheim"],
  oslo: ["Europe/Oslo", "Oslo"], utc: ["UTC", "UTC"],
}
// [zone key, older "other" key, city key] per template
const KEYS = {
  Clock: [["zone", "timezone", "city"], ["offset_from", "", "offset_city"]],
  Cities: [["zone1", "timezone1", "city1"], ["zone2", "timezone2", "city2"], ["zone3", "timezone3", "city3"]],
  Daylight: [["zone", "timezone", ""]],
  WorkHours: [["zone", "timezone", "city"]],
}

function parse(s) {
  if (!s || s === "null") return null
  try { return JSON.parse(s) } catch (_) { return null }
}
const str = (v) => (v === undefined || v === null ? "" : String(v)).trim()
const lastPart = (tz) => tz.split("/").pop().replace(/_/g, " ")
function copy(o) { const out = {}; for (const k in o) out[k] = o[k]; return out }

function up(type, settings) {
  if (!settings || typeof settings !== "object") return settings
  const out = copy(settings)
  for (const [zk, tk, ck] of KEYS[type]) {
    const raw = str(settings[zk])
    const other = tk ? str(settings[tk]) : ""
    const p = PRESETS[raw]
    if (p) {
      out[zk] = p[0]
      if (ck && !str(settings[ck]) && lastPart(p[0]) !== p[1]) out[ck] = p[1]
    } else if (raw === "other") out[zk] = other || "UTC"
    else if (raw === "" && type === "Clock" && zk === "zone" && other) out[zk] = other
    if (tk) delete out[tk]
  }
  return out
}

function down(type, settings) {
  if (!settings || typeof settings !== "object") return settings
  const out = copy(settings)
  for (const [zk, tk] of KEYS[type]) {
    const v = str(settings[zk])
    if (!tk || !v || v === "none") continue
    out[zk] = "other"
    out[tk] = v
  }
  return out
}

function rewrite(app, fn) {
  const types = Object.keys(KEYS).map((t) => `'${t}'`).join(", ")
  const rows = arrayOf(new DynamicModel({ id: "", type: "", settings: "", published: "" }))
  app.db().newQuery(`SELECT id, type, COALESCE(settings, '') AS settings, COALESCE(published, '') AS published FROM tiles WHERE type IN (${types})`).all(rows)
  for (const r of rows) {
    const settings = parse(r.settings)
    const pub = parse(r.published)
    if (pub && typeof pub === "object" && pub.settings) pub.settings = fn(r.type, pub.settings)
    app.db().newQuery("UPDATE tiles SET settings = {:settings}, published = {:published} WHERE id = {:id}")
      .bind({ id: r.id, settings: settings ? JSON.stringify(fn(r.type, settings)) : r.settings || null, published: pub ? JSON.stringify(pub) : (r.published || null) })
      .execute()
  }
  try { app.findCollectionByNameOrId("tile_presets") } catch (_) { return }
  const presets = arrayOf(new DynamicModel({ id: "", type: "", settings: "" }))
  app.db().newQuery(`SELECT id, type, COALESCE(settings, '') AS settings FROM tile_presets WHERE type IN (${types})`).all(presets)
  for (const r of presets) {
    const settings = parse(r.settings)
    if (!settings) continue
    app.db().newQuery("UPDATE tile_presets SET settings = {:settings} WHERE id = {:id}")
      .bind({ id: r.id, settings: JSON.stringify(fn(r.type, settings)) }).execute()
  }
}

migrate((app) => rewrite(app, up), (app) => rewrite(app, down))
