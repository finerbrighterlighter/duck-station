/**
 * Routes under pages/[locale]/ (localisation S2, S5, R5): a language that is off is NOT built
 * (before 2026-12-04 the build wrote /mm/ and then deleted it), and a page without a
 * translation is not built in that language (L4; i18n/versions.ts hasPage).
 *
 * Each route there is thin: it renders the page type's template (src/templates/) with the
 * language's registry entry from the live settings, for every enabled non-default language
 * that has the page. Adding a language needs no code (settings entry + <id>.json catalog).
 */
import type { Site } from "../lib/pb";
import { languages, type Language } from "./languages";
import { languagesWith } from "./versions";

type Paths = { params: { locale: string }; props: { language: Language } }[];

/** Enabled non-default languages (those with a URL prefix). */
export function prefixedOn(site: Pick<Site, "settings">): Language[] {
  return languages(site.settings).filter((l) => !l.default && l.enabled);
}

/** getStaticPaths for the template of default-language `path` ("/about/"): every language that has it. */
export function routesFor(site: Pick<Site, "settings" | "pages" | "posts">, path: string): Paths {
  return languagesWith(site, path).map((l) => ({ params: { locale: l.prefix }, props: { language: l } }));
}

/** getStaticPaths for a route every enabled prefixed language has (the sitemap). */
export function allLocaleRoutes(site: Pick<Site, "settings">): Paths {
  return prefixedOn(site).map((l) => ({ params: { locale: l.prefix }, props: { language: l } }));
}
