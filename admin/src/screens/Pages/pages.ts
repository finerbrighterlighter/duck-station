/**
 * Page forms (Round C), logic without UI.
 *
 *   pageKind(rec)            "blood" | "cv" | "document" | "plain"
 *   pageGroups(recs)         {main, documents} with Burmese twins next to their English page
 *   pageForm(rec) / pageFields(form, rec)
 *   DATA_KEYS[kind]          `data` keys the form shows; other keys stay read-only (Advanced)
 *   moveGallery / galleryProblems
 */
import type { PageRec } from "../../records";

export type PageKind = "blood" | "cv" | "document" | "plain";

export function pageKind(r: { data?: Record<string, unknown> | null }): PageKind {
  const layout = r.data?.layout;
  if (layout === "blood") return "blood";
  if (layout === "cv") return "cv";
  if (layout === "protected-document") return "document";
  return "plain";
}

/** `data` keys each kind edits in the form (dotted paths are inside nested objects). */
export const DATA_KEYS: Record<PageKind, string[]> = {
  plain: ["description", "timeline"],
  cv: ["description", "intro"],
  blood: ["description", "blood", "gallery_title"],
  document: ["institution", "private", "protected_document"],
};
/** Keys the site reads but the form never changes (shown read-only). */
export const FIXED_KEYS = ["layout"];

export type GalleryPhoto = { name?: string; full: string; thumb: string; width?: number; height?: number; alt?: string; date?: string };

export type PageForm = {
  title: string;
  body: string;
  data: Record<string, any>;
  gallery: GalleryPhoto[] | null;
};

export function pageForm(r: PageRec | null): PageForm {
  return {
    title: r?.title ?? "",
    body: r?.body ?? "",
    data: r?.data && typeof r.data === "object" ? JSON.parse(JSON.stringify(r.data)) : {},
    gallery: Array.isArray(r?.gallery) ? r!.gallery.map((g: GalleryPhoto) => ({ ...g })) : null,
  };
}

export function pageFields(f: PageForm, r: PageRec | null): Record<string, unknown> {
  const out: Record<string, unknown> = { title: f.title.trim(), body: f.body, data: f.data };
  if (f.gallery !== null || (r && r.gallery != null)) out.gallery = f.gallery ?? [];
  return out;
}

export function validatePage(f: PageForm): Record<string, string> {
  const e: Record<string, string> = {};
  if (!f.title.trim()) e.title = "Write a title.";
  if ((f.data.description ?? "").length > 300) e.description = "Use 300 characters or fewer. Search engines show about 160.";
  return e;
}

/** Problems that a save still allows (shown as notes). */
export function galleryProblems(g: GalleryPhoto[] | null): string[] {
  if (!g) return [];
  const out: string[] = [];
  const noAlt = g.filter((x) => !String(x.alt ?? "").trim()).length;
  if (noAlt) out.push(`${noAlt} photo${noAlt === 1 ? " has" : "s have"} no alt text. Screen readers then say “Blood donation record”.`);
  return out;
}

/** "/mm/about/" ↔ "/about/" */
export const twinUrl = (url: string) => (url.startsWith("/mm/") ? url.slice(3) : `/mm${url}`);

export type PageRow = { rec: PageRec; twin?: PageRec };

export function pageGroups(recs: PageRec[]): { main: PageRow[]; documents: PageRow[]; other: PageRec[] } {
  const byUrl = new Map(recs.map((r) => [r.url, r]));
  const used = new Set<string>();
  const main: PageRow[] = [];
  const documents: PageRow[] = [];
  const sorted = recs.slice().sort((a, b) => String(a.url).localeCompare(String(b.url)));
  for (const r of sorted) {
    if (r.lang === "mm" || String(r.url).startsWith("/mm/")) continue;
    const twin = byUrl.get(twinUrl(r.url));
    if (twin) used.add(twin.id);
    used.add(r.id);
    (pageKind(r) === "document" ? documents : main).push({ rec: r, twin });
  }
  const other = sorted.filter((r) => !used.has(r.id));
  return { main, documents, other };
}
