/// <reference path="../pb_data/types.d.ts" />
// Task 2: the whole beta schema.
// Content collections keep editable fields plus a `published` JSON snapshot.
// Guests read only records that have a snapshot (rule below) and only the
// snapshot fields (onRecordEnrich in pb_hooks/snapshot.pb.js).

migrate((app) => {
  const EDITOR = '@request.auth.collectionName = "editors"'
  const GUEST_READ = EDITOR + " || published != null"

  const BIG_TEXT = 2000000 // characters
  const BIG_JSON = 5 << 20 // bytes

  const t = (name, extra) => Object.assign({ type: "text", name: name, max: 2000 }, extra || {})
  const longText = (name) => ({ type: "text", name: name, max: BIG_TEXT })
  const bool = (name) => ({ type: "bool", name: name })
  const json = (name) => ({ type: "json", name: name, maxSize: BIG_JSON })
  const date = (name) => ({ type: "date", name: name })
  const num = (name, onlyInt) => ({ type: "number", name: name, onlyInt: !!onlyInt })
  const sel = (name, values) => ({ type: "select", name: name, values: values, maxSelect: 1 })
  const autodates = [
    { type: "autodate", name: "created", onCreate: true, onUpdate: false },
    { type: "autodate", name: "updated", onCreate: true, onUpdate: true },
  ]
  const common = [bool("pending"), json("published"), date("published_at"), bool("unpublish")]

  function content(name, fields, indexes) {
    const c = new Collection({
      type: "base",
      name: name,
      listRule: GUEST_READ,
      viewRule: GUEST_READ,
      createRule: EDITOR,
      updateRule: EDITOR,
      deleteRule: EDITOR,
      fields: [].concat(fields, common, autodates),
      indexes: indexes || [],
    })
    app.save(c)
    return app.findCollectionByNameOrId(name)
  }

  // --- editors (auth) ---
  const editors = new Collection({
    type: "auth",
    name: "editors",
    listRule: "id = @request.auth.id",
    viewRule: "id = @request.auth.id",
    createRule: null,
    updateRule: null,
    deleteRule: null,
    passwordAuth: { enabled: true, identityFields: ["email"] },
  })
  app.save(editors)

  // --- reference collections (relations point here) ---
  const institutions = content("institutions", [t("name"), t("short_name"), t("url"), t("country")])
  content("researchers", [t("name"), t("short_name"), t("url"), t("orcid"), bool("self")])
  content("blood_centres", [t("name"), t("city"), t("country"), t("url"), json("data")])

  // --- works ---
  content(
    "works",
    [
      sel("type", ["journal", "conference", "dissertation", "preprint", "report", "review"]),
      t("slug"),
      t("url"),
      bool("url_locked"),
      t("title"),
      t("short_title"),
      t("venue"),
      date("date"),
      t("doi"),
      { type: "relation", name: "institution", collectionId: institutions.id, maxSelect: 1 },
      json("authors"),
      longText("abstract"),
      json("sources"),
      t("pdf_path"),
      json("conditions"),
      json("datasource"),
      json("methods"),
      json("facts"),
      json("steps"),
      t("scholar"),
      bool("render"),
    ],
    ["CREATE UNIQUE INDEX idx_works_url ON works (url) WHERE url != ''"],
  )

  // --- posts (self relation added after the first save) ---
  const posts = content(
    "posts",
    [
      t("slug"),
      t("url"),
      bool("url_locked"),
      t("title"),
      t("short_title"),
      sel("kind", ["essay", "conference", "journal_club", "tool", "paper", "life"]),
      date("date"),
      longText("body"),
      sel("lang", ["en", "mm"]),
      { type: "file", name: "images", maxSelect: 99, maxSize: 20 << 20 },
      bool("private"),
      bool("math"),
      t("summary", { max: 5000 }),
    ],
    ["CREATE UNIQUE INDEX idx_posts_url ON posts (url) WHERE url != ''"],
  )
  posts.fields.add(new RelationField({ name: "translation_of", collectionId: posts.id, maxSelect: 1 }))
  app.save(posts)

  // --- pages, cv, files, redirects ---
  content("pages", [t("slug"), t("url"), sel("lang", ["en", "mm"]), t("title"), longText("body"), json("data")])
  content("cv_entries", [
    sel("section", ["interests", "education", "experience", "projects", "skills", "awards", "additional"]),
    num("order"),
    json("fields"),
  ])
  content(
    "files",
    [t("path"), { type: "file", name: "file", maxSelect: 1, maxSize: 100 << 20 }],
    ["CREATE UNIQUE INDEX idx_files_path ON files (path) WHERE path != ''"],
  )
  content("redirects", [t("from"), t("to"), num("code", true)])

  // --- tiles (self relation added after the first save) ---
  const tiles = content("tiles", [
    t("type"),
    sel("size", ["small", "wide", "tall", "large"]),
    num("position"),
    json("settings"),
    t("label_mm"),
    date("show_from"),
    date("show_until"),
  ])
  tiles.fields.add(new RelationField({ name: "successor", collectionId: tiles.id, maxSelect: 1 }))
  app.save(tiles)

  // --- singletons ---
  const profile = content("profile", [json("data")])
  const settings = content("settings", [json("data")])
  app.save(new Record(profile))
  app.save(new Record(settings))

  // --- thanks: public counter, written only by the hook ---
  app.save(
    new Collection({
      type: "base",
      name: "thanks",
      listRule: "",
      viewRule: "",
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [t("page", { required: true, max: 300 }), num("count", true)].concat(autodates),
      indexes: ["CREATE UNIQUE INDEX idx_thanks_page ON thanks (page)"],
    }),
  )

  // --- publishes: log of publish runs ---
  app.save(
    new Collection({
      type: "base",
      name: "publishes",
      listRule: EDITOR,
      viewRule: EDITOR,
      createRule: EDITOR,
      updateRule: EDITOR,
      deleteRule: null,
      fields: [
        date("started"),
        date("finished"),
        json("changes"),
        json("checks"),
        bool("ok"),
        t("release"),
      ].concat(autodates),
    }),
  )

  // Real client IP behind tailscale serve (rightmost X-Forwarded-For entry).
  const s = app.settings()
  s.trustedProxy.headers = ["X-Forwarded-For"]
  app.save(s)
}, (app) => {
  const names = [
    "publishes", "thanks", "settings", "profile", "tiles", "redirects", "files",
    "cv_entries", "pages", "posts", "works", "blood_centres", "researchers",
    "institutions", "editors",
  ]
  for (const n of names) {
    try {
      app.delete(app.findCollectionByNameOrId(n))
    } catch (_) {}
  }
})
