/// <reference path="../pb_data/types.d.ts" />
// Round D follow-up (2026-12-03): the owner orders the donation centres.
// - blood_centres.order (number). The site lists the centres by `order`, then by name.
// - Data: each centre gets its place in today's list (0, 1, 2, ... in rowid order, the
//   order PocketBase returns them and /blood/ shows them), in the editable fields AND in
//   the `published` snapshot, so the site does not change. Plain SQL: `pending`,
//   `unpublish` and `updated` stay as they are (a data-model change, not a content edit).

migrate((app) => {
  const c = app.findCollectionByNameOrId("blood_centres")
  if (!c.fields.getByName("order")) {
    c.fields.add(new NumberField({ name: "order", onlyInt: true }))
    app.save(c)
  }
  const rows = arrayOf(new DynamicModel({ id: "", published: "" }))
  app.db()
    .newQuery("SELECT id, COALESCE(published, '') AS published FROM blood_centres ORDER BY rowid")
    .all(rows)
  rows.forEach((r, i) => {
    const set = { order: i }
    let pub = null
    if (r.published && r.published !== "null") {
      try { pub = JSON.parse(r.published) } catch (_) { pub = null }
    }
    if (pub && typeof pub === "object" && pub.order === undefined) {
      pub.order = i
      set.published = JSON.stringify(pub)
    }
    const keys = Object.keys(set)
    app.db()
      .newQuery("UPDATE blood_centres SET " + keys.map((k) => "`" + k + "` = {:" + k + "}").join(", ") + " WHERE id = {:id}")
      .bind(Object.assign({ id: r.id }, set))
      .execute()
  })
}, (app) => {
  const rows = arrayOf(new DynamicModel({ id: "", published: "" }))
  app.db().newQuery("SELECT id, COALESCE(published, '') AS published FROM blood_centres").all(rows)
  for (const r of rows) {
    if (!r.published || r.published === "null") continue
    let pub = null
    try { pub = JSON.parse(r.published) } catch (_) { continue }
    if (!pub || pub.order === undefined) continue
    delete pub.order
    app.db().newQuery("UPDATE blood_centres SET published = {:p} WHERE id = {:id}")
      .bind({ p: JSON.stringify(pub), id: r.id }).execute()
  }
  const c = app.findCollectionByNameOrId("blood_centres")
  c.fields.removeByName("order")
  app.save(c)
})
