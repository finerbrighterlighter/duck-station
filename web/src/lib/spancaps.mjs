/**
 * List tile caps for free spans (v3). One formula, one generated table.
 *
 * A list tile (Works, Posts, Watching, Reading, Photos) with a free span
 * `layout.<l>.span {cols, rows}` takes its maximum entries, its entry columns and
 * its title cut from this table, not from the named size's `maxCount`
 * (registry.json stays the fallback for tiles without a span).
 *
 * The web build, the admin (both through web/src/lib/tiles.ts) and the CLI
 * (py/htb/cli/tiles.py) read only the generated file
 * web/src/components/tiles/spancaps.json. After a change here, run
 *     node web/src/lib/spancaps.mjs --write
 * A vitest test fails when the file and this formula differ.
 *
 * Formula. Each layout has reference widths with the site's own row heights and
 * tile padding (desktop: 1440 px and 1920 px, 12 grid columns; phone: 390 px, 2 grid
 * columns). The tile box is cols x (width / grid columns) by rows x row height; the
 * content box is that less the padding. From its height go the heading (the Works or
 * Posts h2 at 1.45 em, its Burmese line height on /mm/, or the cover label at the Burmese
 * body line height 1.8: the taller script) and a 3 px safety margin. Each entry is a fixed block (the CSS line clamps):
 *   Works  1 + 10 + lines x 18.75 + 3 + 16.9 px (title 15 px x 1.25 on 2 to 4 lines, meta)
 *   Posts  1 + 10 + 40 + 3 + 16.9 px (title 2 lines of 16 px x 1.25, date)
 *   Watching, Reading  68 px poster rows, 8 px apart
 *   Photos  cells at least 200 x 140 px (desktop) or 150 x 110 px (phone), 4 px apart
 * Entries per column = floor((room + gap) / (block + gap)). The tile may use 2 entry
 * columns (CSS c2-d / c2-p, or --nd / --np for covers) when each column is at least
 * 150 px wide at the narrowest reference width. Of the options (1 or 2 columns; for
 * Works 2, 3 or 4 title lines) the table keeps the one with the most entries whose
 * title holds at least MIN_TITLE characters (Works: 100 desktop, 60 phone), then the
 * one with the longest title. The count is the smallest over the layout's reference
 * widths (the same CSS draws all of them), at least 1 and at most 12 (the CSS hides
 * entries past data-dn / data-pn up to 12).
 * Title budget = floor(lines x entry width / px per character) at the narrowest width
 * (Works 8.7 px desktop, 10.1 px phone; Posts 9.3 and 10.2: the measured round 2
 * budgets, with their slack). The Works meta budget uses 6.7 and 7.4 px.
 */
import { writeFileSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const OUT = new URL("../components/tiles/spancaps.json", import.meta.url);

const clamp = (lo, v, hi) => Math.min(hi, Math.max(lo, v));
/** tokens.css: --step-2 and --step--1 at viewport width W (px). */
const step2 = (W) => clamp(23.04, 21.12 + 0.0056 * W, 28.8);
const stepM1 = (W) => clamp(13.28, 12.96 + 0.001 * W, 14.24);

/** Reference widths per layout: grid columns, row height (tiles.css --row), tile padding. */
export const REFS = {
  desktop: [
    { W: 1440, cols: 12, row: clamp(240, (1440 / 4) * 0.75, 420), pad: clamp(16, 0.022 * 1440, 32), colGap: 20 },
    { W: 1920, cols: 12, row: clamp(240, (1920 / 4) * 0.75, 420), pad: clamp(16, 0.022 * 1920, 32), colGap: 20 },
  ],
  phone: [{ W: 390, cols: 2, row: 190, pad: 16, colGap: 14 }],
};
export const GRID_COLS = { desktop: 12, phone: 2 };
export const MAX_ROWS = 6;
export const MAX_N = 12;
const SAFETY = 3;
const MIN_COL_W = 150;
const MIN_TITLE = { desktop: 100, phone: 60 };
const CHAR_PX = { Works: { desktop: 8.7, phone: 10.1 }, Posts: { desktop: 9.3, phone: 10.2 } };
const META_PX = { desktop: 6.7, phone: 7.4 };
const PHOTO_MIN = { desktop: { w: 200, h: 140 }, phone: { w: 150, h: 110 } };

/** Content box of a cols x rows span at one reference width. */
function box(ref, cols, rows) {
  const w = cols * (ref.W / ref.cols) - 2 * ref.pad;
  const h = rows * ref.row - 2 * ref.pad;
  return { w, h };
}
/** Width of one entry column. */
const colW = (w, k, gap) => (w - (k - 1) * gap) / k;
/** Entries that fit in one column. */
const fit = (room, block, gap) => Math.max(0, Math.floor((room + gap) / (block + gap)));

/** Heading room of each kind of tile at width W. */
const listHead = (W) => step2(W) * 1.45 + 6 + 4; // h2 (1.05 em in English, 1.45 em in Burmese on /mm/: tiles.css), tile gap 6, ul margin 4
const coverHead = (W) => stepM1(W) * 1.8 + 8; // .k label (Burmese line height 1.8), .cov gap 8

function listCap(type, which, cols, rows) {
  const refs = REFS[which];
  const narrow = refs[0];
  const lineOpts = type === "Works" ? [2, 3, 4] : [2];
  const block = (lines) => (type === "Works" ? 11 + lines * 18.75 + 3 + 16.9 : 11 + 40 + 3 + 16.9);
  const options = [];
  for (const k of [1, 2]) {
    const ew = colW(box(narrow, cols, rows).w, k, narrow.colGap);
    if (k > 1 && ew < MIN_COL_W) continue;
    for (const l of lineOpts) {
      const n = Math.min(
        ...refs.map((r) => {
          const b = box(r, cols, rows);
          return k * fit(b.h - listHead(r.W) - SAFETY, block(l), 10);
        }),
      );
      const b = Math.floor((l * ew) / CHAR_PX[type][which]);
      options.push({ n, c: k, l, b, m: Math.floor(ew / META_PX[which]) });
    }
  }
  const ok = options.filter((o) => type !== "Works" || o.b >= MIN_TITLE[which]);
  const pool = ok.length ? ok : options;
  pool.sort((a, b) => b.n - a.n || b.b - a.b || a.c - b.c);
  const best = pool[0];
  const out = { n: clamp(1, best.n, MAX_N), c: best.c, l: best.l, b: best.b };
  if (type === "Works") out.m = best.m;
  return out;
}

function posterCap(which, cols, rows) {
  const refs = REFS[which];
  const narrow = refs[0];
  let best = { n: -1, c: 1 };
  for (const k of [1, 2]) {
    if (k > 1 && colW(box(narrow, cols, rows).w, k, 14) < MIN_COL_W) continue;
    const n = Math.min(...refs.map((r) => k * fit(box(r, cols, rows).h - coverHead(r.W) - SAFETY, 68, 8)));
    if (n > best.n) best = { n, c: k };
  }
  return { n: clamp(1, best.n, MAX_N), c: best.c };
}

function photoCap(which, cols, rows) {
  const refs = REFS[which];
  const min = PHOTO_MIN[which];
  const narrow = refs[0];
  const b = box(narrow, cols, rows);
  const c = clamp(1, Math.floor((b.w + 4) / (min.w + 4)), MAX_N);
  const r = Math.min(...refs.map((ref) => Math.max(1, fit(box(ref, cols, rows).h - coverHead(ref.W) - SAFETY, min.h, 4))));
  return { n: clamp(1, c * r, MAX_N), c: Math.min(c, clamp(1, c * r, MAX_N)) };
}

/** Cap of one list tile type at a span in one layout. */
export function spanCap(type, which, cols, rows) {
  if (type === "Works" || type === "Posts") return listCap(type, which, cols, rows);
  if (type === "Watching" || type === "Reading") return posterCap(which, cols, rows);
  if (type === "Photos") return photoCap(which, cols, rows);
  return undefined;
}

export const TYPES = ["Works", "Posts", "Watching", "Reading", "Photos"];
/** Table key of a span: "7x2", "5x1.5". */
export const spanKey = (cols, rows) => `${cols}x${rows}`;

/** The whole table: type -> layout -> "colsxrows" -> cap. */
export function buildTable() {
  const out = {};
  for (const type of TYPES) {
    out[type] = {};
    for (const which of ["desktop", "phone"]) {
      const t = {};
      for (let cols = 1; cols <= GRID_COLS[which]; cols++)
        for (let h = 1; h <= MAX_ROWS * 2; h++) t[spanKey(cols, h / 2)] = spanCap(type, which, cols, h / 2);
      out[type][which] = t;
    }
  }
  return out;
}

/** JSON text: one line per span, so a diff shows which caps changed. */
export function tableText(table = buildTable()) {
  const lines = ["{"];
  const types = Object.keys(table);
  types.forEach((type, ti) => {
    lines.push(`  ${JSON.stringify(type)}: {`);
    const ls = Object.keys(table[type]);
    ls.forEach((which, wi) => {
      lines.push(`    ${JSON.stringify(which)}: {`);
      const keys = Object.keys(table[type][which]);
      keys.forEach((k, ki) => lines.push(`      ${JSON.stringify(k)}: ${JSON.stringify(table[type][which][k])}${ki < keys.length - 1 ? "," : ""}`));
      lines.push(`    }${wi < ls.length - 1 ? "," : ""}`);
    });
    lines.push(`  }${ti < types.length - 1 ? "," : ""}`);
  });
  lines.push("}");
  return lines.join("\n") + "\n";
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const text = tableText();
  if (process.argv.includes("--write")) {
    writeFileSync(OUT, text);
    console.log(`wrote ${fileURLToPath(OUT)}`);
  } else {
    let same = false;
    try { same = readFileSync(OUT, "utf8") === text; } catch {}
    console.log(same ? "spancaps.json is up to date" : "spancaps.json differs: run with --write");
    process.exit(same ? 0 : 1);
  }
}
