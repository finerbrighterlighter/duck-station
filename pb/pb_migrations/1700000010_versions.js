/// <reference path="../pb_data/types.d.ts" />
// Admin upgrade Round B (2026-12-03): version history and rollback.
// - versions: one row per published snapshot of a content record.
//     coll, record   the content collection and record id
//     label          a short name at that time (url, title, ...)
//     snapshot       the published fields (the record's `published` after the publish)
//     published_at   when that snapshot went live
//     publish        the `publishes` row that published it (empty for the backfill)
//     kind           "publish" (written by py/htb/publish/run.py after commit) or
//                    "initial" (`site versions backfill`: one per record published before Round B)
//   Editors and superusers read and create; nobody edits or deletes from the API.
// - publishes.kind: "" or "publish" for a publish, "rollback" for `site rollback`.
// - publishes.previous: the release that was live before the run (rollback rows).

migrate((app) => {
  const EDITOR = '@request.auth.collectionName = "editors"'
  const publishes = app.findCollectionByNameOrId("publishes")
  publishes.fields.add(new SelectField({ name: "kind", values: ["publish", "rollback"], maxSelect: 1 }))
  publishes.fields.add(new TextField({ name: "previous", max: 200 }))
  app.save(publishes)

  app.save(
    new Collection({
      type: "base",
      name: "versions",
      listRule: EDITOR,
      viewRule: EDITOR,
      createRule: EDITOR,
      updateRule: null,
      deleteRule: null,
      fields: [
        { type: "text", name: "coll", required: true, max: 100 },
        { type: "text", name: "record", required: true, max: 50 },
        { type: "text", name: "label", max: 500 },
        { type: "json", name: "snapshot", maxSize: 5 << 20 },
        { type: "date", name: "published_at" },
        { type: "relation", name: "publish", collectionId: publishes.id, maxSelect: 1, cascadeDelete: false },
        { type: "select", name: "kind", values: ["publish", "initial"], maxSelect: 1 },
        { type: "autodate", name: "created", onCreate: true, onUpdate: false },
        { type: "autodate", name: "updated", onCreate: true, onUpdate: true },
      ],
      indexes: ["CREATE INDEX idx_versions_record ON versions (coll, record)"],
    }),
  )
}, (app) => {
  try {
    app.delete(app.findCollectionByNameOrId("versions"))
  } catch (_) {}
  const publishes = app.findCollectionByNameOrId("publishes")
  for (const f of ["kind", "previous"]) publishes.fields.removeByName(f)
  app.save(publishes)
})
