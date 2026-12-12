/**
 * Redirect checks (Round C).
 *
 *   knownAddresses(pages, posts, works, files)  {all, live}: every address the site has
 *        (`all`: records that stay after the next publish; `live`: published now)
 *   redirectErrors({from, to, code}, known, others)   Save is refused with these
 *   redirectWarnings({from}, known)                     notes only
 */
import { fieldsOf, type Rec, type RedirectRec } from "../../records";

export type Known = { all: Set<string>; live: Set<string> };

const clean = (u: string) => u.trim().replace(/[?#].*$/, "");

export function knownAddresses(...groups: Rec[][]): Known {
  const all = new Set<string>(["/", "/mm/"]);
  const live = new Set<string>();
  for (const recs of groups) {
    for (const r of recs) {
      const f = fieldsOf(r);
      const urls = [f.url, f.path].filter((u): u is string => typeof u === "string" && u.startsWith("/"));
      for (const u of urls) {
        if (!r.unpublish) all.add(u);
        if (r.published != null) live.add(String(r.published.url ?? r.published.path ?? u));
      }
    }
  }
  return { all, live };
}

const EXTERNAL = /^https?:\/\/[^\s/]+\.[^\s]+$/;

export function redirectErrors(v: { from?: string; to?: string; code?: string | number }, known: Known, others: RedirectRec[] = []): Record<string, string> {
  const e: Record<string, string> = {};
  const from = String(v.from ?? "").trim();
  const to = String(v.to ?? "").trim();
  if (!from) e.from = "Write the old address, for example /posts/old-name/.";
  else if (!from.startsWith("/") || /\s/.test(from)) e.from = "The old address starts with / and has no spaces.";
  else if (others.some((o) => o.from === from && !o.unpublish)) e.from = "Another redirect starts at this address.";
  if (!to) e.to = "Write the new address.";
  else if (/^https?:\/\//.test(to)) {
    if (!EXTERNAL.test(to)) e.to = "This link is not complete (https://example.com/…).";
  } else if (!to.startsWith("/")) e.to = "Use an address (/…) or a full link (https://…).";
  else if (!known.all.has(clean(to)) && !known.all.has(clean(to).replace(/\/?$/, "/"))) e.to = "No page or file on the site has this address. Check it, or use a full link.";
  if (from && to && clean(from) === clean(to)) e.to = "The new address is the same as the old one.";
  const code = Number(v.code);
  if (code !== 301 && code !== 302) e.code = "Pick 301 (moved for good) or 302 (moved for now).";
  return e;
}

export function redirectWarnings(v: { from?: string }, known: Known): string[] {
  const from = clean(String(v.from ?? ""));
  if (from && known.live.has(from)) return [`A live page has the address ${from}. When you publish, its visitors go to the new address.`];
  return [];
}
