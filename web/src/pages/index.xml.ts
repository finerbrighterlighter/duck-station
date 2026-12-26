/**
 * /index.xml: the works feed, as Hugo's was (crossover plan R3): "Htun Teza: works", the
 * rendered work types only (lib/works.ts isPaper), item GUIDs = work page permalinks.
 * Posts and the other works are in /feed.xml (lib/rss.ts).
 */
import type { APIRoute } from "astro";
import { loadAll } from "../lib/pb";
import { publicWorks, textResponse } from "../lib/feeds";
import { WORKS_FEED_TITLE, newestFirst, rssXml, workItem } from "../lib/rss";
import { isPaper } from "../lib/works";
import OWNER from "../lib/owner.json";

export const GET: APIRoute = async () => {
  const site = await loadAll();
  const items = (await Promise.all(publicWorks(site).filter(isPaper).map(workItem))).sort(newestFirst);
  return textResponse(rssXml({
    title: WORKS_FEED_TITLE, link: "/works/", description: `Publications by ${OWNER.name}`, self: "/index.xml", items,
  }), "application/rss+xml");
};
