/// <reference path="../pb_data/types.d.ts" />
// Write-boundary guard for the 12 content collections (backend pass 2026-12-27):
//   1. Rejects unknown tiles.type values (checked against web/src/components/tiles/registry.json)
//      and non-object JSON payloads for profile.data, settings.data, tiles.settings, cv_entries.fields.
//   2. Prevents silent drift: updating any editable field of a published record so it differs
//      from its `published` snapshot automatically sets `pending = true` (unless `published` or
//      `published_at` is being updated in the same save, i.e. a publish commit).
// Handlers run in separate JS runtimes: load guard_lib.js inside each handler.

onRecordCreate((e) => {
  require(`${__hooks}/guard_lib.js`).onCreate(e.record, __hooks)
  e.next()
},
  "works", "posts", "pages", "cv_entries", "tiles", "files", "redirects",
  "blood_centres", "institutions", "researchers", "profile", "settings",
)

onRecordUpdate((e) => {
  require(`${__hooks}/guard_lib.js`).onUpdate(e.record, __hooks)
  e.next()
},
  "works", "posts", "pages", "cv_entries", "tiles", "files", "redirects",
  "blood_centres", "institutions", "researchers", "profile", "settings",
)
