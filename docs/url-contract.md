---
title: htunteza.com URL contract
updated: 2026-12-08
source: hugo_between main @ 9a93cb8, local build with Hugo 0.168.0, live sitemap, GoatCounter hits 2024-01-01 to 2026-12-03
---

# htunteza.com URL contract

This document records every public URL of htunteza.com on 2026-12-03, before the Hugo site was replaced.
The new site (duck_station) must keep these URLs, so that no link needs a new redirect.
The new site went live on htunteza.com on 2026-12-05. The beta site (beta.htunteza.com) still serves each release first.

## How to use

1. Build the site into a folder.
2. Copy `static/_redirects` from hugo_between into the build, unchanged.
3. Run `python3 check_urls.py <build-dir>` from the repository root.
4. Fix each `MISSING` line until the script reports `0 missing`.

`url-inventory.txt` lists the 146 paths that must exist: 74 HTML pages and 64 files from Hugo, three switch paths, and five later paths.
The switch (2026-12-05) added these three paths: `/blood-records/` and `/assets/general/og_image.webp` (redirects), and `/feed.xml` (the full feed).
The later paths are `/animation.html` and `/animation/assets.js` (2026-12-06), `/house-style/` (2026-12-07), and `/exhibition/` and `/exhibition/app.js` (2026-12-09).
The checker accepts a path if the build has the file, or if a `_redirects` rule covers it.

## Site map

```
/                                  home (en)
├── about/   blood/   cv/          single pages
├── house-style/                   house style showcase (2026-12-07)
├── posts/                         list + 35 posts (flat: /posts/<slug>/)
├── works/                         list (filter) + 10 work pages
│   ├── journal/<slug>/            7
│   ├── conference/<slug>/         1 (others: render never)
│   ├── dissertation/<slug>/       1
│   └── preprint/<slug>/           1
├── general/                       noindex
│   ├── credits/                   public
│   ├── bds-transcript/  msc-transcript/
│   ├── mahidol-employment/  udmy-service/   PIN-gated viewers
│   ├── documents/<md5>.pdf        encrypted PDFs for the gate
│   ├── cv/  cv_short/             CV PDFs (+ dated copies) and cv_htunteza.md
│   └── hteza.vcf  duck_quack.mp3  duck_mascot.svg  scrobbling.gif  og_image.webp  profile.webp
├── docs/                          26 PDFs linked from works and posts
├── mm/                            Burmese mirror (home, about, blood, posts, works, general)
├── en/                            alias page → /
└── index.xml  feed.xml  sitemap.xml  en/sitemap.xml  mm/sitemap.xml  llms.txt  llms-full.txt
    robots.txt  humans.txt  site.webmanifest  favicons  404.html  mm/404.html
```

The path `/general/og_image.webp` stays the same. Since 2026-12-07, its bytes come from `web/public/general/og_image.webp` (built by `ops/make_og_image.py`), not from the PocketBase `files` record. A file in `web/public` wins over a `files` record with the same path.

## URL rules the new site must copy

