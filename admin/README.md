# Admin app

The admin app is a small web app in Vite, Preact and TypeScript. The owner uses it to edit all site content and to publish. It talks to PocketBase through the official JavaScript SDK. The owner guide is [`../docs/admin-guide.md`](../docs/admin-guide.md).

## Where it runs

| What | Value |
|---|---|
| Address (tailnet) | `https://<tailnet-host>:8443/admin/` |
| Address (public) | `https://web-admin.htunteza.com/admin/`, behind Cloudflare Access (editor login only) |
| Server | PocketBase serves the files with `--publicDir=pb/pb_public` |
| Build output | `pb/pb_public/admin/` (git ignores it) |
| Login | a PocketBase superuser or an `editors` account |
| Root | `/` redirects to `/admin/` |
| Caching | `pb/pb_hooks/static.pb.js` gzips `/admin/*` and `/api/*`. It caches the hashed files in `/admin/assets/` for a year and serves `index.html` with `no-cache`. |

Each screen is its own chunk and loads on first use.

## Layout

```
admin/
├── index.html, vite.config.ts, tsconfig.json, package.json
├── src/
│   ├── main.tsx, App.tsx, route.ts   hash router (#/home, #/posts, #/works, #/publish, ...)
│   ├── pb.ts, data.ts, status.ts     SDK client; save, discard and publish data layer; status words
│   ├── live.ts                       compares a record with its live version
│   ├── cache.ts                      list cache for one session
│   ├── preview/                      preview pane at 390 px and 1440 px
│   ├── ui/                           shell, navigation, fields, status pills, toasts, autosave
│   ├── forms/                        form hooks, editor parts, "Publish at"
│   └── screens/                      one folder per screen
├── scripts/settle-pending.ts         one-time cleanup script
├── test/                             vitest tests (throwaway PocketBase from test/setup-pb.ts)
└── e2e/smoke.mjs                     Puppeteer smoke test
```

## Build

1. Go to the folder: `cd admin`.
2. Install the dependencies: `npm ci`.
3. Build: `npm run build`.
4. Reload the page in the browser. PocketBase serves the new files at once.

`npm run build` first runs `ops/sync_private_assets.py` (the `prebuild` step). That script copies in the private assets if they are available. Then Vite writes the build to `pb/pb_public/admin/`. For a dev server, run `npm run dev`.

## Tests

The admin tests need a PocketBase binary at `pb/pocketbase`. To run the suites of all folders (py, admin, web) at once, use `ops/test.sh fast` or `ops/test.sh full` from the repository root.

| Test | Command | Data |
|---|---|---|
| Unit and screen tests | `npm test` | project "pb": a throwaway PocketBase, one file at a time; project "mem": no PocketBase, files in parallel |
| Type check | `npm run typecheck` | none |
| End-to-end smoke | `ADMIN_URL=http://127.0.0.1:<port>/admin/ node e2e/smoke.mjs` | a PocketBase on a copy of `pb/pb_data` |

`vite.config.ts` puts each test file in a project by what the file reads. A file that uses the test PocketBase (`inject(`, `pocketbase`, `PB_URL`) is in "pb". A file that mocks `../src/data`, or reads no app data, is in "mem". A "mem" file gets a closed port as its PocketBase URL, so a stray request fails at once.

The smoke test logs in as a superuser from `~/.config/duck_station/superuser.env`. It opens the main screens at 390 px and 1440 px, then creates one post and discards it. It never publishes: it blocks every `POST /api/publish`. It prints `admin smoke ok` and writes screenshots to `/tmp/htb_admin/`.

## Rules

- The app has no Save button. Each edit saves by itself (`ui/autosave.tsx`): typing 0.8 s after the last key, picks and clicks at once.
- A save makes a change. The live site does not change until you publish.
- A change that you change back stops being a change (`live.ts`). The "Saved" toast offers Undo.
- The Publish screen has one button, "Publish N changes". All changes are selected by default. Changes that you do not select stay for later.
- A question uses `ui/ask.tsx`, never `confirm()` or `prompt()`. A failed list uses `ui/LoadError.tsx`.
- Colours are variables in `styles.css` (light and night values). Do not write a hex colour in another CSS file.
- **Discard** restores the live version, or deletes a record that was never live.
- The site code (layouts, styles, tile designs, `registry.json`) stays in git. The admin app cannot edit it.
