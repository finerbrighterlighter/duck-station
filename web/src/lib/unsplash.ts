/**
 * Random Unsplash photo for the Photo tile (v3, owner request 2026-12-03).
 *
 * The owner's latest photos come from now.json (lib/now.ts; the server job py/htb/now.py asks
 * the Unsplash API hourly, so no key is on the build or in the page). The build puts the first
 * photo that fits each tile in the HTML (the no-script value). In the browser, tiles-runtime.js
 * reads the photo list from now.json and picks one per page load. Images are hotlinked from
 * images.unsplash.com, sized by URL parameters to the box they fill. Each photo's orientation
 * ("l" landscape, "p" portrait, "s" near square) is matched to the box (shapeOf).
 *
 *   HTB_UNSPLASH  "on" (default) | "off" (no photos, e.g. tests)
 */
export * from "./unsplash-pick";
import { UNSPLASH_USER, nowPhotos, type UnsplashPhoto } from "./unsplash-pick";
import { readNow } from "./now";

/** The owner's latest photos from now.json; [] when off, missing or empty. `user` is kept for callers. */
export async function unsplashPhotos(_user = UNSPLASH_USER): Promise<UnsplashPhoto[]> {
  if ((process.env.HTB_UNSPLASH ?? "on") === "off") return [];
  return nowPhotos(readNow().photos?.data?.items);
}

/** Kept for tests that reset state between builds (nothing is memoised now). */
export function clearUnsplash(): void {}
