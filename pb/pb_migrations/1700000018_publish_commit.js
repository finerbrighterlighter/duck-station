/// <reference path="../pb_data/types.d.ts" />
// Builds use committed code only (decisions.md 2026-12-04).
// - publishes.commit: the full git sha of the code a publish built from (an export of HEAD,
//   py/htb/buildsrc.py). Empty for rollbacks and for publishes before this field.

migrate((app) => {
  const publishes = app.findCollectionByNameOrId("publishes")
  publishes.fields.add(new TextField({ name: "commit", max: 64 }))
  app.save(publishes)
}, (app) => {
  const publishes = app.findCollectionByNameOrId("publishes")
  publishes.fields.removeByName("commit")
  app.save(publishes)
})
