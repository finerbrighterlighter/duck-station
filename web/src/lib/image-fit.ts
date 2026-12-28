/**
 * Image sizes at build time (decisions.md "Image build", 2026-12-18): old post images are
 * camera files of up to 14 MB, and the site served them unchanged.
 *
 *   fit(name, bytes)       the bytes to serve at the SAME URL and in the SAME format as the
 *                          file extension, with the served width and height
 *   smallCopy(name, bytes) a copy with a short edge of SMALL_EDGE (gallery thumbnails, srcset)
 *
 * Rule of fit(): re-encode only when the long edge is over MAX_EDGE px or the file is over
 * MAX_BYTES. The live release can supply bytes that a build re-encoded before
 * (lib/live-release.ts); such a file is already small, so it is not encoded a second time.
 *   - resize to a long edge of MAX_EDGE (never larger than the original)
 *   - turn by the EXIF orientation first (`rotate()`), then drop the metadata
 *   - JPEG mozjpeg q80, PNG palette (q90, level 9), WebP q80
 *   - result not smaller: serve the original bytes
 *   - GIF, SVG, animated WebP, PDF, a file whose bytes are not its extension's format, and a
 *     file that sharp cannot read: served unchanged
 *
 * The results are cached by content hash in $HTB_IMAGE_CACHE (default `.cache/images` in the
 * build folder, web/; git ignores web/.cache). `site publish` builds from an export
 * (htb.buildsrc), so py/htb/publish/run.py sets HTB_IMAGE_CACHE to the working tree's
 * web/.cache/images: the cache then lives longer than one export. A changed encoder setting
 * needs a new VERSION, so old cache entries are not used.
 *
 * Build time only: this file imports sharp (a devDependency; Astro uses it too). The site and
 * the admin never load it in a browser.
 */
import sharp from "sharp";
import type { Metadata, Sharp } from "sharp";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

export const MAX_EDGE = 1600;
export const MAX_BYTES = 1024 * 1024;
/** The lower size trigger for an original file from PocketBase (owner pick, 2026-12-18). Bytes copied
 *  from the live release may be a re-encode already, so they keep MAX_BYTES: no loss at each publish. */
export const MAX_BYTES_ORIGINAL = 500 * 1024;
/** Short edge of the small copy. A gallery tile is a square of 224 CSS px (desktop) or about
 *  190 px (a phone up to 430 px wide); 600 px covers both on a 3x screen. */
export const SMALL_EDGE = 600;
/** No small copy when the served short edge is under this: the saving is too small. */
export const SMALL_MIN = 900;
const VERSION = 1;

sharp.cache(false); // each file is read once; the sharp cache only holds memory

type Kind = "jpeg" | "png" | "webp";
const KIND: Record<string, Kind> = { jpg: "jpeg", jpeg: "jpeg", jpe: "jpeg", jfif: "jpeg", png: "png", webp: "webp" };

export interface Fitted {
  bytes: Buffer;
  /** Served size, EXIF orientation applied (as the browser shows it); unset when unknown (SVG, unreadable). */
  width?: number;
  height?: number;
  /** true: re-encoded; false: the original bytes */
  changed: boolean;
}

/** The output format for a file name, or undefined (served unchanged). */
export function kindOf(name: string): Kind | undefined {
  const ext = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
  return name.includes(".") ? KIND[ext] : undefined;
}

export function cacheDir(): string {
  return process.env.HTB_IMAGE_CACHE || resolve(process.cwd(), ".cache", "images");
}

function encode(img: Sharp, kind: Kind): Sharp {
  if (kind === "jpeg") return img.jpeg({ quality: 80, mozjpeg: true });
  if (kind === "png") return img.png({ palette: true, quality: 90, compressionLevel: 9, effort: 8 });
  return img.webp({ quality: 80, effort: 5 });
}

interface Meta { changed: boolean; width?: number; height?: number }

/** The cached result for `key`, or null. */
function cached(dir: string, key: string, input: Buffer): Fitted | null {
  const mf = join(dir, `${key}.json`);
  if (!existsSync(mf)) return null;
  try {
    const m = JSON.parse(readFileSync(mf, "utf-8")) as Meta;
    if (!m.changed) return { ...m, bytes: input };
    const bf = join(dir, `${key}.bin`);
    return existsSync(bf) ? { ...m, bytes: readFileSync(bf) } : null;
  } catch {
    return null;
  }
}

