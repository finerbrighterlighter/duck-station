/// <reference path="../pb_data/types.d.ts" />
// Drop the last Hugo schema fields (owner, 2026-12-08; audit B-T4, T6, T9,
// docs/plans/done/audit-2026-12-08/b-leftover-data.md). No reader uses them:
//   works.render          retired by "Every work has a page"; every row held true
//   works.scholar         Google Scholar cluster ids; OpenAlex gives the counts and the citing list
//   blood_centres.city    empty in every row; /blood/ reads data.address and data.geo
//   blood_centres.country empty in every row
// Up: the fields go, and the same keys go from each record's published snapshot (so no old key stays
// in a snapshot; the record does not become pending, and `updated` stays). The values stay in the
// `versions` snapshots and in the backup.
// Down: the fields come back. works.render is true on every row (editable field and snapshot), as
// before the drop; scholar, city and country come back empty.

const DROPS = { works: ["render", "scholar"], blood_centres: ["city", "country"] }

function parse(s) {
  if (!s || s === "null") return null
  try { return JSON.parse(s) } catch (_) { return null }
}

/** Remove (or, with `set`, set) keys in the published snapshot of every row of `coll`. */
function snapshots(app, coll, keys, set) {
  const rows = arrayOf(new DynamicModel({ id: "", published: "" }))
  app.db().newQuery(`SELECT id, COALESCE(published, '') AS published FROM ${coll}`).all(rows)
  for (const r of rows) {
    const pub = parse(r.published)
    if (!pub || typeof pub !== "object") continue
    let changed = false
    for (const k of keys) {
      if (set) {
        if (pub[k] !== set[k]) { pub[k] = set[k]; changed = true }
      } else if (k in pub) {
        delete pub[k]
        changed = true
      }
    }
    if (!changed) continue
    app.db().newQuery(`UPDATE ${coll} SET published = {:published} WHERE id = {:id}`)
      .bind({ id: r.id, published: JSON.stringify(pub) })
      .execute()
  }
}

migrate((app) => {
  for (const coll in DROPS) {
    const c = app.findCollectionByNameOrId(coll)
    let gone = false
    for (const name of DROPS[coll]) {
      if (c.fields.getByName(name)) { c.fields.removeByName(name); gone = true }
    }
    if (gone) app.save(c)
    snapshots(app, coll, DROPS[coll], null)
  }
}, (app) => {
  const works = app.findCollectionByNameOrId("works")
  if (!works.fields.getByName("scholar")) works.fields.add(new TextField({ name: "scholar" }))
  if (!works.fields.getByName("render")) works.fields.add(new BoolField({ name: "render" }))
  app.save(works)
  app.db().newQuery("UPDATE works SET render = TRUE").execute()
  snapshots(app, "works", ["render"], { render: true })
  const bc = app.findCollectionByNameOrId("blood_centres")
  for (const name of DROPS.blood_centres) {
    if (!bc.fields.getByName(name)) bc.fields.add(new TextField({ name }))
  }
  app.save(bc)
})
