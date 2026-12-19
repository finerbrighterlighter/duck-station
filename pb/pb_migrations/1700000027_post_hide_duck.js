/// <reference path="../pb_data/types.d.ts" />
// Duck pass (2026-12-04, docs/plans/done/2026-12-04-duck-pass.md): a post page shows a scroll duck
// under its desktop contents list. posts.hide_duck (bool, false) hides it on a serious post
// (admin: post editor, "Address and publishing", "Hide the duck"). Posts have no options JSON
// field, so this is a plain field like `math` and `mermaid`. Off on every post; no data
// change, so no record becomes pending. A snapshot without the key reads as false.

migrate((app) => {
  const c = app.findCollectionByNameOrId("posts")
  if (!c.fields.getByName("hide_duck")) {
    c.fields.add(new BoolField({ name: "hide_duck" }))
    app.save(c)
  }
}, (app) => {
  const c = app.findCollectionByNameOrId("posts")
  c.fields.removeByName("hide_duck")
  app.save(c)
})
