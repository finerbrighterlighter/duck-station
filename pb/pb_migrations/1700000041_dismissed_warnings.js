/// <reference path="../pb_data/types.d.ts" />
// Dismissed warnings (owner request, 2026-12-06): the admin hides a warning that does not apply
// (a paper that is never in PubMed) and remembers it.
// - dismissed_warnings: one row per dismissed warning.
//     key       the warning's stable key, source:record:kind (e.g. "works:abc123:no-pmid")
//     note      optional words from the owner
//     created   when it was dismissed
//   Editors and superusers read, create and delete (Show again); nobody edits.
//   Not content: not in CONTENT, never pending, never published, the site build never reads it.

migrate((app) => {
  const EDITOR = '@request.auth.collectionName = "editors"'
  app.save(
    new Collection({
      type: "base",
      name: "dismissed_warnings",
      listRule: EDITOR,
      viewRule: EDITOR,
      createRule: EDITOR,
      updateRule: null,
      deleteRule: EDITOR,
      fields: [
        { type: "text", name: "key", required: true, max: 300 },
        { type: "text", name: "note", max: 500 },
        { type: "autodate", name: "created", onCreate: true, onUpdate: false },
      ],
      indexes: ["CREATE UNIQUE INDEX idx_dismissed_warnings_key ON dismissed_warnings (key)"],
    }),
  )
}, (app) => {
  try {
    app.delete(app.findCollectionByNameOrId("dismissed_warnings"))
  } catch (_) {}
})
