# Feature map: duck_station

As of 2026-12-19. Live at: <https://htunteza.com> (main), <https://beta.htunteza.com> (beta, Cloudflare Access), <https://web-admin.htunteza.com/admin/> (admin, Cloudflare Access), <https://now.htunteza.com> (live data). Runs on: Cloudflare Workers (`htunteza-main`, `htunteza-beta`, `htunteza-quack`), fib (PocketBase, admin, build, publish, timers), oslo (`now.json` and the feeds files).

This file is public: `ops/export_public.py` copies it to the public repo. Do not write secrets, tokens, email addresses, phone numbers, tailnet names, account ids or home paths here.

## How to check

| Check | Command | Expected result |
|---|---|---|
| Main site pages | `for p in / /about/ /cv/ /posts/ /works/ /general/ /house-style/ /exhibition/; do curl -s -o /dev/null -w "%{http_code} $p\n" https://htunteza.com$p; done` | `200` for each path |
| Live data | `curl -s https://now.htunteza.com/now.json \| python3 -m json.tool \| head` | `"version": 2`, each section has `"ok": true` |
| Beta and admin | `curl -s -o /dev/null -w "%{http_code}\n" https://beta.htunteza.com/` (also `https://web-admin.htunteza.com/admin/`) | `302` to the Cloudflare Access login |
| PocketBase on fib | `curl -s http://127.0.0.1:8090/api/health` | `200`, JSON with `"code":200` |
| Release and weight on fib | `py/.venv/bin/site weight` | The release name, home under 38 KB, heaviest post under 24 KB |
| Pending edits on fib | `py/.venv/bin/site status` | `nothing pending`, or the list of changes |
| Timers on fib | `systemctl --user list-timers 'htb*'` | 5 timers: schedule, now-mirror, resync, tests, backup |
| URL contract | `python3 check_urls.py <build-dir>` | `0 missing` |

The admin screens need a login: Cloudflare Access with Pocket ID (public address), or the tailnet identity (`https://<tailnet-host>:8443/admin/`). An agent cannot pass Access. The owner checks the admin rows (`docs/admin-guide.md`, "Check the public sign-in").

## Features

### Home page board (`/`)

| ID | Feature (user words) | Where | Works when | Code |
|---|---|---|---|---|
| F01 | The home page is a board of coloured tiles | `/` | `200`; the page has the tile grid (12 columns on desktop, 2 on a phone) | `web/src/pages/index.astro`, `web/src/components/board/`, `web/src/components/tiles/Tile.astro` |
| F02 | A first visit goes to the exhibition poster, then the site | `/` → `/exhibition/` | A new browser opens `/exhibition/`; "Enter site" opens `/`; for 30 days `/` opens at once. `/?home` skips it. (unverified: needs a browser with empty storage; the gate script is in `/`) | `web/src/lib/exhibition-gate.ts` |
| F03 | The Name tile shows my name and a duck that changes with dates, holidays, weather and the aurora | `/`, Name tile | The Name tile shows; the duck matches the day | `web/src/components/tiles/Name.astro`, `web/src/lib/name-rules.ts`, `web/src/lib/holidays.ts` |
| F04 | Tap a duck to hear a quack | Any duck with a quack, outside a link | The quack sound plays (`/sounds/duck_quack.mp3` answers `200`) | `web/public/js/quack.js` |
| F05 | The Quack button tile counts the quacks of all visitors | `/`, Quack tile; `/quack` | `/quack` answers `200` with `{"count": N}`; a press adds one | `web/src/components/tiles/QuackTile.astro`, `web/public/js/quack-tile.js`, `ops/quack/worker.js` |
| F06 | Listening tile: the music I play now | `/`, Listening tile | The tile shows a track; `now.json` `listening.ok` is true | `web/src/components/tiles/Listening.astro`, `web/public/js/tiles-covers.js`, `py/htb/now.py` |
| F07 | Watching tile: the shows and films I watch | `/`, Watching tile | Covers show; `now.json` `watching.ok` is true | `web/src/components/tiles/Covers.astro`, `web/public/js/tiles-covers.js` |
| F08 | Reading tile: manga, books and audiobooks in progress | `/`, Reading tile | Items with progress show; `now.json` `reading.ok` is true | `web/src/lib/reading.ts`, `web/src/components/tiles/Covers.astro` |
| F09 | My photo tile: the engraved portrait | `/`, My photo tile | The portrait art shows (it is a private asset: without it the tile has no art) | `web/src/components/tiles/Photo.astro`, `web/src/lib/portraits.ts` |
| F10 | Unsplash tile: a random photo of mine | `/`, Unsplash tile | A photo shows with its Unsplash link | `web/src/components/tiles/Photo.astro`, `web/public/js/tiles-covers.js` |
| F11 | Working hours tile: am I at work now | `/`, Working hours tile | The drum shows the state for the time now, in the Based in zone | `web/src/components/tiles/WorkHours.astro`, `web/public/js/work-plan.js` |
| F12 | Next stop tile: where I go next | `/`, Next stop tile | The tile shows the next place and date | `web/src/components/tiles/NextStop.astro` |
| F13 | Featured paper tile | `/`, Featured paper tile | The paper title links to its work page | `web/src/components/tiles/FeaturedPaper.astro` |
| F14 | Cited by tile: my total citations | `/`, Cited by tile | A number shows; the tile opens the list of citing works | `web/src/components/tiles/CitedBy.astro`, `web/src/lib/build-feeds.ts` |
| F15 | Contact tile: email, phone, address; an address opens a map chooser | `/`, Contact tile | The values show; a press on the address opens Apple Maps, Google Maps, OpenStreetMap and Copy address | `web/src/components/tiles/Contact.astro`, `web/public/js/contact-tile.js`, `web/public/js/contact-map.js` |
| F16 | Text tiles with my own words | `/`, Text tiles | The text shows and fits the tile | `web/src/components/tiles/Text.astro` |
| F17 | A red dot before a label means "happening now" | Tile labels | A live tile has the red dot | `web/src/lib/live-dot.ts`, `web/src/components/tiles/LiveDot.astro` |
| F18 | The site follows the dark mode of the device | Every visitor page | With a dark OS theme, the pages are dark; print stays light | `web/src/components/page/`, CSS |

