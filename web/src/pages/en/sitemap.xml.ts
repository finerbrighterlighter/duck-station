import type { APIRoute } from "astro";
import { loadAll } from "../../lib/pb";
import { langSitemap } from "../../lib/sitemap";
import { textResponse } from "../../lib/feeds";
import { exhibitionShipped } from "../../lib/exhibition-copy";

export const GET: APIRoute = async () => textResponse(langSitemap(await loadAll(), "en", { exhibition: exhibitionShipped() }), "application/xml");
