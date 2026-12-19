/// <reference path="../pb_data/types.d.ts" />
// Admin Round D (2026-12-03): the media library shows each stored file's size.
//   GET /api/media/sizes -> superuser or editor, read-only:
//       {sizes: {"<collection>/<record id>/<stored name>": bytes}}
//   for every file in files.file, posts.images and pages.images. The record API does
//   not report file sizes, and a HEAD request per file would be hundreds of requests.

routerAdd("GET", "/api/media/sizes", (e) => {
  const FIELDS = { files: ["file"], posts: ["images"], pages: ["images"] }
  const sizes = {}
  const fs = $app.newFilesystem()
  try {
    for (const coll of Object.keys(FIELDS)) {
      const recs = $app.findAllRecords(coll)
      for (const r of recs) {
        for (const field of FIELDS[coll]) {
          let names = r.get(field)
          if (!names) continue
          if (!Array.isArray(names)) names = [names]
          for (const n of names) {
            if (!n) continue
            try {
              sizes[coll + "/" + r.id + "/" + n] = fs.attributes(r.baseFilesPath() + "/" + n).size
            } catch (_) {}
          }
        }
      }
    }
  } finally {
    fs.close()
  }
  return e.json(200, { sizes: sizes })
}, $apis.requireAuth("_superusers", "editors"))
