/**
 * Photo tile images (v3). A Photo tile names its image by public path in settings.src
 * (a `files` record, e.g. /docs/home/me.webp). The admin shows that record's file from
 * PocketBase, so a Draft image (not on the live site yet) also shows on the board.
 *
 *   imageFiles(files)              image `files` records that a tile can use (not marked for removal)
 *   fileFor(src, files)            the files record served at `src`
 *   photoUrl(src, files)           a URL the admin can show: the PocketBase file, else the live site
 *   freeHomePath(name, files)      /docs/home/<stem>.webp, with _2, _3 … when the path is taken
 *   uploadTilePhoto(file, files)   WebP pipeline (media/image.ts), then a new Draft files record
 *
 * Random Unsplash source and instant style (owner request 2026-12-03); portrait art (2026-12-05):
 *   photoMode(settings, type)      {random, portrait, instant} for a Photo type (lib/photo-type photoInstant:
 *                                  instant by default for Unsplash, full bleed for My photo)
 *   (photos)                       the owner's photos come from GET /api/now (now.ts; lib/unsplash-pick nowPhotos)
 *   randomPick(photos, shape, n, instant)  one photo of the box's orientation (lib/unsplash `matching`;
 *                                  an instant print: strictly its own orientation, `printPool`)
 */
import { createDraft } from "../../data";
import { prepareImage, stemOf, type ImageDeps, type Progress } from "../../media/image";
import { typeOf } from "../../media/library";
import { pb, pbFileUrl } from "../../pb";
import { siteUrl } from "../../ui/TopBar";
import { matching, printOf, printPool, type Shape, type UnsplashPhoto } from "@site/lib/unsplash-pick";
import { photoSource } from "@site/lib/tile-options";
import { photoInstant } from "@site/lib/photo-type";
import { t } from "@site/i18n/catalog";
import type { FileRec } from "../../records";

export type { UnsplashPhoto };
export const UNSPLASH_CAPTION = t("en", "photo.caption");

export function photoMode(settings: Record<string, unknown> | undefined, type: string): { random: boolean; portrait: boolean; instant: boolean } {
  const random = photoSource(settings, type) === "unsplash";
  const portrait = photoSource(settings, type) === "portrait";
  return { random, portrait, instant: photoInstant(type, settings) };
}

/**
 * The photo at `seed` among those that suit a box of `shape` (undefined for no photos).
 * An instant print takes only photos of its own orientation (printPool, as the site).
 */
export function randomPick(photos: UnsplashPhoto[], shape: Shape, seed: number, instant = false): UnsplashPhoto | undefined {
  const m = instant ? printPool(photos, printOf(shape)) : matching(photos, shape);
  return m.length ? m[Math.abs(Math.floor(seed)) % m.length] : undefined;
}

const pathOf = (f: FileRec) => String(f.path || f.published?.path || "");

export function imageFiles(files: FileRec[]): FileRec[] {
  return files
    .filter((f) => !f.unpublish && f.file && typeOf(pathOf(f)) === "image")
    .sort((a, b) => Number(b.path?.startsWith("/docs/home/")) - Number(a.path?.startsWith("/docs/home/")) || pathOf(a).localeCompare(pathOf(b)));
}

export function fileFor(src: unknown, files: FileRec[]): FileRec | undefined {
  const s = String(src ?? "").trim();
  return s ? files.find((f) => f.path === s && f.file) : undefined;
}

export function photoUrl(src: unknown, files: FileRec[]): string {
  const s = String(src ?? "").trim();
  if (!s) return "";
  const f = fileFor(s, files);
  if (f) return pbFileUrl(f, f.file);
  if (/^https?:\/\//i.test(s)) return s;
  if (s.startsWith("/") && !s.startsWith("//")) return `${siteUrl().replace(/\/$/, "")}${s}`;
  return "";
}

export function freeHomePath(name: string, files: FileRec[]): string {
  const stem = stemOf(name);
  const taken = new Set(files.map(pathOf));
  for (let i = 1; ; i++) {
    const p = `/docs/home/${stem}${i === 1 ? "" : `_${i}`}.webp`;
    if (!taken.has(p)) return p;
  }
}

/** Resize to WebP (at most 2000 px, quality 0.82) and save a new Draft files record at /docs/home/. */
export async function uploadTilePhoto(file: File, files: FileRec[], o: { onProgress?: Progress; deps?: ImageDeps } = {}): Promise<FileRec> {
  const path = freeHomePath(file.name, files);
  const img = await prepareImage(file, { names: { full: path.split("/").pop()! }, onProgress: o.onProgress, deps: o.deps });
  o.onProgress?.("Uploading", 0.6);
  const rec = await createDraft("files", { path }, { file: img.full });
  o.onProgress?.("Done", 1);
  return rec;
}
