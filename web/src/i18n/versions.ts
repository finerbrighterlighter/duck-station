/**
 * Which pages each language has, and the language versions of one page (localisation S5:
 * L4, L11, R5). The routes (pages/[locale]/), Base's hreflang links, the Bar, the Footer and
 * the sitemaps all ask here, so they agree.
 *
 * A page of the default language is addressed by its path ("/about/"). Another language's
 * copy lives at the same path under its prefix ("/mm/about/", twinUrl). Rules (L4: a page
 * without a translation is not built in that language):
 *   - a language that is off has no pages (R5);
 *   - the default language has "/" and every page with a `pages` record (all of them);
 *   - another language has a `pages` page ("/", "/about/", "/blood/", "/general/", a
 *     document, "/works/") when a `pages` record of that language sits at its twin URL;
 *   - "/posts/" when it has a listed post (or a `pages` record there);
 *   - "/404.html": always (the nearest 404 of its prefix).
 * Posts are versions of each other through `translation_of` (L11), not through the URL rule.
 *
 * `settings` is the live registry (lib/pb Site.settings), never the built-in defaults.
 */
import type { Post, Site } from "../lib/pb";
import { enabledLanguages, languages, prefixPath, underPrefix, type Language } from "./languages";

export interface Version { lang: Language; href: string }

type SiteLike = Pick<Site, "settings" | "pages" | "posts">;

/** The URL of `path` (a default-language path) in language `l`: "/about/" -> "/mm/about/". */
export function twinUrl(path: string, l: Pick<Language, "prefix">): string {
  return l.prefix ? `/${l.prefix}${path}` : path;
}

/** The default-language path of a URL: "/mm/about/" -> "/about/"; a default URL stays. */
export function basePath(settings: Site["settings"], url: string): string {
  const l = underPrefix(settings, url);
  return l ? url.slice(l.prefix.length + 1) || "/" : url;
}

/** Listed (not private) posts of one language. */
function listedIn(site: SiteLike, id: string): Post[] {
  return site.posts.filter((p) => p.lang === id && !p.private);
}

/** Default-language paths with a page template (src/templates/; the routes build only these). */
export const TEMPLATE_PATHS: ReadonlySet<string> = new Set(["/", "/about/", "/blood/", "/general/", "/posts/", "/works/"]);
const DOC = /^\/general\/[^/]+\/$/;

/**
 * Does language `l` have the page at default-language `path`? (See the module comment.) Only
 * paths with a template count, plus protected documents: a `pages` record anywhere else (a
 * Burmese credits record, say) builds no page, so nothing may link to it.
 */
export function hasPage(site: SiteLike, l: Language, path: string): boolean {
  if (!l.enabled) return false;
  if (path === "/404.html") return true;
  const url = twinUrl(path, l);
  const record = site.pages.find((p) => p.url === url && (l.default || p.lang === l.id));
  if (DOC.test(path)) return record?.data?.layout === "protected-document";
  if (!TEMPLATE_PATHS.has(path)) return false;
  if (l.default) return true; // the default routes always build these
  if (record) return true;
  return path === "/posts/" && listedIn(site, l.id).length > 0;
}

/** The URL a link to `path` takes on a page in `l`: its own copy when it has one, else the default page. */
export function localUrl(site: SiteLike, l: Language, path: string): { href: string; own: boolean } {
  return hasPage(site, l, path) ? { href: twinUrl(path, l), own: true } : { href: path, own: l.default === true };
}

/** Enabled languages, other than the default, that have `path` (the routes of pages/[locale]/). */
export function languagesWith(site: SiteLike, path: string): Language[] {
  return languages(site.settings).filter((l) => !l.default && hasPage(site, l, path));
}

/** Every enabled language's version of the page at default-language `path`, registry order. */
export function pageVersions(site: SiteLike, path: string): Version[] {
  return enabledLanguages(site.settings).filter((l) => hasPage(site, l, path)).map((l) => ({ lang: l, href: twinUrl(path, l) }));
}

/** The language versions of a post: its original and the original's translations (translation_of), public only, of enabled languages. */
export function postVersions(site: SiteLike, post: Post): Version[] {
  const pub = site.posts.filter((p) => !p.private);
  const root = post.translation_of ? pub.find((p) => p.id === post.translation_of) ?? post : post;
  const group = [root, ...pub.filter((p) => p.translation_of === root.id && p.id !== root.id)];
  if (post.private) return [];
  const out: Version[] = [];
  for (const l of enabledLanguages(site.settings)) {
    const p = group.find((x) => x.lang === l.id);
    if (p) out.push({ lang: l, href: p.url });
  }
  return out;
}

/** The home URL of a language when it has a home, else the default home ("/"). */
export function homeOf(site: SiteLike, l: Language): string {
  return hasPage(site, l, "/") ? prefixPath(l) : "/";
}

/** A test "does this URL exist in language `l`?" for lib/text-tile.ts localHref (Text tile links). */
export function existsIn(site: SiteLike, l: Language): (url: string) => boolean {
  return (url) => hasPage(site, l, basePath(site.settings, url));
}
