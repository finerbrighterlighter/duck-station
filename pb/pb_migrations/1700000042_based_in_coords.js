/// <reference path="../pb_data/types.d.ts" />
// Based in coordinates (weather ducks, 2026-12-06, docs/plans/done/2026-12-06-weather-ducks.md).
// settings.data.based_in gets `lat` and `lon` for the base and for each move. Each publish writes
// them to /data/place.json; now.py on oslo fetches the weather (and the aurora in the north) for
// the current city by these coordinates.
// Up: a place (the base or a move) without coordinates whose city is a known city gets the known
// coordinates (Bangkok 13.7563, 100.5018; Trondheim 63.4305, 10.3951). The city is the stored
// city, else the last part of the zone. Places with coordinates and other cities stay as they are.
// The editable settings and the published snapshot change together (each through the same rule),
// so the record does not become pending, and `updated` stays.
// Down: `lat` and `lon` go from the base and every move (the older code does not read them).

const KNOWN = { Bangkok: [13.7563, 100.5018], Trondheim: [63.4305, 10.3951] }

function parse(s) {
  if (!s || s === "null") return null
  try { return JSON.parse(s) } catch (_) { return null }
}
const str = (v) => (v === undefined || v === null ? "" : String(v)).trim()
const unset = (v) => v === undefined || v === null || v === ""
const cityOf = (p) => str(p.city) || str(p.zone).split("/").pop().replace(/_/g, " ")
function copy(o) { const out = {}; for (const k in o) out[k] = o[k]; return out }

function fill(p) {
  if (!p || typeof p !== "object" || !(unset(p.lat) && unset(p.lon))) return p
  const k = KNOWN[cityOf(p)]
  if (!k) return p
  const out = copy(p)
  out.lat = k[0]
  out.lon = k[1]
  return out
}

function strip(p) {
  if (!p || typeof p !== "object" || !("lat" in p || "lon" in p)) return p
  const out = copy(p)
  delete out.lat
  delete out.lon
  return out
}

/** The settings data with `fn` applied to the base and each move of based_in (none: the same data). */
function each(d, fn) {
  if (!d || typeof d !== "object" || !d.based_in || typeof d.based_in !== "object") return d
  const b = fn(d.based_in)
  if (Array.isArray(b.moves)) {
    const moves = b.moves.map(fn)
    if (moves.some((m, i) => m !== b.moves[i])) {
      const nb = b === d.based_in ? copy(b) : b
      nb.moves = moves
      return withBase(d, nb)
    }
  }
  return b === d.based_in ? d : withBase(d, b)
}
function withBase(d, b) { const out = copy(d); out.based_in = b; return out }

function rewrite(app, fn) {
  const rows = arrayOf(new DynamicModel({ id: "", data: "", published: "" }))
  try {
    app.db().newQuery("SELECT id, COALESCE(data, '') AS data, COALESCE(published, '') AS published FROM settings").all(rows)
  } catch (_) { return }
  for (const r of rows) {
    const data = parse(r.data)
    const pub = parse(r.published)
    const nd = each(data, fn)
    let np = pub
    if (pub && typeof pub === "object" && pub.data) {
      const pd = each(pub.data, fn)
      if (pd !== pub.data) { np = copy(pub); np.data = pd }
    }
    if (nd === data && np === pub) continue
    app.db().newQuery("UPDATE settings SET data = {:data}, published = {:published} WHERE id = {:id}")
      .bind({ id: r.id, data: nd === data ? (r.data || null) : JSON.stringify(nd), published: np === pub ? (r.published || null) : JSON.stringify(np) })
      .execute()
  }
}

migrate((app) => rewrite(app, fill), (app) => rewrite(app, strip))
