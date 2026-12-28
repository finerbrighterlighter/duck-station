// Publish check (Task 11): pa11y with the axe and HTML_CodeSniffer runners
// (WCAG 2 AA) on the sampled pages of a built release:
//   /, /works/, one work, /posts/, one post, /cv/, /mm/ (not while the Burmese site is off)
// at two widths (2026-12-03): phone (390 x 844) and desktop (1440 x 900). The layouts
// differ (tile colours per layout, phone spans), so each page is checked at both.
// One browser serves every run; JOBS (default 7; --jobs N) page runs go at the same time
// (owner-efficiency plan A1: 14 runs one after another took 17 s, now about 4 s). Each page loads only
// from the local server (ops/offline.js, A4): remote covers and photos never load.
//   node ops/a11y.js <release-dir> [--pages /,/x/] [--url http://127.0.0.1:N] [--jobs N] [--dark]
//   --dark: a second pass of every page and width with Chromium emulating prefers-color-scheme:
//   dark (docs/plans/done/2026-12-05-dark-mode.md); its lines say "dark". The publish check passes it.
//   --pages: only these paths (tests); --url: a server that already serves <release-dir>
//   (htb.publish.checks shares one ops/serve_static.js with check_layout.js), else its own.
// The lines print in the fixed order width, then page, whatever order the runs end in.
// Prints one line per error ("<width>px <path>: ...") and exits 1; prints "a11y ok" and
// exits 0 when no page has an error at either width. Warnings and notices do not fail
// the check. Progress per page and width goes to stderr.
const fs = require('node:fs');
const path = require('node:path');
const { serve, burmeseOff } = require('./serve_static.js');
const { blockExternal, openBrowser, pool } = require('./offline.js');

const WIDTHS = [[390, 844], [1440, 900]];
const JOBS = 7; // one round per width for the 7 sampled pages; about 1.2 GB with layout (2026-12-05)

const WEB = path.resolve(__dirname, '..', 'web', 'node_modules');
const pa11y = require(path.join(WEB, 'pa11y'));
const puppeteer = require(path.join(WEB, 'puppeteer'));

/** A link to a child page on a list page of the release: the first of the deepest
 *  ("/works/journal/<slug>/" rather than "/works/journal/"). */
function firstChild(dir, list) {
  const file = path.join(dir, list, 'index.html');
  if (!fs.existsSync(file)) return null;
  const html = fs.readFileSync(file, 'utf-8');
  const re = new RegExp(`href="(${list.replace(/\//g, '\\/')}[^"#?]+/)"`, 'g');
  let best = null;
  for (const m of html.matchAll(re)) {
    if (!best || m[1].split('/').length > best.split('/').length) best = m[1];
  }
  return best;
}

