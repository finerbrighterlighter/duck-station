/// <reference path="../pb_data/types.d.ts" />
// More ducks pass (2026-12-04, docs/plans/done/2026-12-04-duck-pass.md): a post picks its duck.
// posts.duck (text, "" = Automatic: the master scroll duck under the contents list and at the
// post end) holds a kit duck name (web/src/lib/kit-ducks.json); the site shows that duck as a
// plain image in the same place (lib/tile-duck.ts postDuck). Admin: post editor, "Duck" picker.
// Empty on every post; no data change, so no record becomes pending. A snapshot without the key
// reads as Automatic.

migrate((app) => {
  const c = app.findCollectionByNameOrId("posts")
  if (!c.fields.getByName("duck")) {
    c.fields.add(new TextField({ name: "duck", max: 64 }))
    app.save(c)
  }
}, (app) => {
  const c = app.findCollectionByNameOrId("posts")
  c.fields.removeByName("duck")
  app.save(c)
})
