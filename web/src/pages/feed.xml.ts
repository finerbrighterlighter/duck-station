/**
 * /feed.xml: the full feed (crossover plan R3): public English posts and every work, newest
 * first. Base.astro links it in the head. The works-only /index.xml stays for Hugo's subscribers.
 */
import type { APIRoute } from "astro";
import { loadAll } from "../lib/pb";
import { SITE_DESCRIPTION, publicPosts, publicWorks, textResponse } from "../lib/feeds";
import { FULL_FEED_TITLE, newestFirst, postItem, rssXml, workItem } from "../lib/rss";

export const GET: APIRoute = async () => {
  const site = await loadAll();
  const items = [
    ...publicPosts(site, "en").map(postItem),
    ...(await Promise.all(publicWorks(site).map(workItem))),
  ].sort(newestFirst);
  return textResponse(rssXml({
    title: FULL_FEED_TITLE, link: "/", description: SITE_DESCRIPTION, self: "/feed.xml", items,
  }), "application/rss+xml");
};
