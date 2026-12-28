/// <reference path="../pb_data/types.d.ts" />
// Blood gallery (owner, 2026-12-03): a page can carry its own photos.
// - pages.images: the stored WebP files (a full-size copy and a thumbnail per photo),
//   as posts.images stores post images.
// - pages.gallery: the photos in page order, [{name, full, thumb, width, height, alt, date}];
//   `full` and `thumb` are stored names in pages.images, `name` the source file name.
// The importer step `htb.importer.gallery` fills both on /blood/ (from hugo_between
// content/blood-records) as a pending change; Publish copies them into the snapshot.
// No data changes here: the new fields start empty and the site does not change.

migrate((app) => {
  const c = app.findCollectionByNameOrId("pages")
  if (!c.fields.getByName("images")) {
    c.fields.add(new FileField({ name: "images", maxSelect: 99, maxSize: 20 << 20, mimeTypes: ["image/webp"] }))
  }
  if (!c.fields.getByName("gallery")) {
    c.fields.add(new JSONField({ name: "gallery", maxSize: 1 << 20 }))
  }
  app.save(c)
}, (app) => {
  const c = app.findCollectionByNameOrId("pages")
  for (const f of ["images", "gallery"]) c.fields.removeByName(f)
  app.save(c)
})
