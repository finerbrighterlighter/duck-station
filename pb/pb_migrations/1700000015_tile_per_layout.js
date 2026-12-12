/// <reference path="../pb_data/types.d.ts" />
// Tile templates step 1 (2026-12-04, docs/plans/done/2026-12-04-tile-templates.md, decision R1-Q3 / R2-Q1):
// each tile record belongs to exactly one layout.
// - tiles.layout_name (select "desktop" | "phone"): the record's layout.
// - tiles.pair (text): optional matching key for the admin's phone/desktop pair check
//   (the id of the record a copy came from). It links nothing; the site ignores it.
// - tiles.layout keeps only the slot of that layout: {"<layout_name>": {position, size, span?}}.
//   `size` and `position` mirror that slot.
// Data: a tile on both layouts is split in place. The desktop record keeps its id, its version
// history and its snapshot (with the phone slot taken out). A new phone record copies the type,
// settings, label_mm, dates, created and updated, takes the phone slot, and takes
// `colour = colour_phone ?? colour` (colour_phone goes; the desktop record drops it too).
// A tile on one layout only stays one record of that layout. Successor links map desktop to
// desktop and phone to phone (a link to a tile that is not on the record's layout is dropped).
// The editable fields AND the `published` snapshot are written together with SQL (as
// 1700000005 did), so `pending`, `unpublish` and `updated` do not change and nothing becomes
// a pending change. A pending record splits as it is: a layout that only the working copy has
// is New on the phone record (published null), a layout that only the snapshot has is Leaving
// (unpublish). Each new published phone record gets one "initial" `versions` row.
// The down migration merges each phone record back into its desktop pair.