/** One pa11y run: the error lines for page `p` at `width`. */
async function check(browser, base, p, width, height, dark = false) {
  const failures = [];
  const page = await browser.newPage();
  const at = dark ? `${width}px dark` : `${width}px`;
  try {
    if (dark) await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
    await blockExternal(page, base);
    // the tile "Duck" option is a faint decorative duck behind the text (2026-12-05); axe cannot
    // read text over an image, and at opacity <= .4 in the tile's own tint the text stays far
    // above AA (navy on yellow 12:1, white on navy 15:1), so the check runs with it removed
    await page.evaluateOnNewDocument(() => document.addEventListener('DOMContentLoaded', () => {
      const st = document.createElement('style'); st.textContent = '.tduck{display:none!important}'; document.head.append(st);
    }));
    const res = await pa11y(`${base}${p}`, {
      browser, page, runners: ['axe', 'htmlcs'], standard: 'WCAG2AA', viewport: { width, height },
      includeWarnings: false, includeNotices: false, timeout: 60000, wait: 300,
    });
    // pa11y reports axe "cannot read the background" results as errors. Text inside
    // Mermaid diagrams (black on the white page) always lands there: axe cannot
    // resolve SVG backgrounds. Same reasoning as hugo_between scripts/a11y.js.
    const svgContrast = (i) => i.runner === 'axe' && i.code === 'color-contrast' && /mermaid-\d+-svg/.test(i.selector || '');
    // Burmese line breaks (lib/burmese.ts): an inline element whose letters all sit in
    // .my-w syllable spans keeps only U+200B break marks (and spaces) as its own text. axe
    // reads that as "only non-text characters" (nonBmp) and cannot check it; the syllable
    // spans inside carry the letters and are checked themselves (2026-12-04, /mm/about/).
    // KaTeX formulas (2026-12-05): axe cannot read the background behind KaTeX's positioned
    // spans either, so plain black-on-white formulas came back as contrast errors and every
    // math post failed Publish. The selector is a long nth-child path, so the page answers
    // whether the element sits inside a .katex block.
    // Split-flap cells (2026-12-07, decisions "Split-flap exception to Metro"): the two halves are a
    // pseudo-element behind the glyph, so axe answers "cannot tell" (pseudo element) for every cell.
    // Yellow on the cell colour and on every gradient stop is above 7:1 (AAA); web/test/flap-style.test.ts
    // checks those numbers. pa11y gives no reason with the answer, so contrast results on dark flap cells
    // are skipped (not separators or plain text, which sit on the tile and stay checked).
    // Link arrows (2026-12-09, footer "Between Observations →"): axe reads an aria-hidden span that holds
    // only an arrow (U+2190 to U+21FF) as "only non-text characters" (nonBmp) and cannot check it. The
    // arrow has the colour of its link, and axe checks the link text itself.
    const skip = []; // Burmese mark-only elements, KaTeX, split-flap cells and link arrows
    for (const i of res.issues) {
      if (i.type !== 'error' || i.runner !== 'axe' || i.code !== 'color-contrast' || !i.selector) continue;
      const only = await page.evaluate((sel) => {
        const el = document.querySelector(sel);
        if (el && el.closest('.katex')) return true;
        if (el && el.matches('.flap .c:not(.sp):not(.plain)')) return true;
        if (el && el.matches('a span[aria-hidden="true"]') && /^[\s\u2190-\u21FF]*$/.test(el.textContent)
          && getComputedStyle(el).color === getComputedStyle(el.closest('a')).color) return true;
        if (!el || !el.querySelector('.my-w')) return false;
        const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data).join('');
        return /^[\s\u200B]*$/.test(own);
      }, i.selector).catch(() => false);
      if (only) skip.push(i);
    }
    const errors = res.issues.filter((i) => i.type === 'error' && !svgContrast(i) && !skip.includes(i));
    for (const i of errors) failures.push(`${at} ${p}: [${i.runner}] ${i.code}: ${i.message} (${i.selector})`);
    console.error(`${at} ${p}: ${errors.length} error(s)`);
  } catch (e) {
    failures.push(`${at} ${p}: pa11y failed: ${e.message}`);
  } finally {
    await page.close().catch(() => {});
  }
  return failures;
}

module.exports = { JOBS, firstChild };

if (require.main === module) (async () => {
  const args = process.argv.slice(2);
  const opt = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
  const only = opt('--pages') ? opt('--pages').split(',') : null;
  const jobs = Number(opt('--jobs')) || JOBS;
  const schemes = args.includes('--dark') ? [false, true] : [false];
  const dir = path.resolve(args.find((a, i) => !a.startsWith('--') && !['--pages', '--url', '--jobs'].includes(args[i - 1])) || '.');
  const failures = [];
  let pages;
  if (only) pages = only;
  else {
    pages = ['/', '/works/', firstChild(dir, '/works/'), '/posts/', firstChild(dir, '/posts/'), '/cv/', burmeseOff(dir) ? null : '/mm/'];
    if (!pages[2]) failures.push('/works/: no link to a work page');
    if (!pages[4]) failures.push('/posts/: no link to a post page');
  }

  const srv = opt('--url') ? { url: opt('--url').replace(/\/$/, ''), close: async () => {} } : await serve(dir);
  const browser = await openBrowser(puppeteer, {
    executablePath: process.env.CHROME_PATH || undefined, headless: 'new',
    args: ['--no-sandbox', '--disable-gpu'],
  });
  try {
    const tasks = [];
    for (const dark of schemes) for (const [width, height] of WIDTHS) for (const p of pages.filter(Boolean)) tasks.push(() => check(browser, srv.url, p, width, height, dark));
    for (const lines of await pool(tasks, jobs)) failures.push(...lines);
  } finally {
    await browser.close();
    await srv.close();
  }
  if (failures.length) { console.log(failures.join('\n')); process.exit(1); }
  console.log('a11y ok');
})().catch((e) => { console.log(`a11y crashed: ${e.message}`); process.exit(1); });
