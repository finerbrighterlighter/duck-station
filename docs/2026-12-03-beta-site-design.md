---
title: htunteza.com (duck_station) — design
date: 2026-12-03
updated: 2026-12-06
status: built; live on htunteza.com since 2026-12-05
---

# htunteza.com (duck_station) — design

## Status

The design started on 2026-12-03 as the "beta" site. It replaced the old Hugo site on 2026-12-05.

| Host | Worker | Who can open it | Role |
|---|---|---|---|
| `htunteza.com` | `htunteza-main` | Everyone | The main site |
| `beta.htunteza.com` | `htunteza-beta` | The owner, behind Cloudflare Access | The preview host. Each publish goes here first. |
| `archive.htunteza.com` | `hugo-between` | Everyone (`noindex`) | The old Hugo site, for one month after the switch |

`ops/switch.md` records the switch. `docs/url-contract.md` lists the URLs that the site keeps. `docs/admin-guide.md` explains the admin app.

## Intent

The owner wants a personal site that he enjoys opening and playing with, not a static CV.
The honest audience is the owner, search and AI crawlers, and people who download his mirrored papers.
The rare human visitor gets a calm CV and a surprise if they stay.
The site behaves like the owner: quiet with strangers, warm with attention, and deadpan.

## Goals

1. Keep every public URL of htunteza.com. `url-inventory.txt` lists the paths. `check_urls.py` checks a build.
2. Let the owner edit the whole site (posts, works, CV, pages, files, tiles) without a code editor.
3. Let Claude edit the same content from the command line through the `site` tool.
4. Keep reading fast: visitors get pre-built static pages.
5. Make the home page a grid of live tiles that the owner adds, removes, resizes and replaces.

## Non-goals

- No comments, accounts or sign-up for visitors.
- No server code for visitors: the site Workers serve static assets only. The quack counter Worker (`ops/quack/`) is the one small exception.

## Anti-goals

- AI-slop looks: glass cards, gradient heroes, scroll-jacking, fade-up on every section.
- A slow site, or a site that goes down when the database host is slow.
- A broken old link.
- Jokes that block an action. The action always works; only the words joke. Screen readers get plain labels.

## Main design decisions

| Area | Decision |
|---|---|
| Stack | Astro builds static pages from PocketBase. Publish triggers a rebuild. |
| Data | PocketBase (SQLite). Content does not need to be in git. A nightly job backs up the database and the files. |
| Editing | A custom admin app (Preact) and the `site` CLI. Both write through the PocketBase API. |
| Save and publish | Two stages. Save stores a private change. Publish lists the changes, runs checks, then rebuilds. A failed check keeps the old release live. |
| Desktop home | Four flat blocks: yellow duck, white name, grey works, navy live board. |
| Phone home | Metro tiles: a yellow name tile with a hidden duck, then a two-column tile grid. |
| Red | Signal only: live dots, section underlines, counters, a thin border on the main action, topic tags. No red blocks or page-wide lines. |
| Colour | Navy `#00205B`, duck yellow `#FFDC00`, red `#BA0C2F`, white, grey `#F2F2F2`. |
| Type | Atkinson Hyperlegible Next (display 800, body 400), Atkinson Hyperlegible Mono (live data). Burmese: Myanmar Waso (display), Myanmar Tagu (body), Thit Sar Shwe Si (jokes). All self-hosted. |
| Tiles | Tiles are data. Sizes: small, wide, tall, large. Each tile type designs its content per size. The grid packs itself. Dated tiles name a successor. The duck tile fills gaps. |
| Works | Each work has a full title and an optional short title (about 40 characters). It has four fact slots (period, subjects, outcome, analysis), with two shown, and 3 to 5 data steps. Citations come from OpenAlex. The cite panel uses doi.org (BibTeX, APA, NLM, AMA, .bib, .ris). |
| URLs | A published address locks. A change of the address adds a redirect. |

## Architecture

```mermaid
flowchart LR
  O[Owner: admin app] -->|save| P[(PocketBase on the build machine)]
  C[Claude: site CLI] -->|save| P
  P -->|publish| B[Astro build and checks]
  B -->|release| WB[Worker htunteza-beta]
  WB -->|beta worked| WM[Worker htunteza-main]
  N[now.json server on the VPS] -->|browser fetch| WM
  P -->|nightly| K[Backup]
```

