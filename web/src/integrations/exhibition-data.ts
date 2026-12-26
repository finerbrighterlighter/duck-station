/**
 * Astro integration (owner, 2026-12-09; decisions.md "Exhibition data and switches"): after the
 * build, write the published works into the one placeholder of dist/exhibition/index.html
 * (`<script type="application/json" id="exhibition-data">`; lib/exhibition.ts has the shape).
 * No page or no placeholder (a public clone has no exhibition copy): nothing to do.
 * More than one placeholder: the build fails.
 */
import type { AstroIntegration } from "astro";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadAll } from "../lib/pb";
import { exhibitionData, injectExhibitionData, scriptJson } from "../lib/exhibition";

export default function exhibitionDataIntegration(): AstroIntegration {
  return {
    name: "htb-exhibition-data",
    hooks: {
      "astro:build:done": async ({ dir, logger }) => {
        const page = join(fileURLToPath(dir), "exhibition", "index.html");
        if (!existsSync(page)) return;
        const data = exhibitionData((await loadAll()).works);
        const html = injectExhibitionData(readFileSync(page, "utf-8"), scriptJson(data));
        if (html === null) {
          logger.warn("exhibition: index.html has no placeholder <script id=\"exhibition-data\">; the page keeps its own data");
          return;
        }
        writeFileSync(page, html);
        logger.info(`exhibition: ${data.works.length} works written into /exhibition/`);
      },
    },
  };
}
