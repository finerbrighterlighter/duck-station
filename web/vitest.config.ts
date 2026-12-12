import { defineConfig } from "vitest/config";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const TEST = fileURLToPath(new URL("./test/", import.meta.url));

// HTB_TEST_TIER=fast (ops/test.sh fast): only the unit files. A file is slow when it builds the
// site or opens a browser; this reads the file, so a new slow file is never in the fast tier.
const SLOW = /plainDist\(|astro\/bin|\.bin\/astro|testBrowser\(|check_layout\.js|a11y\.js/;
const slowFiles = () =>
  readdirSync(TEST).filter((f) => f.endsWith(".test.ts") && SLOW.test(readFileSync(TEST + f, "utf-8"))).map((f) => `test/${f}`);

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    exclude: process.env.HTB_TEST_TIER === "fast" ? ["**/node_modules/**", ...slowFiles()] : ["**/node_modules/**"],
    pool: "forks",
    maxWorkers: 4,
    globalSetup: ["test/global-setup.ts"],
    setupFiles: ["test/setup-env.ts"],
    // every build in a test reads checked-in data, never the live var/now.json or the network
    // (plan B1); a test that needs other values sets them on its own build
    env: {
      HTB_NOW_FILE: TEST + "fixtures/now.json",
      // openalex.json and github.json (plan 2026-12-05-hugo-tiles H8): checked-in copies, never the
      // live var/ (the worktree's var/ is the main checkout's); no old build cache either
      HTB_OPENALEX_FILE: TEST + "fixtures/openalex.json",
      HTB_GITHUB_FILE: TEST + "fixtures/github.json",
      HTB_OPENALEX_CACHE: TEST + "fixtures/no-such-openalex-cache.json",
      ASTRO_TELEMETRY_DISABLED: "1",
    },
  },
});
