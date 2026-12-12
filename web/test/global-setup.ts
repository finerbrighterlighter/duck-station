/**
 * Vitest global setup for the web tests (owner-efficiency plan B1, B2): one Chromium and one
 * scratch folder for the whole run.
 *
 * - The browser: every browser test (test/kit.ts testBrowser) and every check the tests run
 *   (ops/check_layout.js, ops/a11y.js through HTB_TEST_BROWSER_WS) opens its own browser
 *   context in this one Chromium, instead of a Chromium each.
 * - The scratch folder (`runDir`): test/kit.ts plainDist() builds the plain fixtures there once
 *   for every test file that needs that build. It sits under web/node_modules because Astro
 *   moves files with rename() (the output must be on the same disk as web/).
 *
 * The test files read both with inject() (test/setup-env.ts copies them to process.env).
 */
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";

const WEB = resolve(__dirname, "..");

declare module "vitest" {
  export interface ProvidedContext {
    browserWs: string;
    runDir: string;
  }
}

export default async function setup({ provide }: { provide: (k: "browserWs" | "runDir", v: string) => void }) {
  const base = join(WEB, "node_modules", ".htb-test");
  mkdirSync(base, { recursive: true });
  const runDir = mkdtempSync(join(base, "run-"));
  provide("runDir", runDir);
  const cleanRun = () => { if (!process.env.HTB_KEEP_STRESS) rmSync(runDir, { recursive: true, force: true }); };
  // the fast tier (vitest.config.ts) runs no browser test
  if (process.env.HTB_TEST_TIER === "fast") { provide("browserWs", ""); return cleanRun; }
  const puppeteer = createRequire(import.meta.url)(join(WEB, "node_modules", "puppeteer"));
  // --hide-scrollbars as ops/check_layout.js has always launched it: the layout widths are the
  // page widths, with no classic scrollbar taken off. Measured 2026-12-05 (Chrome 158, headless
  // "new"): a scrollbar takes 0 px with and without the flag, at 390 and 1440 px, so the browser
  // tests that once launched without it (polish, text-links, tile-views, tiles-round2) see the
  // same widths. Phones (the 390 px checks) have overlay scrollbars too.
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME_PATH || undefined, headless: "new",
    args: ["--no-sandbox", "--disable-gpu", "--hide-scrollbars"],
  });
  provide("browserWs", browser.wsEndpoint());
  return async () => {
    await browser.close();
    cleanRun();
  };
}
