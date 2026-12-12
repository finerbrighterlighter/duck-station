/**
 * The write steps of the work editor, apart from the UI:
 *   savePeople      new people and new affiliations from the author picker (pending researchers)
 *   pdfOwner / uploadPdf   one `files` record per /docs/<name>; never another work's file
 *   moveAddress     a changed published address gets one redirect from the live address
 * Every write goes through data.ts, so it only sets `pending`; nothing is live until Publish.
 * The editor saves by itself (ui/autosave.tsx); a picked PDF uploads at once.
 */
import { createDraft, createDrafts, list, markRemove, save, type Rec } from "../../data";
import { pb } from "../../pb";
import { loadLibrary } from "../../media/library";
import type { Person, Row } from "./authors";

/**
 * Write the people the author rows need before the work is saved: a person made in
 * the editor becomes a new (pending) researcher; a person with a new affiliation gets
 * its `affiliations` saved as [{key, text}]. Only people named in `rows` are written.
 * Returns the people as stored: new ones carry their id, written ones are no longer dirty
 * (so the next autosave does not write them again).
 */
export async function savePeople(rows: Row[], people: Person[]): Promise<Person[]> {
  const used = new Set(rows.map((r) => r.person));
  const fresh = people.filter((p) => used.has(p.key) && p.dirty && !p.id);
  const affs = (p: Person) => p.affiliations.map((a) => ({ key: a.key, text: a.text }));
  // the new people in one batch request (data.ts createDrafts), not one POST each
  const made = await createDrafts("researchers", fresh.map((p) => ({
    key: p.key, name: p.name, short_name: p.name.split(/\s+/).pop() ?? "", orcid: p.orcid, affiliations: affs(p),
  })));
  const ids = new Map(fresh.map((p, i) => [p.key, made[i]?.id ?? ""]));
  const out: Person[] = [];
  for (const p of people) {
    if (!used.has(p.key) || !p.dirty) { out.push(p); continue; }
    if (!p.id) { out.push({ ...p, id: ids.get(p.key) ?? "", dirty: false }); continue; }
    await save("researchers", p.id, { affiliations: affs(p) });
    out.push({ ...p, dirty: false });
  }
  return out;
}

/**
 * People this editor made (`made`: key → id) that no work uses any more (an Undo, a
 * second fill, a discard): delete them. They were never published, so markRemove deletes
 * them at once. A person another work (or a pending edit of one) names stays.
 * Returns the keys deleted.
 */
export async function dropOrphanPeople(made: Map<string, string>, keep: Set<string>): Promise<string[]> {
  const gone: string[] = [];
  for (const [key, id] of made) {
    if (keep.has(key)) continue;
    const users = await list("works", { filter: pb.filter("authors ~ {:k}", { k: `"${key}"` }), fields: "id" });
    if (users.length) { made.delete(key); continue; } // another work has it: no longer ours to watch
    try {
      const r = await pb.collection("researchers").getOne<Rec>(id);
      if (r.published != null) { made.delete(key); continue; } // published meanwhile: not ours to delete
      await markRemove("researchers", id);
    } catch (err: any) {
      if (err?.status !== 404) throw err; // a network or server error: it may still exist
    }
    gone.push(key);
  }
  return gone;
}

/** The work (other than `selfId`) whose pdf_path is `path`, if any. */
export async function pdfOwner(path: string, selfId: string | null): Promise<Rec | undefined> {
  const recs = await list("works", { filter: pb.filter("pdf_path = {:p}", { p: path }) });
  return recs.find((r) => r.id !== selfId);
}

/** True when `path` is another work's PDF or already has a `files` record. */
async function pathTaken(path: string, selfId: string | null): Promise<boolean> {
  if (await pdfOwner(path, selfId)) return true;
  return (await list("files", { filter: pb.filter("path = {:p}", { p: path }), fields: "id" })).length > 0;
}

/**
 * The public path for a new PDF (Phase 0 bug 9): /docs/<file name> when it is free; else
 * /docs/<work address slug>.pdf, then -2, -3, … Never another work's file, never an
 * existing `files` record. `renamed` is true when the file's own name was taken.
 */
export async function freePdfPath(fileName: string, workSlug: string, selfId: string | null): Promise<{ path: string; renamed: boolean }> {
  const first = `/docs/${fileName}`;
  if (!(await pathTaken(first, selfId))) return { path: first, renamed: false };
  const stem = (workSlug || fileName.replace(/\.pdf$/i, "") || "work").replace(/[^A-Za-z0-9_.-]+/g, "-");
  for (let n = 1; n < 100; n++) {
    const path = `/docs/${stem}${n > 1 ? `-${n}` : ""}.pdf`;
    if (!(await pathTaken(path, selfId))) return { path, renamed: true };
  }
  throw new Error("No free file name found. Rename the file and pick it again.");
}

/** Create or replace the `files` record at `path` (pending until Publish). */
export async function uploadPdf(path: string, file: File): Promise<void> {
  const [have] = await list("files", { filter: pb.filter("path = {:p}", { p: path }) });
  if (have) await save("files", have.id, { path }, { file });
  else await createDraft("files", { path }, { file });
}

/**
 * The work no longer has the PDF at `path`: mark its `files` record for removal (a New one
 * is deleted), unless another record still uses the path (media library "Used by").
 * Returns the users that kept it.
 */
export async function removePdf(path: string, selfId: string | null): Promise<string[]> {
  const { items } = await loadLibrary();
  const item = items.find((i) => i.coll === "files" && i.path === path);
  if (!item || item.status === "Leaving") return [];
  const others = item.usedBy.filter((u) => !(u.coll === "works" && u.id === selfId));
  if (others.length) return others.map((u) => u.label);
  await markRemove("files", item.recId);
  return [];
}

/**
 * The address of a published work changed from the live one: keep exactly one
 * redirect from the live address. Changing it again retargets that redirect;
 * changing it back removes it.
 */
export async function moveAddress(live: string, next: string): Promise<void> {
  const [have] = await list("redirects", { filter: pb.filter("from = {:f}", { f: live }) });
  if (next === live) {
    if (have) await markRemove("redirects", have.id);
    return;
  }
  if (have) {
    // a redirect marked for removal comes back (`unpublish: false`)
    if (have.to !== next || have.unpublish) await save("redirects", have.id, { from: live, to: next, code: 301, ...(have.unpublish ? { unpublish: false } : {}) });
  } else {
    await createDraft("redirects", { from: live, to: next, code: 301 });
  }
}