| Rule | Detail |
|---|---|
| Trailing slash | Every page URL ends in `/`. Cloudflare serves `<path>/index.html`. |
| Case | Cloudflare matches case-sensitively. Mixed-case slugs stay: `/posts/DScHc/`, `/posts/I_was_a_dentist/`, `/posts/260515-Opencode-Librarian-System/`. |
| Post slugs | Most posts set `url:` in front matter. The slug does not come from the folder name. Keep each `url:` value as is. |
| Thai spelling | Two slugs keep old typos: `/posts/thahai_datathon/` and `/posts/siraraj_data/`. Do not fix them. |
| Work slugs | `/works/<type>/<file-name>/`. One slug is a long hyphenated title (2026 resistant hypertension paper). |
| Burmese | Burmese pages live under `/mm/`. English has no prefix. `/en/` is an alias page that points to `/`. |
| Bilingual posts | Six Burmese posts exist at both `/posts/<slug>/` and `/mm/posts/<slug>/`. |
| Spaces in file names | The `/docs/` PDFs of papers have spaces in their names, for example `/docs/2023_Hypertension and Its ....pdf`. Keep the exact names. |
| Gated documents | `/general/documents/<md5>.pdf` names come from the gate. Keep the names, or the PIN pages break. |
| Feed | `/index.xml` is the works feed, as on Hugo. It has the title "Htun Teza: works" and only the rendered work types. Its item GUIDs are the work page permalinks. `/feed.xml` (new, 2026-12-05) is the full feed: posts and every work. The page head links both, `/feed.xml` first. `/posts/index.xml` and `/works/index.xml` redirect to `/index.xml` (Hugo's rules). |
| CV | `/general/cv/cv_htunteza.pdf` is the current CV. Dated copies stay. `cv_htunteza.md` serves the CV as Markdown. |

## Languages (2026-12-04)

| Rule | Detail |
|---|---|
| Prefix | A language other than English lives under `/<id>/`. Burmese keeps `/mm/` (data id `mm`, HTML `lang` and hreflang `my`). A new language uses its id as the prefix (Norwegian `/nb/`). |
| Reserved | A language id can never be a top-level path the site already uses (`posts`, `works`, `docs`, `general`, `en`, `cv`, `fonts`, `js`, `_astro`, …; `RESERVED_SEGMENTS` in `web/src/i18n/languages.ts`). |
| Language off | The build skips its pages. Each URL it had answers 302 (not 301) to the English page. With no English page, the URL goes to the same path without the prefix. `/<id>/*` keeps the rest of the path. The block in `_redirects` starts with `# lang off: <id>`. A language without records gets no rules. |
| Rule order | The Cloudflare Worker applies exact rules before splats. `check_urls.py` and `ops/serve_static.js` match the same way. |
| Inventory | The URL inventory does not grow per language: `/cv/`, the CV files, `llms*`, RSS and the work pages stay English only. |
| Pages per language (S5) | A language that is on has a page only where it has a translation. These pages exist: a `pages` record at the twin URL (`/<id>/about/`), a post of that language, and `/<id>/posts/` when it has a public post. `/<id>/404.html` and `/<id>/sitemap.xml` always exist. The build skips a page without a translation (no URL). |
| hreflang (S5) | A page with a version in another enabled language lists every version, itself included. It also lists `x-default` (the English page). The list is the same on every version. A page with no other version lists none. Posts pair through `translation_of`. Other pages pair through the twin URL. |
| Sitemaps (S5) | `/sitemap.xml` indexes `/en/sitemap.xml` and `/<id>/sitemap.xml` per enabled language. Each entry with versions carries the same alternates as the page. |

## Query strings and anchors

| URL part | Owner | Contract |
|---|---|---|
| `/works/?search=<text>` | `static/js/works_filter.js` | Fills the search box. |
| `/works/?tags=<a>,<b>` | `static/js/works_filter.js` | Turns on the named tag buttons. |
| `/works/?types=<a>,<b>` | `web/public/js/works-filter.js` | Turns on the named type buttons (`journal`, `conference`, ...). New in duck_station (2026-12-04). Old links never carry it. |
| `#<citation-id>` on a work page | `static/js/work-citation.js` | Scrolls to the citation block. |

## Redirects to keep

Copy `static/_redirects` unchanged. It covers these old URLs:

| Old URL | Goes to | Why it exists |
|---|---|---|
| `/posts/index.xml`, `/works/index.xml` | `/index.xml` | Feeds that existed for a short time |
| `/general/msc_transcript_htunteza.pdf`, `/general/bds_transcript_htunteza.pdf` | PIN pages | Old public transcripts |
| `/assets/docs/*` | `/docs/*` | Old PDF folder, still in Google |
| `/general/cv_htunteza.pdf` | `/general/cv/cv_htunteza.pdf` | Old CV path |
| `/260515-...-System/*` (two cases) | `/posts/260515-Opencode-Librarian-System/` | Post that had no `/posts/` prefix |
| `/posts/260515-opencode-librarian-system/*`, `/posts/i_was_a_dentist/*`, `/posts/dschc/*` | Mixed-case pages | Netlify sent lowercase forms out |

## Old files that redirect (2026-12-08)

The owner decided (audit B-T8) that these old `/general/` files redirect to the current files.
No page links them. The files stay in the build, so the inventory path still exists.
The `_redirects` rule wins over the file: the Worker and `ops/serve_static.js` apply redirects first.
The rules are in `web/src/integrations/redirects.hugo.txt`; `web/test/crossover-build.test.ts` checks them.

| Old URL | Goes to (301) | Why |
|---|---|---|
| `/general/duck_mascot.png`, `/general/duck_mascot.webp`, `/general/duck_mascot.svg` | `/duck_mascot.svg` | The site uses the mascot at the root and under `/ducks/`. |
| `/general/duck_quack.mp3` | `/sounds/duck_quack.mp3` | The site plays the quack from `/sounds/`. |
| `/general/scrobbling.gif` | `/about/` | The Hugo Last.fm widget image. Last.fm was retired on 2026-11-26. |

## Added after the switch

| Path | What | Since |
|---|---|---|
| `/animation.html` | The duck screensaver showcase (23 modes). Cloudflare answers 307 to `/animation`, which serves the page (200). The files come from duck_screens (`ops/sync_screens.py`). Never edit the copies. | 2026-12-06 |
| `/animation/*` | The showcase's scripts (`assets.js`, `core.js`, `lib.js`, `modes/*.js`), loaded by relative paths. | 2026-12-06 |
| `/house-style/` | The house style showcase: marks, ducks, colour, type and downloads. English only. The files under `/house-style/*` come from house_style (`ops/sync_house_style.py`). Never edit the copies. | 2026-12-07 |

## Real traffic (GoatCounter, 2024-01-01 to 2026-12-03)

The new site must keep these first. Counts are page views.

| Views | Path |
|---|---|
| 241 | `/` |
| 34 | `/works/` |
| 10 | `/works/journal/2026_incidence-and-prognosis-...-real-world-evidence/` |
| 9 | `/posts/260515-Opencode-Librarian-System/` |
| 8 | `/posts/rcpt_2026/` |
| 7 | `/about/`, `/posts/remote_openclaw_vps/` |
| 6 | `/posts/phd_journal_club/` |
| 5 | `/posts/`, `/posts/thahai_datathon/`, `/posts/third_publication/` |

The 404 page had 51 views. The site has low traffic, so external links (Google, ORCID, CV, email) matter more than the counts.

## Open items found in the audit

These problems existed on the Hugo site on 2026-12-03. The move did not cause them.

| Path | Status | Cause | Suggested fix |
|---|---|---|---|
| `/works/conference/2026_rcpt_pm25_association/` | 404, 1 view | `content/works/_index.md` sets `render: never` for all conference works | Render conference pages in the new site, or redirect to `/works/` |
| `/blood-records/` | 404 | The old hugo_console site had this page. The images moved into `/blood/` | Done 2026-12-05: `/blood-records/ /blood/ 301` (and without the slash) in `redirects.hugo.txt` |
| `/INSERT-PAGE-HERE` | 404, 4 views | A template placeholder that some page sent to GoatCounter | Open: find the source |
| `/share` | 404, 1 view | Unknown | Ignore unless it repeats |
| `htunteza.com/assets/general/og_image.webp`, `/assets/general/profiles/...` | 404 | The old GitHub Pages site (`finerbrighterlighter.github.io`) links to these paths | Done 2026-12-05: `/assets/general/* /general/:splat 301` in `redirects.hugo.txt` |

## Pages that stay out of search

These pages have `noindex`. The new site must keep `noindex` on them:
`/general/` and its four PIN pages, the same pages under `/mm/general/`, and both 404 pages.
The canonical URL of a 404 page is its file: `/404.html` and `/mm/404.html` (as on Hugo; duck_station wrote `/404/` before 2026-12-05).
`/posts/remote_openclaw_vps/` is public and indexed since 2026-12-05. On 2026-12-03 it was a hidden draft with `noindex`.

## Not part of the contract

Processed images (`*_hu_<hash>.webp`), `/js/`, `/css/`, `/fonts/`, `/theme/` and `/vendor/` are internal.
Only the site's own pages link to them, so the new site can change them.
