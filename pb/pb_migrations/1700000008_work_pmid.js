/// <reference path="../pb_data/types.d.ts" />
// Work identifiers (owner, 2026-12-03): DOI and PubMed ID are plain, optional fields.
// - works.pmid: digits only, may stay empty (a paper can be added before PubMed lists it).
// - works.doi already exists; it holds a bare lower-case DOI (no https://doi.org/).
// No data changes here: py/htb/migrate_identifiers.py moves the PubMed and publisher-DOI
// entries out of `sources` (editable fields and published snapshot alike).

migrate((app) => {
  const c = app.findCollectionByNameOrId("works")
  if (!c.fields.getByName("pmid")) {
    c.fields.add(new TextField({ name: "pmid", max: 12, pattern: "^[0-9]+$" }))
  }
  app.save(c)
}, (app) => {
  const c = app.findCollectionByNameOrId("works")
  c.fields.removeByName("pmid")
  app.save(c)
})
