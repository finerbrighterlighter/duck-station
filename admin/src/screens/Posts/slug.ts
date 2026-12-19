/**
 * Address of a new post, in the style of the newest posts:
 *   postUrl("Uncertainty imputation package", "2026-10-29") -> "/posts/261029-uncertainty-imputation-package/"
 * Only ASCII letters and digits stay (accents are dropped); a title with none (for
 * example a Burmese title) gets "post", so the owner edits the address by hand.
 */
export function kebab(text: string, words = 6): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .split(/\s+/)
    .map((w) => w.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, ""))
    .filter(Boolean)
    .slice(0, words)
    .join("-");
}

/** "2026-10-29..." -> "261029"; an empty or bad date gives today's (UTC). */
export function yymmdd(date: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(date ?? "");
  const iso = m ? m[0] : new Date().toISOString().slice(0, 10);
  return iso.slice(2).replace(/-/g, "");
}

export function postUrl(title: string, date: string): string {
  return `/posts/${yymmdd(date)}-${kebab(title) || "post"}/`;
}

/** Last path segment of an address: "/mm/posts/abc/" -> "abc". */
export function slugOf(url: string): string {
  return url.split("/").filter(Boolean).pop() ?? "";
}
