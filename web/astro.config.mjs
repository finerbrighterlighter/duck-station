// @ts-check
import { defineConfig } from "astro/config";
import burmeseBreaks from "./src/integrations/burmese-breaks.ts";
import staticFiles from "./src/integrations/static-files.ts";
import redirects from "./src/integrations/redirects.ts";
import headTone from "./src/integrations/head-tone.ts";
import i18nCatalog from "./src/integrations/i18n-catalog.ts";
import notFound from "./src/integrations/not-found.ts";
import minifyJs from "./src/integrations/minify-js.ts";
import linkTargets from "./src/integrations/link-targets.ts";
import exhibitionData from "./src/integrations/exhibition-data.ts";

// Static output only. Every page URL ends in "/" and is served as <path>/index.html,
// as on the live Cloudflare site (docs/url-contract.md).
export default defineConfig({
  site: "https://htunteza.com",
  output: "static",
  trailingSlash: "always",
  compressHTML: true,
  devToolbar: { enabled: false },
  build: { format: "directory", inlineStylesheets: "never" },
  integrations: [
    burmeseBreaks(), // Task 10: U+200B at Burmese syllable boundaries
    linkTargets(), // 2026-12-06: other hosts open in a new tab (after the breaks: the phrase stays whole)
    staticFiles(), // Task 8: files records -> their public paths
    redirects(), // Task 8: _redirects = hugo_between lines + redirects collection
    headTone(), // theme-color = the phone colour of the first block (top bar)
    i18nCatalog(), // localisation S4: warn about catalog keys a language lacks
    notFound(), // crossover C4: 404 pages name /404.html as their canonical
    minifyJs(), // page weight 2026-12-06: dist/js without comments and white space
    exhibitionData(), // 2026-12-09: the published works into /exhibition/ (last: no later step edits the page)
  ],
});
