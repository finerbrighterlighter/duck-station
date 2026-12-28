/**
 * Astro integration (Task 8): copies every `files` record to its public path
 * in dist (e.g. "/docs/2021_Clinical Prediction of Chronic Periodontitis.pdf",
 * spaces kept). Fixtures give a local path, PocketBase a URL.
 *
 * A path that the build already wrote (from public/, e.g. the CV PDFs that
 * Publish regenerates into public/general/) is left alone: the fresh file wins
 * over the stored copy.
 *
 * Bytes that PocketBase no longer has (404) come from the live release
 * (HTB_LIVE_RELEASE, lib/live-release.ts); without that copy the build fails.
 */
import type { AstroIntegration } from "astro";
import { existsSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { fileLocation, loadAll } from "../lib/pb";
import { storedBytes } from "../lib/live-release";

export default function staticFiles(): AstroIntegration {
  return {
    name: "htb-static-files",
    hooks: {
      "astro:build:done": async ({ dir, logger }) => {
        const root = fileURLToPath(dir);
        const site = await loadAll();
        let copied = 0;
        let kept = 0;
        let fromLive = 0;
        const fastPreview = process.env.HTB_PREVIEW_FAST === "1";
        const liveDir = process.env.HTB_LIVE_RELEASE || "";
        for (const rec of site.files) {
          if (!rec.path || !rec.file) continue;
          const rel = normalize(rec.path).replace(/^\/+/, "");
          if (rel.startsWith("..")) throw new Error(`files record escapes dist: ${rec.path}`);
          const dest = join(root, rel);
          if (existsSync(dest)) { kept++; continue; }
          mkdirSync(dirname(dest), { recursive: true });
          if (fastPreview && liveDir && existsSync(join(liveDir, rel))) {
            symlinkSync(join(liveDir, rel), dest);
            fromLive++;
            copied++;
            continue;
          }
          const got = await storedBytes(fileLocation(rec, rec.file), rec.path);
          writeFileSync(dest, got.bytes);
          if (got.fromLive) { fromLive++; logger.warn(`files ${rec.path}: not in PocketBase, copied from the live release`); }
          copied++;
        }
        logger.info(`files: ${copied} copied, ${kept} already in the build, ${fromLive} from the live release`);
      },
    },
  };
}
