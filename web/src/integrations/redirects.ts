/**
 * Astro integration (Task 8): writes dist/_redirects =
 *   the lines kept from hugo_between (redirects.hugo.txt, copied verbatim)
 *   + one line per record in the `redirects` collection
 *   + /cited-by 302 to openalex.json citing_url (2026-12-18), when the feed has it.
 * A collection rule whose source already has a rule above is skipped: the
 * first matching rule wins on Cloudflare, so a duplicate would be dead.
 *
 * A language that is off (i18n/languages.ts; Burmese: settings "Show the Burmese site",
 * decisions.md 2026-12-03) and has records gets a block that starts with its off-mark
 * "# lang off: <id>". The build never wrote its
 * pages (localisation R5). Each of its URLs answers 302 (not 301: the language comes
 * back) to its English page: a post's English original, else the same path without the
 * prefix when the build has it, else "/". A final `/<prefix>/* /:splat` rule sends any
 * other URL to the same path without the prefix.
 */
import type { AstroIntegration } from "astro";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { defaultLanguage, langOffMark, languages, offLanguages, type Language } from "../i18n/languages";
import { loadAll, type Site } from "../lib/pb";
import { citingUrl } from "../lib/works";
import { CITED_BY_PATH } from "../lib/tile-options";

const BASE = fileURLToPath(new URL("./redirects.hugo.txt", import.meta.url));

/** Source paths of existing rules, with a trailing `*` splat made explicit. */
function sources(text: string): string[] {
  return text.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#")).map((l) => l.split(/\s+/)[0]);
}

function covered(from: string, srcs: string[]): boolean {
  return srcs.some((s) => s === from || (s.endsWith("*") && from.startsWith(s.slice(0, -1))));
}

export function buildRedirects(base: string, records: { from: string; to: string; code: number }[]): string {
  const srcs = sources(base);
  const extra: string[] = [];
  for (const r of records) {
    if (!r.from || !r.to) continue;
    if (/\s/.test(r.from) || /\s/.test(r.to)) throw new Error(`redirect with a space: ${r.from} -> ${r.to}`);
    if (covered(r.from, srcs)) continue;
    srcs.push(r.from);
    extra.push(`${r.from} ${r.to} ${r.code || 301}`);
  }
  return `${base.trimEnd()}\n\n# From the redirects collection (PocketBase).\n${extra.join("\n")}\n`;
}

/** Paths every prefixed language has without a record (the fixed routes under pages/[locale]/). */
const FIXED = ["", "works/", "posts/", "general/", "404.html", "sitemap.xml"];

/** Does this language have records (posts or pages)? Only those get off rules (R12). */
export function hasRecords(site: Pick<Site, "posts" | "pages">, id: string): boolean {
  return [...site.posts, ...site.pages].some((p) => p.lang === id);
}

/**
 * The 302 block for one language that is off (localisation S2). `built(path)` says whether
 * the build has that path (a file, or a folder with index.html). Each URL of the language
 * goes to its default-language page: a post's original (translation_of), else the same
 * path without the prefix when the build has it, else "/". 302, not 301: the language
 * comes back.
 */
export function langOffRules(site: Pick<Site, "posts" | "pages">, lang: Language, def: Language,
  built: (path: string) => boolean): string {
  const p = `/${lang.prefix}`;
  const targets = new Map<string, string>();
  const strip = (url: string) => {
    const to = "/" + url.slice(p.length + 1);
    return built(to) ? to : "/";
  };
  for (const u of FIXED) targets.set(`${p}/${u}`, strip(`${p}/${u}`));
  const mine = (r: { lang?: string; url?: string }) => r.lang === lang.id && !!r.url?.startsWith(`${p}/`);
  for (const r of site.pages) if (mine(r)) targets.set(r.url, strip(r.url));
  for (const r of site.posts) {
    if (!mine(r)) continue;
    const orig = r.translation_of ? site.posts.find((x) => x.id === r.translation_of && !x.private && x.url) : undefined;
    targets.set(r.url, orig && built(orig.url) ? orig.url : strip(r.url));
  }
  const lines = [...targets].map(([from, to]) => `${from} ${to} 302`);
  return [
    langOffMark(lang.id),
    `# The ${lang.name} site is off (settings: Show the ${lang.name} site). Each ${p}/ URL goes to its ${def.name} page.`,
    ...lines,
    `${p} / 302`,
    // Cloudflare Workers can match this splat before the exact lines above (seen 2026-12-03:
    // every /mm/ URL went to /). Sending the rest of the path keeps it right either way.
    `${p}/* /:splat 302`,
  ].join("\n") + "\n";
}

/** The Burmese block (tests and callers from before the registry). */
export function burmeseOffRules(site: Pick<Site, "posts" | "pages">, built: (path: string) => boolean): string {
  const all = languages({});
  return langOffRules(site, all.find((l) => l.id === "mm")!, all.find((l) => l.default)!, built);
}

/** Off blocks for every language that is off and has records, in registry order. */
export function offBlocks(site: Pick<Site, "posts" | "pages" | "settings">, built: (path: string) => boolean): { ids: string[]; text: string } {
  const def = defaultLanguage(site.settings);
  const off = offLanguages(site.settings).filter((l) => hasRecords(site, l.id));
  return { ids: off.map((l) => l.id), text: off.map((l) => `\n${langOffRules(site, l, def, built)}`).join("") };
}

/** Does the build folder have this URL path? */
function builtIn(root: string): (path: string) => boolean {
  return (p: string) => {
    let rel: string;
    try { rel = decodeURIComponent(p).replace(/^\//, ""); } catch { return false; }
    const f = join(root, rel);
    return (existsSync(f) && !f.endsWith("/")) || existsSync(join(f, "index.html"));
  };
}

export default function redirects(): AstroIntegration {
  return {
    name: "htb-redirects",
    hooks: {
      "astro:build:done": async ({ dir, logger }) => {
        const site = await loadAll();
        // /cited-by -> the OpenAlex list of works citing the owner (openalex.json citing_url, 2026-12-18),
        // after the collection: an owner rule for the same path wins
        const cited = citingUrl(site);
        const records = cited ? [...site.redirects, { from: CITED_BY_PATH, to: cited, code: 302 }] : site.redirects;
        let text = buildRedirects(readFileSync(BASE, "utf-8"), records);
        const root = fileURLToPath(dir);
        const off = offBlocks(site, builtIn(root));
        for (const id of off.ids) {
          // R5: an off language is not built; a folder here means a route forgot the switch
          if (existsSync(join(root, id))) throw new Error(`language ${id} is off, but the build wrote /${id}/`);
          logger.info(`${id} off: its URLs answer 302 to ${defaultLanguage(site.settings).name} pages`);
        }
        text += off.text;
        writeFileSync(new URL("_redirects", dir), text);
        logger.info(`_redirects: ${text.split("\n").filter((l) => l && !l.startsWith("#")).length} rules`);
      },
    },
  };
}
