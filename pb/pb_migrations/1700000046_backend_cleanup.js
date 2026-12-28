/// <reference path="../pb_data/types.d.ts" />
// Backend pass schema cleanup (2026-12-27):
//   1. Promote `posts.image_names` from a snapshot-only ghost field (22/42 live posts)
//      to a real JSONField on `posts`, backfilled from `published.image_names` without
//      changing `pending` or `updated`.
//   2. Drop the dead `tiles.label_mm` column (replaced by `tiles.i18n.mm.label` in
//      1700000026; 0 live hits and 0 versions hits after 1700000045) and strip `label_mm`
//      from `tiles.published` snapshots without changing `pending` or `updated`.
// Down: drops `posts.image_names` (published.image_names stays intact) and restores
// `tiles.label_mm`.

function parse(s) {
  if (!s || s === "null") return null
  try { return JSON.parse(s) } catch (_) { return null }
}

migrate((app) => {
  // 1. posts.image_names real JSON column
  const posts = app.findCollectionByNameOrId("posts")
  if (!posts.fields.getByName("image_names")) {
    posts.fields.add(new JSONField({ name: "image_names" }))
    app.save(posts)
  }
  const postRows = arrayOf(new DynamicModel({ id: "", image_names: "", published: "" }))
  app.db().newQuery("SELECT id, COALESCE(image_names, '') AS image_names, COALESCE(published, '') AS published FROM posts").all(postRows)
  for (const r of postRows) {
    const cur = parse(r.image_names)
    if (cur && typeof cur === "object" && Object.keys(cur).length > 0) continue
    const pub = parse(r.published)
    if (!pub || typeof pub !== "object") continue
    const names = pub.image_names
    if (!names || typeof names !== "object" || Array.isArray(names) || Object.keys(names).length === 0) continue
    app.db().newQuery("UPDATE posts SET image_names = {:names} WHERE id = {:id}")
      .bind({ id: r.id, names: JSON.stringify(names) })
      .execute()
  }

  // 2. drop dead tiles.label_mm column + snapshot key
  const tiles = app.findCollectionByNameOrId("tiles")
  if (tiles.fields.getByName("label_mm")) {
    tiles.fields.removeByName("label_mm")
    app.save(tiles)
  }
  const tileRows = arrayOf(new DynamicModel({ id: "", published: "" }))
  app.db().newQuery("SELECT id, COALESCE(published, '') AS published FROM tiles").all(tileRows)
  for (const r of tileRows) {
    const pub = parse(r.published)
    if (!pub || typeof pub !== "object" || !("label_mm" in pub)) continue
    delete pub.label_mm
    app.db().newQuery("UPDATE tiles SET published = {:published} WHERE id = {:id}")
      .bind({ id: r.id, published: JSON.stringify(pub) })
      .execute()
  }
}, (app) => {
  const posts = app.findCollectionByNameOrId("posts")
  if (posts.fields.getByName("image_names")) {
    posts.fields.removeByName("image_names")
    app.save(posts)
  }
  const tiles = app.findCollectionByNameOrId("tiles")
  if (!tiles.fields.getByName("label_mm")) {
    tiles.fields.add(new TextField({ name: "label_mm" }))
    app.save(tiles)
  }
})
