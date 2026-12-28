/**
 * Media library (#/media, Round D; UX redesign Q1 + Q10, 2026-12-03): every file the site
 * serves from PocketBase (src/media/library.ts), with what uses each file.
 *
 *   Pages of PAGE files ("Show more"); search and filters always cover every file.
 *   Desktop: cards (grid or list) with the actions in a row.
 *   Phone:   a compact list (thumbnail, name, size, kind); the actions sit in a "⋯" menu.
 *   Delete:  blocked while in use; otherwise a dialog names the file and where it is stored.
 *
 * Actions: Replace, Delete, Copy path, Copy Markdown, Open, and "Add a file" for a new
 * site file (a `files` record). Every change waits for Publish.
 * Search and filters live in the hash: #/media?q=blood&type=image&owner=page&view=list
 * A revisit shows the last copy at once and loads a fresh one in the background.
 */
import { useEffect, useMemo, useState } from "preact/hooks";
import { deleteItem, replaceItem, uploadSiteFile } from "../../media/actions";
import { ImageDialog } from "../../media/ImageDialog";
import { fmtSize, filterItems, kindLabel, loadLibrary, markdownFor, storedIn, type MediaItem } from "../../media/library";
import { docsPath } from "../../media/pdf";
import { pb } from "../../pb";
import { setQuery, type Route } from "../../route";
import { Modal, StatusPill, toast, ask, LoadError } from "../../ui";
import { Help } from "../../ui/Help";
import { ListFilters } from "../../ui/ListFilters";
import { siteUrl } from "../../ui/TopBar";
import "../../media/media.css";
import { PHONE_MEDIA } from "@site/lib/breakpoints";

/** Files shown at first and added by each "Show more". */
export const PAGE = 40;
const PHONE = PHONE_MEDIA;

const TYPES: [string, string][] = [["image", "Images"], ["pdf", "PDFs"], ["other", "Other"]];
const OWNERS: [string, string][] = [["post", "Posts"], ["work", "Works"], ["page", "Pages"], ["tile", "Tiles"], ["site", "Site"]];
const STATES: [string, string][] = [["unused", "Not used"], ["New", "New"], ["Changed", "Changed"], ["Live", "Live"], ["Leaving", "Leaving"]];

/** The last library this session loaded: a revisit shows it at once. */
let lastItems: MediaItem[] | null = null;

async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast(`${what} copied.`);
  } catch {
    // no clipboard here (an old browser, no permission): the message shows the text to copy
    toast(`Could not copy. ${what}: ${text}`, "error");
  }
}

export function fileUrl(it: MediaItem, token = ""): string {
  if (it.liveOnly) return `${siteUrl().replace(/\/$/, "")}${it.path}`;
  return pb.files.getURL(it.rec, it.stored, token ? { token } : undefined);
}

/** PocketBase thumbnails (migration 29: 320x320) for these types only: a WebP thumbnail comes
 *  back as PNG, larger than the WebP itself; a GIF one stops moving; SVG and ICO have none. */
const THUMBABLE = /\.(jpe?g|jfif|png)$/i;

/** A small picture for the card: the gallery thumbnail when there is one, else a 320x320 thumbnail. */
export function thumbUrl(it: MediaItem, token: string): string {
  if (it.type !== "image") return "";
  const g = it.gallery;
  if (g && it.coll === "pages" && Array.isArray(it.rec.gallery)) {
    const t = it.rec.gallery[g.index]?.thumb;
    if (t && ([] as string[]).concat(it.rec.images ?? []).includes(t)) return pb.files.getURL(it.rec, t, token ? { token } : undefined);
  }
  if (it.liveOnly || !THUMBABLE.test(it.stored)) return fileUrl(it, token);
  return pb.files.getURL(it.rec, it.stored, { thumb: "320x320", ...(token ? { token } : {}) });
}

/** True on a phone-width screen (the compact list). */
function usePhone(): boolean {
  const get = () => typeof matchMedia === "function" && matchMedia(PHONE).matches;
  const [on, setOn] = useState(get);
  useEffect(() => {
    if (typeof matchMedia !== "function") return;
    const m = matchMedia(PHONE);
    const fn = () => setOn(m.matches);
    m.addEventListener?.("change", fn);
    return () => m.removeEventListener?.("change", fn);
  }, []);
  return on;
}

type Acts = { onReplace: (it: MediaItem, f: File | undefined) => void; onDelete: (it: MediaItem) => void };

