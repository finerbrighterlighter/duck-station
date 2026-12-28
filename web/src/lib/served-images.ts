/**
 * The served post and page images of one build (image size pass, 2026-12-18): one source for
 * the bytes (pages/[...postAsset].ts) and for the sizes in the post HTML (PostPage.astro), so the
 * width and height attributes always agree with the served file.
 *
 *   served(rec, file)   stored bytes (PocketBase, the fixture store or the live release),
 *                       through lib/image-fit.ts fit(); one fetch per file per build
 *   small(rec, file)    the gallery copy (image-fit.ts smallCopy), or null
 *   gallerySmalls(post) the stored names of the post's images in a :::gallery
 *   imageSizes(post)    href -> { width, height, small? } for markdown.render (`sizes`)
 *
 * Build time only (sharp, PocketBase).
 */
import { fileLocation, type Base, type Post } from "./pb";
import { storedBytes } from "./live-release";
import { fit, MAX_BYTES, MAX_BYTES_ORIGINAL, smallCopy, smallName, type Fitted } from "./image-fit";
import { galleryNames, type ImageSize } from "./markdown-core";
import { imageHref, imageMap } from "./posts";

type Rec = Base & { url: string };

const memo = new Map<string, Promise<Fitted>>();
const smallMemo = new Map<string, Promise<Fitted | null>>();

/** The bytes and size to serve at `<rec.url><file>`. */
export function served(rec: Rec, file: string): Promise<Fitted> {
  const key = `${rec.collectionId}/${rec.id}/${file}`;
  let p = memo.get(key);
  if (!p) {
    p = (async () => {
      const got = await storedBytes(fileLocation(rec, file), `${rec.url}${file}`);
      if (got.fromLive) console.warn(`image ${rec.url}${file}: not in PocketBase, copied from the live release`);
      return fit(file, got.bytes, undefined, got.fromLive ? MAX_BYTES : MAX_BYTES_ORIGINAL);
    })();
    memo.set(key, p);
  }
  return p;
}

/** The small copy of `<rec.url><file>` (served at smallName(file)), or null. */
export function small(rec: Rec, file: string): Promise<Fitted | null> {
  const key = `${rec.collectionId}/${rec.id}/${file}`;
  let p = smallMemo.get(key);
  if (!p) {
    p = served(rec, file).then((s) => smallCopy(file, s));
    smallMemo.set(key, p);
  }
  return p;
}

/** Stored names of the post's images that a :::gallery shows. */
export function galleryFiles(post: Post): string[] {
  const map = imageMap(post);
  const hrefs = new Set(galleryNames(post.body ?? "", map).map((n) => map[n]));
  return (post.images ?? []).filter((st) => hrefs.has(imageHref(post, st)));
}

/** Gallery files that have a small copy. */
export async function gallerySmalls(post: Post): Promise<string[]> {
  const files = galleryFiles(post);
  const got = await Promise.all(files.map((f) => small(post, f)));
  return files.filter((_, i) => got[i]);
}

/** href -> served size (and the small copy for gallery images), for markdown.render `sizes`. */
export async function imageSizes(post: Post): Promise<Record<string, ImageSize>> {
  const out: Record<string, ImageSize> = {};
  const inGallery = new Set(galleryFiles(post));
  for (const st of post.images ?? []) {
    const s = await served(post, st);
    if (!s.width || !s.height) continue;
    const size: ImageSize = { width: s.width, height: s.height };
    if (inGallery.has(st)) {
      const sm = await small(post, st);
      if (sm?.width) size.small = { href: imageHref(post, smallName(st)), width: sm.width };
    }
    out[imageHref(post, st)] = size;
  }
  return out;
}
