/// <reference types="vitest/config" />
// Admin app build: served by PocketBase from pb/pb_public/admin at /admin/.
// "@site" points at the site sources, so the admin reuses the site's tile rules,
// markdown renderer and tokens (one source of truth).
import { defineConfig, type Plugin } from "vite";
import preact from "@preact/preset-vite";
import { fileURLToPath } from "node:url";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const site = fileURLToPath(new URL("../web/src", import.meta.url));

// Admin test files by what they reach (vitest projects below). A file that needs the real test
// PocketBase says so with a `// @pb` line in its header (before the first import); every other
// file is "mem". A "mem" file that reaches PocketBase fails at once: its PB_URL is a closed port
// (test/setup-env.ts). A file that reads the PocketBase address without the marker stops the run here.
const TEST_DIR = fileURLToPath(new URL("./test/", import.meta.url));
const testGroups = () => {
  const pb: string[] = [];
  const mem: string[] = [];
  for (const f of readdirSync(TEST_DIR).filter((f) => /\.test\.tsx?$/.test(f)).sort()) {
    const text = readFileSync(join(TEST_DIR, f), "utf8");
    const head = text.split(/^import /m)[0];
    const marked = /^\/\/ @pb\s*$/m.test(head);
    if (!marked && /inject\(|pbUrl|PB_URL/.test(text)) throw new Error(`admin/test/${f} reads the test PocketBase address: add a "// @pb" line at the top`);
    (marked ? pb : mem).push(`test/${f}`);
  }
  if (process.env.VITEST && !process.env.HTB_TEST_GROUPS_SHOWN) {
    process.env.HTB_TEST_GROUPS_SHOWN = "1"; // the workers inherit it: one line per run
    console.log(`admin tests: ${pb.length} files with the test PocketBase (// @pb), ${mem.length} files without`);
  }
  return { pb, mem };
};
const groups = testGroups();

/**
 * `virtual:site-tile-css`: the site's own tile CSS as one string, read from web/src at
 * build time (web files are never edited or copied into git here). The Home board draws
 * the tiles in an iframe at the site's reference width with exactly this CSS:
 * tokens.css, base.css, components/tiles/tiles.css, and every `<style is:global>` block of
 * the tile components and the split-flap. Font and duck URLs point at the admin's copies
 * (public/fonts, public/ducks).
 */
function siteTileCss(): Plugin {
  const ID = "virtual:site-tile-css";
  const files = () => [
    join(site, "styles/tokens.css"),
    join(site, "styles/base.css"),
    join(site, "components/tiles/tiles.css"),
    ...readdirSync(join(site, "components/tiles")).filter((f) => f.endsWith(".astro")).sort().map((f) => join(site, "components/tiles", f)),
    join(site, "components/board/SplitFlap.astro"),
    // Hugo tiles (2026-12-05): CSS that the site writes inline only where the tile is drawn
    ...readdirSync(join(site, "components/tiles/inline")).filter((f) => f.endsWith(".css")).sort().map((f) => join(site, "components/tiles/inline", f)),
  ];
  let base = "/";
  return {
    name: "site-tile-css",
    configResolved(c) { base = c.base; },
    resolveId: (id) => (id === ID ? `\0${ID}` : undefined),
    load(id) {
      if (id !== `\0${ID}`) return undefined;
      const parts = files().map((f) => {
        this.addWatchFile(f);
        const text = readFileSync(f, "utf8");
        if (!f.endsWith(".astro")) return text;
        return [...text.matchAll(/<style is:global>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n");
      });
      const css = parts.join("\n").replace(/url\((["']?)\/(fonts|ducks)\//g, `url($1${base}$2/`);
      return `export default ${JSON.stringify(css)};`;
    },
  };
}

/** The Cloudflare Access team name (not in git): HTB_ACCESS_TEAM, from the environment or
 *  ~/.config/duck_station/infra.env. Empty: "Sign out everywhere" uses the app's own logout path. */
function accessTeam(): string {
  if (process.env.HTB_ACCESS_TEAM) return process.env.HTB_ACCESS_TEAM;
  const f = join(homedir(), ".config", "duck_station", "infra.env");
  const m = existsSync(f) ? /^HTB_ACCESS_TEAM=(.*)$/m.exec(readFileSync(f, "utf8")) : null;
  return m ? m[1].trim().replace(/^"|"$/g, "") : "";
}

export default defineConfig({
  define: { __ACCESS_TEAM__: JSON.stringify(/^[a-z0-9-]*$/.test(accessTeam()) ? accessTeam() : "") },
  base: "/admin/",
  plugins: [preact(), siteTileCss()],
  resolve: {
    alias: {
      "@site": site,
      // lang-markdown -> lang-html -> lang-css + lang-javascript (about 70 KB gzip): the HTML
      // tag parser only (Writing Phase 1, from the Phase 0.5 spike). Text and the post body share it.
      "@codemirror/lang-html": fileURLToPath(new URL("./src/writing/html-lite.ts", import.meta.url)),
    },
  },
  server: { fs: { allow: [fileURLToPath(new URL("..", import.meta.url))] } },
  build: {
    outDir: "../pb/pb_public/admin",
    emptyOutDir: true,
    // CodeMirror and the markdown pipeline are big; one warning threshold for the whole app.
    chunkSizeWarningLimit: 1500,
  },
  test: {
    environment: "jsdom",
    setupFiles: ["test/setup-env.ts"],
    pool: "forks",
    testTimeout: 20000,
    // Two groups that run at the same time (plan B4). "pb": the files that use the one
    // throwaway PocketBase run one at a time, so counts (pending badge, pendingList) are not
    // changed by another file mid-test. "mem": files that never reach a PocketBase (an
    // in-memory data layer, or pure code) run in parallel; their PB_URL is a closed port
    // (test/setup-env.ts), so a file that reaches PocketBase by mistake fails at once.
    projects: [
      { extends: true, test: { name: "pb", include: groups.pb, globalSetup: ["test/setup-pb.ts"], fileParallelism: false } },
      { extends: true, test: { name: "mem", include: groups.mem, maxWorkers: 4 } },
    ],
  },
});
