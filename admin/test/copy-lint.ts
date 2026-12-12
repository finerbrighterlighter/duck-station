/**
 * Admin copy extractor (docs/admin-glossary.md, section 6.3). Regex based: the
 * TypeScript 7 in admin/ has no stable parser API. It finds the user-facing text of admin/src,
 * the admin-shown fields of web/src/components/tiles/registry.json (`label`, `help`, option
 * `label` and `help`; never `defaultLabel`, which visitors see) and the `label`/`help` fields and
 * the value errors of web/src/lib/tile-options.ts.
 *
 * Each string has a `kind`, which sets the limits in copy-lint.test.ts:
 *   label   label=, label:, registry labels                                    (4 words; an example in brackets at the end is free)
 *   aria    aria-label (free length; glossary only)
 *   hint    hint=, hint:, title= (tooltips), registry and tile-options help    (15 words, 2 short sentences)
 *   help    the text inside <Help>…</Help>                                     (3 sentences)
 *   toast   the first argument of toast()                                      (10 words, without ${…})
 *   prose   every other string that reads as a sentence (JSX text, errors, confirm(), returned text)
 *
 *   node --experimental-strip-types admin/test/copy-lint.ts            counts per screen
 *   node --experimental-strip-types admin/test/copy-lint.ts --list     every string
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export type Kind = "label" | "aria" | "hint" | "help" | "toast" | "prose";
export type Copy = { file: string; line: number; kind: Kind; text: string };

// a string, not new URL(): under jsdom the URL class is not Node's, and fileURLToPath refuses it
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export const SRC = join(ROOT, "admin/src");
export const REGISTRY = join(ROOT, "web/src/components/tiles/registry.json");
export const TILE_OPTIONS = join(ROOT, "web/src/lib/tile-options.ts");

/** `${x}` → `{x}`; JS escapes and the HTML entities the admin uses → characters. */
function clean(s: string): string {
  return s
    .replace(/\$\{[^{}]*(\{[^{}]*\}[^{}]*)*\}/g, "{x}")
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\(["'`\\])/g, "$1")
    .replace(/\\n/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

/** Blank out comments (keeps line numbers and string contents). */
function stripComments(src: string): string {
  let out = "";
  let i = 0;
  let quote: string | null = null;
  while (i < src.length) {
    const c = src[i];
    const n = src[i + 1];
    if (quote) {
      out += c;
      if (c === "\\") { out += n ?? ""; i += 2; continue; }
      if (c === quote || (c === "\n" && quote !== "`")) quote = null;
      i++;
      continue;
    }
    if (c === "/" && n === "*") {
      const end = src.indexOf("*/", i + 2);
      const stop = end < 0 ? src.length : end + 2;
      out += src.slice(i, stop).replace(/[^\n]/g, " ");
      i = stop;
      continue;
    }
    if (c === "/" && n === "/" && !/[:\w"']/.test(src[i - 1] ?? "")) {
      const end = src.indexOf("\n", i);
      const stop = end < 0 ? src.length : end;
      out += " ".repeat(stop - i);
      i = stop;
      continue;
    }
    // {/* JSX comment */} is handled by the block rule; a regex literal is rare enough here
    if (c === '"' || c === "'" || c === "`") quote = c;
    out += c;
    i++;
  }
  return out;
}

const STR = String.raw`"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|` + "`((?:[^`\\\\]|\\\\.)*)`";
const lineOf = (src: string, at: number) => src.slice(0, at).split("\n").length;

/** A plain string literal that reads as text for a person (not a class list, key or path). */
export function looksLikeProse(s: string): boolean {
  if (!/[A-Za-z]{2}/.test(s)) return false;
  if (/^[\w./#:-]+$/.test(s)) return false; // one token: key, class, path, URL
  if (/=>|&&|\|\||===|\bconst\b|\breturn\b|;\s*$|^\s*[.#][\w-]+\s*\{/.test(s)) return false;
  if (/^(?:[a-z][\w-]*)(?: [a-z][\w-]*)*$/.test(s) && !/\s/.test(s.trim().slice(0, 1))) {
    // all lower-case words without punctuation: a class list or an internal value
    return false;
  }
  if (/^\s*(?:https?:|mailto:|\/[\w/-]*\s*$)/.test(s)) return false;
  return /^[A-Z“"({+✓🔒←→↑↓·…]|[.?!:,…]/.test(s.trim());
}

function scanTs(file: string, rel: string, out: Copy[]): void {
  const raw = readFileSync(file, "utf8");
  const src = stripComments(raw);
  const seen = new Set<number>();
  const add = (at: number, kind: Kind, text: string) => {
    if (seen.has(at)) return;
    const t = clean(text);
    if (!t || !/[A-Za-z]/.test(t)) return;
    seen.add(at);
    out.push({ file: rel, line: lineOf(src, at), kind, text: t });
  };
  const val = (m: RegExpExecArray, from: number) => m[from] ?? m[from + 1] ?? m[from + 2] ?? "";
  // attributes: label="…", hint={`…`}, aria-label={"…"}
  const attr = new RegExp(String.raw`\b(label|hint|title|placeholder|aria-label|note|ariaLabel|confirmLabel|emptyText|empty)=\{?\s*(?:${STR})`, "g");
  for (let m; (m = attr.exec(src)); ) {
    const k = m[1];
    const kind: Kind = k === "hint" || k === "note" || k === "title" ? "hint" : k === "aria-label" || k === "ariaLabel" ? "aria" : k === "placeholder" ? "prose" : "label";
    add(m.index + m[0].length - val(m, 2).length - 1, kind, val(m, 2));
  }
  // object fields: label: "…", hint: `…`
  const prop = new RegExp(String.raw`\b(label|hint|help|title|placeholder|text|note|confirm|empty)\s*:\s*(?:${STR})`, "g");
  for (let m; (m = prop.exec(src)); ) {
    const k = m[1];
    const v = val(m, 2);
    const kind: Kind = k === "label" ? "label" : k === "hint" || k === "help" || k === "note" ? "hint" : "prose";
    if (k === "label" || k === "hint" || k === "help" || looksLikeProse(v)) add(m.index + m[0].length - v.length - 1, kind, v);
  }
  // calls
  const call = new RegExp(String.raw`\b(toast|confirm|window\.confirm|setError|setNote|setMsg|Error|fail)\(\s*(?:${STR})`, "g");
  for (let m; (m = call.exec(src)); ) {
    const v = val(m, 2);
    add(m.index + m[0].length - v.length - 1, m[1] === "toast" ? "toast" : "prose", v);
  }
  // <Help …>text</Help>: the whole block, tags and {…} removed
  for (let m, re = /<Help\b[^>]*>([\s\S]*?)<\/Help>/g; (m = re.exec(src)); ) {
    const inner = m[1].replace(/\{"\s*"\}/g, " ").replace(/<[^>]+>/g, " ");
    let flat = inner;
    for (let prev = ""; prev !== flat; ) { prev = flat; flat = flat.replace(/\{[^{}]*\}/g, "\u0001"); }
    flat = flat.replace(/\u0001/g, "{x}");
    add(m.index + m[0].indexOf(">") + 1, "help", flat);
  }
  // JSX text between tags
  if (file.endsWith(".tsx")) {
    for (let m, re = />([^<>{}]*[A-Za-z]{2}[^<>{}]*)</g; (m = re.exec(src)); ) {
      const t = m[1];
      if (/[=;()]|&&|\|\||\bconst\b|\breturn\b|^\s*[\w.]+\s*$/.test(t) && !/[.?!:]\s*$/.test(t)) continue;
      if (!/\s|^[A-Z]/.test(t.trim())) continue;
      add(m.index + 1, "prose", t);
    }
  }
  // any other string that reads as text
  for (let m, re = new RegExp(STR, "g"); (m = re.exec(src)); ) {
    const v = val(m, 1);
    if (v.length > 2 && looksLikeProse(v) && /\s/.test(v)) add(m.index + 1, "prose", v);
  }
}

function scanRegistry(out: Copy[]): void {
  const rel = relative(ROOT, REGISTRY);
  const reg = JSON.parse(readFileSync(REGISTRY, "utf8")) as Record<string, { label?: string; schema?: Array<Record<string, unknown>> }>;
  for (const [type, t] of Object.entries(reg)) {
    const at = `${type}`;
    if (t.label) out.push({ file: rel, line: 0, kind: "label", text: t.label, ...({ where: at } as object) });
    for (const o of t.schema ?? []) {
      const key = `${type}.${String(o.key)}`;
      if (typeof o.label === "string") out.push({ file: rel, line: 0, kind: "label", text: o.label, ...({ where: key } as object) });
      if (typeof o.help === "string") out.push({ file: rel, line: 0, kind: "hint", text: o.help, ...({ where: key } as object) });
      for (const c of (o.options as Array<Record<string, string>> | undefined) ?? []) {
        if (c.label) out.push({ file: rel, line: 0, kind: "label", text: c.label, ...({ where: `${key}=${c.value}` } as object) });
        if (c.help) out.push({ file: rel, line: 0, kind: "hint", text: c.help, ...({ where: `${key}=${c.value}` } as object) });
      }
    }
  }
}

function scanTileOptions(out: Copy[]): void {
  const rel = relative(ROOT, TILE_OPTIONS);
  const src = stripComments(readFileSync(TILE_OPTIONS, "utf8"));
  for (let m, re = new RegExp(String.raw`\b(label|help)\s*:\s*(?:${STR})`, "g"); (m = re.exec(src)); ) {
    const v = clean(m[2] ?? m[3] ?? m[4] ?? "");
    if (/[A-Za-z]/.test(v)) out.push({ file: rel, line: lineOf(src, m.index), kind: m[1] === "label" ? "label" : "hint", text: v });
  }
  // the value errors the admin shows (valueError, scheduleError)
  for (const fn of ["valueError", "scheduleError"]) {
    const start = src.indexOf(`function ${fn}(`);
    if (start < 0) continue;
    let depth = 0;
    let i = src.indexOf("{", src.indexOf(")", start));
    const from = i;
    for (; i < src.length; i++) {
      if (src[i] === "{") depth++;
      else if (src[i] === "}" && --depth === 0) break;
    }
    const body = src.slice(from, i);
    for (let m, re = /`((?:[^`\\]|\\.)*)`/g; (m = re.exec(body)); ) {
      const v = clean(m[1]);
      if (/[a-z]{2} [a-z]/.test(v)) out.push({ file: rel, line: lineOf(src, from + m.index), kind: "prose", text: v });
    }
  }
}

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(f) && !/\.d\.ts$/.test(f) ? [p] : [];
  });
}

export function extract(): Copy[] {
  const out: Copy[] = [];
  for (const f of walk(SRC).sort()) scanTs(f, relative(ROOT, f), out);
  scanRegistry(out);
  scanTileOptions(out);
  return out;
}

/** Words: tokens with a letter or a digit; a {placeholder} is 1 word. */
export const words = (s: string) => s.split(/\s+/).filter((w) => /[\p{L}\p{N}{]/u.test(w)).length;

/** Sentences: ends at . ? ! followed by a space and a capital (or the end); "e.g.", "0.5", "…" do not end one. */
export function sentences(s: string): number {
  const t = s.replace(/\b(e\.g|i\.e|etc|vs|approx)\./gi, "$1").replace(/(\d)\.(\d)/g, "$1$2").trim();
  if (!t) return 0;
  const parts = t.split(/(?<=[.?!])\s+(?=[A-Z“"({0-9])/);
  return parts.filter((p) => /[A-Za-z]/.test(p)).length;
}

/** Screen of a file, for the counts. */
export function screenOf(file: string): string {
  if (file.includes("registry.json") || file.includes("tile-options")) return "Tile registry and options";
  const m = file.match(/admin\/src\/screens\/(\w+)\//);
  if (m) return m[1] === "Home" ? "Board and tile settings" : m[1] === "Text" ? "Advanced" : m[1];
  if (/Login|pb\.ts|session\.ts/.test(file)) return "Login and session";
  if (/writing\//.test(file)) return "Posts";
  if (/media\//.test(file)) return "Media";
  if (/station\.ts/.test(file)) return "Station";
  return "Shared";
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const all = extract();
  if (process.argv.includes("--list")) {
    for (const c of all) console.log(`${c.file}:${c.line} [${c.kind}] ${c.text}`);
  } else {
    const by = new Map<string, { n: number; w: number; long: number }>();
    for (const c of all) {
      const s = screenOf(c.file);
      const e = by.get(s) ?? { n: 0, w: 0, long: 0 };
      e.n++;
      e.w += words(c.text);
      if (words(c.text) > 15) e.long++;
      by.set(s, e);
    }
    let n = 0, w = 0, long = 0;
    for (const [s, e] of [...by].sort((a, b) => b[1].w - a[1].w)) {
      console.log(`${s.padEnd(28)} ${String(e.n).padStart(5)} strings ${String(e.w).padStart(6)} words ${String(e.long).padStart(4)} over 15`);
      n += e.n; w += e.w; long += e.long;
    }
    console.log(`${"Total".padEnd(28)} ${String(n).padStart(5)} strings ${String(w).padStart(6)} words ${String(long).padStart(4)} over 15`);
  }
}
