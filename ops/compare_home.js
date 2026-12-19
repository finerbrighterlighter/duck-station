// Compare the home page of two built releases (tile templates step 1, 2026-12-04: the proof
// that the per-layout tile model builds the same page as before).
//   node ops/compare_home.js <release-a> <release-b> [--out DIR] [--paths /,/mm/ | --paths six]
//        [--widths 390,744,1024,1440] [--schemes light,dark] [--tolerance 0.001]
//   --paths six  the streamline V gate (plan 2026-12-08, Phase 0): /, /works/, the first work page,
//           /posts/, the newest post, /cv/ and /about/ (the work and the post are read from release A).
//   --schemes  prefers-color-scheme for each run, light and/or dark (default light,dark; the site
//           has no theme switch of its own, so the media feature is the dark mode).
// For each path, width and scheme, each release is served locally and opened twice:
//   static  JavaScript off: the build output alone.
//   live    JavaScript on, with a fixed clock and a fixed Math.random; now.json comes from
//           --now FILE (default var/now.json); every other request off the local server is blocked.
// Per run it compares
//   pixels  a full-page screenshot of each release; it fails when more than --tolerance of the
//           pixels differ (a channel differs by more than 16), and writes <out>/<name>-a.png,
//           -b.png and -diff.png when any pixel differs.
//   grid    the tile grid on screen: the visible tiles in screen order (top, then left), each as
//           its type, size, colour, box, visible text, links and image sources. Ids are left out
//           (the split gives the phone tiles new ids).
//   --image-size-free  leave the w= and h= parameters of image addresses out of the grid compare
//           (a tile drawn for one layout asks for an image of that layout's box).
// Prints one line per run and exits 1 when any run fails.
const fs = require('node:fs');
const path = require('node:path');
const WEB = path.resolve(__dirname, '..', 'web', 'node_modules');
const puppeteer = require(path.join(WEB, 'puppeteer'));
const sharp = require(path.join(WEB, 'sharp'));
const { serve } = require('./serve_static.js');

const args = process.argv.slice(2);
const opt = (name, def) => (args.includes(name) ? args[args.indexOf(name) + 1] : def);
const [relA, relB] = args.filter((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'));
if (!relA || !relB) { console.error('usage: node ops/compare_home.js <release-a> <release-b> [--out DIR]'); process.exit(2); }
const OUT = path.resolve(opt('--out', path.join(__dirname, '..', 'var', 'compare_home')));
const SCHEMES = opt('--schemes', 'light,dark').split(',');
if (SCHEMES.some((x) => x !== 'light' && x !== 'dark')) { console.error('--schemes takes light and/or dark'); process.exit(2); }
// --paths six: the first work page and the newest post of release A (the post list links them newest first)
function sixPaths(root) {
  const first = (list, re) => { const m = fs.readFileSync(path.join(root, list, 'index.html'), 'utf-8').match(re); return m ? m[1] : null; };
  const work = first('works', /href="(\/works\/[^"\/]+\/[^"\/]+\/)"/);
  const post = first('posts', /href="(\/posts\/(?!page\/|tags?\/)[^"\/]+\/)"/);
  return ['/', '/works/', work, '/posts/', post, '/cv/', '/about/'].filter(Boolean);
}
const PATHS = opt('--paths', '/') === 'six' ? sixPaths(path.resolve(relA)) : opt('--paths', '/').split(',');
const WIDTHS = opt('--widths', '390,744,1024,1440').split(',').map(Number);
const TOL = Number(opt('--tolerance', '0.001'));
const NOW = fs.readFileSync(path.resolve(opt('--now', path.join(__dirname, '..', 'var', 'now.json'))));
const CLOCK = Date.parse('2026-12-04T05:00:00Z');
const SIZE_FREE = args.includes('--image-size-free');

// Runs in the page: the visible tiles of the grid on screen, in screen order.
function gridOf(sizeFree) {
  const phone = matchMedia('(max-width: 760px)').matches;
  const src = (s) => (sizeFree && s ? s.replace(/([?&])(w|h)=\d+/g, '$1$2=*') : s);
  const grid = [...document.querySelectorAll('.tiles')].find((g) => getComputedStyle(g).display !== 'none');
  if (!grid) return null;
  const cls = (el, re) => (el.className.match(re) || [])[1] || '';
  return [...grid.children]
    .filter((el) => getComputedStyle(el).display !== 'none' && el.getClientRects().length)
    .map((el) => {
      const r = el.getBoundingClientRect();
      return {
        top: Math.round(r.top + scrollY), left: Math.round(r.left), w: Math.round(r.width), h: Math.round(r.height),
        type: cls(el, /\bt-(\w+)/), size: cls(el, phone ? /\bsp-(\w+)/ : /\bsd-(\w+)/) || cls(el, /\bs-(\w+)/), colour: cls(el, /\bc-(\w+)/),
        text: el.innerText.replace(/\s+/g, ' ').trim(),
        links: [...el.querySelectorAll('a[href]')].filter((a) => a.getClientRects().length).map((a) => a.getAttribute('href')),
        images: [...el.querySelectorAll('img')].filter((i) => i.getClientRects().length).map((i) => src(i.getAttribute('src'))),
        hidden: el.getAttribute('aria-hidden') || '',
      };
    })
    .sort((a, b) => a.top - b.top || a.left - b.left);
}

async function open(browser, url, width, live, scheme = 'light') {
  const page = await browser.newPage();
  await page.setViewport({ width, height: 900, deviceScaleFactor: 1 });
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: scheme }]);
  await page.setJavaScriptEnabled(live);
  const local = new URL(url).origin;
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    const u = req.url();
    if (u.startsWith(local) || u.startsWith('data:')) return req.continue();
    if (/\/now\.json(\?|$)/.test(u)) return req.respond({ status: 200, contentType: 'application/json', body: NOW, headers: { 'access-control-allow-origin': '*' } });
    return req.abort();
  });
  if (live) {
    await page.evaluateOnNewDocument((t) => {
      const D = Date;
      class Fixed extends D { constructor(...a) { super(...(a.length ? a : [t])); } static now() { return t; } }
      globalThis.Date = Fixed;
      let seed = 7;
      Math.random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
      try { localStorage.clear(); } catch { /* none */ }
    }, CLOCK);
  }
  await page.goto(url, { waitUntil: 'load', timeout: 60000 });
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await new Promise((r) => setTimeout(r, live ? 1200 : 300));
  return page;
}

