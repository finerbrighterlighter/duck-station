# Third-party notices

This repository includes the third-party files below. Each file keeps its own licence. The MIT License in `LICENSE` does not cover them.

## Files in the repository

| Name | Where | Copyright holder | Licence | Licence file |
|---|---|---|---|---|
| Atkinson Hyperlegible Next (regular, italic) | `web/public/fonts/`, `admin/public/fonts/` | The Atkinson Hyperlegible Next Project Authors (Braille Institute) | SIL OFL 1.1 | `web/public/fonts/AtkinsonHyperlegibleNext-OFL.txt`, `admin/public/fonts/AtkinsonHyperlegibleNext-OFL.txt` |
| Atkinson Hyperlegible Mono | `web/public/fonts/`, `admin/public/fonts/` | The Atkinson Hyperlegible Mono Project Authors (Braille Institute) | SIL OFL 1.1 | `web/public/fonts/AtkinsonHyperlegibleMono-OFL.txt`, `admin/public/fonts/AtkinsonHyperlegibleMono-OFL.txt` |
| Myanmar Waso | `web/public/fonts/`, `admin/public/fonts/` | Copyright (c) 2014, Danh Hong (khmertype.org), Reserved Font Name "Myanmar Square" | SIL OFL 1.1 | `web/public/fonts/MyanmarWaso-OFL.txt`, `admin/public/fonts/MyanmarWaso-OFL.txt` |
| Myanmar Tagu | `web/public/fonts/`, `admin/public/fonts/` | Copyright (c) 2015, Danh Hong (khmertype.org), Reserved Font Name "Myanmar Tagu" | SIL OFL 1.1 | `web/public/fonts/MyanmarTagu-OFL.txt`, `admin/public/fonts/MyanmarTagu-OFL.txt` |
| KaTeX CSS and fonts | `web/public/vendor/katex/` | Copyright (c) 2013-2020 Khan Academy and other contributors | MIT | `web/public/vendor/katex/LICENSE` |
| PocketBase logo (admin favicon) | `admin/public/pocketbase.svg` | Copyright (c) 2022 - present, Gani Georgiev | MIT | [PocketBase LICENSE.md](https://github.com/pocketbase/pocketbase/blob/master/LICENSE.md) |

The OFL fonts are WOFF2 copies of the original fonts. The Reserved Font Names stay with their owners. A modified version of an OFL font must not use a Reserved Font Name.

## Dependencies

The package managers install the dependencies below. They are not in the repository. Each keeps its own licence; see the licence file in each installed package.

| Package | Used by | Licence |
|---|---|---|
| astro | `web/` (build) | MIT |
| unified, remark-*, rehype-* | `web/` (Markdown to HTML) | MIT |
| katex | `web/`, `admin/` (math) | MIT |
| preact | `admin/` | MIT |
| pocketbase (JS SDK) | `admin/` | MIT |
| codemirror, @codemirror/*, @lezer/* | `admin/` (text editor) | MIT |
| yaml | `admin/` | ISC |
| httpx | `py/` | BSD-3-Clause |
| pillow | `py/` | MIT-CMU |
| python-frontmatter | `py/` | MIT |
| pyyaml | `py/` | MIT |
| weasyprint | `py/` (CV PDF) | BSD-3-Clause |
| PocketBase (server binary) | `pb/pocketbase`, downloaded by the user | MIT |

`web/package.json`, `admin/package.json` and `py/pyproject.toml` list all dependencies, with their test and build tools.

## Not in the repository

The portrait art, the Thit Sar Shwe Si font and the duck quack sound are not in this repository. `ops/sync_private_assets.py` copies them in at build time from a private source. See the "Private assets" section in `README.md`.
