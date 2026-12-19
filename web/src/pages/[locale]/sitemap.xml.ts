import type { APIRoute } from "astro";
import { loadAll } from "../../lib/pb";
import { langSitemap } from "../../lib/sitemap";
import { textResponse } from "../../lib/feeds";
import { allLocaleRoutes } from "../../i18n/routes";
import type { Language } from "../../i18n/languages";

/** /<prefix>/sitemap.xml for every enabled non-default language (i18n/routes.ts). */
export async function getStaticPaths() {
  return allLocaleRoutes(await loadAll());
}

export const GET: APIRoute = async ({ props }) =>
  textResponse(langSitemap(await loadAll(), (props as { language: Language }).language.id), "application/xml");
