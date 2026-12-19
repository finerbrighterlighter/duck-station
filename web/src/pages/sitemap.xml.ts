import type { APIRoute } from "astro";
import { loadAll } from "../lib/pb";
import { prefixedOn } from "../i18n/routes";
import { sitemapIndex } from "../lib/sitemap";
import { textResponse } from "../lib/feeds";

export const GET: APIRoute = async () => textResponse(sitemapIndex(prefixedOn(await loadAll()).map((l) => l.prefix)), "application/xml");
