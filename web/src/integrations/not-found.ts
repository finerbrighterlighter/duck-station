/**
 * Astro integration (crossover plan C4, 2026-12-05): the canonical and og:url of every 404
 * page name its real file, `/404.html` (`/<prefix>/404.html` for a language), as on Hugo.
 * Astro gives the 404 route the URL `/404/`, a path that does not exist on the Worker.
 * Done after the build, so Base.astro stays one rule for every page.
 */
import type { AstroIntegration } from "astro";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** The page with each `<origin>[/<prefix>]/404/` address replaced by `.../404.html`. */
export function fixNotFound(html: string): string {
  return html.replace(/(="https?:\/\/[^"/]+(?:\/[a-z][a-z0-9-]*)?)\/404\/"/g, '$1/404.html"');
}

/** dist/404.html and dist/<prefix>/404.html. */
async function notFoundPages(dist: string): Promise<string[]> {
  const out = [join(dist, "404.html")];
  for (const d of await readdir(dist, { withFileTypes: true })) {
    if (d.isDirectory()) out.push(join(dist, d.name, "404.html"));
  }
  return out;
}

export default function notFound(): AstroIntegration {
  return {
    name: "htb-not-found",
    hooks: {
      "astro:build:done": async ({ dir }) => {
        for (const file of await notFoundPages(fileURLToPath(dir))) {
          let html: string;
          try {
            html = await readFile(file, "utf-8");
          } catch {
            continue;
          }
          const fixed = fixNotFound(html);
          if (fixed !== html) await writeFile(file, fixed);
        }
      },
    },
  };
}
