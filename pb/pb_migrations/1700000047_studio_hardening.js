/// <reference path="../pb_data/types.d.ts" />
// Studio hardening (2026-12-28):
// 1. Eliminate GUEST_READ on all 12 content collections (require editors auth; closes private
//    data leak on settings.data.work, pages.data.protected_document, profile.contacts, and
//    prevents ?filter= draft oracle against live columns).
// 2. Enable protected: true on posts.images, pages.images, and files.file so draft uploads
//    cannot be fetched without a short-lived editor file token.
// 3. Add missing unique/sort indexes: redirects(from), pages(url), publishes(created).
// 4. Put Cf-Connecting-Ip ahead of X-Forwarded-For in trustedProxy.headers so public
//    web-admin rate limits key on the real visitor IP instead of collapsing onto oslo.

const EDITOR = '@request.auth.collectionName = "editors"'
const GUEST_READ = `${EDITOR} || published != null`

const CONTENT = [
  "works", "posts", "pages", "cv_entries", "researchers", "institutions",
  "blood_centres", "tiles", "profile", "settings", "redirects", "files",
]

const PROTECTED_FILES = [
  ["posts", "images"],
  ["pages", "images"],
  ["files", "file"],
]

const INDEXES = [
  ["redirects", "CREATE UNIQUE INDEX IF NOT EXISTS `idx_redirects_from` ON `redirects` (`from`)"],
  ["pages", "CREATE UNIQUE INDEX IF NOT EXISTS `idx_pages_url` ON `pages` (`url`)"],
  ["publishes", "CREATE INDEX IF NOT EXISTS `idx_publishes_created` ON `publishes` (`created`)"],
]

function setRule(app, name, rule) {
  const c = app.findCollectionByNameOrId(name)
  c.listRule = rule
  c.viewRule = rule
  app.save(c)
}

function setProtected(app, coll, field, on) {
  const c = app.findCollectionByNameOrId(coll)
  const f = c.fields.getByName(field)
  if (f) {
    f.protected = on
    app.save(c)
  }
}

migrate((app) => {
  for (const name of CONTENT) setRule(app, name, EDITOR)
  for (const [coll, field] of PROTECTED_FILES) setProtected(app, coll, field, true)

  for (const [coll, sql] of INDEXES) {
    const c = app.findCollectionByNameOrId(coll)
    if (!c.indexes.some((x) => x.indexOf(sql.split("`")[1]) >= 0)) {
      c.indexes.push(sql)
      app.save(c)
    }
  }

  const s = app.settings()
  s.trustedProxy.headers = ["Cf-Connecting-Ip", "X-Forwarded-For"]
  s.trustedProxy.useLeftmostIP = false
  app.save(s)
}, (app) => {
  for (const name of CONTENT) setRule(app, name, GUEST_READ)
  for (const [coll, field] of PROTECTED_FILES) setProtected(app, coll, field, false)

  for (const [coll, sql] of INDEXES) {
    const idxName = sql.split("`")[1]
    const c = app.findCollectionByNameOrId(coll)
    c.indexes = c.indexes.filter((x) => x.indexOf(idxName) < 0)
    app.save(c)
  }

  const s = app.settings()
  s.trustedProxy.headers = ["X-Forwarded-For"]
  s.trustedProxy.useLeftmostIP = false
  app.save(s)
})
