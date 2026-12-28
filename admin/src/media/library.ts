/**
 * Media library model (Round D): every file the site serves from PocketBase, with the
 * records that use it.
 *
 *   loadLibrary()               read the records (and the sizes, GET /api/media/sizes)
 *   buildLibrary(data, sizes)   pure: one MediaItem per stored file
 *   deleteBlockers(item)        the uses that block a delete ([] = may delete)
 *
 * Sources of files:
 *   files records     `file`, served at `path` (PDFs, icons, CV PDFs, …)
 *   posts.images      served next to the post: <post url><stored name>
 *   pages.images      served next to the page (the Blood gallery: full + thumb per photo)
 *
 * "Used by" looks in the editable fields AND the published snapshot of every content
 * record (a live page that still names a file counts). Paths outside /docs/ are built
 * into the site's own pages (favicons, manifest, CV, mascot): they count as used by the
 * site code and cannot be deleted here. A Home tile that names a file (a Photo tile's
 * settings.src, v3) is a use too: "Tile: My photo", where "Photo tile image".
 *
 * Status of a stored file (status.ts words):
 *   files record      the record's status (New, Changed, Live, Leaving); a gone record is left out
 *   record images     New = not in the published snapshot yet; Live = in it;
 *                     Leaving = the snapshot names it but the record no longer has it
 *                     (deleted or replaced; the live site keeps it until Publish).
 */
import { REGISTRY } from "@site/lib/tiles";
import { globToRegExp } from "@site/lib/glob";
import { list } from "../data";
import { fieldsOf, type FileRec, type PageRec, type PostRec, type Rec, type Records } from "../records";
import type { GalleryPhoto } from "@site/lib/pb";
import { pb } from "../pb";
import { isGone, statusOf, type Status } from "../status";
import { href } from "../route";

export type MediaType = "image" | "pdf" | "other";
export type Owner = "post" | "work" | "page" | "tile" | "site";
export type Use = { coll: string; id: string; label: string; where: string; href: string; live?: boolean };

/** The record a media item lives in: a file, a post image or a page gallery photo. */
type Holder = { coll: "files"; rec: FileRec } | { coll: "posts"; rec: PostRec } | { coll: "pages"; rec: PageRec };

export type MediaItem = Holder & {
  key: string; // `${coll}/${recId}/${stored}`
  recId: string;
  field: "file" | "images";
  stored: string;
  /** the name a person knows: public file name, original post image name, gallery source name */
  name: string;
  /** the public path on the site */
  path: string;
  /** what Markdown should name: a site path for files, the image name inside its own post */
  mdRef: string;
  type: MediaType;
  owner: Owner;
  status: Status;
  size?: number;
  usedBy: Use[];
  /** gallery photo this file belongs to (pages only) */
  gallery?: { index: number; role: "full" | "thumb"; alt: string };
  /** the bytes are only in the live release (status Leaving on record images) */
  liveOnly?: boolean;
};

export type LibraryData = { [C in (typeof LIB_COLLS)[number]]: Records[C][] };

const IMAGE = /\.(png|jpe?g|gif|webp|avif|svg|ico|jfif|bmp)$/i;
export function typeOf(name: string): MediaType {
  if (/\.pdf$/i.test(name)) return "pdf";
  return IMAGE.test(name) ? "image" : "other";
}

const FILE_KEYS = new Set(["images", "file", "published", "id", "collectionId", "collectionName", "created", "updated", "expand"]);

/** Text of every searchable field of a record (editable, and the snapshot separately). */
function textsOf(r: Rec): { editable: [string, string][]; live: [string, string][] } {
  const editable: [string, string][] = [];
  for (const [k, v] of Object.entries(r)) {
    if (FILE_KEYS.has(k) || v == null || v === "" || typeof v === "boolean" || typeof v === "number") continue;
    editable.push([k, typeof v === "string" ? v : JSON.stringify(v)]);
  }
  const live: [string, string][] = [];
  const snap = r.published && typeof r.published === "object" ? r.published : null;
  if (snap) for (const [k, v] of Object.entries(snap)) {
    if (FILE_KEYS.has(k) || k === "image_names" || v == null || v === "" || typeof v !== "string" && typeof v !== "object") continue;
    live.push([k, typeof v === "string" ? v : JSON.stringify(v)]);
  }
  return { editable, live };
}

