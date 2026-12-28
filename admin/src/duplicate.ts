/**
 * Duplicate (Round B, item 2): a new Draft copy of a post, work or tile.
 *
 *   posts  title "… (copy)", a new unique address (/posts/name-copy/, -copy-2, …),
 *          no Burmese link (translation_of), the images copied and the body pointed at the copies
 *   works  title "… (copy)", a new unique address (/works/journal/name_copy/, …); DOI,
 *          PubMed ID and PDF are not copied (they belong to one work)
 *   tiles  the same type, settings, dates, size and shape, last on the tile's own layout, no successor
 * The copy is a Draft: it goes live only at Publish. Returns the new record.
 */
import { createDraft, editableOnly, list, save } from "./data";
import { pb } from "./pb";
import type { PostRec, TileRec, WorkRec } from "./records";
import { slugOf } from "./screens/Posts/slug";
import { slugOfUrl } from "./screens/Works/doi";
import { copyFields, lastPosition, ownLayout } from "./screens/Home/layout";

export const copyTitle = (t: unknown) => `${String(t ?? "").trim() || "Untitled"} (copy)`;

/** "/posts/abc/" → "/posts/abc-copy/", then "-copy-2", … until no record in `taken` has it. */
export function copyUrl(url: string, taken: Set<string>, sep = "-"): string {
  const base = url.replace(/\/+$/, "");
  for (let n = 1; ; n++) {
    const next = `${base}${sep}copy${n === 1 ? "" : `${sep}${n}`}/`;
    if (!taken.has(next)) return next;
  }
}

const urls = async (coll: "posts" | "works") => new Set((await list(coll, { fields: "url" })).map((r) => String(r.url ?? "")));

export async function duplicatePost(rec: PostRec): Promise<PostRec> {
  const url = copyUrl(String(rec.url ?? "/posts/post/"), await urls("posts"));
  const { images: _i, translation_of: _t, url_locked: _l, ...fields } = editableOnly(rec);
  const made = await createDraft("posts", {
    ...fields, title: copyTitle(rec.title), url, slug: slugOf(url), translation_of: "", url_locked: false,
  });
  const stored = (rec.images ?? []).filter(Boolean);
  if (!stored.length) return made;

  // copy each image, then point the body at the new stored names
  const token = await pb.files.getToken().catch(() => "");
  const renamed = new Map<string, string>();
  let cur = made;
  for (const name of stored) {
    const res = await fetch(pb.files.getURL(rec, name, token ? { token } : undefined));
    if (!res.ok) throw new Error(`Could not duplicate the image ${name}: ${res.status}`);
    const before = new Set<string>(cur.images ?? []);
    cur = await save("posts", made.id, {}, { "images+": new File([await res.blob()], name, { type: res.headers.get("content-type") ?? "" }) });
    const fresh = (cur.images ?? []).find((n) => !before.has(n));
    if (fresh) renamed.set(name, fresh);
  }
  const names = rec.image_names ?? rec.published?.image_names ?? {};
  for (const [orig, st] of Object.entries(names)) if (renamed.has(st) && !renamed.has(orig)) renamed.set(orig, renamed.get(st)!);
  let body = String(rec.body ?? "");
  for (const [from, to] of renamed) body = body.split(`](${from}`).join(`](${to}`);
  return save("posts", made.id, { body });
}

export async function duplicateWork(rec: WorkRec): Promise<WorkRec> {
  const url = copyUrl(String(rec.url ?? "/works/journal/work/"), await urls("works"), "_");
  const fields = editableOnly(rec);
  return createDraft("works", {
    ...fields, title: copyTitle(rec.title), url, slug: slugOfUrl(url), url_locked: false, doi: "", pmid: "", pdf_path: "",
  });
}

export async function duplicateTile(rec: TileRec, tiles?: TileRec[]): Promise<TileRec> {
  const all = tiles ?? (await list("tiles"));
  // the copy stays on the tile's own layout, last there, with its size and free span (v3)
  const which = ownLayout(rec);
  const { pair: _p, ...fields } = copyFields(rec, which, lastPosition(all, which));
  return createDraft("tiles", fields);
}