### Tile types that are not on the board now (2026-12-19)

The owner adds these from the admin gallery (F57). A visitor sees them only after the owner places them and publishes.

| ID | Feature (user words) | Where | Works when | Code |
|---|---|---|---|---|
| F19 | Time tiles: Clock, Three cities, Countdown (and Day N), Daylight | Admin gallery | The admin board draws the tile after **+ Add tile** (unverified: login) | `web/src/components/tiles/Clock.astro`, `Cities.astro`, `Countdown.astro`, `Daylight.astro` |
| F20 | Research tiles: Works, Posts, Authorship, Citations by year, Collaborators, Next h | Admin gallery | Same as F19 (unverified: login) | `web/src/components/tiles/Works.astro`, `Posts.astro`, `Authorship.astro`, `CiteYears.astro`, `Collab.astro`, `NextH.astro` |
| F21 | Live feed tiles: Two climates, Lights out (F1), MLB team, Kroner and baht, Air today, Photo reach, New in my field, Bots turned away, Top artist, Photos | Admin gallery | Same as F19; the `now.json` section for the tile has `ok` true (unverified: login) | `web/src/lib/feed-tiles.ts`, `web/public/js/tiles-feeds.js`, `web/public/js/tiles-f1.js` |
| F22 | Personal tiles: Aurora verdict, Blood donations, Watch of the day, Dagens ord, Three places, IELTS, GitHub, Working on, Duck | Admin gallery | Same as F19 (unverified: login) | `web/src/components/tiles/` (one `.astro` file per type), `web/public/js/day-tiles.js`, `web/public/js/aurora.js` |

### Pages

