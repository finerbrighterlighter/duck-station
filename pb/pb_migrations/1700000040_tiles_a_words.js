/// <reference path="../pb_data/types.d.ts" />
// Dagens ord (tiles A, 2026-12-05; plan docs/plans/done/2026-12-05-tiles-a.md D9): the Norwegian word list
// settings.data.words = [{word, ipa, gloss}] of the Dagens ord tile (web/src/lib/tiles-a.ts wordsOf).
// Seed: only what the wiki page Norway/Language_Pronunciation.md holds, the nine vowels with their
// rough sound (the page has no words yet). The owner adds words in Settings, Words.
// Up: a settings record without a `words` key gets the seed, in the editable data and in the published
// snapshot together, so nothing becomes pending (the site shows it only where a Dagens ord tile is).
// Down: the key goes only where it still equals the seed (an edited list stays).
// Number 40 leaves room for migrations of other branches made the same day.

const SEED = [
  ["A", "/ɑː ~ a/"], ["E", "/eː ~ ɛ/"], ["I", "/iː/"], ["O", "/uː ~ ɔ/"], ["U", "/ʉː/"],
  ["Y", "/yː/"], ["Æ", "/æː/"], ["Ø", "/øː/"], ["Å", "/oː/"],
].map(([word, ipa]) => ({ word: word, ipa: ipa, gloss: "vowel" }))

function parse(s) {
  if (!s || s === "null") return null
  try { return JSON.parse(s) } catch (_) { return null }
}

function rewrite(app, fn) {
  const rows = arrayOf(new DynamicModel({ id: "", data: "", published: "" }))
  try {
    app.db().newQuery("SELECT id, COALESCE(data, '') AS data, COALESCE(published, '') AS published FROM settings").all(rows)
  } catch (_) { return }
  for (const r of rows) {
    const data = parse(r.data)
    const pub = parse(r.published)
    if (pub && typeof pub === "object" && pub.data && typeof pub.data === "object") pub.data = fn(pub.data)
    app.db().newQuery("UPDATE settings SET data = {:data}, published = {:published} WHERE id = {:id}")
      .bind({ id: r.id, data: data && typeof data === "object" ? JSON.stringify(fn(data)) : r.data || null, published: pub ? JSON.stringify(pub) : (r.published || null) })
      .execute()
  }
}

function seed(d) {
  if (Object.prototype.hasOwnProperty.call(d, "words")) return d
  const out = {}
  for (const k in d) out[k] = d[k]
  out.words = SEED
  return out
}

function unseed(d) {
  if (JSON.stringify(d.words) !== JSON.stringify(SEED)) return d
  const out = {}
  for (const k in d) if (k !== "words") out[k] = d[k]
  return out
}

migrate((app) => rewrite(app, seed), (app) => rewrite(app, unseed))