### Where it runs

| Part | Host | Notes |
|---|---|---|
| PocketBase (API, hooks, admin app) | The build machine (a laptop) | It listens on 127.0.0.1. The tailnet and a Cloudflare tunnel reach it. The tunnel host `web-admin.htunteza.com` is behind Cloudflare Access. |
| Build, checks, publish | The build machine | A systemd user service runs PocketBase. |
| Public site | Cloudflare Workers, static assets | The site works when the build machine is off. |
| Live tile data | The VPS | One job writes `now.json`. Cloudflare serves it at `now.htunteza.com`. |

### Repo layout

```
.
├── README.md, LICENSE, LICENSE-CONTENT, THIRD_PARTY_NOTICES.md
├── check_urls.py, url-inventory.txt
├── docs/                    admin guide, this design doc, url-contract.md
├── admin/                   the admin app (Preact + Vite)
├── web/                     the Astro project and its test fixtures
├── py/                      Python package htb: importer, `site` CLI, publish, CV PDF
├── pb/                      PocketBase hooks and migrations (binary and pb_data/ not in git)
├── ops/                     test runner, Worker config, service units, runbooks
└── inspiration/             a list of personal sites (README only)
```

The repository holds code only. `pb/pb_data/`, the releases and the secrets stay out of git.

### Private assets

The portrait art, the Thit Sar Shwe Si font and the duck quack sound are not in git. `ops/sync_private_assets.py` copies them in at build time. It reads the portrait kit from `HTB_PORTRAIT_KIT`, and the font and the sound from `private-assets/` (or `HTB_PRIVATE_ASSETS`). Without them, the site builds with fallbacks.

## Data model (PocketBase collections)

Every content collection has these fields: `pending`, `published` (a JSON snapshot of the last published version), `published_at` and `unpublish`. A save writes the editable fields and sets `pending`. Publish copies the editable fields into `published`. The site builds only from the snapshots.

| Collection | Key fields |
|---|---|
| `works` | type, slug, url (locked once published), title, short_title, venue, date, doi, pmid, authors, abstract, sources, pdf, facts, steps, render |
| `researchers` | name, short_name, ORCID (unique when present), affiliations as `{key, text}` |
| `posts` | slug, url (locked once published), title, short_title, kind, date, body (Markdown), language, translation_of, images, private, math |
| `cv_entries` | section, order, fields per section |
| `pages` | slug, url, language, title, body, data |
| `institutions`, `blood_centres` | One record per institution or blood centre |
| `profile`, `settings` | Singletons: contact and home text; site-wide settings |
| `files` | path (for example `/docs/<name>.pdf`), file. The path is the public URL and never changes. |
| `tiles` | type, size, shape, order, layout (desktop or phone board), settings (JSON), start and end dates, successor |
| `redirects` | from, to, code |
| `publishes` | time, changes, check results, targets, progress, commit |
| `versions` | One published state of a record, for **History** and restore |
| `tile_presets`, `dismissed_warnings` | Admin-only data. The build never reads them. |

Work types: journal, conference, dissertation, preprint, report, review. `render` keeps the Hugo `render: never` rule for conference and report works.

People model: one person is one researcher record with a list of affiliations. A work author is `{person, affiliations, highlight}` and names the affiliations that this paper lists. The Hugo site kept one entry per institution. The migration merged them by ORCID.

API rules: the public can only read snapshots. Only the superuser and an `editor` account can write. The editor account cannot change settings or collections.

## The `site` CLI

A Python tool in `py/htb/cli/`, run as `site <noun> <verb>`. It talks to the PocketBase REST API with the editor account token.