const WHERE: Record<string, string> = {
  body: "Body", pdf_path: "PDF", sources: "Links", settings: "Tile settings", data: "Data",
  cover: "Cover", gallery: "Gallery", to: "Redirect target", fields: "CV entry", abstract: "Abstract",
};
const whereOf = (k: string) => WHERE[k] ?? k;

export function labelFor(coll: string, rec: Rec): string {
  const r = fieldsOf(rec);
  const p = (rec.published && typeof rec.published === "object") ? rec.published : {};
  if (coll === "tiles") {
    const type = String(r.type ?? p.type ?? "");
    return `Tile: ${REGISTRY[type]?.label ?? type}`.trim(); // the template's name ("My photo"), else its type
  }
  if (coll === "profile") return "Profile";
  if (coll === "settings") return "Settings";
  return String(r.title || r.url || r.name || r.from || r.path || p.title || p.url || coll);
}

export function editHrefFor(coll: string, id: string, r?: Rec): string {
  switch (coll) {
    case "posts": return href("posts", id);
    case "works": return href("works", id);
    case "pages": return href("pages", id);
    case "tiles": return href("home", "tile", id);
    case "cv_entries": return href("cv", id);
    case "researchers": return href("people", id);
    case "blood_centres": return href("pages", "centre", id);
    case "profile": return href("settings", "profile");
    case "redirects": return href("text", "redirects", id);
    case "settings": return href("settings");
    default: return r ? href("text", coll, id) : href("text", coll);
  }
}

/** Every record that names `needles` in a text field (editable or live snapshot). */
function findUses(data: LibraryData, needles: string[], skip?: { coll: string; id: string }): Use[] {
  const out: Use[] = [];
  const keys = needles.filter(Boolean);
  if (!keys.length) return out;
  for (const [coll, recs] of Object.entries<Rec[]>(data)) {
    for (const r of recs) {
      if (skip && skip.coll === coll && skip.id === r.id) continue;
      if (isGone(r)) continue; // its removal is live: it uses nothing
      const t = textsOf(r);
      const hit = (pairs: [string, string][]) => pairs.find(([, v]) => keys.some((n) => v.includes(n)));
      const e = hit(t.editable);
      const l = e ? undefined : hit(t.live);
      const found = e ?? l;
      if (!found) continue;
      const src = coll === "tiles" && found[0] === "settings" ? srcOf(e ? fieldsOf(r).settings : r.published?.settings) : undefined;
      const where = src && keys.includes(String(src)) ? "Photo tile image" : whereOf(found[0]);
      out.push({ coll, id: r.id, label: labelFor(coll, r), where, href: editHrefFor(coll, r.id, r), live: !e || undefined });
    }
  }
  return out;
}

/** The `src` of a tile's settings (a Photo tile image), if any. */
const srcOf = (settings: unknown): unknown =>
  settings && typeof settings === "object" && "src" in settings ? settings.src : undefined;

/** Path and its URL-encoded forms (Markdown links often encode spaces). */
function pathNeedles(path: string): string[] {
  return [...new Set([path, encodeURI(path), path.replace(/ /g, "%20")])];
}

/** Original name -> stored name for a post (the importer kept them in the snapshot). */
function imageNames(r: PostRec): Record<string, string> {
  return r.image_names || (r.published && r.published.image_names) || {};
}

/** Does a post body (or cover) refer to `name`? Directive src/match attributes, Markdown images. */
export function bodyRefersTo(body: string, name: string): boolean {
  if (!body || !name) return false;
  const esc = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (new RegExp(`(\\]\\(|src=["'])${esc}([)"'\\s]|$)`).test(body)) return true;
  for (const m of body.matchAll(/:::gallery\{[^}\n]*?match="([^"]*)"/g)) {
    if (globToRegExp(m[1] || "*").test(name)) return true;
  }
  for (const m of body.matchAll(/:::gallery(?!\{[^}\n]*match=)/g)) if (m) return true; // no match = every image
  return false;
}