/** Write atomically (two builds can share the cache: a preview and a publish). */
function store(dir: string, key: string, out: Fitted): void {
  try {
    mkdirSync(dir, { recursive: true });
    const tmp = `.${process.pid}.${Math.random().toString(36).slice(2)}`;
    if (out.changed) {
      writeFileSync(join(dir, `${key}.bin${tmp}`), out.bytes);
      renameSync(join(dir, `${key}.bin${tmp}`), join(dir, `${key}.bin`));
    }
    const meta: Meta = { changed: out.changed, width: out.width, height: out.height };
    writeFileSync(join(dir, `${key}.json${tmp}`), JSON.stringify(meta));
    renameSync(join(dir, `${key}.json${tmp}`), join(dir, `${key}.json`));
  } catch (e) {
    console.warn(`image cache ${dir}: not written (${(e as Error).message})`);
  }
}

function keyOf(step: string, kind: string, input: Buffer): string {
  return createHash("sha256").update(`${step}:v${VERSION}:${kind}:`).update(input).digest("hex");
}

async function readMeta(input: Buffer): Promise<Metadata | null> {
  try {
    return await sharp(input).metadata();
  } catch {
    return null;
  }
}

/** Width and height as the browser shows the image (EXIF orientation applied). */
function shown(m: Metadata): { width?: number; height?: number } {
  const o = m.autoOrient ?? { width: m.width, height: m.height };
  return o.width && o.height ? { width: o.width, height: o.height } : {};
}

/** The bytes to serve for the stored file `name` (see the rule at the top of this file). */
export async function fit(name: string, input: Buffer, dir = cacheDir(), maxBytes = MAX_BYTES): Promise<Fitted> {
  const kind = kindOf(name);
  if (!kind) {
    // GIF, SVG and other files: unchanged; a GIF still gets its size (an SVG has none to give)
    const gif = /\.gif$/i.test(name) ? await readMeta(input) : null;
    return { bytes: input, changed: false, ...(gif ? shown(gif) : {}) };
  }
  const key = keyOf(maxBytes === MAX_BYTES ? "fit" : `fit${maxBytes}`, kind, input);
  const hit = cached(dir, key, input);
  if (hit) return hit;
  const out = await fitNew(kind, input, maxBytes);
  store(dir, key, out);
  return out;
}

async function fitNew(kind: Kind, input: Buffer, maxBytes: number): Promise<Fitted> {
  const m = await readMeta(input);
  if (!m) return { bytes: input, changed: false };
  const size = shown(m);
  const same: Fitted = { bytes: input, changed: false, ...size };
  if (m.format !== kind || (m.pages ?? 1) > 1 || !size.width || !size.height) return same;
  if (Math.max(size.width, size.height) <= MAX_EDGE && input.length <= maxBytes) return same;
  const { data, info } = await encode(
    sharp(input).rotate().resize({ width: MAX_EDGE, height: MAX_EDGE, fit: "inside", withoutEnlargement: true }),
    kind,
  ).toBuffer({ resolveWithObject: true });
  if (data.length >= input.length) return same;
  return { bytes: data, changed: true, width: info.width, height: info.height };
}

/**
 * A copy of `served` (the bytes fit() gave) with a short edge of SMALL_EDGE, in the same
 * format, or null when the image is not a JPEG/PNG/WebP or its short edge is under SMALL_MIN.
 */
export async function smallCopy(name: string, served: Fitted, dir = cacheDir()): Promise<Fitted | null> {
  const kind = kindOf(name);
  if (!kind || !served.width || !served.height || Math.min(served.width, served.height) < SMALL_MIN) return null;
  const key = keyOf(`small${SMALL_EDGE}`, kind, served.bytes);
  const hit = cached(dir, key, served.bytes);
  if (hit) return hit.changed ? hit : null;
  let out: Fitted = { bytes: served.bytes, changed: false };
  const m = await readMeta(served.bytes);
  if (m && m.format === kind && (m.pages ?? 1) === 1) {
    const { data, info } = await encode(
      sharp(served.bytes).rotate().resize({ width: SMALL_EDGE, height: SMALL_EDGE, fit: "outside", withoutEnlargement: true }),
      kind,
    ).toBuffer({ resolveWithObject: true });
    if (data.length < served.bytes.length) out = { bytes: data, changed: true, width: info.width, height: info.height };
  }
  store(dir, key, out);
  return out.changed ? out : null;
}

/** The URL file name of the small copy: "a_x1y2.JPG" -> "a_x1y2.small.JPG". PocketBase
 *  stored names have one dot only, so the name cannot be a stored file's name. */
export function smallName(stored: string): string {
  const i = stored.lastIndexOf(".");
  return i < 0 ? `${stored}.small` : `${stored.slice(0, i)}.small${stored.slice(i)}`;
}
