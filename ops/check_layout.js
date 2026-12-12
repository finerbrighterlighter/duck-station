// Publish check (Task 11): the home tile grid has no hole at 390 px (phone,
// 2 columns), 1440 px (desktop, 4 columns) and 1920 px (a wide monitor, where
// rows grow taller; round 3), at the tablet widths 744, 820, 1024 and 1366 px
// (2026-12-03, WIDTHS below), and (round 2) no tile holds
// content taller than the tile: rows have a fixed height, so a tile with too
// many entries or too much text fails, named by type and record id.
//   node ops/check_layout.js <release-dir> [--url http://127.0.0.1:N] [--dark]
// --dark: run every width with Chromium emulating prefers-color-scheme: dark (manual runs; the
// dark CSS changes colours only, so the publish check runs light; docs/plans/done/2026-12-05-dark-mode.md).
// --url: a server that already serves <release-dir> (htb.publish.checks shares one
// ops/serve_static.js with a11y.js, plan A2), else it starts its own. Each page loads only
// from that server (ops/offline.js, A4): the remote covers and photos sit in fixed boxes.
// JOBS widths (--jobs N) run at the same time; the lines print in WIDTHS order.
// Serves the folder locally, opens "/", reads the grid's resolved tracks and
// tests the centre of every cell against the visible tiles. Prints one line per
// failure and exits 1; prints "layout ok" and exits 0 when the board is a full
// rectangle at both widths.
// Overflow (failure): for each visible tile, the boxes of its content (not
// absolutely placed decorations; inside a clipping box only that box counts)
// must stay inside the tile's content box (inside the padding), 2 px tolerance.
// Overflow is checked on / and on the Burmese home /mm/. With the Burmese site off (the
// release's _redirects carries "# lang off: mm") /mm/ is skipped; with it on, as before.
// Safe-area insets (2026-12-03): headless Chromium reports no insets, but iOS 26 Safari
// reports a bottom inset of about 80 px, and an inset pad once pushed a tile's content
// out of its fixed-height box on the phone only. Each width runs the overflow check a
// second time with faked insets (insetFor: --safe-b 80 px, and 47 px at the sides on
// desktop widths, as an iPhone in landscape).
// Sideways (2026-12-06): in a Text tile, the title, text (its unclamped ghost copy), figure and live line must stay inside the
// content box, and no word may be clipped inside its own box (scrollWidth). Text tiles only: other
// tiles clip sideways on purpose (covers, ellipsis lines, clamps).
// Duck label bubble (2026-12-06, weather ducks): on each Name tile the check sets each of BUBBLE_LABELS
// (the longest default labels, filled with the longest city) as the duck's label and measures the
// ::after bubble: it must stay inside the tile, and it must not be cut (its unclamped height is
// at most its 2-line height). web/test/weather-ducks.test.ts keeps the list in step with the defaults.
// Tile duck (2026-12-05): the tile "Duck" option is a faint background duck behind the text
// (owner), so it is no longer checked for overlap; a11y.js checks the text contrast.
// Tile templates step 1 (2026-12-04): the page has one grid per layout (.tiles-d, .tiles-p);
// every check reads the grid that shows at the width (the other one is display: none).
const path = require('node:path');
const puppeteer = require(path.resolve(__dirname, '..', 'web', 'node_modules', 'puppeteer'));
const { serve, burmeseOff } = require('./serve_static.js');
const { blockExternal, openBrowser, pool } = require('./offline.js');

// widths checked at the same time, each in its own page of the one browser (plan A1/A2)
const JOBS = 4;

