/**
 * Photo tile split (2026-12-05, docs/plans/done/2026-12-05-portrait-tile.md P8): the one "Photo" type
 * became two tile types that share one component (Photo.astro) and its CSS (.t-Photo):
 *
 *   MyPhoto   "My photo": an uploaded image (source "") or a random portrait (source "portrait");
 *             the whole tile links to About
 *   Unsplash  one chosen Unsplash photo (source "": src, alt, caption_href) or a random one from
 *             the owner's Unsplash (source "unsplash"); the caption links to Unsplash
 *
 * Migration 1700000030_photo_split.js rewrote the stored records; 1700000045 gave the old
 * `versions` snapshots the new type too, so no data has "Photo" any more.
 * No imports: the site, the admin and the tests share it.
 */
export const PHOTO_TYPES = ["MyPhoto", "Unsplash"] as const;
export type PhotoType = (typeof PHOTO_TYPES)[number];

/** A Photo tile type. */
export const isPhotoType = (type: unknown): type is PhotoType => type === "MyPhoto" || type === "Unsplash";

/** An instant print? The style setting, else the default: instant for Unsplash, full bleed for My photo. */
export function photoInstant(type: unknown, settings: Record<string, any> | null | undefined): boolean {
  return (settings?.style || (type === "Unsplash" ? "instant" : "bleed")) === "instant";
}