async function pixels(a, b) {
  const [ia, ib] = await Promise.all([sharp(a).raw().ensureAlpha().toBuffer({ resolveWithObject: true }), sharp(b).raw().ensureAlpha().toBuffer({ resolveWithObject: true })]);
  if (ia.info.width !== ib.info.width || ia.info.height !== ib.info.height) {
    return { size: `${ia.info.width}x${ia.info.height} vs ${ib.info.width}x${ib.info.height}`, ratio: 1, diff: null };
  }
  const n = ia.info.width * ia.info.height;
  const diff = Buffer.alloc(n * 4);
  let bad = 0;
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    const d = Math.max(Math.abs(ia.data[o] - ib.data[o]), Math.abs(ia.data[o + 1] - ib.data[o + 1]), Math.abs(ia.data[o + 2] - ib.data[o + 2]));
    if (d > 16) { bad++; diff[o] = 255; diff[o + 3] = 255; } else { diff[o] = diff[o + 1] = diff[o + 2] = 235; diff[o + 3] = 255; }
  }
  const png = bad ? await sharp(diff, { raw: { width: ia.info.width, height: ia.info.height, channels: 4 } }).png().toBuffer() : null;
  return { size: `${ia.info.width}x${ia.info.height}`, ratio: bad / n, bad, diff: png };
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const [sa, sb] = await Promise.all([serve(relA), serve(relB)]);
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: 'new', args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars'] });
  let failed = 0;
  try {
    for (const p of PATHS) for (const w of WIDTHS) for (const scheme of SCHEMES) for (const live of [false, true]) {
      const name = `${p.replace(/\W+/g, '_') || 'root'}-${w}-${scheme}-${live ? 'live' : 'static'}`;
      const shots = [];
      const grids = [];
      for (const srv of [sa, sb]) {
        const page = await open(browser, `${srv.url}${p}`, w, live, scheme);
        shots.push(await page.screenshot({ fullPage: true }));
        grids.push(await page.evaluate(gridOf, SIZE_FREE));
        await page.close();
      }
      const px = await pixels(shots[0], shots[1]);
      const ga = JSON.stringify(grids[0], null, 1);
      const gb = JSON.stringify(grids[1], null, 1);
      const sameGrid = ga === gb;
      const ok = px.ratio <= TOL && sameGrid;
      if (px.diff) {
        fs.writeFileSync(path.join(OUT, `${name}-a.png`), shots[0]);
        fs.writeFileSync(path.join(OUT, `${name}-b.png`), shots[1]);
        fs.writeFileSync(path.join(OUT, `${name}-diff.png`), px.diff);
      }
      if (!sameGrid) {
        fs.writeFileSync(path.join(OUT, `${name}-a.json`), ga);
        fs.writeFileSync(path.join(OUT, `${name}-b.json`), gb);
      }
      if (!ok) failed++;
      console.log(`${ok ? 'same' : 'DIFF'}  ${p} ${w}px ${scheme.padEnd(5)} ${live ? 'live  ' : 'static'}  pixels ${px.size} ${(px.ratio * 100).toFixed(4)} % differ` +
        `${px.bad ? ` (${px.bad})` : ''}; grid ${grids[0] ? grids[0].length : 0} tiles ${sameGrid ? 'same' : 'differs'}`);
    }
  } finally {
    await browser.close();
    await sa.close();
    await sb.close();
  }
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(`compare_home crashed: ${e.stack}`); process.exit(1); });
