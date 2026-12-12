/// <reference path="../pb_data/types.d.ts" />
// Task 3: fields the importer needs that the Task 2 schema did not carry.
// - researchers.key / institutions.key: the hugo_between id (`me-ceb`, `mahidol`).
//   Works refer to authors by this key, and re-imports upsert by it.
// - researchers.affiliations, institutions.data (logo, fit, source, rights).
// - works.subtype: the original Hugo type (conference-poster, under-review, ...).
// - posts.cover (front matter `image:`), posts.company (subtitle line),
//   posts.mermaid (diagram flag), posts.archive (body is an archived Burmese text).

migrate((app) => {
  const add = (name, fields, indexes) => {
    const c = app.findCollectionByNameOrId(name)
    for (const f of fields) c.fields.add(f)
    for (const i of indexes || []) c.indexes.push(i)
    app.save(c)
  }
  const text = (name) => new TextField({ name: name, max: 2000 })
  const json = (name) => new JSONField({ name: name, maxSize: 1 << 20 })
  const bool = (name) => new BoolField({ name: name })

  add("researchers", [text("key"), json("affiliations")], [
    "CREATE UNIQUE INDEX idx_researchers_key ON researchers (`key`) WHERE `key` != ''",
  ])
  add("institutions", [text("key"), json("data")], [
    "CREATE UNIQUE INDEX idx_institutions_key ON institutions (`key`) WHERE `key` != ''",
  ])
  add("works", [text("subtype")])
  add("posts", [text("cover"), text("company"), bool("mermaid"), bool("archive")])
}, (app) => {
  const drop = (name, fields, indexes) => {
    const c = app.findCollectionByNameOrId(name)
    for (const f of fields) c.fields.removeByName(f)
    c.indexes = c.indexes.filter((i) => !(indexes || []).some((n) => i.indexOf(n) >= 0))
    app.save(c)
  }
  drop("posts", ["cover", "company", "mermaid", "archive"])
  drop("works", ["subtype"])
  drop("institutions", ["key", "data"], ["idx_institutions_key"])
  drop("researchers", ["key", "affiliations"], ["idx_researchers_key"])
})