// 2026-12-03 (iPad report): tablet widths too. 744 = iPad mini portrait (the widest phone
// layout a real device shows), 820 = iPad Air portrait (the narrowest common desktop layout),
// 1024 = iPad Pro 12.9 portrait, 1366 = iPad Pro 12.9 landscape.
const WIDTHS = [[390, 844], [744, 1133], [820, 1180], [1024, 1366], [1366, 1024], [1440, 900], [1920, 1080]];
// phone widths (<= 760 px, 2 columns) fake a bottom inset only; desktop widths also side insets
const PHONE_INSET = ':root{--safe-b:80px!important}';
const OTHER_INSET = ':root{--safe-l:47px!important;--safe-r:47px!important;--safe-b:21px!important}';
const insetFor = (w) => (w <= 760 ? PHONE_INSET : OTHER_INSET);
// the longest default duck labels as the visitor sees them (lib/name-rules.ts WEATHER_SEED, SEED)
// and an own label with {city} near the admin's DUCK_LABEL_MAX (60 characters)
const BUBBLE_LABELS = [
  'Maybe northern lights.',
  'Hazy air. AQI 162.',
  'Tabodwe full moon: Htamane, the sticky rice festival',
  'Snow and wind in Trondheim today. Stay in with tea, maybe.',
];

// Runs in the page. Each label in the bubble of each visible Name tile duck: inside the tile, not cut.
function findBubbleClips(labels) {
  const out = [];
  const unclamp = document.createElement('style');
  for (const duck of document.querySelectorAll('.t-Name .hide-duck')) {
    const tile = duck.closest('.tile');
    const tr = tile.getBoundingClientRect();
    const dr = duck.getBoundingClientRect();
    if (!dr.width || !tr.width) continue; // the other layout's copy
    const old = duck.getAttribute('data-duck-label');
    for (const l of labels) {
      duck.setAttribute('data-duck-label', l);
      const box = () => { const cs = getComputedStyle(duck, '::after'); return { w: parseFloat(cs.width), h: parseFloat(cs.height) }; };
      const b = box();
      unclamp.textContent = '.t-Name .hide-duck[data-duck-label]::after{-webkit-line-clamp:none!important;line-clamp:none!important;display:block!important}';
      document.head.append(unclamp);
      const full = box();
      unclamp.remove();
      // right: 0 and bottom: 2 % of the duck box (Name.astro)
      const left = dr.right - b.w, top = dr.bottom - 0.02 * dr.height - b.h;
      const id = tile.getAttribute('data-tile-id') || '';
      if (left < tr.left - 1 || top < tr.top - 1 || dr.right > tr.right + 1) out.push(`Name ${id}: the duck label "${l}" runs out of the tile`);
      if (full.h > b.h + 1) out.push(`Name ${id}: the duck label "${l}" is cut (more than 2 lines)`);
    }
    if (old === null) duck.removeAttribute('data-duck-label'); else duck.setAttribute('data-duck-label', old);
  }
  return out;
}

// Runs in the page. The grid on screen at this width (the other layout's grid is display: none).
function findHoles() {
  const grid = [...document.querySelectorAll('.tiles')].find((g) => getComputedStyle(g).display !== 'none');
  if (!grid) return { error: 'no .tiles grid on /' };
  const cs = getComputedStyle(grid);
  const cols = cs.gridTemplateColumns.split(' ').map(parseFloat);
  const rows = cs.gridTemplateRows.split(' ').map(parseFloat);
  const colGap = parseFloat(cs.columnGap) || 0;
  const rowGap = parseFloat(cs.rowGap) || 0;
  const box = grid.getBoundingClientRect();
  const left0 = box.left + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft);
  const top0 = box.top + parseFloat(cs.borderTopWidth) + parseFloat(cs.paddingTop);
  const els = [...grid.children]
    .filter((el) => getComputedStyle(el).display !== 'none' && el.getClientRects().length);
  const tiles = els.map((el) => el.getBoundingClientRect());
  const holes = [];
  let y = top0;
  rows.forEach((h, r) => {
    let x = left0;
    cols.forEach((w, c) => {
      const cx = x + w / 2;
      const cy = y + h / 2;
      if (!tiles.some((t) => cx >= t.left && cx <= t.right && cy >= t.top && cy <= t.bottom)) holes.push(`row ${r + 1} col ${c + 1}`);
      x += w + colGap;
    });
    y += h + rowGap;
  });
  return { cols: cols.length, rows: rows.length, tiles: tiles.length, holes };
}