| ID | Feature (user words) | Where | Works when | Code |
|---|---|---|---|---|
| F23 | About page with a timeline; the duck follows the section I read | `/about/` | `200`, heading "About"; on desktop the timeline duck changes per section | `web/src/pages/about/index.astro`, `web/public/js/about-duck.js`, `web/src/lib/about.ts` |
| F24 | Blood donation page with a photo gallery | `/blood/` | `200`, heading "Blood Donation", photos show (the footer does not link it) | `web/src/pages/blood/index.astro`, `web/src/lib/gallery.ts` |
| F25 | CV page | `/cv/` | `200`, heading "Curriculum vitae", links to the PDF, short PDF and Markdown CV | `web/src/pages/cv.astro` |
| F26 | Download my CV as PDF, one-page PDF or Markdown | `/general/cv/cv_htunteza.pdf`, `/general/cv_short/cv_short_htunteza.pdf`, `/general/cv/cv_htunteza.md` | Each answers `200`; dated copies stay | `py/htb/cvpdf/` |
| F27 | Posts list with filters (Essays, Conferences, Journal clubs, Tools, Burmese) | `/posts/`, `?kind=<key>` | `200`, heading "Posts"; a filter hides the other posts; the tiles touch and no two neighbours share a colour | `web/src/pages/posts/index.astro`, `web/public/js/posts-filter.js`, `web/public/js/posts-wall.js` |
| F28 | Read a post with a table of contents, a reading progress line, math and diagrams | `/posts/<slug>/` | `200`; the TOC marks the section in view; the red line grows as you read | `web/src/pages/posts/[...slug].astro`, `web/public/js/post-toc.js`, `web/public/js/post-progress.js`, `web/public/js/mermaid-init-v2.js` |
| F29 | A mood line shows at the end of a post | Post end card | The line shows for a few seconds when the end card comes into view | `web/public/js/end-mood.js` |
| F30 | Works list with search, tag and type filters | `/works/`, `?search=`, `?tags=`, `?types=` | `200`, heading "Works"; the search box filters the list | `web/src/pages/works/index.astro`, `web/public/js/works-filter.js` |
| F31 | Work page with the abstract, the PDF, a Cite button and citing papers | `/works/<type>/<slug>/` | `200`; **Cite** opens the citation panel; "Cited by, from OpenAlex" lists citing works; the PDF link answers `200` | `web/src/pages/works/[type]/[slug].astro`, `web/public/js/work-cite-v2.js` |
| F32 | Paper and talk PDFs | `/docs/<file>.pdf` | Each linked PDF answers `200` | `url-inventory.txt`, `py/htb/publish/checks.py` |
| F33 | General page with credits | `/general/`, `/general/credits/` | `200`, headings "General" and "Credits" | `web/src/pages/general/index.astro`, `web/src/pages/general/credits.astro` |
| F34 | PIN-protected documents (transcripts, letters) | `/general/bds-transcript/`, `/general/msc-transcript/`, `/general/mahidol-employment/`, `/general/udmy-service/` | `200`; the correct PIN opens the PDF (unverified: needs the PIN) | `web/src/pages/general/[doc].astro`, `web/public/js/protected-document-v2.js` |
| F35 | Save my contact card | `/general/hteza.vcf` | `200`, `text/x-vcard` | `py/htb/vcard.py` |
| F36 | A friendly page for a wrong address | Any unknown path | `404`, heading "There is nothing at this address." | `web/src/pages/404.astro` |
| F37 | Old addresses still work | `_redirects` (for example `/blood-records/`, `/assets/docs/*`, `/posts/index.xml`) | Each answers `301` to the new address | `web/src/integrations/redirects.hugo.txt`, `check_urls.py` |
| F38 | Links to my own pages open in the same tab; other links open a new tab | Every page | An external link has `target="_blank"` and "(opens in a new tab)" | `web/src/integrations/link-targets.ts`, `web/public/js/link-target.js` |
| F39 | Every page prints with a colophon | Print | A printed page ends with the navy lockup | `web/src/components/page/` |

### Feeds and files for machines

| ID | Feature (user words) | Where | Works when | Code |
|---|---|---|---|---|
| F40 | Works feed | `/index.xml` | `200`, title "Htun Teza: works" | `web/src/pages/index.xml.ts`, `web/src/lib/rss.ts` |
| F41 | Full feed: posts and works | `/feed.xml` | `200`, title "Htun Teza" | `web/src/pages/feed.xml.ts` |
| F42 | Sitemaps | `/sitemap.xml`, `/en/sitemap.xml` | `200` | `web/src/pages/sitemap.xml.ts`, `web/src/lib/sitemap.ts` |
| F43 | Site text for AI tools | `/llms.txt`, `/llms-full.txt` | `200`, starts with `# Htun Teza` | `web/src/pages/llms.txt.ts`, `web/src/lib/llms.ts` |
| F44 | Where I am based (for the data jobs) | `/data/place.json` | `200`, JSON with `zone`, `city` and `moves` | `web/src/pages/data/place.json.ts`, `web/src/lib/based-in.ts` |
| F45 | The repo list for the GitHub collector | `/data/github-list.json` | `200`, JSON | `web/src/pages/data/github-list.json.ts` |
| F46 | robots, humans, web manifest and favicons | `/robots.txt`, `/humans.txt`, `/site.webmanifest` | `200` | `web/public/` |

### Showcases

| ID | Feature (user words) | Where | Works when | Code |
|---|---|---|---|---|
| F47 | Exhibition poster "Between Observations" | `/exhibition/` | `200`, title "Htun Teza — Between Observations" | Copy from duck_exhibition (`ops/sync_exhibition.py`); never edit the copy |
| F48 | House style showcase: marks, ducks, colour, type, downloads | `/house-style/` | `200`, heading "House style" | `web/src/pages/house-style.astro`, `ops/sync_house_style.py` |
| F49 | Duck screensaver showcase | `/animation` (`/animation.html` answers `307` to it) | `200`, title "Duck screensavers" | Copy from duck_screens (`ops/sync_screens.py`) |

