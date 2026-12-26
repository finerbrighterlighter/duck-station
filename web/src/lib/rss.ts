/**
 * RSS items and the channel wrapper for the two feeds (crossover plan R3, 2026-12-05):
 *   /index.xml  works only, as Hugo's feed was ("Htun Teza: works"; the rendered types,
 *               isPaper), so its subscribers get no flood at the switch. Item GUIDs and
 *               links are the work page permalinks, as on Hugo.
 *   /feed.xml   the full feed: public English posts and every work, newest first.
 * A work item carries its venue, year, abstract and links (Hugo's layout); a post item its summary.
 */
import type { Post, Work } from "./pb";
import { SITE_TITLE, abs, rfc822, xmlEscape } from "./feeds";
import { plainText, renderMarkdown } from "./render-md";
import { doiOf, pubmedHref } from "./works";
import { FEED_PLURAL } from "./work-types";

export interface Item {
  title: string;
  url: string;
  date: string | null;
  description: string;
  html: string;
  category: string;
  doi?: string;
}

/** Hugo's category names (hugo_between i18n type_*). */
export function workCategory(w: Work): string {
  if (w.type === "conference") {
    if (w.subtype === "conference-speaking") return "Talks";
    if (w.subtype === "conference-poster") return "Posters";
    return "Conference proceedings";
  }
  return (FEED_PLURAL as Record<string, string>)[w.type] ?? w.type;
}

export async function workItem(w: Work): Promise<Item> {
  const links: string[] = [];
  const doi = doiOf(w);
  const pubmed = pubmedHref(w);
  if (doi) links.push(`<a href="https://doi.org/${xmlEscape(doi)}">doi:${xmlEscape(doi)}</a>`);
  if (pubmed) links.push(`<a href="${xmlEscape(pubmed)}">pubmed</a>`);
  for (const s of w.sources ?? []) {
    if (!s.url || s.url.startsWith("https://doi.org/")) continue;
    const u = s.url.startsWith("/") ? abs(encodeURI(s.url)) : s.url;
    links.push(`<a href="${xmlEscape(u)}">${xmlEscape(s.text)}</a>`);
  }
  const head = [w.venue ? `<em>${xmlEscape(w.venue)}</em>` : "", (w.date ?? "").slice(0, 4)].filter(Boolean).join(", ");
  const html = `<p>${head}</p>${await renderMarkdown(w.abstract)}${links.length ? `<p>${links.join(" &middot; ")}</p>` : ""}`;
  const plain = `${w.venue ? `${w.venue}, ` : ""}${(w.date ?? "").slice(0, 4)}. ${plainText(w.abstract)}`.trim();
  return { title: w.title, url: w.url, date: w.date, description: plain.slice(0, 500), html,
    category: workCategory(w), doi: doi || undefined };
}

export function postItem(p: Post): Item {
  return {
    title: p.title, url: p.url, date: p.date, description: plainText(p.summary),
    html: p.summary ? `<p>${xmlEscape(plainText(p.summary))}</p>` : "", category: "Posts",
  };
}

export const newestFirst = (a: Item, b: Item) => (b.date ?? "").localeCompare(a.date ?? "");

/** One RSS 2.0 document. `self` is the feed's own path, `link` the page it stands for. */
export function rssXml(o: { title: string; link: string; description: string; self: string; items: Item[] }): string {
  const body = o.items.map((i) => [
    "    <item>",
    `      <title>${xmlEscape(i.title)}</title>`,
    `      <link>${xmlEscape(abs(i.url))}</link>`,
    `      <guid isPermaLink="true">${xmlEscape(abs(i.url))}</guid>`,
    `      <pubDate>${rfc822(i.date)}</pubDate>`,
    `      <category>${xmlEscape(i.category)}</category>`,
    i.doi ? `      <dc:identifier>doi:${xmlEscape(i.doi)}</dc:identifier>` : "",
    i.description ? `      <description>${xmlEscape(i.description)}</description>` : "",
    i.html ? `      <content:encoded><![CDATA[${i.html.replace(/]]>/g, "]]]]><![CDATA[>")}]]></content:encoded>` : "",
    "    </item>",
  ].filter(Boolean).join("\n"));
  return `<?xml version="1.0" encoding="utf-8" standalone="yes"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <channel>
    <title>${xmlEscape(o.title)}</title>
    <link>${abs(o.link)}</link>
    <description>${xmlEscape(o.description)}</description>
    <language>en</language>
    <copyright>CC BY 4.0</copyright>
    ${o.items[0] ? `<lastBuildDate>${rfc822(o.items[0].date)}</lastBuildDate>` : ""}
    <atom:link href="${abs(o.self)}" rel="self" type="application/rss+xml" />
${body.join("\n")}
  </channel>
</rss>
`;
}

export const WORKS_FEED_TITLE = `${SITE_TITLE}: works`;
export const FULL_FEED_TITLE = SITE_TITLE;