export function buildLibrary(data: LibraryData, sizes: Record<string, number> = {}): MediaItem[] {
  const items: MediaItem[] = [];
  const workPdf = new Map<string, Records["works"][]>();
  for (const w of data.works) for (const p of [w.pdf_path, w.published?.pdf_path]) {
    if (p) workPdf.set(p, [...(workPdf.get(p) ?? []).filter((x) => x.id !== w.id), w]);
  }

  // files records
  for (const f of data.files) {
    if (isGone(f)) continue;
    const stored = String(f.file || f.published?.file || "");
    const path = String(f.path || f.published?.path || "");
    if (!path) continue;
    const usedBy = findUses(data, pathNeedles(path), { coll: "files", id: f.id });
    if (!path.startsWith("/docs/")) usedBy.push({ coll: "site", id: "", label: "Site code", where: "Built into the site (icons, CV, mascot)", href: "" });
    const owner: Owner = workPdf.has(path) || usedBy.some((u) => u.coll === "works") ? "work"
      : usedBy.some((u) => u.coll === "posts") ? "post"
      : usedBy.some((u) => u.coll === "pages") ? "page"
      : usedBy.some((u) => u.coll === "tiles") ? "tile" : "site";
    items.push({
      key: `files/${f.id}/${stored}`, coll: "files", recId: f.id, rec: f, field: "file", stored,
      name: path.split("/").pop() ?? path, path, mdRef: path, type: typeOf(path), owner,
      status: statusOf(f), size: sizes[`files/${f.id}/${stored}`], usedBy,
    });
  }

  // post images
  for (const p of data.posts) {
    if (isGone(p)) continue;
    const have = ([] as string[]).concat(p.images ?? []);
    const live = ([] as string[]).concat(p.published?.images ?? []);
    const names = imageNames(p);
    const origOf: Record<string, string> = {};
    for (const [o, s] of Object.entries(names)) origOf[s] = o;
    const url = String(p.url || p.published?.url || "");
    for (const stored of [...new Set([...have, ...live])]) {
      const inField = have.includes(stored);
      const orig = origOf[stored];
      const refs = [stored, orig].filter(Boolean) as string[];
      const usedBy: Use[] = [];
      const own = (body: string | undefined, cover: string | undefined, live: boolean) => {
        if (refs.some((n) => bodyRefersTo(body ?? "", n))) usedBy.push({ coll: "posts", id: p.id, label: labelFor("posts", p), where: "Body", href: href("posts", p.id), live: live || undefined });
        if (cover !== undefined && refs.includes(cover)) usedBy.push({ coll: "posts", id: p.id, label: labelFor("posts", p), where: "Cover", href: href("posts", p.id), live: live || undefined });
      };
      own(p.body, p.cover, false);
      if (!usedBy.length && p.published) own(p.published.body, p.published.cover, true);
      const path = `${url}${encodeURIComponent(stored)}`;
      usedBy.push(...findUses(data, pathNeedles(`${url}${stored}`), { coll: "posts", id: p.id }));
      items.push({
        key: `posts/${p.id}/${stored}`, coll: "posts", recId: p.id, rec: p, field: "images", stored,
        name: orig || stored, path, mdRef: orig || stored, type: typeOf(stored), owner: "post",
        status: !inField ? "Leaving" : live.includes(stored) ? "Live" : "New",
        size: sizes[`posts/${p.id}/${stored}`], usedBy, liveOnly: !inField || undefined,
      });
    }
  }

  // page images (Blood gallery)
  for (const pg of data.pages) {
    const have = ([] as string[]).concat(pg.images ?? []);
    const live = ([] as string[]).concat(pg.published?.images ?? []);
    const gallery: GalleryPhoto[] = Array.isArray(pg.gallery) ? pg.gallery : [];
    const liveGallery: GalleryPhoto[] = Array.isArray(pg.published?.gallery) ? pg.published.gallery : [];
    const url = String(pg.url || pg.published?.url || "");
    for (const stored of [...new Set([...have, ...live])]) {
      const inField = have.includes(stored);
      const gi = gallery.findIndex((g) => g && (g.full === stored || g.thumb === stored));
      const lgi = gi >= 0 ? -1 : liveGallery.findIndex((g) => g && (g.full === stored || g.thumb === stored));
      const g = gi >= 0 ? gallery[gi] : lgi >= 0 ? liveGallery[lgi] : null;
      const usedBy: Use[] = [];
      if (g) {
        const twin = url === "/blood/" ? " (also /mm/blood/)" : "";
        usedBy.push({ coll: "pages", id: pg.id, label: labelFor("pages", pg), where: `Gallery photo ${(gi >= 0 ? gi : lgi) + 1}${twin}`, href: href("pages", pg.id), live: gi < 0 || undefined });
      }
      usedBy.push(...findUses(data, pathNeedles(`${url}${stored}`), { coll: "pages", id: pg.id }));
      items.push({
        key: `pages/${pg.id}/${stored}`, coll: "pages", recId: pg.id, rec: pg, field: "images", stored,
        name: g ? `${g.name} (${g.full === stored ? "full" : "thumbnail"})` : stored,
        path: `${url}${encodeURIComponent(stored)}`, mdRef: `${url}${stored}`, type: typeOf(stored), owner: "page",
        status: !inField ? "Leaving" : live.includes(stored) ? "Live" : "New",
        size: sizes[`pages/${pg.id}/${stored}`], usedBy, liveOnly: !inField || undefined,
        gallery: g ? { index: gi >= 0 ? gi : lgi, role: g.full === stored ? "full" : "thumb", alt: g.alt ?? "" } : undefined,
      });
    }
  }
  return items;
}

