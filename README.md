<p align="center">
  <img src="web/public/ducks/station-master-dark.svg" alt="The station master duck, mascot of htunteza.com" width="168">
</p>

<h1 align="center">duck_station</h1>

<p align="center">The source of <a href="https://htunteza.com">htunteza.com</a>: a board of tiles, a small admin app, and a duck.</p>

<p align="center">
  <a href="https://htunteza.com"><img src="https://img.shields.io/badge/site-htunteza.com-FFDC00?labelColor=00205B" alt="Site: htunteza.com"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/code-MIT-00205B" alt="Code licence: MIT"></a>
  <a href="LICENSE-CONTENT"><img src="https://img.shields.io/badge/content-CC_BY_4.0-00205B" alt="Content licence: CC BY 4.0"></a>
  <a href="https://astro.build"><img src="https://img.shields.io/badge/Astro-static-00205B?logo=astro&logoColor=white" alt="Built with Astro"></a>
  <a href="https://pocketbase.io"><img src="https://img.shields.io/badge/PocketBase-0.40-00205B?logo=pocketbase&logoColor=white" alt="Content in PocketBase"></a>
  <a href="https://developers.cloudflare.com/workers/"><img src="https://img.shields.io/badge/Cloudflare-Workers-00205B?logo=cloudflare&logoColor=white" alt="Served by Cloudflare Workers"></a>
</p>

htunteza.com is the personal research site of Htun Teza. Its home page is a board of tiles with a duck mascot. The owner edits all content in a small admin app. A publish builds a static release and sends it to Cloudflare.

## Stack

| Part | Tool | Folder |
|---|---|---|
| Public site | [Astro](https://astro.build), static output | `web/` |
| Admin app | [Preact](https://preactjs.com) + [Vite](https://vite.dev), TypeScript | `admin/` |
| Content store | [PocketBase](https://pocketbase.io), with JavaScript hooks and migrations | `pb/` |
| `site` CLI, publish checks, CV PDF | Python 3.14, managed with [uv](https://docs.astral.sh/uv/) | `py/` |
| Hosting | [Cloudflare Workers](https://developers.cloudflare.com/workers/) static assets | `ops/wrangler*.jsonc` |
| Test runner, service units, runbooks | Bash, Node, systemd | `ops/` |

## Architecture

```mermaid
flowchart LR
  A[Admin app] -->|save| P[(PocketBase)]
  P -->|publish| S[Published snapshot<br/>of each record]
  S --> B[Astro build]
  B -->|checks pass| R[Release folder]
  R -->|wrangler deploy| W[Cloudflare Worker]
```

A save changes only the editable fields of a record. A publish copies those fields into the snapshot, builds the site, and runs the checks. If a check fails, the live release stays as it is. A publish deploys the release to the beta site first, then to the main site. The [design doc](docs/2026-12-03-beta-site-design.md) gives the full model.

## Run it locally

You need Node (tested with Node 25), Python 3.14 and [uv](https://docs.astral.sh/uv/).

1. Clone the repository and go to its root folder.
2. Install the site dependencies: `cd web && npm ci && cd ..`.
3. Install the admin dependencies: `cd admin && npm ci && cd ..`.
4. Install the Python dependencies: `cd py && uv sync && cd ..`.
5. Build the site from the test fixtures: `cd web && npm run build:fixtures`. The output goes to `web/dist/`.
6. Optional: start a dev server on the fixtures with `HTB_SOURCE=fixtures npm run dev`.
7. Download a [PocketBase release](https://github.com/pocketbase/pocketbase/releases) for your platform (tested with v0.40.6).
8. Put the binary at `pb/pocketbase`. The admin tests and the Python tests start a throwaway PocketBase from that path.
9. Run the fast test tier from the root folder: `ops/test.sh fast`. It runs the Python tests, the admin tests and type check, and the site type check (`astro check`) and unit tests.

`ops/test.sh full` runs every test, including the slow ones (the CV PDFs, a browser).

## Private assets

Three assets are not in this repository. `ops/sync_private_assets.py` copies them in before a build. The site builds without them.

| Asset | Why it is private | How to supply it | Without it |
|---|---|---|---|
| Portrait art | All rights reserved | Set `HTB_PORTRAIT_KIT` to the private portrait kit | The Photo tile shows no portrait art |
| Thit Sar Shwe Si font | No redistribution licence | Put it at `private-assets/fonts/ThitSarShweSi.woff2` | The Burmese "voice" text uses Myanmar Tagu |
| Duck quack sound | The Pixabay Content License forbids standalone redistribution | Put it at `private-assets/sounds/duck_quack.mp3` | The quack button is silent |

`private-assets/` is at the repository root and git ignores it. Set `HTB_PRIVATE_ASSETS` to use a different folder.

## Repo layout

```
.
├── admin/              admin app (Preact + Vite)
├── web/                public site (Astro), test fixtures in web/test/fixtures/
├── py/                 Python package htb: site CLI, publish, CV PDF
├── pb/                 PocketBase hooks and migrations (binary not included)
├── ops/                test runner, deploy config, service units, runbooks
├── docs/               admin guide, design doc, URL contract
├── inspiration/        a list of personal sites (README only)
├── check_urls.py       checks a build against the URL inventory
└── url-inventory.txt   every public path the site must keep
```

## Docs

| Doc | Content |
|---|---|
| [docs/admin-guide.md](docs/admin-guide.md) | How to use the admin app |
| [docs/2026-12-03-beta-site-design.md](docs/2026-12-03-beta-site-design.md) | Design doc |
| [docs/url-contract.md](docs/url-contract.md) | URL contract: the paths and redirects the site keeps |
| [ops/switch.md](ops/switch.md) | Record of the switch from the Hugo site (2026-12-05), with the rollback steps |
| [admin/README.md](admin/README.md) | Admin app build and tests |

## Licences

| What | Licence | File |
|---|---|---|
| Code: `web/src`, `web/test`, `web/public/js`, `admin/`, `py/`, `pb/`, `ops/`, `check_urls.py` | MIT | [LICENSE](LICENSE) |
| Site text, photos and fixtures by the owner | CC BY 4.0 | [LICENSE-CONTENT](LICENSE-CONTENT) |
| Duck mascot art: `web/public/ducks/`, `admin/public/ducks/`, the drawings in `web/public/animation/assets.js` (its JavaScript is MIT), duck SVGs in `web/src/assets/` | CC BY 4.0, credit "Duck mascot by Htun Teza" | [LICENSE-CONTENT](LICENSE-CONTENT) |
| Fonts in `web/public/fonts/` and `admin/public/fonts/` | SIL OFL 1.1 | `*-OFL.txt` next to each font |
| KaTeX in `web/public/vendor/katex/` | MIT | `web/public/vendor/katex/LICENSE` |
| npm and Python dependencies | Each keeps its own licence | [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) |
| Portraits, Thit Sar Shwe Si font, quack sound | Not included | none |

## Status

duck_station is a personal project. Issues are welcome. Open a pull request only after we agree on the change in an issue.
