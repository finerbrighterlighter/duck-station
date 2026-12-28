/**
 * Astro integration (Task 10; localisation R1): after the build, run the line-break rule
 * of every script that has one (i18n/scripts.ts; today Myanmar: U+200B at syllable
 * boundaries, src/lib/burmese.ts) on every built HTML page, whatever languages are on.
 * Covers /mm/ pages and Burmese runs on English pages (titles in lists, posts, labels).
 *
 * It also moves each language's not-found page to <prefix>/404.html (the contract has
 * /mm/404.html): Astro writes only the root 404.astro as 404.html; pages/[locale]/404.astro
 * comes out as <prefix>/404/index.html.
 */
import type { AstroIntegration } from "astro";
import { readdir, readFile, rename, rmdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { scriptBreaks } from "../i18n/scripts";
import { languages } from "../i18n/languages";
import { loadAll } from "../lib/pb";

async function* htmlFiles(dir: string): AsyncGenerator<string> {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* htmlFiles(p);
    else if (e.name.endsWith(".html")) yield p;
  }
}

export default function burmeseBreaks(): AstroIntegration {
  return {
    name: "htb-burmese-breaks",
    hooks: {
      "astro:build:done": async ({ dir, logger }) => {
        const root = fileURLToPath(dir);
        for (const l of languages((await loadAll()).settings)) {
          if (!l.prefix) continue;
          const nf = join(root, l.prefix, "404", "index.html");
          if (existsSync(nf)) {
            await rename(nf, join(root, l.prefix, "404.html"));
            await rmdir(join(root, l.prefix, "404"));
          }
        }
        let n = 0;
        for await (const f of htmlFiles(root)) {
          const html = await readFile(f, "utf-8");
          const out = scriptBreaks(html);
          if (out !== html) {
            await writeFile(f, out);
            n++;
          }
        }
        logger.info(`Script line breaks added to ${n} pages`);
      },
    },
  };
}
