// Offline browser checks (owner-efficiency plan A4/B1): a page loads only from the local
// test server. Every other request (the remote cover and photo URLs from now.json, fonts or
// scripts from another host) fails at once in the browser, so a check never waits on the
// network and never flakes when a remote host is slow.
//   const { blockExternal } = require('./offline.js');
//   await blockExternal(page, srv.url);   // before page.goto (or before pa11y opens the page)
// pool(tasks, jobs) runs page tasks a few at a time (one browser, several pages).
// allowed(url, origin) is the pure rule: the same origin, and data: and blob: URLs.
// Blocked requests end with "blockedbyclient"; an <img> then shows its alt text, as it
// does for a visitor whose network drops the photo host.

/** True when a page under `origin` (e.g. "http://127.0.0.1:4321") may load `url`. */
function allowed(url, origin) {
  if (url.startsWith('data:') || url.startsWith('blob:')) return true;
  try {
    return new URL(url).origin === new URL(origin).origin;
  } catch {
    return false;
  }
}

/** Turn on request interception for a puppeteer page: allow `origin` only. */
async function blockExternal(page, origin) {
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    if (req.isInterceptResolutionHandled()) return;
    if (allowed(req.url(), origin)) req.continue().catch(() => {});
    else req.abort('blockedbyclient').catch(() => {});
  });
}

/** Run `tasks` (functions that return promises) with at most `jobs` at once; results in
 *  task order. The browser checks (a11y.js, check_layout.js) run their pages with it. */
async function pool(tasks, jobs) {
  const out = new Array(tasks.length);
  let next = 0;
  const worker = async () => {
    while (next < tasks.length) {
      const i = next++;
      out[i] = await tasks[i]();
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(jobs, tasks.length)) }, worker));
  return out;
}

/** The browser of a check: its own Chromium (puppeteer.launch with `launchOptions`), or, when
 *  HTB_TEST_BROWSER_WS is set (the web tests' one shared Chromium, web/test/global-setup.ts),
 *  a new browser context in that browser. Both have newPage() and close(); close() of the
 *  shared one closes the context only, never the browser. Plan B: one Chromium per test run. */
async function openBrowser(puppeteer, launchOptions) {
  const ws = process.env.HTB_TEST_BROWSER_WS;
  if (!ws) return puppeteer.launch(launchOptions);
  const browser = await puppeteer.connect({ browserWSEndpoint: ws });
  const ctx = await browser.createBrowserContext();
  return {
    newPage: () => ctx.newPage(),
    close: async () => { await ctx.close().catch(() => {}); await browser.disconnect(); },
  };
}

module.exports = { allowed, blockExternal, openBrowser, pool };
