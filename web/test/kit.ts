/**
 * Shared pieces of the web tests (owner-efficiency plan B1, B2).
 *
 *   plainDist()          the plain fixtures build (HTB_SOURCE=fixtures, no edits), built once per
 *                        test run for every file that reads it; HTB_TEST_DIST names a ready one.
 *   testBrowser(origin)  a browser context in the run's one Chromium (test/global-setup.ts):
 *                        newPage() and close() as a puppeteer Browser has; with `origin`, each
 *                        new page loads only from that local server (ops/offline.js).
 *
 * The build environment of every test build is fixed in vitest.config.ts (test.env): the
 * checked-in test/fixtures/now.json, openalex.json and github.json. No build reads live data.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";

const WEB = resolve(__dirname, "..");
const req = createRequire(import.meta.url);

const sleep = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** One limit for the shared fixtures build; waiters allow 20 s more. */
const BUILD_MS = 280_000;
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e: any) { return e?.code === "EPERM"; } };

/** The plain fixtures build; the first file that asks builds it, the others wait for it. */
export function plainDist(): string {
  if (process.env.HTB_TEST_DIST) return process.env.HTB_TEST_DIST;
  const run = process.env.HTB_TEST_RUN;
  if (!run) throw new Error("HTB_TEST_RUN is not set: run the web tests with vitest (test/global-setup.ts)");
  const out = join(run, "plain", "dist");
  const done = join(run, "plain.done");
  const failed = join(run, "plain.failed");
  const owner = join(run, "plain.pid");
  try {
    mkdirSync(join(run, "plain")); // the lock: only one file builds
    writeFileSync(owner, String(process.pid));
  } catch (e: any) {
    if (e?.code !== "EEXIST") throw e;
    const deadline = Date.now() + BUILD_MS + 20_000;
    while (!existsSync(done)) {
      if (existsSync(failed)) throw new Error(`the shared fixtures build failed: ${readFileSync(failed, "utf-8")}`);
      // the builder died before it wrote done or failed (a crashed worker): fail now, not after the deadline
      const pid = Number(existsSync(owner) ? readFileSync(owner, "utf-8") : 0);
      if (pid && !alive(pid)) throw new Error(`the shared fixtures builder (pid ${pid}) stopped without a result`);
      if (Date.now() > deadline) throw new Error(`the shared fixtures build took more than ${(BUILD_MS + 20_000) / 1000} s`);
      sleep(200);
    }
    return out;
  }
  try {
    execFileSync(process.execPath, [join(WEB, "node_modules/astro/bin/astro.mjs"), "build", "--outDir", out], {
      cwd: WEB, env: { ...process.env, HTB_SOURCE: "fixtures" }, stdio: "pipe", timeout: BUILD_MS,
    });
  } catch (e: any) {
    writeFileSync(failed, `${e.message}\n${e.stderr ?? ""}`);
    throw e;
  }
  writeFileSync(done, "");
  return out;
}

type Ctx = { newPage: () => Promise<any>; close: () => Promise<void> };

/** A browser context in the shared Chromium; pages from it load only from `origin` when given. */
export async function testBrowser(origin?: string): Promise<Ctx> {
  const { blockExternal } = req(join(WEB, "..", "ops", "offline.js"));
  const puppeteer = req(join(WEB, "node_modules", "puppeteer"));
  const ws = process.env.HTB_TEST_BROWSER_WS;
  const browser = ws
    ? await puppeteer.connect({ browserWSEndpoint: ws })
    : await puppeteer.launch({ headless: "new", args: ["--no-sandbox", "--disable-gpu", "--hide-scrollbars"] });
  const ctx = ws ? await browser.createBrowserContext() : browser;
  return {
    newPage: async () => {
      const page = await ctx.newPage();
      if (origin) await blockExternal(page, origin);
      return page;
    },
    close: async () => {
      if (ws) { await ctx.close().catch(() => {}); await browser.disconnect(); }
      else await browser.close();
    },
  };
}
