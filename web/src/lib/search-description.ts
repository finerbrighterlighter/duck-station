/**
 * The search description (owner, 2026-12-09; decisions.md "Search snippet and metadata"): settings key
 * `search_description`, the text of `<meta name="description">` and `og:description` on the default
 * language's home page, and the owner's JSON-LD `description`. At most 160 characters (the admin field
 * has a hard limit; search results show about 160). Empty or missing: the home page uses the Name
 * tile's line, as before. Another language's home keeps its page item's description.
 * Pure module: the admin Settings form imports it.
 */
export const SEARCH_DESCRIPTION_MAX = 160;

/** The stored search description, spaces folded; "" when it is not set. */
export function searchDescription(settings: Record<string, unknown> | null | undefined): string {
  const v = settings?.search_description;
  return typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
}