### Live data (now.htunteza.com, oslo)

| ID | Feature (user words) | Where | Works when | Code |
|---|---|---|---|---|
| F50 | Live tile data: music, shows, reading, photos, weather, place, aurora, feeds, working hours | `https://now.htunteza.com/now.json` | `200`, `version` 2, each section has `ok` true and a recent `fetched_at` | `py/htb/now.py`, `ops/oslo-now/` (timers, Caddy origin) |
| F51 | Citation data for the build | `https://now.htunteza.com/openalex.json` | `200`; updated every 6 hours | Feeds collector (feeds project), read by `web/src/lib/build-feeds.ts` |
| F52 | GitHub data for the build | `https://now.htunteza.com/github.json` | `200`; updated every 6 hours | Feeds collector, read by `web/src/lib/build-feeds.ts` |

### Beta site

| ID | Feature (user words) | Where | Works when | Code |
|---|---|---|---|---|
| F53 | See a release on the beta site before the main site | `https://beta.htunteza.com/` | `302` to the Access login; after login the release shows (unverified: Access) | `ops/wrangler.jsonc`, `py/htb/publish/deploy.py` |

### Admin app

The admin is at `https://web-admin.htunteza.com/admin/` (Cloudflare Access, editor only) and `https://<tailnet-host>:8443/admin/` (tailnet). All rows here are unverified: they need a login. The app shell answers `200` on fib at `http://127.0.0.1:8090/admin/`.

| ID | Feature (user words) | Where | Works when | Code |
|---|---|---|---|---|
| F54 | Sign in with Cloudflare Access, the tailnet, Pocket ID or a password | Admin sign-in screen, `GET /api/sso` | The admin opens on **Station** with no sign-in screen | `admin/src/Login.tsx`, `admin/src/pb.ts`, `pb/pb_hooks/sso.pb.js`, `pb/pb_hooks/sso_lib.js` |
| F55 | Station: changes, scheduled items, warnings, last release, backups and health | `#/` | The screen shows "THE DUCK IS IN" and the count of changes | `admin/src/screens/Station/`, `pb/pb_hooks/station.pb.js` |
| F56 | Dismiss a warning, and show it again | Station, Publish and Board warnings | The warning leaves the list and shows under **Dismissed (n)** | `admin/src/dismiss.ts` |
| F57 | Board: arrange the phone and desktop tiles, resize, swap, set colours, Auto colour, add from the gallery and presets | `#/home` | The board draws the tiles as the site draws them; each action has **Undo** | `admin/src/screens/Home/` |
| F58 | Write a post with a rich text editor, "/" blocks, images, math and Mermaid | `#/posts`, `#/posts/<id>` | The save line shows "Saved"; the word count shows | `admin/src/screens/Posts/`, `admin/src/writing/` |
| F59 | Add a work from a DOI or a PubMed ID, with its PDF, institution and authors | `#/works`, `#/works/<id>` | The form fills from the DOI; the institution and PDF save | `admin/src/screens/Works/`, `py/htb/crossref.py`, `py/htb/pubmed.py` |
| F60 | Edit pages (About, Blood, General) and the About timeline | `#/pages` | The save line shows "Saved" | `admin/src/screens/Pages/` |
| F61 | Edit the CV | `#/cv` | The save line shows "Saved" | `admin/src/screens/CV/` |
| F62 | Edit people and merge duplicates | `#/people` | The person saves; a merge keeps one record | `admin/src/screens/People/` |
| F63 | Settings: profile, Based in, contacts, dated roles, working hours, topics, ducks, words, watches, languages, IELTS, GitHub, redirects | `#/settings` | The save bar shows "Saved … on the site after Publish" | `admin/src/screens/Settings/`, `web/src/lib/dated-profile.ts`, `py/htb/dated.py` |
| F64 | Media library: upload images (WebP, alt text required) and files | `#/media` | The file shows in the library; a used file cannot be deleted | `admin/src/screens/Media/`, `admin/src/media/`, `pb/pb_hooks/media.pb.js` |
| F65 | Edit any record as YAML (Advanced) | `#/text` | The record saves | `admin/src/screens/Text/` |
| F66 | Find a post or a work with search and filters | Each list, `?q=` | The list shows "x of y" | `admin/src/lists.ts` |
| F67 | Edits save by themselves, with Undo and a local copy | Every editor | The save line shows "Saved 14:05 Undo"; after a crash the app offers **Restore local copy** | `admin/src/records.ts`, `admin/src/history.ts`, `admin/src/forms/` |
| F68 | Duplicate a post, a work or a tile | Editor **Duplicate** | A New copy shows | `admin/src/duplicate.ts` |
| F69 | Version history: compare and restore a published version | Editor **History** | **Restore this version** fills the form | `admin/src/history.ts`, `py/htb/publish/versions.py` |
| F70 | "Why not on the site?" for any item | Editor button, `GET /api/why/{id}`, `site why <id>` | The answer names the first cause | `pb/pb_hooks/why.pb.js`, `py/htb/cli/why.py` |
| F71 | Preview a post, work or page before publish | Editor **Preview** tab, `POST /api/preview` | The preview shows the page built from the form | `admin/src/preview/`, `pb/pb_hooks/preview.pb.js`, `py/htb/preview.py` |
| F72 | Publish: tick changes, see what goes out, watch the progress | `#/publish` | The progress bar reaches 100 %; the result says "Published to the beta site and the main site." | `admin/src/screens/Publish/`, `pb/pb_hooks/publish.pb.js`, `py/htb/publish/run.py` |
| F73 | Publish to the beta site only, then send to the main site | `#/publish` **Beta site only**, **Send to main site** (`POST /api/promote`) | Beta and main show the same release | `py/htb/publish/promote.py` |
| F74 | Publish history and roll back (beta or main site) | `#/publish?view=history`, `POST /api/rollback` | The list shows the last 30 runs; a rollback makes the old release live on the chosen site | `py/htb/publish/rollback.py`, `py/htb/publish/swap.py`, `admin/src/screens/Publish/History.tsx` |
| F75 | Discard a change | `#/publish` **Discard** | The live version comes back | `admin/src/screens/Publish/` |
| F76 | Publish at a set time | Editor **Publish at** | The item is live within 5 minutes after its time | `admin/src/forms/PublishAt.tsx`, `py/htb/publish/schedule.py`, `htb-schedule.timer` |
| F77 | Page weight headroom on the board | Board, `GET /api/weight`, `site weight` | The board shows the room left under the home page budget | `py/htb/cli/weight.py`, `ops/page_weight.py` |