export default function Media({ route }: { route: Route }) {
  const q0 = route.query ?? {};
  const [items, setItems] = useState<MediaItem[] | null>(lastItems);
  const [error, setError] = useState("");
  const [token, setToken] = useState("");
  const [f, setF] = useState({ q: q0.q ?? "", type: q0.type ?? "", owner: q0.owner ?? "", status: q0.status ?? "", view: q0.view ?? "grid" });
  const [limit, setLimit] = useState(PAGE);
  const [replacing, setReplacing] = useState<{ item: MediaItem; file: File } | null>(null);
  const [blocked, setBlocked] = useState<MediaItem | null>(null);
  const [deleting, setDeleting] = useState<MediaItem | null>(null);
  const [adding, setAdding] = useState(false);
  const phone = usePhone();

  const reload = () => loadLibrary().then((r) => { lastItems = r.items; setItems(r.items); }).catch((e) => setError(e?.message ?? String(e)));
  useEffect(() => { reload(); pb.files.getToken().then(setToken).catch(() => {}); }, []);
  useEffect(() => { setQuery("media", { q: f.q, type: f.type, owner: f.owner, status: f.status, view: f.view === "grid" ? "" : f.view }); }, [f]);
  useEffect(() => setLimit(PAGE), [f.q, f.type, f.owner, f.status]);

  const shown = useMemo(() => (items ? filterItems(items, f) : []), [items, f]);
  const page = shown.slice(0, limit);

  const onReplacePick = async (item: MediaItem, file: File | undefined) => {
    if (!file) return;
    if (item.type === "image" && item.coll !== "files") return setReplacing({ item, file });
    const what = item.coll === "files" ? `the content at ${item.path}` : item.name;
    if (!(await ask({ title: "Replace this file?", body: `${file.name} replaces ${what}.`, yes: "Replace" }))) return;
    try {
      const r = await replaceItem(item, file);
      toast(["Replaced.", r.note].filter(Boolean).join(" "));
      reload();
    } catch (e) {
      toast(`Could not replace: ${e instanceof Error ? e.message : String(e)}`, "error");
    }
  };

  const onDelete = (item: MediaItem) => (item.usedBy.length ? setBlocked(item) : setDeleting(item));
  const doDelete = async (item: MediaItem) => {
    setDeleting(null);
    try {
      toast(await deleteItem(item));
      reload();
    } catch (e) {
      toast(`Could not delete: ${e instanceof Error ? e.message : String(e)}`, "error");
    }
  };
  const acts: Acts = { onReplace: onReplacePick, onDelete };
  const filters = { q: f.q, type: f.type, owner: f.owner, status: f.status };

  return (
    <section class="screen" data-screen="media">
      <div class="row media-head">
        <h1>Media</h1>
        <button type="button" class="btn btn-main" onClick={() => setAdding(true)}>Upload file</button>
      </div>
      <Help id="media-intro">Upload post images in the post editor. Upload gallery photos on the Blood page.</Help>

      <div class="media-tools">
        <ListFilters
          q={filters} onChange={(x) => setF({ q: x.q ?? "", type: x.type ?? "", owner: x.owner ?? "", status: x.status ?? "", view: f.view })}
          sort={false} searchHint="Name, address, or the item that uses it."
          filters={[
            { key: "type", label: "Type", options: TYPES },
            { key: "owner", label: "Owner", options: OWNERS },
            { key: "status", label: "Status", options: STATES },
          ]}
        />
        {!phone && (
          <div class="seg" role="group" aria-label="View">
            <button type="button" aria-pressed={f.view === "grid"} onClick={() => setF({ ...f, view: "grid" })}>Grid</button>
            <button type="button" aria-pressed={f.view === "list"} onClick={() => setF({ ...f, view: "list" })}>List</button>
          </div>
        )}
      </div>

      {error && <LoadError what="the files" error={error} onRetry={() => { setError(""); void reload(); }} />}
      {!items && !error && <p class="muted">Loading…</p>}
      {items && (
        <p class="media-count muted" role="status">
          {shown.length.toLocaleString("en-US")} of {items.length.toLocaleString("en-US")} files
          {(f.q || f.type || f.owner || f.status) && <> · <button type="button" class="btn btn-quiet btn-inline" onClick={() => setF({ q: "", type: "", owner: "", status: "", view: f.view })}>Clear search and filters</button></>}
        </p>
      )}

      {phone
        ? <ul class="media-rows" aria-label="Files">{page.map((it) => <Row key={it.key} it={it} token={token} {...acts} />)}</ul>
        : <ul class={`media-grid${f.view === "list" ? " as-list" : ""}`} aria-label="Files">{page.map((it) => <Card key={it.key} it={it} token={token} {...acts} />)}</ul>}

      {shown.length > page.length && (
        <div class="media-more">
          <p class="muted">Showing {page.length.toLocaleString("en-US")} of {shown.length.toLocaleString("en-US")}.</p>
          <button type="button" class="btn" onClick={() => setLimit(limit + PAGE)}>Show {Math.min(PAGE, shown.length - page.length).toLocaleString("en-US")} more</button>
          <button type="button" class="btn btn-quiet" onClick={() => setLimit(shown.length)}>Show all</button>
        </div>
      )}

      {replacing && (
        <ImageDialog file={replacing.file} title={`Replace ${replacing.item.name}`} action="Replace" askAlt={false}
          note="The image keeps its alt text and its place."
          run={async (_alt, progress) => {
            const r = await replaceItem(replacing.item, replacing.file, { onProgress: progress });
            toast(["Replaced.", r.note].filter(Boolean).join(" "));
          }}
          onClose={(done) => { setReplacing(null); if (done) reload(); }} />
      )}
      {blocked && (
        <Modal title="This file is in use" onCancel={() => setBlocked(null)}>
          <p>You cannot delete <code>{blocked.path}</code> while these items use it:</p>
          <ul>{blocked.usedBy.map((u) => <li>{u.href ? <a href={u.href} onClick={() => setBlocked(null)}>{u.label}</a> : u.label} · {u.where}{u.live ? " (live version)" : ""}</li>)}</ul>
          <p class="hint">Remove it from each item, then delete it.</p>
          <div class="modal-actions"><button type="button" class="btn" onClick={() => setBlocked(null)}>Close</button></div>
        </Modal>
      )}
      {deleting && <DeleteDialog it={deleting} onYes={() => void doDelete(deleting)} onNo={() => setDeleting(null)} />}
      {adding && <AddFile onClose={(done) => { setAdding(false); if (done) reload(); }} />}
    </section>
  );
}