migrate((app) => {
  const c = app.findCollectionByNameOrId("tiles")
  if (!c.fields.getByName("layout_name")) c.fields.add(new SelectField({ name: "layout_name", values: ["desktop", "phone"], maxSelect: 1 }))
  if (!c.fields.getByName("pair")) c.fields.add(new TextField({ name: "pair", max: 50 }))
  app.save(c)

  const SIZES = ["small", "wide", "tall", "large"]
  const COLOURS = ["yellow", "navy", "light", "white"]
  const LAYOUTS = ["desktop", "phone"]
  const parse = (s) => {
    if (!s || s === "null") return null
    try { return JSON.parse(s) } catch (_) { return null }
  }
  // tiles.ts slotOf: layout[which] where valid, else the top-level size and position
  const slotOf = (r, which) => {
    const s = (r.layout && r.layout[which]) || {}
    const size = SIZES.indexOf(s.size) >= 0 ? s.size : r.size
    const position = typeof s.position === "number" ? s.position : r.position
    const out = { position: position, size: size }
    if (s.span && typeof s.span === "object") out.span = s.span
    return out
  }
  const onLayout = (r, which) => !(r.layout && r.layout[which] && r.layout[which].hidden === true)
  const layoutsOf = (r) => LAYOUTS.filter((w) => onLayout(r, w))
  // the fields of one layout's record, from a whole record (editable fields or a snapshot)
  const forLayout = (r, which, successor) => {
    const slot = slotOf(r, which)
    const settings = Object.assign({}, r.settings || {})
    const phone = settings.colour_phone
    delete settings.colour_phone
    if (which === "phone" && COLOURS.indexOf(phone) >= 0) settings.colour = phone
    const out = {}
    for (const k in r) out[k] = r[k]
    out.settings = settings
    out.layout = {}
    out.layout[which] = slot
    out.layout_name = which
    out.size = slot.size
    out.position = slot.position
    out.successor = successor
    return out
  }

  const rows = arrayOf(new DynamicModel({
    id: "", type: "", size: "", position: 0, settings: "", label_mm: "", show_from: "", show_until: "", successor: "",
    layout: "", layout_name: "", pending: false, published: "", published_at: "", unpublish: false, created: "", updated: "",
  }))
  app.db().newQuery(
    "SELECT id, type, size, position, COALESCE(settings, '') AS settings, label_mm, show_from, show_until, successor, " +
    "COALESCE(layout, '') AS layout, layout_name, pending, COALESCE(published, '') AS published, published_at, unpublish, created, updated FROM tiles",
  ).all(rows)

  const recs = rows.filter((r) => !r.layout_name).map((r) => {
    const work = {
      type: r.type, size: r.size, position: r.position, settings: parse(r.settings) || {}, label_mm: r.label_mm,
      show_from: r.show_from, show_until: r.show_until, successor: r.successor, layout: parse(r.layout),
    }
    const pub = parse(r.published)
    return { row: r, work: work, pub: pub && typeof pub === "object" ? pub : null }
  })
  if (!recs.length) return

  // the layouts of each record: working copy, snapshot, and both together
  const both = {}
  for (const x of recs) {
    x.workOn = layoutsOf(x.work)
    x.pubOn = x.pub ? layoutsOf(x.pub) : []
    x.on = LAYOUTS.filter((w) => x.workOn.indexOf(w) >= 0 || x.pubOn.indexOf(w) >= 0)
    if (!x.on.length) x.on = ["desktop"] // on no layout: keep the record, on desktop
    x.ids = {}
    x.ids[x.on[0]] = x.row.id // the record keeps its id on its first layout (desktop when it has one)
    if (x.on.length === 2) x.ids.phone = $security.randomStringWithAlphabet(15, "abcdefghijklmnopqrstuvwxyz0123456789")
    both[x.row.id] = x
  }
  // successor ids per layout: desktop to desktop, phone to phone
  const ownLayout = {}
  for (const r of rows) ownLayout[r.id] = r.layout_name
  const linkOn = (target, which) => {
    if (!target) return ""
    const t = both[target]
    if (t) return t.ids[which] || ""
    return ownLayout[target] === which ? target : "" // a record of one layout already
  }

  const db = app.db()
  const json = (v) => JSON.stringify(v)
  for (const x of recs) {
    for (const which of x.on) {
      const id = x.ids[which]
      const inWork = x.workOn.indexOf(which) >= 0
      const inPub = x.pubOn.indexOf(which) >= 0
      // the working copy: this layout's slot; a layout only the snapshot has takes the snapshot (Leaving)
      const work = forLayout(inWork ? x.work : x.pub, which, linkOn(inWork ? x.work.successor : x.pub.successor, which))
      const pub = inPub ? forLayout(x.pub, which, linkOn(x.pub.successor, which)) : null
      if (pub) pub.pair = which === "phone" && x.ids.desktop ? x.ids.desktop : ""
      const pair = which === "phone" && x.ids.desktop ? x.ids.desktop : ""
      const fresh = !inPub // only the working copy is on this layout: New
      const leaving = !inWork // only the snapshot is on this layout: Leaving
      const set = {
        id: id, type: work.type, size: work.size, position: work.position, settings: json(work.settings), label_mm: work.label_mm || "",
        show_from: work.show_from || "", show_until: work.show_until || "", successor: work.successor || "",
        layout: json(work.layout), layout_name: which, pair: pair, published: pub ? json(pub) : null,
        // a published record whose layout is new or leaving on this side becomes pending; otherwise the flags stay
        pending: !!x.row.pending || (!!x.pub && (fresh || leaving)), unpublish: !!x.row.unpublish || leaving,
      }
      if (id === x.row.id) {
        // the record keeps its id, created, updated, published_at and version history
        db.newQuery(
          "UPDATE tiles SET size = {:size}, position = {:position}, settings = {:settings}, successor = {:successor}, layout = {:layout}, " +
          "layout_name = {:layout_name}, pair = {:pair}, published = {:published}, pending = {:pending}, unpublish = {:unpublish} WHERE id = {:id}",
        ).bind(set).execute()
        continue
      }
      // the new phone record
      set.published_at = pub ? x.row.published_at : ""
      set.created = x.row.created
      set.updated = x.row.updated
      db.newQuery(
        "INSERT INTO tiles (id, type, size, position, settings, label_mm, show_from, show_until, successor, layout, layout_name, pair, " +
        "pending, published, published_at, unpublish, created, updated) VALUES ({:id}, {:type}, {:size}, {:position}, {:settings}, " +
        "{:label_mm}, {:show_from}, {:show_until}, {:successor}, {:layout}, {:layout_name}, {:pair}, {:pending}, {:published}, " +
        "{:published_at}, {:unpublish}, {:created}, {:updated})",
      ).bind(set).execute()
      if (pub) {
        const versions = app.findCollectionByNameOrId("versions")
        const v = new Record(versions)
        v.set("coll", "tiles")
        v.set("record", id)
        v.set("label", String(pub.type || "tiles"))
        v.set("snapshot", pub)
        v.set("published_at", x.row.published_at)
        v.set("kind", "initial")
        app.save(v)
      }
    }
  }
}, (app) => {
  // down: merge each phone record into its desktop pair (or keep a phone-only record as an
  // older record hidden on desktop), then drop the fields
  const parse = (s) => {
    if (!s || s === "null") return null
    try { return JSON.parse(s) } catch (_) { return null }
  }
  const rows = arrayOf(new DynamicModel({ id: "", layout: "", layout_name: "", pair: "", settings: "", published: "" }))
  app.db().newQuery(
    "SELECT id, COALESCE(layout, '') AS layout, layout_name, pair, COALESCE(settings, '') AS settings, COALESCE(published, '') AS published FROM tiles",
  ).all(rows)
  const byId = {}
  for (const r of rows) byId[r.id] = r
  const phoneOf = {}
  for (const r of rows) if (r.layout_name === "phone" && r.pair && byId[r.pair]) phoneOf[r.pair] = r
  const merge = (desk, phone) => {
    if (!desk) return null
    const out = Object.assign({}, desk)
    const lay = Object.assign({}, desk.layout || {})
    if (phone && phone.layout && phone.layout.phone) lay.phone = phone.layout.phone
    else lay.phone = Object.assign({}, (desk.layout || {}).desktop || {}, { hidden: true })
    out.layout = lay
    const pc = phone && phone.settings ? phone.settings.colour : undefined
    if (pc) out.settings = Object.assign({}, desk.settings || {}, { colour_phone: pc })
    delete out.layout_name
    delete out.pair
    return out
  }
  for (const r of rows) {
    if (r.layout_name === "phone" && r.pair && byId[r.pair]) continue
    let work = { layout: parse(r.layout), settings: parse(r.settings) || {} }
    let pub = parse(r.published)
    if (r.layout_name === "phone") {
      const s = (work.layout || {}).phone || {}
      work.layout = { desktop: Object.assign({}, s, { hidden: true }), phone: s }
      if (pub && pub.layout) pub.layout = { desktop: Object.assign({}, pub.layout.phone || {}, { hidden: true }), phone: pub.layout.phone }
      if (pub) { delete pub.layout_name; delete pub.pair }
    } else {
      const p = phoneOf[r.id]
      work = merge(work, p ? { layout: parse(p.layout), settings: parse(p.settings) } : null)
      pub = pub ? merge(pub, p ? parse(p.published) : null) : null
    }
    app.db().newQuery("UPDATE tiles SET layout = {:layout}, settings = {:settings}, published = {:published} WHERE id = {:id}")
      .bind({ id: r.id, layout: JSON.stringify(work.layout), settings: JSON.stringify(work.settings), published: pub ? JSON.stringify(pub) : null })
      .execute()
  }
  for (const id in phoneOf) {
    app.db().newQuery("DELETE FROM tiles WHERE id = {:id}").bind({ id: phoneOf[id].id }).execute()
    app.db().newQuery("DELETE FROM versions WHERE coll = 'tiles' AND record = {:id} AND kind = 'initial'").bind({ id: phoneOf[id].id }).execute()
  }
  const c = app.findCollectionByNameOrId("tiles")
  for (const f of ["layout_name", "pair"]) if (c.fields.getByName(f)) c.fields.removeByName(f)
  app.save(c)
})
