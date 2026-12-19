/// <reference path="../pb_data/types.d.ts" />
// Tile round 3 (owner, 2026-12-03): each tile has its own order and size per layout.
// - tiles.layout (JSON): {"phone": {"position", "size"}, "desktop": {"position", "size"}}.
//   `size` and `position` stay as the desktop values (a mirror of layout.desktop), so
//   older readers keep working; the site and the admin read `layout` first.
// - Data: every tile gets layout.phone = layout.desktop = its current position and size,
//   in the editable fields AND in the `published` snapshot (from the snapshot's own
//   position and size). Both layouts equal today's board, so the site does not change.
// The data step is plain SQL: it never touches `pending`, `unpublish` or `updated`
// (a data-model change, not a content edit). A tile that already has a layout keeps it.

migrate((app) => {
  const c = app.findCollectionByNameOrId("tiles")
  if (!c.fields.getByName("layout")) {
    c.fields.add(new JSONField({ name: "layout", maxSize: 1 << 16 }))
    app.save(c)
  }

  const rows = arrayOf(new DynamicModel({ id: "", size: "", position: 0, layout: "", published: "" }))
  app.db()
    .newQuery("SELECT id, size, position, COALESCE(layout, '') AS layout, COALESCE(published, '') AS published FROM tiles")
    .all(rows)

  const slots = (position, size) => ({
    phone: { position: position, size: size },
    desktop: { position: position, size: size },
  })
  const parse = (s) => {
    if (!s || s === "null") return null
    try { return JSON.parse(s) } catch (_) { return null }
  }

  for (const r of rows) {
    const set = {}
    const have = parse(r.layout)
    if (!have || typeof have !== "object" || !have.phone || !have.desktop) {
      set.layout = JSON.stringify(slots(r.position, r.size))
    }
    const pub = parse(r.published)
    if (pub && typeof pub === "object" && !pub.layout) {
      pub.layout = slots(pub.position, pub.size)
      set.published = JSON.stringify(pub)
    }
    const keys = Object.keys(set)
    if (!keys.length) continue
    app.db()
      .newQuery("UPDATE tiles SET " + keys.map((k) => "`" + k + "` = {:" + k + "}").join(", ") + " WHERE id = {:id}")
      .bind(Object.assign({ id: r.id }, set))
      .execute()
  }
}, (app) => {
  // down: drop layout from the snapshots, then the field
  const rows = arrayOf(new DynamicModel({ id: "", published: "" }))
  app.db().newQuery("SELECT id, COALESCE(published, '') AS published FROM tiles").all(rows)
  for (const r of rows) {
    if (!r.published || r.published === "null") continue
    let pub = null
    try { pub = JSON.parse(r.published) } catch (_) { continue }
    if (!pub || !pub.layout) continue
    delete pub.layout
    app.db().newQuery("UPDATE tiles SET published = {:p} WHERE id = {:id}").bind({ p: JSON.stringify(pub), id: r.id }).execute()
  }
  const c = app.findCollectionByNameOrId("tiles")
  c.fields.removeByName("layout")
  app.save(c)
})