/** "Delete this file?": names the file, where it is stored, and what Publish does. */
function DeleteDialog(p: { it: MediaItem; onYes: () => void; onNo: () => void }) {
  const it = p.it;
  const live = it.status === "Live" || it.status === "Changed";
  return (
    <Modal title="Delete this file?" onCancel={p.onNo}>
      <p><strong>{it.name}</strong> <code>{it.path}</code></p>
      <p>Saved in {storedIn(it)}. Nothing uses it.</p>
      {it.coll !== "files" && live && <p class="hint">Deletes now. The live site keeps it until you publish. You cannot undo this.</p>}
      {it.coll === "files" && live && <p class="hint">It leaves the site when you publish.</p>}
      <div class="modal-actions">
        <button type="button" class="btn" onClick={p.onNo}>Keep it</button>
        <button type="button" class="btn btn-danger" onClick={p.onYes}>Delete {it.name}</button>
      </div>
    </Modal>
  );
}

function Thumb({ it, token, size }: { it: MediaItem; token: string; size: number }) {
  const src = thumbUrl(it, token);
  return src
    ? <img src={src} alt="" loading="lazy" decoding="async" width={size} height={size} />
    : <span class="mi-kind" aria-hidden="true">{it.type === "pdf" ? "PDF" : (it.name.split(".").pop() ?? "").toUpperCase().slice(0, 5)}</span>;
}

const OpenLink = (p: { it: MediaItem; token: string }) =>
  <a class="btn btn-quiet" href={fileUrl(p.it, p.token)} target="_blank" rel="noopener" aria-label={`Open ${p.it.name}`}>Open</a>;

/** The other actions of one file, behind "More" (a card) or "⋯" (a phone row). Delete comes last, after a line. */
function Actions(p: { it: MediaItem } & Acts) {
  const it = p.it;
  const accept = it.type === "pdf" ? "application/pdf,.pdf" : it.type === "image" ? "image/*" : "";
  return (
    <>
      {!it.liveOnly && it.status !== "Leaving" && (
        <label class="btn btn-quiet upload-btn">Replace
          <input type="file" accept={accept} aria-label={`Replace ${it.name}`} onChange={(e) => { const el = e.currentTarget as HTMLInputElement; p.onReplace(it, el.files?.[0]); el.value = ""; }} />
        </label>
      )}
      <button type="button" class="btn btn-quiet" onClick={() => copy(it.path, "Address")} aria-label={`Copy address of ${it.name}`}>Copy address</button>
      <button type="button" class="btn btn-quiet" onClick={() => copy(markdownFor(it), "Markdown")} aria-label={`Copy Markdown for ${it.name}`}>Copy Markdown</button>
      {it.status !== "Leaving" && <span class="mi-del"><button type="button" class="btn btn-quiet btn-danger" onClick={() => p.onDelete(it)} aria-label={`Delete ${it.name}`}>Delete</button></span>}
    </>
  );
}

function UsedBy({ it }: { it: MediaItem }) {
  return it.usedBy.length
    ? <><p class="mi-unused">Used by</p><ul class="mi-used">{it.usedBy.map((u) => <li>{u.href ? <a href={u.href}>{u.label}</a> : u.label} · {u.where}{u.live ? " (live)" : ""}</li>)}</ul></>
    : <p class="mi-unused">Not used</p>;
}

