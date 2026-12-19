/**
 * Shared rules for the generated text files (Task 8): RSS, llms.txt,
 * llms-full.txt and the sitemaps. One place decides what is public.
 *
 * Public: posts with private=false; every work (each has a page); pages whose
 * data.private is not true. Private posts build (noindex) but never appear here.
 */
import type { Page, Post, Site, Work } from "./pb";
import { FEED_LABEL } from "./work-types";
import OWNER from "./owner.json";

export const SITE = "https://htunteza.com";
export const SITE_TITLE = OWNER.name;
export const SITE_DESCRIPTION =
  "Htun Teza studies when routinely collected clinical data can be reused to answer epidemiological questions, and when it cannot.";

export const abs = (path: string) => new URL(path, SITE).href;

export const publicPosts = (site: Site, lang?: string): Post[] =>
  site.posts.filter((p) => !p.private && p.url && (!lang || p.lang === lang));

export const publicWorks = (site: Site): Work[] => site.works.filter((w) => w.url);

export const publicPages = (site: Site, lang?: string): Page[] =>
  site.pages.filter((p) => p.url && !p.data?.private && (!lang || p.lang === lang));

export const byDateDesc = <T extends { date: string | null }>(a: T, b: T) =>
  (b.date ?? "").localeCompare(a.date ?? "");

export function xmlEscape(s: unknown): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** RFC 822 date for RSS. */
export function rfc822(iso: string | null): string {
  return new Date(iso ?? 0).toUTCString().replace("GMT", "+0000");
}

export function monthYear(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
}

/** Works grouped the way llms.txt has listed them since the Hugo site (lib/work-types.ts). */
export const WORK_TYPE_LABEL = FEED_LABEL;

export function textResponse(body: string, type: string): Response {
  return new Response(body, { headers: { "Content-Type": `${type}; charset=utf-8` } });
}
