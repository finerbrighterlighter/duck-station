/**
 * Astro integration (localisation S4): after the build, a warning per enabled language that
 * lacks catalog texts (i18n/catalog.ts missingKeys). The pages show English for those keys.
 * The same list: `site i18n missing <id>`.
 */
import type { AstroIntegration } from "astro";
import { missingKeys, unknownKeys } from "../i18n/catalog";
import { enabledLanguages } from "../i18n/languages";
import { loadAll } from "../lib/pb";

export default function i18nCatalog(): AstroIntegration {
  return {
    name: "htb-i18n-catalog",
    hooks: {
      "astro:build:done": async ({ logger }) => {
        const site = await loadAll();
        for (const l of enabledLanguages(site.settings)) {
          if (l.default) continue;
          const miss = missingKeys(l.id);
          if (miss.length) logger.warn(`i18n: ${l.id} has no text for ${miss.length} keys (English shows): ${miss.join(", ")}`);
          const odd = unknownKeys(l.id);
          if (odd.length) logger.warn(`i18n: ${l.id}.json has keys en.json does not: ${odd.join(", ")}`);
        }
      },
    },
  };
}
