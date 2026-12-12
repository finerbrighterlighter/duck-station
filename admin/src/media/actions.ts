/**
 * Media writes (Round D). Every write goes through data.ts, so it only sets `pending`.
 *
 * Choices (see docs/admin-guide.md "Media library"):
 * - A `files` record is a snapshot record like any other: Replace uploads new content
 *   under the same public path; Delete marks the record for removal (a New record is deleted).
 *   Both go live at Publish.
 * - Record file fields (posts.images, pages.images) hold the bytes that the published
 *   snapshot also names. PocketBase deletes bytes as soon as a file leaves the field, so:
 *     Replace  adds the new WebP and points the record at it (body, cover or gallery
 *              entry: a pending change). The old file stays until you delete it, so
 *              Discard can still go back.
 *     Delete   is only for files that nothing uses. A file the live snapshot still
 *              lists shows "Leaving"; the live site keeps it until Publish (a rebuild
 *              copies it from the live release).
 */
import { createDraft, markRemove, save } from "../data";
import type { FileRec, PageRec, PostRec } from "../records";
import { isPdf, nameWarning } from "./pdf";
import { prepareImage, stemOf, type ImageDeps, type Progress } from "./image";
import type { MediaItem } from "./library";

type FileArgs = Record<string, File | File[]>;
const filesArg = (x: Record<string, unknown>) => x as unknown as FileArgs;

/** The names in `after` that were not in `before`. */
function added(before: string[], after: string[]): string[] {
  const b = new Set(before);
  return after.filter((n) => !b.has(n));
}

/** Replace `name` where it stands as a whole file name (directive src/match, Markdown image). */
export function renameRefs(text: string, from: string, to: string): string {
  if (!text || !from || from === to) return text;
  const esc = from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return text.replace(new RegExp(`(^|[^\\w.\\-])${esc}(?=$|[^\\w.\\-])`, "g"), (_m, lead) => `${lead}${to}`);
}

/** Upload one image to a post (WebP, ≤2000 px). Returns the stored name and the record. */
export async function uploadPostImage(post: PostRec, file: File, o: { onProgress?: Progress; deps?: ImageDeps } = {}): Promise<{ rec: PostRec; stored: string }> {
  const img = await prepareImage(file, { onProgress: o.onProgress, deps: o.deps });
  o.onProgress?.("Uploading", 0.6);
  const before = ([] as string[]).concat(post.images ?? []);
  const rec = await save("posts", post.id, {}, { "images+": img.full });
  const stored = added(before, ([] as string[]).concat(rec.images ?? []))[0] ?? ([] as string[]).concat(rec.images ?? []).at(-1)!;
  o.onProgress?.("Done", 1);
  return { rec, stored };
}

export type GalleryEntry = { name: string; full: string; thumb: string; width: number; height: number; alt: string; date: string };

/** Make and upload the full WebP and the 480 px thumbnail of one gallery photo. */
export async function uploadGalleryPhoto(page: PageRec, file: File, alt: string, o: { onProgress?: Progress; deps?: ImageDeps } = {}): Promise<{ rec: PageRec; entry: GalleryEntry }> {
  if (!alt.trim()) throw new Error("Alt text is required.");
  const stem = stemOf(file.name);
  const img = await prepareImage(file, { thumb: true, names: { full: `${stem}_full.webp`, thumb: `${stem}_thumb.webp` }, onProgress: o.onProgress, deps: o.deps });
  o.onProgress?.("Uploading", 0.6);
  const before = ([] as string[]).concat(page.images ?? []);
  const rec = await save("pages", page.id, {}, { "images+": [img.full, img.thumb!] });
  const fresh = added(before, ([] as string[]).concat(rec.images ?? []));
  const full = fresh.find((n) => n.startsWith(`${stem}_full`)) ?? fresh[0];
  const thumb = fresh.find((n) => n.startsWith(`${stem}_thumb`)) ?? fresh[1];
  if (!full || !thumb) throw new Error("The upload did not save both files.");
  o.onProgress?.("Done", 1);
  return { rec, entry: { name: file.name, full, thumb, width: img.width, height: img.height, alt: alt.trim(), date: "" } };
}

/** Replace the content of a media item, keeping its public path (files) or its place (images). */
export async function replaceItem(item: MediaItem, file: File, o: { onProgress?: Progress; deps?: ImageDeps } = {}): Promise<{ note: string }> {
  if (item.coll === "files") {
    if (item.type === "pdf" && !(await isPdf(file))) throw new Error(`${file.name} is not a PDF.`);
    o.onProgress?.("Uploading", 0.5);
    await save("files", item.recId, { path: item.path }, { file });
    o.onProgress?.("Done", 1);
    return { note: nameWarning(item.path, file) };
  }
  if (item.coll === "posts") {
    const { rec, stored } = await uploadPostImage(item.rec, file, o);
    const refs = [item.mdRef, item.stored].filter(Boolean);
    let body = String(rec.body ?? "");
    let cover = String(rec.cover ?? "");
    for (const r of refs) { body = renameRefs(body, r, stored); if (cover === r) cover = stored; }
    await save("posts", item.recId, { body, cover });
    return { note: "The old file stays until you delete it." };
  }
  // pages: a gallery photo gets a new full + thumbnail pair, same alt text and place
  const g = item.gallery;
  const gallery: GalleryEntry[] = Array.isArray(item.rec.gallery) ? [...item.rec.gallery] : [];
  if (!g || !gallery[g.index]) throw new Error("This file is not in the page gallery. Delete it, or upload a new photo.");
  const old = gallery[g.index];
  const { entry } = await uploadGalleryPhoto(item.rec, file, old.alt || "Photo", o);
  gallery[g.index] = { ...old, ...entry, alt: old.alt, date: old.date ?? "" };
  await save("pages", item.recId, { gallery });
  return { note: "The old files stay until you delete them." };
}

/** Delete an unused item (pending). Throws when something uses it. */
export async function deleteItem(item: MediaItem): Promise<string> {
  if (item.usedBy.length) throw new Error(`In use by ${item.usedBy.map((u) => u.label).join(", ")}.`);
  if (item.coll === "files") {
    const r = await markRemove("files", item.recId);
    return r.published == null ? "Deleted." : "Removed. It leaves the site when you publish.";
  }
  if (item.liveOnly) return "Already removed. It leaves the site when you publish.";
  await save(item.coll, item.recId, {}, filesArg({ "images-": [item.stored] }));
  return item.status === "New" ? "Deleted." : "Deleted. The live site keeps it until you publish.";
}

/** Upload a new site file at `path` (pending). */
export async function uploadSiteFile(path: string, file: File): Promise<FileRec> {
  if (!/^\/[^\s?#]+$/.test(path.replace(/ /g, "_"))) throw new Error("The address starts with / and has no ? or #.");
  if (/\.pdf$/i.test(path) && !(await isPdf(file))) throw new Error(`${file.name} is not a PDF.`);
  return createDraft("files", { path }, { file });
}
