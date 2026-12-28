// Tiny static file server for the publish checks (Task 11) and the localisation harness (S0):
// serves a built release folder on 127.0.0.1 at a free port, like the Cloudflare Worker
// that serves the beta (ops/wrangler.jsonc: static assets only):
//   - "/x/" -> x/index.html, "/x" -> 301 "/x/" when x/ is a folder (auto-trailing-slash);
//   - the release's _redirects: static (exact) rules before dynamic (splat or :placeholder)
//     rules, each group in file order, first match wins (Cloudflare: "static redirects should
//     appear before dynamic redirects"). `order: "splat-first"` reproduces what the Worker did
//     on 2026-12-03 (a splat matched before the exact lines), `order: "file"` is plain top-down.
//     A static source matches the exact path only: the trailing slash counts (Cloudflare's own
//     example has "/trailing /trailing/ 301"); check_urls.py first_rule follows the same rule;
//   - a missing path gets the NEAREST 404.html (mm/404.html for /mm/x, else /404.html), with
//     status 404 (not_found_handling: "404-page").
//   const { serve } = require('./serve_static.js');
//   const srv = await serve('/path/to/release'); ... srv.url ... await srv.close();
//   resolve(root, '/mm/about/') -> { status, location?, file? } without a server.
// CLI: node ops/serve_static.js <release> [port]  (prints the URL; Ctrl-C stops it)
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.pdf': 'application/pdf', '.xml': 'application/xml', '.txt': 'text/plain; charset=utf-8',
  '.mp3': 'audio/mpeg', '.webmanifest': 'application/manifest+json',
};

// ------------------------------------------------------------------ _redirects

const esc = (s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&');

/** Rules of a _redirects text: [{from, to, status, dynamic, re, names}] in file order. */
function parseRedirects(text) {
  const rules = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const [from, to, code] = line.split(/\s+/);
    if (!from || !to) continue;
    const dynamic = from.includes('*') || /(^|\/):[A-Za-z]/.test(from);
    const names = [];
    let re = null;
    if (dynamic) {
      const body = from.split('/').map((seg) => {
        if (seg.endsWith('*')) { names.push('splat'); return esc(seg.slice(0, -1)) + '(.*)'; }
        if (seg.startsWith(':')) { names.push(seg.slice(1)); return '([^/]+)'; }
        return esc(seg);
      }).join('/');
      re = new RegExp(`^${body}$`);
    }
    rules.push({ from, to, status: Number(code) || 302, dynamic, re, names });
  }
  return rules;
}

/** The rule that answers `pathname`, with its target filled in ({...rule, location}), or null. */
function matchRedirect(rules, pathname, order = 'static-first') {
  const stat = rules.filter((r) => !r.dynamic);
  const dyn = rules.filter((r) => r.dynamic);
  const seq = order === 'file' ? rules : order === 'splat-first' ? [...dyn, ...stat] : [...stat, ...dyn];
  for (const r of seq) {
    if (!r.dynamic) {
      if (r.from === pathname) return { ...r, location: r.to };
      continue;
    }
    const m = r.re.exec(pathname);
    if (!m) continue;
    let to = r.to;
    r.names.forEach((n, i) => { to = to.split(`:${n}`).join(m[i + 1]); });
    return { ...r, location: to };
  }
  return null;
}

// ------------------------------------------------------------------ off-marks

// Off-marks in _redirects (localisation plan R8): "# lang off: <id>" per language that is off
// (web/src/i18n/languages.ts langOffMark).
const LANG_OFF = /^# lang off: ([a-z][a-z0-9-]*)$/;

/** Ids of the languages a release was built with switched off (from its _redirects). */
function offLanguages(root) {
  const f = path.join(path.resolve(root), '_redirects');
  const out = new Set();
  if (!fs.existsSync(f)) return out;
  for (const raw of fs.readFileSync(f, 'utf-8').split('\n')) {
    const l = raw.trim();
    const m = LANG_OFF.exec(l);
    if (m) out.add(m[1]);
  }
  return out;
}

function burmeseOff(root) {
  return offLanguages(root).has('mm');
}

// ------------------------------------------------------------------ resolve + serve

function nearest404(root, rel) {
  let dir = path.posix.dirname(rel.endsWith('/') ? rel + 'x' : rel);
  for (;;) {
    const f = path.join(root, dir, '404.html');
    if (fs.existsSync(f)) return f;
    if (dir === '/' || dir === '.' || dir === '') return null;
    dir = path.posix.dirname(dir);
  }
}

/**
 * What the Worker answers for `pathname`: {status, location} for a redirect, {status, file}
 * for a file (status 404 with the nearest 404.html, or file null when there is none).
 * opts: {order, redirects: false to skip _redirects, rules: pre-parsed rules}.
 */
function resolve(root, pathname, opts = {}) {
  root = path.resolve(root);
  const rf = path.join(root, '_redirects');
  const rules = opts.rules ?? (fs.existsSync(rf) ? parseRedirects(fs.readFileSync(rf, 'utf-8')) : []);
  const hit = opts.redirects === false ? null : matchRedirect(rules, pathname, opts.order);
  if (hit && hit.status !== 200) return { status: hit.status, location: hit.location };
  let rel = hit ? hit.location : pathname;
  try { rel = decodeURIComponent(rel); } catch { return { status: 400 }; }
  let file = path.join(root, rel);
  if (!file.startsWith(root)) return { status: 403 };
  try {
    if (fs.statSync(file).isDirectory()) {
      if (!rel.endsWith('/')) return { status: 301, location: pathname + '/' };
      file = path.join(file, 'index.html');
    }
    if (fs.statSync(file).isFile()) return { status: 200, file };
  } catch { /* missing */ }
  return { status: 404, file: nearest404(root, rel) };
}

function serve(root, opts = {}) {
  root = path.resolve(root);
  const rf = path.join(root, '_redirects');
  const rules = fs.existsSync(rf) ? parseRedirects(fs.readFileSync(rf, 'utf-8')) : [];
  const server = http.createServer((req, res) => {
    let url;
    try { url = new URL(req.url, 'http://x'); } catch { res.writeHead(400).end(); return; }
    const r = resolve(root, url.pathname, { ...opts, rules });
    if (r.location) {
      res.writeHead(r.status, { Location: r.location + (r.location.includes('?') ? '' : url.search) }).end();
      return;
    }
    if (!r.file) { res.writeHead(r.status, { 'Content-Type': 'text/plain' }).end(r.status === 404 ? 'not found' : ''); return; }
    const type = r.status === 404 ? 'text/html; charset=utf-8' : TYPES[path.extname(r.file).toLowerCase()] || 'application/octet-stream';
    res.writeHead(r.status, { 'Content-Type': type });
    res.end(fs.readFileSync(r.file));
  });
  return new Promise((done) => server.listen(opts.port ?? 0, '127.0.0.1', () => done({
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((r) => server.close(r)),
  })));
}

module.exports = { serve, resolve, parseRedirects, matchRedirect, offLanguages, burmeseOff };

if (require.main === module) {
  const [dir, port] = process.argv.slice(2);
  if (!dir) { console.error('usage: node ops/serve_static.js <release> [port]'); process.exit(2); }
  serve(dir, { port: port ? Number(port) : 0 }).then((s) => console.log(s.url));
}