/** Uses that block a delete. A file already marked for removal has nothing more to delete. */
export function deleteBlockers(item: MediaItem): Use[] {
  return item.usedBy;
}

/** Search and filters (all words must match name, path, or a user's label). */
export type Filters = { q?: string; type?: string; owner?: string; status?: string };
export function filterItems(items: MediaItem[], f: Filters): MediaItem[] {
  const words = (f.q ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  return items.filter((it) => {
    if (f.type && it.type !== f.type) return false;
    if (f.owner && it.owner !== f.owner) return false;
    if (f.status === "unused" ? it.usedBy.length > 0 || it.status === "Leaving" : f.status && it.status !== f.status) return false;
    if (!words.length) return true;
    const hay = [it.name, it.path, it.stored, ...it.usedBy.map((u) => u.label)].join(" ").toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

/** Where a file is stored, for the delete question: "the post “Dengue”", "the site files". */
export function storedIn(it: MediaItem): string {
  if (it.coll === "posts") return `the post “${labelFor("posts", it.rec)}”`;
  if (it.coll === "pages") return `the page “${labelFor("pages", it.rec)}”`;
  return "the site files";
}

/** The kind as one word: "Image", "PDF", "Other". */
export const kindLabel = (it: MediaItem) => (it.type === "pdf" ? "PDF" : it.type === "image" ? "Image" : "Other");

export function markdownFor(it: MediaItem): string {
  if (it.type === "image") return `![${it.gallery?.alt || it.name}](${it.mdRef})`;
  return `[${it.name}](${it.mdRef.replace(/ /g, "%20")})`;
}

export function fmtSize(bytes?: number): string {
  if (bytes == null) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024).toLocaleString("en-US")} KB`;
  return `${(bytes / 1024 / 1024).toLocaleString("en-US", { maximumFractionDigits: 1 })} MB`;
}

export const LIB_COLLS = ["files", "posts", "pages", "works", "tiles", "redirects", "profile", "settings", "cv_entries", "blood_centres", "researchers", "institutions"] as const;

export async function loadLibrary(): Promise<{ items: MediaItem[]; data: LibraryData }> {
  const [files, posts, pages, works, tiles, redirects, profile, settings, cv_entries, blood_centres, researchers, institutions] = await Promise.all([
    list("files"), list("posts"), list("pages"), list("works"), list("tiles"), list("redirects"), list("profile"),
    list("settings"), list("cv_entries"), list("blood_centres"), list("researchers"), list("institutions"),
  ]);
  const data: LibraryData = { files, posts, pages, works, tiles, redirects, profile, settings, cv_entries, blood_centres, researchers, institutions };
  let sizes: Record<string, number> = {};
  try {
    sizes = (await pb.send<{ sizes: Record<string, number> }>("/api/media/sizes", { method: "GET" })).sizes ?? {};
  } catch { /* sizes are optional */ }
  return { items: buildLibrary(data, sizes), data };
}
