/**
 * Astro integration (2026-12-06, page weight): after the build, the site's own scripts in
 * dist/js/ lose their comments and white space (esbuild: whitespace and syntax only, names
 * kept, no bundling and no format change, so every script behaves as its source in
 * public/js/). The source stays readable with its long comments; visitors download the short
 * copy. The home page's JavaScript is most of its download (budget: py/htb/publish/checks.py).
 */
import type { AstroIntegration } from "astro";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { transform } from "esbuild";

/** One script, shortened; the source when esbuild cannot read it or the result is not shorter. */
export async function minifyScript(code: string): Promise<string> {
  try {
    const out = await transform(code, { loader: "js", minifyWhitespace: true, minifySyntax: true, legalComments: "none" });
    return out.code.length < code.length ? out.code : code;
  } catch {
    return code;
  }
}

export default function minifyJs(): AstroIntegration {
  return {
    name: "htb-minify-js",
    hooks: {
      "astro:build:done": async ({ dir, logger }) => {
        const js = join(fileURLToPath(dir), "js");
        if (!existsSync(js)) return;
        let before = 0;
        let after = 0;
        for (const name of await readdir(js)) {
          if (!name.endsWith(".js")) continue;
          const p = join(js, name);
          const code = await readFile(p, "utf-8");
          const short = await minifyScript(code);
          before += code.length;
          after += short.length;
          if (short !== code) await writeFile(p, short);
        }
        logger.info(`dist/js: ${before} -> ${after} bytes`);
      },
    },
  };
}
