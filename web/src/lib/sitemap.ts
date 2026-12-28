/** Sitemaps (Task 8): /sitemap.xml is an index of /en/sitemap.xml and /mm/sitemap.xml, as on Hugo. */
import type { Site } from "./pb";
import { language } from "../i18n/languages";
import { basePath, hasPage, pageVersions, postVersions, twinUrl, type Version } from "../i18n/versions";
import { abs, publicPages, publicPosts, publicWorks, xmlEscape } from "./feeds";
import { EXHIBITION_PATH } from "./exhibition";

interface Entry { loc: string; lastmod: string | null; alt?: { lang: string; href: string }[] }


function urlset(entries: Entry[]): string {
  const rows = entries.map((e) => {
    const parts = [`<url><loc>${xmlEscape(abs(e.loc))}</loc>`];
    if (e.lastmod) parts.push(`<lastmod>${e.lastmod}</lastmod>`);
    for (const a of e.alt ?? []) {
      parts.push(`<xhtml:link rel="alternate" hreflang="${a.lang}" href="${xmlEscape(abs(a.href))}"/>`);
    }
    parts.push("</url>");
    return parts.join("");
  });
  return `<?xml version="1.0" encoding="utf-8" standalone="yes"?>\n`
    + `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n`
    + rows.join("\n") + "\n</urlset>\n";
}

/** hreflang alternates of an entry: every enabled version plus x-default, when it has another version (localisation S5). */
function alternates(vs: Version[]): Entry["alt"] {
  if (vs.length < 2) return undefined; // no other language's page to point at
  const out = vs.map((v) => ({ lang: v.lang.hreflang, href: v.href }));
  const main = vs.find((v) => v.lang.default);
  if (main) out.push({ lang: "x-default", href: main.href });
  return out;
}

/**
 * One language's sitemap (/en/sitemap.xml for the default language, /<prefix>/sitemap.xml for
 * the others): its home, its `pages` records, the works (default language only: they are English,
 * R13) and its public posts, each with its language versions (i18n/versions.ts).
 * `exhibition`: the tree has the /exhibition/ copy (lib/exhibition.ts exhibitionShipped; a public
 * clone has none); the default language then lists it, English only, without alternates.
 */
export function langSitemap(site: Site, lang: string, opts: { exhibition?: boolean } = {}): string {
  const l = language(site.settings, lang);
  const main = l?.default === true;
  const entries: Entry[] = [];
  const seen = new Set<string>();
  const add = (e: Entry) => {
    if (!seen.has(e.loc)) { seen.add(e.loc); entries.push(e); }
  };
  const pageAlt = (url: string) => alternates(pageVersions(site, basePath(site.settings, url)));
  if (main) add({ loc: "/", lastmod: null, alt: pageAlt("/") });
  // a record builds a page only where a template is (i18n/versions.ts hasPage); the default
  // language keeps every public record, as before (its other pages have their own routes)
  for (const p of publicPages(site, lang)) {
    if (!main && l && !hasPage(site, l, basePath(site.settings, p.url))) continue;
    add({ loc: p.url, lastmod: p.published_at, alt: pageAlt(p.url) });
  }
  // another language's posts list has no record: it is built when the language has a public post
  if (!main && l && hasPage(site, l, "/posts/")) add({ loc: twinUrl("/posts/", l), lastmod: null, alt: pageAlt("/posts/") });
  // pages with no `pages` record: /house-style/ (2026-12-07, English only, code in pages/house-style.astro)
  if (main) add({ loc: "/house-style/", lastmod: null });
  // the duck_exhibition exhibition (2026-12-09, decisions.md "Exhibition data and switches")
  if (main && opts.exhibition) add({ loc: EXHIBITION_PATH, lastmod: null });
  if (main) for (const w of publicWorks(site)) add({ loc: w.url, lastmod: w.published_at });
  for (const p of publicPosts(site, lang)) add({ loc: p.url, lastmod: p.published_at, alt: alternates(postVersions(site, p)) });
  return urlset(entries);
}

/**
 * The index lists /en/sitemap.xml and /<prefix>/sitemap.xml for every enabled prefixed
 * language, in registry order (i18n/languages.ts; pages/[locale]/sitemap.xml.ts writes them).
 * `prefixes` defaults to Burmese on (as before the registry).
 */
export function sitemapIndex(prefixes: string[] | boolean = ["mm"]): string {
  const list = prefixes === true ? ["mm"] : prefixes === false ? [] : prefixes;
  return `<?xml version="1.0" encoding="utf-8" standalone="yes"?>\n`
    + `<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">`
    + `<sitemap><loc>${abs("/en/sitemap.xml")}</loc></sitemap>`
    + list.map((p) => `<sitemap><loc>${abs(`/${p}/sitemap.xml`)}</loc></sitemap>`).join("")
    + `</sitemapindex>\n`;
}