// Runs in the page. One entry per visible tile whose content is taller than the tile.
function findOverflows() {
  const grid = [...document.querySelectorAll('.tiles')].find((g) => getComputedStyle(g).display !== 'none');
  if (!grid) return [];
  const TOL = 2;
  // the tile's size: sd-* (desktop grid) or sp-* (phone grid), else the plain s-*
  const size = (el) => (el.className.match(/\bs[dp]-(\w+)/) || el.className.match(/\bs-(\w+)/) || [])[1];
  const name = (el) => ((el.className.match(/\bt-(\w+)/) || [])[1] || 'tile')
    + (size(el) ? ` ${size(el)}` : '')
    + (el.dataset.tileId ? ` (${el.dataset.tileId})` : '');
  const out = [];
  for (const tile of grid.children) {
    const tcs = getComputedStyle(tile);
    if (tcs.display === 'none' || !tile.getClientRects().length) continue;
    const r = tile.getBoundingClientRect();
    const top = r.top + parseFloat(tcs.paddingTop) - TOL;
    const bottom = r.bottom - parseFloat(tcs.paddingBottom) + TOL;
    let minTop = Infinity;
    let maxBottom = -Infinity;
    const walk = (el) => {
      for (const c of el.children) {
        const cs = getComputedStyle(c);
        if (cs.display === 'none' || cs.visibility === 'hidden' || cs.position === 'absolute' || cs.position === 'fixed') continue;
        const b = c.getBoundingClientRect();
        if (b.width > 0 && b.height > 0) {
          minTop = Math.min(minTop, b.top);
          maxBottom = Math.max(maxBottom, b.bottom);
        }
        const clips = cs.overflowY !== 'visible' || cs.contain.includes('size') || cs.contain.includes('paint');
        if (!clips) walk(c);
      }
    };
    walk(tile);
    if (minTop === Infinity) continue;
    const over = Math.max(top - minTop, maxBottom - bottom);
    // the Name tile role line (2026-12-12): the name keeps its size, so the owner makes the tile taller
    const role = over > 0 && tile.classList.contains('t-Name') && tile.querySelector('.role');
    const board = grid.classList.contains('tiles-p') ? 'Phone' : 'Desktop';
    if (role) out.push(`Role line does not fit. Make the Name tile one row taller on the ${board} board. ${name(tile)} content is ${Math.ceil(over)} px taller than the tile (${Math.round(r.height)} px)`);
    else if (over > 0) out.push(`${name(tile)} content is ${Math.ceil(over)} px taller than the tile (${Math.round(r.height)} px)`);
    // sideways (2026-12-06, Text tiles only): a text box wider than the content box, or a word clipped inside its box
    if (tile.classList.contains('t-Text')) {
      const left = r.left + parseFloat(tcs.paddingLeft) - TOL;
      const right = r.right - parseFloat(tcs.paddingRight) + TOL;
      let wide = 0;
      for (const el of tile.querySelectorAll('.tx-title, .tx-g, .tx-fig, .tx-more')) {
        const b = el.getBoundingClientRect();
        if (!b.width) continue;
        wide = Math.max(wide, left - b.left, b.right - right, el.scrollWidth - el.clientWidth - TOL);
      }
      if (wide > 0) out.push(`${name(tile)} content is ${Math.ceil(wide)} px wider than the tile (a long word or address)`);
    }
  }
  return out;
}


