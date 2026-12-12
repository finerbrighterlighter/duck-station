/// <reference path="../pb_data/types.d.ts" />
// Exhibition label (owner, 2026-12-09; decisions.md "Exhibition data and switches"): works.exhibition_label,
// text, at most 18 characters. The build gives /exhibition/ one label per work: this field, else
// short_title, else title. Empty on every work today; no data change.
// Down: the field goes, and the key goes from each record's published snapshot (the record does
// not become pending, and `updated` stays), so no snapshot keeps a key the schema lacks.

migrate((app) => {
  const c = app.findCollectionByNameOrId("works")
  if (!c.fields.getByName("exhibition_label")) {
    c.fields.add(new TextField({ name: "exhibition_label", max: 18 }))
    app.save(c)
  }
}, (app) => {
  const c = app.findCollectionByNameOrId("works")
  if (c.fields.getByName("exhibition_label")) {
    c.fields.removeByName("exhibition_label")
    app.save(c)
  }
  const rows = arrayOf(new DynamicModel({ id: "", published: "" }))
  app.db().newQuery("SELECT id, COALESCE(published, '') AS published FROM works").all(rows)
  for (const r of rows) {
    if (!r.published || r.published === "null") continue
    let pub
    try { pub = JSON.parse(r.published) } catch (_) { continue }
    if (!pub || typeof pub !== "object" || !("exhibition_label" in pub)) continue
    delete pub.exhibition_label
    app.db().newQuery("UPDATE works SET published = {:published} WHERE id = {:id}")
      .bind({ id: r.id, published: JSON.stringify(pub) })
      .execute()
  }
})
