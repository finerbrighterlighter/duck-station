/**
 * A square crop of an image, stored as fractions so it survives a different image size
 * (vCard photo, profile.data.picks.vcard_photo_crop; py/htb/vcard.py has the same math).
 *
 *   {x, y, size}   x, y: the top-left corner as fractions of the image width and height;
 *                  size: the side as a fraction of the shorter image side (0 < size <= 1)
 *   null           the centred square of the largest size
 */
export interface Crop { x: number; y: number; size: number }
export interface Box { left: number; top: number; side: number }

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** A stored crop, or null when it is missing or not three numbers. */
export function cropOf(raw: unknown): Crop | null {
  const r = raw as Record<string, unknown> | null;
  const x = num(r?.x), y = num(r?.y), size = num(r?.size);
  return x === null || y === null || size === null || size <= 0 ? null : { x, y, size };
}

/** The pixel square of `crop` in a w x h image: inside the image, at least 1 px. */
export function cropBox(crop: Crop | null, w: number, h: number): Box {
  const short = Math.min(w, h);
  if (!crop) return { left: Math.round((w - short) / 2), top: Math.round((h - short) / 2), side: short };
  const side = clamp(Math.round(crop.size * short), 1, short);
  return { left: clamp(Math.round(crop.x * w), 0, w - side), top: clamp(Math.round(crop.y * h), 0, h - side), side };
}

/** The fractions of a pixel square (the inverse of cropBox), rounded to 4 places. */
export function boxCrop(b: Box, w: number, h: number): Crop {
  const r = (v: number) => Math.round(v * 10000) / 10000;
  return { x: r(b.left / w), y: r(b.top / h), size: r(b.side / Math.min(w, h)) };
}

/** Move a crop by dx, dy fractions of the shorter side (arrow keys, drag); it stays inside. */
export function moveCrop(crop: Crop | null, w: number, h: number, dx: number, dy: number): Crop {
  const b = cropBox(crop, w, h);
  const short = Math.min(w, h);
  return boxCrop({ side: b.side, left: clamp(b.left + dx * short, 0, w - b.side), top: clamp(b.top + dy * short, 0, h - b.side) }, w, h);
}

/** Resize a crop to `size` around its centre (slider, + and -); 0.1 <= size <= 1, it stays inside. */
export function resizeCrop(crop: Crop | null, w: number, h: number, size: number): Crop {
  const b = cropBox(crop, w, h);
  const short = Math.min(w, h);
  const side = clamp(Math.round(clamp(size, 0.1, 1) * short), 1, short);
  const cx = b.left + b.side / 2, cy = b.top + b.side / 2;
  return boxCrop({ side, left: clamp(cx - side / 2, 0, w - side), top: clamp(cy - side / 2, 0, h - side) }, w, h);
}
