/// <reference path="../pb_data/types.d.ts" />
// Round D (2026-12-03): the site uses posts.cover as the post's social image
// (og:image) and on post tiles. Every uploaded image needs alt text, so the cover
// gets its own: posts.cover_alt (text). Empty on every post today; the site falls
// back to the post title. No data change.

migrate((app) => {
  const c = app.findCollectionByNameOrId("posts")
  if (!c.fields.getByName("cover_alt")) {
    c.fields.add(new TextField({ name: "cover_alt", max: 1000 }))
    app.save(c)
  }
}, (app) => {
  const c = app.findCollectionByNameOrId("posts")
  c.fields.removeByName("cover_alt")
  app.save(c)
})
