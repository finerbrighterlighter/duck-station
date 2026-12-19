/// <reference path="../pb_data/types.d.ts" />
// Text tile links (2026-12-04, owner: "allow a link for both the title and the text box, and
// tel: and mailto: links"). A Text tile had one link, settings.href, and settings.link_on said
// where it applied ("title", "text" or "tile"). Now each part has its own link:
//   href        the whole-tile link
//   title_href  the title link
//   text_href   the text link
// The rules (web/src/lib/text-tile.ts migrateTextLinks does the same):
//   link_on "title" with a title -> title_href = href, href goes
//   link_on "text" with a text   -> text_href = href, href goes
//   link_on "tile", none, or a "title" / "text" record without that part (the site already
//   showed those as a whole-tile link) -> href stays the whole-tile link
// A changed record gets link_on "tile". A record with title_href / text_href already keeps it.
// Both the editable settings and the `published` snapshot are rewritten with SQL, so `pending`,
// `unpublish` and `updated` do not change and nothing becomes a pending change. Text presets
// (tile_presets) get the same change. The down migration moves a single title or text link
// back to href with link_on "title" / "text" (when the record has no whole-tile link).

function parse(s) {
  if (!s || s === "null") return null
  try { return JSON.parse(s) } catch (_) { return null }
}

const str = (v) => (v === undefined || v === null ? "" : String(v).trim())

function copy(settings) {
  const out = {}
  for (const k in settings) out[k] = settings[k]
  return out
}

function up(settings) {
  if (!settings || typeof settings !== "object") return settings
  if (settings.link_on !== "title" && settings.link_on !== "text") return settings
  let href = str(settings.href)
  let title_href = str(settings.title_href)
  let text_href = str(settings.text_href)
  if (href && settings.link_on === "title" && str(settings.title) && !title_href) { title_href = href; href = "" }
  else if (href && settings.link_on === "text" && str(settings.text) && !text_href) { text_href = href; href = "" }
  const out = copy(settings)
  out.link_on = "tile"
  const links = { href: href, title_href: title_href, text_href: text_href }
  for (const k in links) {
    if (links[k]) out[k] = links[k]
    else delete out[k]
  }
  return out
}

function down(settings) {
  if (!settings || typeof settings !== "object" || str(settings.href)) return settings
  const t = str(settings.title_href)
  const x = str(settings.text_href)
  if (!t && !x) return settings
  const out = copy(settings)
  if (t) { out.href = t; out.link_on = "title"; delete out.title_href }
  else { out.href = x; out.link_on = "text"; delete out.text_href }
  return out
}

function rewrite(app, fn) {
  const rows = arrayOf(new DynamicModel({ id: "", settings: "", published: "" }))
  app.db().newQuery("SELECT id, COALESCE(settings, '') AS settings, COALESCE(published, '') AS published FROM tiles WHERE type = 'Text'").all(rows)
  for (const r of rows) {
    const settings = parse(r.settings)
    const pub = parse(r.published)
    const nextSettings = settings ? fn(settings) : settings
    let changed = nextSettings !== settings
    if (pub && typeof pub === "object" && pub.settings) {
      const next = fn(pub.settings)
      if (next !== pub.settings) { pub.settings = next; changed = true }
    }
    if (!changed) continue
    app.db().newQuery("UPDATE tiles SET settings = {:settings}, published = {:published} WHERE id = {:id}")
      .bind({ id: r.id, settings: settings ? JSON.stringify(nextSettings) : r.settings || null, published: pub ? JSON.stringify(pub) : (r.published || null) })
      .execute()
  }
  try { app.findCollectionByNameOrId("tile_presets") } catch (_) { return }
  const presets = arrayOf(new DynamicModel({ id: "", settings: "" }))
  app.db().newQuery("SELECT id, COALESCE(settings, '') AS settings FROM tile_presets WHERE type = 'Text'").all(presets)
  for (const r of presets) {
    const settings = parse(r.settings)
    if (!settings) continue
    const next = fn(settings)
    if (next === settings) continue
    app.db().newQuery("UPDATE tile_presets SET settings = {:settings} WHERE id = {:id}")
      .bind({ id: r.id, settings: JSON.stringify(next) }).execute()
  }
}

migrate((app) => rewrite(app, up), (app) => rewrite(app, down))
