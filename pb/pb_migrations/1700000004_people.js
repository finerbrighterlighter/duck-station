/// <reference path="../pb_data/types.d.ts" />
// People model (owner, 2026-12-03): one researcher record per person.
// - researchers.affiliations holds [{key, text}] (it was a list of strings).
// - works.authors entries are {person, affiliations: [key...], highlight} (they were {id, highlight}).
// Both are JSON fields, so the data change is py/htb/migrate_people.py; this
// migration only adds the rule "one record per ORCID": a unique index on
// researchers.orcid for non-empty values.
// When duplicate ORCIDs still exist (data not merged yet), the index is skipped
// with a warning instead of stopping PocketBase; run migrate_people, then add it
// by hand or re-run this migration.

migrate((app) => {
  const dup = new DynamicModel({ orcid: "" })
  let found = false
  try {
    app.db()
      .newQuery("SELECT orcid FROM researchers WHERE orcid != '' GROUP BY orcid HAVING COUNT(*) > 1 LIMIT 1")
      .one(dup)
    found = !!dup.orcid
  } catch (_) {
    found = false // no row: no duplicates
  }
  if (found) {
    console.warn(`researchers: duplicate ORCID ${dup.orcid}; skipped idx_researchers_orcid (run py/htb/migrate_people.py)`)
    return
  }
  const c = app.findCollectionByNameOrId("researchers")
  c.indexes.push("CREATE UNIQUE INDEX idx_researchers_orcid ON researchers (`orcid`) WHERE `orcid` != ''")
  app.save(c)
}, (app) => {
  const c = app.findCollectionByNameOrId("researchers")
  c.indexes = c.indexes.filter((i) => i.indexOf("idx_researchers_orcid") < 0)
  app.save(c)
})
