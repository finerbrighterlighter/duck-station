/// <reference path="../pb_data/types.d.ts" />
// Admin UX redesign (2026-12-03), decisions Q4 and Q8.
// - posts.publish_at, works.publish_at: optional date. When it is set and the record
//   has a pending change, the timer `site schedule run` (py/htb/publish/schedule.py,
//   ops/htb-schedule.timer) publishes the record with `--only` at or after that time,
//   then clears the field. The field is bookkeeping, not content: it never goes into
//   the published snapshot (NOT_EDITABLE in py/htb/publish/run.py and admin/src/data.ts).
//   Editors read and write it like the other fields. Guests never see it
//   (pb_hooks/snapshot.pb.js shows guests only the snapshot).
// - versions.kind gets "removed": the last published snapshot of a record that a
//   publish removed, written just before the publish deletes the record.
// Additive only. The down migration removes the field and the select value.

migrate((app) => {
  for (const name of ["posts", "works"]) {
    const c = app.findCollectionByNameOrId(name)
    if (!c.fields.getByName("publish_at")) {
      c.fields.add(new DateField({ name: "publish_at" }))
      app.save(c)
    }
  }
  const versions = app.findCollectionByNameOrId("versions")
  const kind = versions.fields.getByName("kind")
  if (kind.values.indexOf("removed") < 0) {
    kind.values = ["publish", "initial", "removed"]
    app.save(versions)
  }
}, (app) => {
  for (const name of ["posts", "works"]) {
    const c = app.findCollectionByNameOrId(name)
    if (c.fields.getByName("publish_at")) {
      c.fields.removeByName("publish_at")
      app.save(c)
    }
  }
  const versions = app.findCollectionByNameOrId("versions")
  versions.fields.getByName("kind").values = ["publish", "initial"]
  app.save(versions)
})
