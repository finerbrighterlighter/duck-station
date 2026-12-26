/// <reference path="../pb_data/types.d.ts" />
// Task 2: guests see only the published snapshot of a content record.
// The list/view rule already hides records with no snapshot; this hook strips
// every draft field (title, body, ...) from what a guest receives.
// "Guest" means anyone who is not an editor or a superuser, including any
// other auth record (never trust "has a token" alone).

onRecordEnrich((e) => {
  const KEEP = { id: 1, collectionId: 1, collectionName: 1, published: 1, published_at: 1 }
  const auth = e.requestInfo ? e.requestInfo.auth : null
  const name = auth ? auth.collection().name : ""
  if (name !== "editors" && name !== "_superusers") {
    const names = []
    for (const f of e.record.collection().fields) {
      const n = f.getName()
      if (!KEEP[n]) names.push(n)
    }
    e.record.hide(...names)
  }
  e.next()
},
  "works", "posts", "pages", "cv_entries", "tiles", "files", "redirects",
  "blood_centres", "institutions", "researchers", "profile", "settings",
)