### Owner tools and jobs on fib

| ID | Feature (user words) | Where | Works when | Code |
|---|---|---|---|---|
| F78 | The `site` command: status, work/post/file list and remove, profile dated, publish, promote, rollback, why, weight, versions | `py/.venv/bin/site` | `site status` prints the pending changes or "nothing pending" | `py/htb/cli/`, `pb/pb_hooks/guard.pb.js` |
| F79 | Publish checks stop a bad release (old addresses, layout, accessibility, page weight, PDFs, Burmese line breaks, security headers) | Each publish | A failed check names the check; the live site does not change | `py/htb/publish/checks.py` |
| F80 | Nightly backup of the content to Google Drive | `htb-backup.timer` (03:17) | `ops/backup-history.log` has a new line that ends in `ok` | `ops/backup.sh` |
| F81 | Nightly duck, saver, house style and exhibition sync | `htb-resync.timer` (00:53) | A "Resync (nightly)" commit on main, or "in sync" in the log | `ops/resync.sh`, `tools/stamp.py` |
| F82 | Live data copy on fib for the admin and the build | `htb-now-mirror.timer` (every 5 minutes) | `var/now.json` is less than 10 minutes old | `ops/now_mirror.sh` |
| F83 | Nightly full tests | `htb-tests.timer` (01:23) | The service ends with exit code 0 | `ops/test.sh` |
| F84 | Visit counting on the main site only | `/js/count-main-v2.js` | GoatCounter counts `htunteza.com` visits; beta and local copies do not count | `web/public/js/count-main-v2.js` |

## Not in scope

| What | Status |
|---|---|
| Burmese site (`/mm/`) | Off since 2026-12-03 (Settings `burmese_enabled`). Each `/mm/` URL answers `302` to the English page. The Burmese records stay editable in the admin. |
| Comments, likes, a "thanks" button | Not planned (decision "Thanks"). |
| A dark mode toggle | Not planned: the pages follow the OS. |
| Page download counts | Not shown: the paper metric is OpenAlex citations only. |
| "Listening to" audiobook tile | Removed 2026-12-04; audiobooks are part of Reading (F08). |
| Last.fm widget | Retired 2026-11-26; `/general/scrobbling.gif` answers `301` to `/about/`. |
| PocketBase on oslo | Dropped: PocketBase, the admin and the builds stay on fib. When fib is off, the site still works, but the admin and publish do not. |
| The data railway page at `now.htunteza.com/` | A separate project (now_board), not this repo. |