| Command | Does |
|---|---|
| `site status` | Lists the saved changes that are not published |
| `site work add --doi D [--pmid P] [--pdf F]` | Creates a New work, filled from Crossref and OpenAlex (and PubMed with `--pmid`) |
| `site work edit SLUG --field value` | Edits a work |
| `site post new FILE.md [--mm FILE.mm.md] [--kind K]` | Creates a New post, with an optional Burmese pair |
| `site post edit SLUG` | Opens or replaces the body |
| `site tile add / list / set / remove / move` | Manages tiles |
| `site cv add / edit / remove` | Manages CV entries |
| `site file add PATH --as /docs/name.pdf` | Uploads a file to a fixed public path |
| `site url change` | Changes an address and adds the redirect |
| `site i18n missing <lang>` | Lists the pages without a translation |
| `site publish` | Runs the checks, builds, and switches to the new release if all checks pass |
| `site promote` | Puts the release of the beta site on the main site, with no rebuild |
| `site rollback <release> [--target main]` | Serves an older release |
| `site versions backfill`, `site schedule run` | Version history setup; scheduled publishes |

Rules: commands save only. `site publish` runs only on the owner's explicit word. The token lives in the owner's secrets store, not in the repo.

## Import

A one-time importer (`py/htb/importer/`) read the Hugo repository `hugo_between` and filled PocketBase:

- Posts from `content/posts/*/index.md` and `index.mm.md`, and Burmese essays from `assets/archive/`. Each `url:` stayed exactly the same.
- Works from `content/works/**`, with the `render: never` cascade for conference and report, and the PDFs from `static/docs/`.
- CV data from `data/cv.yml`, researchers from `data/researchers.yml`, and pages from `content/about`, `content/blood*` and `content/general`.
- Static files that are public URLs (CV PDFs, `.vcf`, favicons, `og_image.webp`) went into `files`.
- The facts and steps of each work came from a draft file that the owner approved.

The importer was removed on 2026-12-12 after the switch. Git history keeps it (`py/htb/importer/`, `py/tests/test_importer.py`).

## Publish pipeline

1. Collect the saved changes.
2. Export the committed code (`git archive` of `HEAD`) and build from that copy.
3. Build the CV PDFs and the site.
4. Run the checks: old addresses, tile layout, PDFs, Burmese line breaks, accessibility (pa11y and axe), security headers, page weight.
5. Upload the release to the Worker `htunteza-beta` while the checks run. Make it live when all checks pass.
6. Upload the same release to `htunteza-main` when the beta upload worked.
7. Save the published state, switch to the new release, and log the result in `publishes`.
8. If a check fails, keep the old release and report the failed check.

`docs/admin-guide.md` ("What Publish checks") gives the limits of each check.

## Live tiles

Each tile type is an Astro component with one design per supported size. Static content renders at build time. Live values come from `now.json` in the browser, after the page shows. A live tile shows its last built value until the fetch returns, so the page never shows a blank tile.

Tile colours: the colour comes from the category of the tile type in `registry.json` (fun = yellow, professional = navy, personal = light grey). `settings.colour` overrides it per tile.

## Constraints

- The static output keeps a strict CSP (no inline scripts, self-hosted fonts). Live tiles connect only to listed hosts.
- Accessibility gate: pa11y and axe pass, visible focus, reduced motion respected.
- Responsive: phone layouts are their own designs, not shrunk desktop layouts.
- Burmese text must not break mid-word. The build inserts break opportunities between syllables.
- No push to a GitHub remote, and no change to htunteza.com, without the owner's word.

## Builder calls

| Topic | Call |
|---|---|
| Generated files | Publish makes the CV PDFs (full and short, dated copies, keep the last 3), `cv_htunteza.md`, `llms.txt` and `llms-full.txt` from the database. The pipeline uses a port of the WeasyPrint builder of the Hugo site. These files are not manual uploads. |
| Other data files | The Hugo home data became the `profile` singleton and `cv_entries`. The blood data became `blood_centres`. The institutions data became `institutions`. IELTS, GitHub repositories, themes and work filters went into the `settings` singleton. |
| Burmese scope | Works and CV stay English, with Burmese page chrome under `/mm/`. Posts and pages have their own Burmese versions. The Burmese home is a tile grid with Burmese labels. |
| Post body format | Markdown with directives (remark-directive). The importer converted the Hugo shortcodes `gallery`, `fig`, `opening`, `archive-text`, `youtube` and `relref`. They became `:::gallery`, `::figure`, `:::opening`, inline archive text, `::youtube` and plain links. The editor toolbar inserts them. |
| Local check of a release | `ops/accept.sh` runs `wrangler dev` on a release. It applies `_headers` and `_redirects` the same way Cloudflare does, so the CSP and redirect checks are real. |