/** All checks at one width (own page): {failures} lines for that width. */
async function checkWidth(browser, base, w, h, mmOn, dark = false) {
  const failures = [];
  let page = null;
  try {
    page = await browser.newPage();
    await blockExternal(page, base);
    if (dark) await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
    await page.setViewport({ width: w, height: h, deviceScaleFactor: 1 });
    const resp = await page.goto(`${base}/`, { waitUntil: 'load', timeout: 60000 });
    if (!resp || resp.status() !== 200) { failures.push(`${w}px: / returned ${resp ? resp.status() : 'nothing'}`); return { failures }; }
    await new Promise((r) => setTimeout(r, 600)); // tiles-runtime.js hides expired tiles
    await page.evaluate(() => document.fonts.ready.then(() => true));
    const res = await page.evaluate(findHoles);
    if (res.error) failures.push(`${w}px: ${res.error}`);
    else if (res.holes.length) failures.push(`${w}px: ${res.holes.length} hole(s) in the ${res.cols}-column tile grid: ${res.holes.join(', ')}`);
    else console.error(`${w}px: ${res.tiles} tiles, ${res.cols} x ${res.rows}, no hole`);
    for (const o of await page.evaluate(findOverflows)) failures.push(`${w}px: overflow: ${o}`);
    for (const o of await page.evaluate(findBubbleClips, BUBBLE_LABELS)) failures.push(`${w}px: ${o}`);
    const inset = await page.addStyleTag({ content: insetFor(w) });
    await new Promise((r) => setTimeout(r, 100));
    for (const o of await page.evaluate(findOverflows)) failures.push(`${w}px: with safe-area insets: overflow: ${o}`);
    await inset.evaluate((el) => el.remove());
    // the Burmese home has the same tiles with Burmese labels (taller script): overflow only
    const mm = mmOn ? await page.goto(`${base}/mm/`, { waitUntil: 'load', timeout: 60000 }).catch(() => null) : null;
    if (mm && mm.status() === 200) {
      await new Promise((r) => setTimeout(r, 600));
      await page.evaluate(() => document.fonts.ready.then(() => true));
      for (const o of await page.evaluate(findOverflows)) failures.push(`${w}px: /mm/: overflow: ${o}`);
      const insetMm = await page.addStyleTag({ content: insetFor(w) });
      await new Promise((r) => setTimeout(r, 100));
      for (const o of await page.evaluate(findOverflows)) failures.push(`${w}px: /mm/: with safe-area insets: overflow: ${o}`);
      await insetMm.evaluate((el) => el.remove());
    }
  } catch (e) {
    failures.push(`${w}px: check failed: ${e.message}`); // one width's error never stops the others
  } finally {
    if (page) await page.close().catch(() => {});
  }
  return { failures };
}

module.exports = { findHoles, findOverflows, findBubbleClips, WIDTHS, insetFor, BUBBLE_LABELS };

if (require.main === module) (async () => {
  const args = process.argv.slice(2);
  const url = args.includes('--url') ? args[args.indexOf('--url') + 1].replace(/\/$/, '') : null;
  const dir = path.resolve(args.find((a, i) => !a.startsWith('--') && !['--url', '--jobs'].includes(args[i - 1])) || '.');
  const mmOn = !burmeseOff(dir);
  const srv = url ? { url, close: async () => {} } : await serve(dir);
  const browser = await openBrowser(puppeteer, {
    executablePath: process.env.CHROME_PATH || undefined, headless: 'new',
    args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars'],
  });
  const failures = [];
  try {
    const jobs = Number(args.includes('--jobs') ? args[args.indexOf('--jobs') + 1] : 0) || JOBS;
    const runs = await pool(WIDTHS.map(([w, h]) => () => checkWidth(browser, srv.url, w, h, mmOn, args.includes('--dark'))), jobs);
    for (const r of runs) failures.push(...r.failures);
  } finally {
    await browser.close();
    await srv.close();
  }
  // exitCode, not exit(): long output on a pipe is written out before the process ends
  if (failures.length) { console.log(failures.join('\n')); process.exitCode = 1; return; }
  console.log('layout ok');
})().catch((e) => { console.log(`check_layout crashed: ${e.message}`); process.exit(1); });
