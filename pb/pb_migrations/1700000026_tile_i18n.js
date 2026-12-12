/// <reference path="../pb_data/types.d.ts" />
// Localisation S3 (2026-12-04, docs/plans/2026-12-04-localisation.md, decisions L9 and R6):
// tile text per language in one JSON field.
// - tiles.i18n (JSON): {"<language id>": {label?, title?, text?}}; no entry for English.
// Data: the Burmese texts move into i18n.mm:
//   label_mm          -> i18n.mm.label   (label_mm becomes "", the field stays for one release)
//   settings.title_my -> i18n.mm.title   (the settings key goes)
//   settings.text_my  -> i18n.mm.text    (the settings key goes)
// Empty values do not move; a whitespace-only label_mm stays (not a text). The rule (web/src/lib/tile-i18n.ts legacyToI18n) runs on the
// editable fields and, SEPARATELY, on the `published` snapshot, with SQL (as 1700000005 and
// 1700000015 did): `pending`, `unpublish` and `updated` do not change, so a pending record
// stays pending with its pending values (moved the same way) and no record becomes pending.
// Only records that hold a Burmese text are written. `versions` rows keep their old shape:
// the admin History restore maps the old keys (legacyToI18n).
// Down: i18n.mm goes back to label_mm and the settings keys (editable and snapshot), then the
// field goes. Texts of other languages have no old place and are lost on the way down.

migrate((app) => {
  const c = app.findCollectionByNameOrId("tiles")
  if (!c.fields.getByName("i18n")) c.fields.add(new JSONField({ name: "i18n", maxSize: 1 << 16 }))
  app.save(c)

  const parse = (s) => {
    if (!s || s === "null") return null
    try { return JSON.parse(s) } catch (_) { return null }
  }
  const str = (v) => (typeof v === "string" ? v : v === null || v === undefined ? "" : String(v))
  // the texts of one side (editable fields or snapshot) -> null (nothing to write) or
  // {label: true when label_mm moves, settings: new settings or undefined (unchanged), i18n}
  // A whitespace-only label_mm is not a text (the readers trim it): it stays where it is.
  // Settings are written only when they hold title_my or text_my (an empty one goes too:
  // the Text tile reads "" and a missing key the same way); NULL settings stay NULL.
  const move = (labelMm, settings, i18n) => {
    const hasKeys = !!settings && typeof settings === "object" && ("title_my" in settings || "text_my" in settings)
    const mm = {}
    if (str(labelMm).trim()) mm.label = str(labelMm)
    let s
    if (hasKeys) {
      s = Object.assign({}, settings)
      if (str(s.title_my) !== "") mm.title = str(s.title_my)
      if (str(s.text_my) !== "") mm.text = str(s.text_my)
      delete s.title_my
      delete s.text_my
    }
    if (!Object.keys(mm).length && !hasKeys) return null
    const out = Object.assign({}, i18n || {})
    if (Object.keys(mm).length && !out.mm) out.mm = mm
    return { label: !!mm.label, settings: s, i18n: out }
  }

  const rows = arrayOf(new DynamicModel({ id: "", label_mm: "", settings: "", i18n: "", published: "" }))
  app.db().newQuery(
    "SELECT id, COALESCE(label_mm, '') AS label_mm, COALESCE(settings, '') AS settings, " +
    "COALESCE(i18n, '') AS i18n, COALESCE(published, '') AS published FROM tiles",
  ).all(rows)
  const db = app.db()
  for (const r of rows) {
    const work = move(r.label_mm, parse(r.settings), parse(r.i18n))
    if (work) {
      const sets = ["i18n = {:i18n}"]
      const bind = { id: r.id, i18n: JSON.stringify(work.i18n) }
      if (work.label) sets.push("label_mm = ''")
      if (work.settings !== undefined) { sets.push("settings = {:settings}"); bind.settings = JSON.stringify(work.settings) }
      db.newQuery("UPDATE tiles SET " + sets.join(", ") + " WHERE id = {:id}").bind(bind).execute()
    }
    const pub = parse(r.published)
    if (pub && typeof pub === "object") {
      const snap = move(pub.label_mm, pub.settings, pub.i18n)
      if (snap) {
        if (snap.settings !== undefined) pub.settings = snap.settings
        pub.i18n = snap.i18n
        if (snap.label) pub.label_mm = ""
        db.newQuery("UPDATE tiles SET published = {:published} WHERE id = {:id}")
          .bind({ id: r.id, published: JSON.stringify(pub) }).execute()
      }
    }
  }
}, (app) => {
  const parse = (s) => {
    if (!s || s === "null") return null
    try { return JSON.parse(s) } catch (_) { return null }
  }
  // i18n.mm back to the old places; returns null when there is nothing to move
  const back = (labelMm, settings, i18n) => {
    const mm = (i18n && i18n.mm) || null
    if (!mm) return null
    // settings change only when a title or text goes back (NULL settings stay NULL otherwise)
    let s
    if (mm.title || mm.text) {
      s = Object.assign({}, settings || {})
      if (mm.title) s.title_my = mm.title
      if (mm.text) s.text_my = mm.text
    }
    return { label_mm: mm.label || labelMm || "", settings: s }
  }
  const rows = arrayOf(new DynamicModel({ id: "", label_mm: "", settings: "", i18n: "", published: "" }))
  app.db().newQuery(
    "SELECT id, COALESCE(label_mm, '') AS label_mm, COALESCE(settings, '') AS settings, " +
    "COALESCE(i18n, '') AS i18n, COALESCE(published, '') AS published FROM tiles",
  ).all(rows)
  const db = app.db()
  for (const r of rows) {
    const work = back(r.label_mm, parse(r.settings), parse(r.i18n))
    if (work) {
      const sets = ["label_mm = {:label_mm}"]
      const bind = { id: r.id, label_mm: work.label_mm }
      if (work.settings !== undefined) { sets.push("settings = {:settings}"); bind.settings = JSON.stringify(work.settings) }
      db.newQuery("UPDATE tiles SET " + sets.join(", ") + " WHERE id = {:id}").bind(bind).execute()
    }
    const pub = parse(r.published)
    if (pub && typeof pub === "object" && "i18n" in pub) {
      const snap = back(pub.label_mm, pub.settings, pub.i18n)
      if (snap) {
        pub.label_mm = snap.label_mm
        if (snap.settings !== undefined) pub.settings = snap.settings
      }
      delete pub.i18n
      db.newQuery("UPDATE tiles SET published = {:published} WHERE id = {:id}")
        .bind({ id: r.id, published: JSON.stringify(pub) }).execute()
    }
  }
  const c = app.findCollectionByNameOrId("tiles")
  const f = c.fields.getByName("i18n")
  if (f) {
    c.fields.removeById(f.id)
    app.save(c)
  }
})
