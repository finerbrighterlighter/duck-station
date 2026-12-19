/**
 * Image upload pipeline (Round D). Every image the admin uploads goes through here:
 *
 *   checkImageInput(file)          "" or the message to show (not an image, over 15 MB)
 *   prepareImage(file, {thumb})    WebP at most 2000 px on the long side (quality 0.82),
 *                                  plus a 480 px wide WebP thumbnail when asked
 *   suggestAlt(file name)          a starting text for the alt-text prompt (never saved unconfirmed)
 *
 * Decoding uses createImageBitmap with imageOrientation "from-image", so the browser
 * applies the EXIF orientation before the resize.
 * Canvas access goes through `ImageDeps`, so tests can replace it.
 */

export const MAX_INPUT_BYTES = 15 * 1024 * 1024;
export const FULL_MAX = 2000; // long side, px
export const THUMB_WIDTH = 480; // px
export const QUALITY = 0.82;

export type Size = { width: number; height: number };
export type Prepared = { full: File; thumb?: File; width: number; height: number };
export type Progress = (step: string, fraction: number) => void;

export type ImageDeps = {
  /** decode with the EXIF orientation applied */
  decode: (file: Blob) => Promise<{ width: number; height: number; source: CanvasImageSource; close?: () => void }>;
  /** draw `source` at width x height and encode as WebP */
  encode: (source: CanvasImageSource, size: Size, quality: number) => Promise<Blob>;
};

export function mb(bytes: number): string {
  return `${(bytes / 1024 / 1024).toLocaleString("en-US", { maximumFractionDigits: 1 })} MB`;
}

/** "" when the file can go into the pipeline, else the message for the owner. */
export function checkImageInput(file: { name: string; type: string; size: number }): string {
  const isImage = file.type ? file.type.startsWith("image/") : /\.(jpe?g|png|webp|gif|avif|heic|bmp)$/i.test(file.name);
  if (!isImage) return `${file.name} is not an image. Pick a JPEG, PNG or other image file.`;
  if (file.size > MAX_INPUT_BYTES) {
    return `${file.name} is ${mb(file.size)}. The limit is 15 MB. Make the image smaller and try again.`;
  }
  return "";
}

/** Scale so the long side is at most `max` (never up). */
export function fitLongSide(w: number, h: number, max = FULL_MAX): Size {
  const long = Math.max(w, h);
  if (long <= max) return { width: w, height: h };
  const k = max / long;
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) };
}

/** Scale so the width is at most `max` (never up), as the importer's thumbnails. */
export function fitWidth(w: number, h: number, max = THUMB_WIDTH): Size {
  if (w <= max) return { width: w, height: h };
  return { width: max, height: Math.max(1, Math.round((h * max) / w)) };
}

/** "IMG_2041 (2).JPG" -> "IMG 2041 2"; "blood_th10.jpg" -> "Blood th10". */
export function suggestAlt(name: string): string {
  const stem = name.replace(/\.[^.]+$/, "").replace(/[_\-.()[\]]+/g, " ").replace(/\s+/g, " ").trim();
  return stem ? stem[0].toUpperCase() + stem.slice(1) : "";
}

/** Lower-case file stem safe for PocketBase: "My Photo (2).JPG" -> "my_photo_2". */
export function stemOf(name: string): string {
  return name.replace(/\.[^.]+$/, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "image";
}

export const browserDeps: ImageDeps = {
  async decode(file) {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" } as ImageBitmapOptions);
    return { width: bmp.width, height: bmp.height, source: bmp, close: () => bmp.close() };
  },
  async encode(source, size, quality) {
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("This browser cannot process images. Use a current Firefox, Chrome or Safari.");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(source, 0, 0, size.width, size.height);
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/webp", quality));
    if (!blob) throw new Error("This browser could not convert the image.");
    if (blob.type && blob.type !== "image/webp") throw new Error("This browser cannot convert images. Use a current Firefox, Chrome or Safari.");
    return blob;
  },
};

let defaultDeps: ImageDeps = browserDeps;
/** Replace the canvas layer (tests: jsdom has no createImageBitmap). Returns the old one. */
export function setImageDeps(d: ImageDeps): ImageDeps {
  const old = defaultDeps;
  defaultDeps = d;
  return old;
}

/**
 * Resize `file` to WebP. `names` sets the stored file names (default `<stem>.webp`,
 * and `<stem>_thumb.webp` for the thumbnail).
 */
export async function prepareImage(
  file: File,
  opts: { thumb?: boolean; names?: { full: string; thumb?: string }; onProgress?: Progress; deps?: ImageDeps } = {},
): Promise<Prepared> {
  const bad = checkImageInput(file);
  if (bad) throw new Error(bad);
  const deps = opts.deps ?? defaultDeps;
  const step = opts.onProgress ?? (() => {});
  const stem = stemOf(file.name);
  step("Reading the image", 0.05);
  let img;
  try {
    img = await deps.decode(file);
  } catch {
    throw new Error(`This browser cannot read ${file.name} as an image.`);
  }
  try {
    const size = fitLongSide(img.width, img.height);
    step(`Resizing to ${size.width} × ${size.height}`, 0.2);
    const full = new File([await deps.encode(img.source, size, QUALITY)], opts.names?.full ?? `${stem}.webp`, { type: "image/webp" });
    let thumb: File | undefined;
    if (opts.thumb) {
      step("Making the thumbnail", 0.4);
      const t = fitWidth(size.width, size.height);
      thumb = new File([await deps.encode(img.source, t, QUALITY)], opts.names?.thumb ?? `${stem}_thumb.webp`, { type: "image/webp" });
    }
    return { full, thumb, width: size.width, height: size.height };
  } finally {
    img.close?.();
  }
}
