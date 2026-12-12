/// <reference path="../pb_data/types.d.ts" />
// Tile templates step 2 (2026-12-04, decision R1-Q3): tile presets. A preset is the saved
// settings of a tile, reusable on either layout; a tile made from it is not linked to it.
// - tile_presets: name, type (a registry type), settings (JSON), shapes (JSON: the suggested
//   size and free span per layout, {"desktop": {size, span?}, "phone": {size, span?}}).
// Admin-only: editors list, view, create, update and delete; guests see nothing. It is not a
// content collection: no pending, no published snapshot, never part of a publish
// (py/htb/publish/run.py CONTENT) and not in pb_hooks/snapshot.pb.js.

migrate((app) => {
  const EDITOR = '@request.auth.collectionName = "editors"'
  try {
    app.findCollectionByNameOrId("tile_presets")
    return
  } catch (_) {}
  app.save(new Collection({
    type: "base",
    name: "tile_presets",
    listRule: EDITOR,
    viewRule: EDITOR,
    createRule: EDITOR,
    updateRule: EDITOR,
    deleteRule: EDITOR,
    fields: [
      { type: "text", name: "name", required: true, max: 100 },
      { type: "text", name: "type", required: true, max: 50 },
      { type: "json", name: "settings", maxSize: 1 << 20 },
      { type: "json", name: "shapes", maxSize: 1 << 16 },
      { type: "autodate", name: "created", onCreate: true, onUpdate: false },
      { type: "autodate", name: "updated", onCreate: true, onUpdate: true },
    ],
  }))
}, (app) => {
  try {
    app.delete(app.findCollectionByNameOrId("tile_presets"))
  } catch (_) {}
})