function Card(p: { it: MediaItem; token: string } & Acts) {
  const it = p.it;
  const [open, setOpen] = useState(false);
  return (
    <li class="mi" data-key={it.key}>
      <div class="mi-thumb"><Thumb it={it} token={p.token} size={160} /></div>
      <div class="mi-body">
        <p class="mi-name">{it.name}</p>
        <p class="mi-path"><code>{it.path}</code></p>
        <p class="mi-meta"><StatusPill status={it.status} /> <span>{kindLabel(it)}</span>
          {it.size != null && <span>· {fmtSize(it.size)}</span>} <span>· {it.owner}</span></p>
        <UsedBy it={it} />
        <div class="mi-actions">
          <OpenLink it={it} token={p.token} />
          <button type="button" class="btn btn-quiet" aria-expanded={open} aria-label={`More for ${it.name}`} onClick={() => setOpen(!open)}>More</button>
        </div>
        {open && <div class="mr-acts" role="group" aria-label={`Actions for ${it.name}`}><Actions {...p} /></div>}
      </div>
    </li>
  );
}

/** Phone: one compact row; Used by and the actions open from the "⋯" button. */
function Row(p: { it: MediaItem; token: string } & Acts) {
  const it = p.it;
  const [open, setOpen] = useState(false);
  const first = it.usedBy.find((u) => u.href);
  return (
    <li class="mr" data-key={it.key}>
      <div class="mr-line">
        <div class="mr-thumb"><Thumb it={it} token={p.token} size={48} /></div>
        <div class="mr-main">
          <p class="mr-name">{it.name}</p>
          <p class="mr-meta muted">
            {kindLabel(it)}{it.size != null ? ` · ${fmtSize(it.size)}` : ""} · {first ? <a href={first.href}>{first.label}</a> : it.usedBy.length ? it.usedBy[0].label : "Not used"}
            {" "}<StatusPill status={it.status} />
          </p>
        </div>
        <button type="button" class="btn btn-quiet mr-more" aria-expanded={open} aria-label={`Actions for ${it.name}`} onClick={() => setOpen(!open)}>⋯</button>
      </div>
      {open && (
        <div class="mr-menu" role="group" aria-label={`Actions for ${it.name}`}>
          <p class="mi-path"><code>{it.path}</code></p>
          <UsedBy it={it} />
          <div class="mr-acts"><OpenLink it={it} token={p.token} /><Actions {...p} /></div>
        </div>
      )}
    </li>
  );
}

/** A new site file (a `files` record): pick it, check the public path, save it as New. */
function AddFile(p: { onClose: (done: boolean) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [path, setPath] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [tried, setTried] = useState(false); // "Upload" was selected: say what is missing
  const noFile = tried && !file;
  const noPath = tried && !path.trim();
  const pick = (f: File | undefined) => { setFile(f ?? null); if (f && !path) setPath(docsPath(f.name)); };
  const save = async (e: Event) => {
    e.preventDefault();
    setTried(true);
    if (!file || !path.trim()) { document.getElementById(file ? "new-path" : "new-file")?.focus(); return; }
    setBusy(true);
    setErr("");
    try {
      await uploadSiteFile(path.trim(), file);
      toast(`Uploaded to ${path}.`);
      p.onClose(true);
    } catch (x: any) {
      const msg = x?.response?.data?.path?.message ? `Another file already has the address ${path}.` : (x?.message ?? String(x));
      setErr(msg);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="Upload file" onCancel={busy ? undefined : () => p.onClose(false)}>
      <form onSubmit={save} class="media-new" noValidate>
        <p class="hint">For PDFs and other downloads.</p>
        <label class="label" for="new-file">File (required)</label>
        <input id="new-file" type="file" class="input" required aria-invalid={noFile || undefined} aria-describedby={noFile ? "new-file-err" : undefined}
          onChange={(e) => pick((e.currentTarget as HTMLInputElement).files?.[0])} />
        {noFile && <p class="error" id="new-file-err">Choose a file.</p>}
        <label class="label" for="new-path">Address (required)</label>
        <input id="new-path" class="input" required value={path} aria-invalid={noPath || undefined} aria-describedby={noPath ? "new-path-err" : "new-path-hint"}
          onInput={(e) => setPath((e.currentTarget as HTMLInputElement).value)} />
        {noPath && <p class="error" id="new-path-err">Type the address.</p>}
        <p class="hint" id="new-path-hint">For example /docs/report.pdf.</p>
        {err && <p class="error" role="alert">{err}</p>}
        <div class="modal-actions">
          <button type="button" class="btn" disabled={busy} onClick={() => p.onClose(false)}>Cancel</button>
          <button type="submit" class="btn btn-main" disabled={busy} aria-busy={busy}>{busy ? "Uploading…" : "Upload"}</button>
        </div>
      </form>
    </Modal>
  );
}
