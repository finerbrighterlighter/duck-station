/**
 * Page galleries (Blood page): the photos of a `pages` record, as public hrefs.
 * Files sit next to the page, like post images: /blood/<stored name>
 * (written by pages/[...postAsset].ts). Each photo has a thumbnail (the grid
 * tile) and a full-size WebP (the link target).
 */
import type { GalleryPhoto, Page } from "./pb";

export interface GalleryItem { href: string; src: string; alt: string; width: number; height: number }

/** Public href of a stored page file. */
export function pageFileHref(page: Pick<Page, "url">, stored: string): string {
  return `${page.url}${encodeURIComponent(stored)}`;
}

/** The page's gallery in order; photos whose files are missing are left out. */
export function galleryOf(page: Pick<Page, "url" | "images" | "gallery"> | undefined): GalleryItem[] {
  if (!page) return [];
  const stored = new Set(page.images ?? []);
  return (page.gallery ?? [])
    .filter((g: GalleryPhoto) => g && stored.has(g.full) && stored.has(g.thumb))
    .map((g) => ({
      href: pageFileHref(page, g.full),
      src: pageFileHref(page, g.thumb),
      alt: g.alt || "Blood donation record",
      width: g.width,
      height: g.height,
    }));
}

/** Empty cells left in the last row of `n` tiles at `cols` columns (0 when the row is full). */
export function restCells(n: number, cols: number): number {
  return n > 0 ? (cols - (n % cols)) % cols : 0;
}
