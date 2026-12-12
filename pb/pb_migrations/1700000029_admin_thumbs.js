/// <reference path="../pb_data/types.d.ts" />
// Admin thumbnails (owner-efficiency C6, 2026-12-05): PocketBase makes a thumbnail only in a
// size the file field lists. The admin's Media cards and rows ask for 320x320 (a centre crop;
// the cards are 160 px, so sharp at 2x) for JPEG, PNG and GIF files: the post images were
// 190 MB in full and are 5.6 MB as these thumbnails. WebP files stay full: PocketBase writes a
// WebP thumbnail as PNG, which is larger than the WebP itself (a 357 KB photo: 1.8 MB at 960 px).
// The site never uses these thumbnails. No record changes, so nothing becomes pending.
// No field had a thumb size before this migration, so the down migration takes 320x320 away.

const SIZES = ["320x320"]
const FIELDS = [["files", "file"], ["posts", "images"], ["pages", "images"]]

migrate((app) => {
  for (const [coll, name] of FIELDS) {
    const c = app.findCollectionByNameOrId(coll)
    const f = c.fields.getByName(name)
    const have = f.thumbs || []
    f.thumbs = have.concat(SIZES.filter((s) => have.indexOf(s) < 0))
    app.save(c)
  }
}, (app) => {
  for (const [coll, name] of FIELDS) {
    const c = app.findCollectionByNameOrId(coll)
    const f = c.fields.getByName(name)
    f.thumbs = (f.thumbs || []).filter((s) => SIZES.indexOf(s) < 0)
    app.save(c)
  }
})
