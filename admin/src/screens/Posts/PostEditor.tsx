/**
 * Post editor (mockups admin-desktop-post.png, admin-phone.png screen 3).
 *
 * Every edit saves by itself (UX redesign Q3, ui/autosave.tsx): typing after a pause, a
 * pick at once. The status line (writing/StatusLine.tsx) says "Saved 14:05" and offers Undo
 * (the last save burst only; Undo never deletes: "Delete draft" does); ordinary saves show
 * no toast. The body editor is writing/BodyEditor.tsx (Rich or Plain, Writing Phase 1). A save writes the editable fields and sets `pending` (data.ts); the
 * live site changes only at Publish. A new post is made at the first save with a title; an
 * address that follows the title gets "-2", "-3", … when another post has it. A field
 * error from the server shows next to its field and opens its section. A published post's address is locked: Unlock opens it, and a
 * new address keeps exactly one `redirects` record from the published address to the
 * newest one (moving back removes the draft redirect).
 *
 * Layout (Q6, Q9): the content (title, body) on the left; the side panel has the save
 * hint, the actions, "Publish at" (Q8) and the folded settings. Desktop: "Edit" |
 * "Preview" tabs (the real page, preview/PreviewPane.tsx). Phone: the quick Markdown
 * preview (Preview.tsx) beside the body.
 */
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { clip, KIND_LABEL } from "@site/lib/posts";
import { createDraft, discard, list, listCached, markRemove, save } from "../../data";
import { POSTS_FIELDS } from "../../lists";
import { pb } from "../../pb";
import { go, href } from "../../route";
import { statusOf } from "../../status";
import { Field, History, StatusPill, allowLeave, fmtDay, toast, useConflict, useEditorSafety } from "../../ui";
import { WhyButton } from "../../ui/Why";
import { postLine, useWeight } from "../../weight";
import { useAutosave } from "../../ui/autosave";
import { noteOwnSave } from "../../ui/Conflict";
import { adoptNew, EditorTabs, SAVE_HINT, Section, serverFieldErrors, timing, freeUrl, useDesktop, type EditorTab } from "../../forms/editor";
import { findsMath } from "@site/lib/features";
import type { SaveResult } from "../../ui/autosave";
import { PublishAt } from "../../forms/PublishAt";
import { PreviewPane } from "../../preview/PreviewPane";
import { duplicatePost } from "../../duplicate";
import { imageUrls, Preview } from "./Preview";
import { postUrl, slugOf } from "./slug";
import { ImageDialog } from "../../media/ImageDialog";
import { uploadPostImage } from "../../media/actions";
import type { Progress } from "../../media/image";
import { SplitHandle } from "../../ui/layout";
import { MmOffNote, useBurmeseLive } from "../../burmese";
import { DuckPicker } from "../Home/DuckPicker";
import { KIT_DUCKS } from "@site/lib/tile-options";
import { BodyEditor, type BodyApi } from "../../writing/BodyEditor";
import { StatusLine, useSettled } from "../../writing/StatusLine";
import { chooseEditor, getPref, mostlyMyanmar, setPref, type EditorPref } from "../../writing/prefs";
import { Help } from "../../ui/Help";
import { merged, type PostRec } from "../../records";
import { getRecord } from "../../data";

type Form = {
  title: string;
  short_title: string;
  kind: string;
  date: string; // YYYY-MM-DD
  lang: "en" | "mm";
  translation_of: string;
  math: boolean;
  private: boolean;
  url: string;
  body: string;
  summary: string;
  cover: string;
  cover_alt: string;
  mermaid: boolean;
  hide_duck: boolean;
  /** more ducks pass: "" (Automatic, the master scroll duck) or a kit duck name (migration 28) */
  duck: string;
};

const SHORT_MAX = 40; // decisions.md "Short titles": about 40 characters on tiles

const today = () => new Date().toISOString().slice(0, 10);

export function formOf(r: PostRec | null): Form {
  return {
    title: r?.title ?? "",
    short_title: r?.short_title ?? "",
    kind: r?.kind || "essay",
    date: (r?.date ?? "").slice(0, 10) || today(),
    lang: r?.lang === "mm" ? "mm" : "en",
    translation_of: r?.translation_of ?? "",
    math: Boolean(r?.math),
    private: Boolean(r?.private),
    url: r?.url ?? "",
    body: r?.body ?? "",
    summary: r?.summary ?? "",
    cover: r?.cover ?? "",
    cover_alt: r?.cover_alt ?? "",
    mermaid: Boolean(r?.mermaid),
    hide_duck: Boolean(r?.hide_duck),
    duck: r?.duck ?? "",
  };
}

/**
 * Cover choices: the post's images by the name the body uses (the importer's original
 * name when it kept one, else the stored name), with their URLs.
 */
export function coverChoices(rec: PostRec | null, urls: Record<string, string>): { value: string; url: string }[] {
  if (!rec) return [];
  const stored: string[] = ([] as string[]).concat(rec.images ?? []);
  const names: Record<string, string> = rec.published?.image_names ?? {};
  const named = new Set<string>();
  const out: { value: string; url: string }[] = [];
  for (const [orig, st] of Object.entries(names)) if (stored.includes(st)) { out.push({ value: orig, url: urls[orig] ?? "" }); named.add(st); }
  for (const st of stored) if (!named.has(st)) out.push({ value: st, url: urls[st] ?? "" });
  return out;
}

/** Address the app proposes for a draft. */
export function autoUrl(f: Pick<Form, "title" | "date" | "lang">): string {
  return (f.lang === "mm" ? "/mm" : "") + postUrl(f.title, f.date);
}

type Errors = { title?: string; url?: string; cover_alt?: string; summary?: string; date?: string; short_title?: string; body?: string };

/** Field errors of a form; an error holds the save. */
export function postErrors(f: Form): Errors {
  const e: Errors = {};
  if (!f.title.trim()) e.title = "Write a title.";
  if (!/^\/(mm\/)?posts\/[^/\s?#]+\/$/.test(f.url)) e.url = "Use the form /posts/name/ (or /mm/posts/name/ for Burmese).";
  if (f.cover && !f.cover_alt.trim()) e.cover_alt = "Describe the cover image.";
  return e;
}

/** The alt text the body gives image `name` (`![alt](name)`), or "". */
export function bodyAlt(body: string, name: string): string {
  if (!name) return "";
  const esc = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = new RegExp(`!\\[([^\\]]*)\\]\\(\\s*<?${esc}>?(?:\\s+"[^"]*")?\\s*\\)`).exec(body ?? "");
  return m ? m[1].trim() : "";
}

/**
 * A cover picked from the body's images: its alt text comes along, unless the owner wrote
 * their own (an alt that is not the old cover's body alt stays).
 */
export function pickCover(f: Pick<Form, "body" | "cover" | "cover_alt">, cover: string): { cover: string; cover_alt: string } {
  const own = f.cover_alt.trim() && f.cover_alt.trim() !== bodyAlt(f.body, f.cover);
  return { cover, cover_alt: own ? f.cover_alt : bodyAlt(f.body, cover) };
}

/** Words for a server refusal per field. */
const SERVER_WORDS: Record<string, string> = { url: "Another post already uses this address. Change the address." };

/** The post duck choice is a kit duck (or Automatic), else a message (the site uses Automatic). */
export function postDuckProblem(v: string): string {
  return !v || v === "auto" || v === "duck" || KIT_DUCKS.has(v) ? "" : `“${v}” is not a kit duck. The site uses Automatic.`;
}

/**
 * Fields written to PocketBase. The date input shows only the day; `stored` is the record's
 * stored date. When the day is the same, the stored time of day stays (some posts store a time
 * that orders them within one day); a new day starts at 00:00.
 */
export function fieldsOf(f: Form, stored?: string | null): Record<string, unknown> {
  const keep = !!f.date && typeof stored === "string" && stored.slice(0, 10) === f.date;
  return { ...f, date: keep ? stored : f.date ? `${f.date} 00:00:00.000Z` : "", slug: slugOf(f.url) };
}

function errText(err: any): string {
  const data = err?.response?.data;
  if (data && typeof data === "object") {
    const parts = Object.entries(data).map(([k, v]: [string, any]) => `${k}: ${v?.message ?? v}`);
    if (parts.length) return parts.join("; ");
  }
  return err?.message ?? String(err);
}

/**
 * Keep one redirect from the published address `from` to the current address `to`.
 * Same address again: remove it (a draft one is deleted).
 */
export async function syncRedirect(from: string, to: string): Promise<void> {
  const found = await list("redirects", { filter: pb.filter("from = {:f}", { f: from }) });
  if (to === from) {
    for (const r of found) if (!r.unpublish) await markRemove("redirects", r.id);
    return;
  }
  const [r, ...extra] = found;
  if (!r) {
    await createDraft("redirects", { from, to, code: 301 });
  } else {
    if (r.unpublish) await discard("redirects", r.id); // it was marked for removal: keep it after all
    if (r.unpublish || r.to !== to || r.code !== 301) await save("redirects", r.id, { from, to, code: 301 });
  }
  for (const x of extra) await markRemove("redirects", x.id);
}

export function PostEditor({ id }: { id: string }) {
  const mmLive = useBurmeseLive();
  const weight = useWeight(); // page-weight headroom (streamline Q7)
  const [rec, setRec] = useState<PostRec | null>(null);
  const [all, setAll] = useState<PostRec[]>([]);
  const [form, setForm] = useState<Form>(() => formOf(null));
  const [loaded, setLoaded] = useState(id === "new");
  const [loadError, setLoadError] = useState("");
  const [urlTouched, setUrlTouched] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [pane, setPane] = useState<"write" | "preview">("write");
  const [tab, setTab] = useState<EditorTab>("edit");
  /** the cover upload (ImageDialog); body images upload inline (BodyEditor) */
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [pref, setPrefState] = useState<EditorPref>(getPref);
  const [uploading, setUploading] = useState(0);
  const [token, setToken] = useState("");
  /** field errors the server gave for the last save (cleared by a save that works) */
  const [serverErrs, setServerErrs] = useState<Errors>({});
  const desktop = useDesktop();
  const bodyApi = useRef<BodyApi | null>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const loadedMyanmar = useRef(false);
  const formRef = useRef(form);
  formRef.current = form;
  const recRef = useRef(rec);
  recRef.current = rec;
  const soon = useRef(false);
  const conflict = useConflict();

  const errs = postErrors(form);
  const valid = !errs.title && !errs.url && !errs.cover_alt;
  const validRef = useRef(valid);
  validRef.current = valid;
  const loadedRef = useRef(loaded);
  loadedRef.current = loaded;

  const safe = useEditorSafety<Form>({
    key: `posts/${id}`,
    value: form,
    onRestore: (f) => { setForm(f); setUrlTouched(true); },
    onSave: () => void auto.flush(),
    autosaved: () => loadedRef.current && validRef.current,
  });

  /** One autosave; a server field error shows at its field. */
  const store = async (f: Form): Promise<SaveResult<Form>> => {
    try {
      const ok = await storeOnce(f);
      setServerErrs({});
      return ok;
    } catch (err) {
      const fe = serverFieldErrors(err, SERVER_WORDS, { slug: "url" }, Object.keys(formOf(null))) as Errors;
      if (Object.keys(fe).length) {
        setServerErrs(fe);
        throw new Error("fix the marked field");
      }
      throw err instanceof Error && !(err as any).response ? err : new Error(errText(err));
    }
  };

  /** Make the post, or the conflict check, the save and the redirect. */
  const storeOnce = async (f0: Form): Promise<SaveResult<Form>> => {
    const r0 = recRef.current;
    let f = f0;
    // an address that follows the title: "-2", "-3", … when another post has it (same title, same day)
    if (!urlTouchedRef.current && !r0?.published && f.url !== r0?.url) {
      const url = await freeUrl("posts", f.url, r0?.id ?? null);
      if (url !== f.url) {
        f = { ...f, url };
        setForm((cur) => (cur.url === f0.url ? { ...cur, url } : cur));
      }
    }
    if (!r0) {
      const r = await createDraft("posts", fieldsOf(f));
      noteOwnSave("posts", r);
      recRef.current = r;
      setRec(r);
      safe.saved(f);
      adoptNew(r.id);
      allowLeave();
      go("posts", r.id); // the same editor stays (Posts/index.tsx keys it by editorKey)
      return { stored: f, made: true }; // no Undo: Undo never deletes a record ("Delete draft" does)
    }
    const c = await conflict.check("posts", r0, fieldsOf(f, r0.date));
    if (c.choice === "cancel") throw new Error("you selected Cancel. Edit again to save");
    if (c.choice === "theirs" && c.theirs) {
      const t = formOf(c.theirs);
      recRef.current = c.theirs;
      setRec(c.theirs);
      setForm(t);
      safe.reset(t);
      autoRef.current?.reset(t);
      toast("Loaded the saved version.");
      throw new Error("the saved version is loaded");
    }
    const from: string = r0.published?.url ?? "";
    const r = await save("posts", r0.id, fieldsOf(f, r0.date));
    noteOwnSave("posts", r);
    recRef.current = r;
    if (from && f.url !== r0.url) await syncRedirect(from, f.url);
    safe.saved(f);
    setRec(r);
    return f === f0 ? true : { stored: f };
  };

  const auto = useAutosave<Form>({
    value: form,
    ready: loaded && valid,
    save: store,
    delay: timing.typingMs,
    // the address stays as it was: an automatic one keeps following the title (and stays unique)
    onUndo: (back) => setForm(back),
  });
  const autoRef = useRef(auto);
  autoRef.current = auto;

  const urlTouchedRef = useRef(urlTouched);
  urlTouchedRef.current = urlTouched;

  const published = rec?.published != null;
  const oldUrl: string = (rec?.published?.url as string) ?? rec?.url ?? "";
  const locked = published && !unlocked;

  useEffect(() => {
    // the id changed from "new" to the post this editor made: nothing to load
    if (recRef.current && recRef.current.id === id) return;
    let alive = true;
    // the Posts list's own cached query: titles and addresses, not every body
    listCached("posts", { sort: "-date", fields: POSTS_FIELDS }).then((r) => alive && setAll(r)).catch(() => {});
    pb.files.getToken().then((t) => alive && setToken(t)).catch(() => {});
    if (id === "new") { safe.loaded(formRef.current); auto.reset(formRef.current); }
    else {
      getRecord("posts", id)
        .then((r) => {
          if (!alive) return;
          const f = formOf(r);
          loadedMyanmar.current = mostlyMyanmar(f.body);
          setRec(r);
          setForm(f);
          setUrlTouched(r.published != null || r.url !== autoUrl(f));
          safe.loaded(f);
          auto.reset(f);
          setLoaded(true);
        })
        .catch((err) => alive && setLoadError(`Could not load the post: ${errText(err)}`));
    }
    return () => { alive = false; };
  }, [id]);

  // a new post: the title has the focus (Enter in the title moves to the body)
  useEffect(() => { if (id === "new") titleRef.current?.focus(); }, []);

  // setNow: save at once after the render that holds the change
  useEffect(() => {
    if (!soon.current) return;
    soon.current = false;
    void auto.now();
  }, [form]);

  /** Change fields; a new post's address follows title, date and language until edited by hand. */
  const set = (patch: Partial<Form>) => {
    // a field the server refused: its error goes once the owner changes it
    if (Object.keys(patch).some((k) => k in serverErrs)) setServerErrs((e) => { const n = { ...e }; for (const k of Object.keys(patch)) delete (n as any)[k]; return n; });
    setForm((f) => {
      const next = { ...f, ...patch };
      if (!published && !urlTouched && ("title" in patch || "date" in patch || "lang" in patch)) next.url = autoUrl(next);
      formRef.current = next;
      return next;
    });
  };
  /** A click or a pick: save at once. */
  const setNow = (patch: Partial<Form>) => { soon.current = true; set(patch); };

  /** A new post saves first (it needs a record for its images); the error says why it cannot. */
  const ensureRecord = async (): Promise<PostRec> => {
    if (!recRef.current) await auto.flush();
    const r0 = recRef.current;
    if (r0) return r0;
    if (!formRef.current.title.trim()) throw new Error("Add a title before you add images.");
    const why = autoRef.current?.error;
    throw new Error(`Not saved yet${why ? ` (${why})` : ""}. Fix the marked field, then add the image.`);
  };

  /** A body image (paste, drop, the Image button, "/" Image): WebP at most 2000 px (media/image.ts). */
  const uploadBody = async (file: File): Promise<string> => {
    try {
      const { rec: r, stored } = await uploadPostImage(await ensureRecord(), file);
      noteOwnSave("posts", r);
      recRef.current = r;
      setRec(r);
      return stored;
    } catch (err) {
      throw err instanceof Error ? err : new Error(errText(err));
    }
  };

  /** "Upload a cover" opens the alt-text prompt (media/ImageDialog); the cover and its alt text save at once. */
  const runCover = async (file: File, alt: string, progress: Progress): Promise<void> => {
    try {
      const { rec: r, stored } = await uploadPostImage(await ensureRecord(), file, { onProgress: progress });
      noteOwnSave("posts", r);
      recRef.current = r;
      setRec(r);
      setNow({ cover: stored, cover_alt: alt });
      toast("Uploaded.");
    } catch (err) {
      throw err instanceof Error ? err : new Error(errText(err));
    }
  };

  /** Delete a never-published post ("Delete draft" only). */
  const dropDraft = async (r: PostRec, msg: string) => {
    try {
      auto.reset(formRef.current); // nothing waits: leaving must not save again
      await markRemove("posts", r.id);
      safe.reset(formRef.current);
      toast(msg);
      allowLeave();
      go("posts");
    } catch (err) {
      toast(`Could not delete: ${errText(err)}`, "error");
    }
  };

  const onRemove = async () => {
    if (!rec) return go("posts"); // Cancel on a new post: the route guard asks when it has text
    const draft = statusOf(rec) === "New";
    if (!confirm(draft ? "Delete this post? You cannot undo this." : "Remove this post? It leaves the site when you publish.")) return;
    if (draft) return dropDraft(rec, "Deleted.");
    try {
      await auto.flush();
      const r = await markRemove("posts", rec.id);
      noteOwnSave("posts", r);
      setRec(r);
      toast("Removed. It leaves the site when you publish.");
    } catch (err) {
      toast(`Could not remove: ${errText(err)}`, "error");
    }
  };

  const onDiscard = async () => {
    if (!rec || !confirm("Discard changes? The live version comes back.")) return;
    try {
      auto.reset(formRef.current);
      await discard("posts", rec.id);
      const r = await getRecord("posts", rec.id);
      // the address is back to the published one: drop a draft redirect made for the change
      if (r.published?.url) await syncRedirect(r.published.url, r.url);
      const f = formOf(r);
      noteOwnSave("posts", r);
      setRec(r);
      setForm(f);
      safe.reset(f);
      auto.reset(f);
      setUnlocked(false);
      toast("Changes discarded.");
    } catch (err) {
      toast(`Could not discard: ${errText(err)}`, "error");
    }
  };

  /** History: put the version's fields in the form; the autosave saves them (conflict check, redirect, Undo). */
  const onRestore = (fields: Record<string, unknown>) => {
    const r0 = recRef.current;
    if (!r0) return;
    setUrlTouched(true);
    soon.current = true;
    setForm(formOf(merged(r0, fields)));
  };

  const onDuplicate = async () => {
    if (!rec) return;
    try {
      await auto.flush();
      const copy = await duplicatePost(recRef.current ?? rec);
      toast("Duplicated.");
      go("posts", copy.id);
    } catch (err) {
      toast(`Could not duplicate: ${errText(err)}`, "error");
    }
  };

  const images = useMemo(() => imageUrls(rec, token), [rec, token]);
  // heavy work on the body (a parse) waits for a pause in typing: a key stays fast on a long body
  const settledBody = useSettled(form.body);
  const hasMath = useMemo(() => findsMath(settledBody), [settledBody]);
  // a pasted address of one of the posts gets its title as the link text
  const titleFor = (u: string) => all.find((p) => p.url === u.replace(/^https?:\/\/(www\.)?htunteza\.com/, ""))?.title;
  const covers = useMemo(() => coverChoices(rec, images), [rec, images]);
  const coverUrl = covers.find((c) => c.value === form.cover)?.url ?? "";
  const twin = rec && form.lang === "en" ? all.find((p) => p.translation_of === rec.id) : undefined;
  const english = all.filter((p) => p.lang !== "mm" && p.id !== rec?.id);

  const createTwin = async () => {
    if (!rec) return;
    try {
      await auto.flush();
      const f = formRef.current;
      const url = `/mm${f.url}`;
      const r = await createDraft("posts", {
        title: f.title, kind: f.kind, date: fieldsOf(f, rec.date).date, lang: "mm", translation_of: rec.id,
        url, slug: slugOf(url), math: f.math, private: f.private, hide_duck: f.hide_duck, duck: f.duck, body: "",
      });
      toast("Burmese version added.");
      go("posts", r.id);
    } catch (err) {
      toast(`Could not add Burmese version: ${errText(err)}`, "error");
    }
  };

  if (loadError) return (
    <section class="screen" data-screen="posts">
      <p class="error" role="alert">{loadError}</p>
      <p><a href={href("posts")}>Back to posts</a></p>
    </section>
  );
  if (!loaded) return <section class="screen" data-screen="posts"><p class="muted">Loading…</p></section>;

  const status = rec ? statusOf(rec) : "New";
  const tileTitle = clip(form.short_title || form.title, SHORT_MAX);
  const mm = form.lang === "mm" ? "my" : undefined;
  // Rich or Plain (writing/prefs.ts): Automatic gives Plain for Burmese on a phone or tablet
  // the body's script as loaded (not as typed: the editor must not switch while the owner writes)
  const burmeseText = form.lang === "mm" || mostlyMyanmar(form.title) || loadedMyanmar.current;
  const editorKind = chooseEditor(pref, burmeseText);
  const errors: Errors = { ...serverErrs, ...(safe.dirty ? errs : {}) };
  const mathFound = !form.math && hasMath;
  const preview = desktop && tab === "preview";
  const quick = !desktop && pane === "preview";
  const check = (k: "math" | "private" | "hide_duck", label: string) => (
    <label><input type="checkbox" checked={form[k]} onChange={(e) => setNow({ [k]: (e.currentTarget as HTMLInputElement).checked })} /> {label}</label>
  );

  return (
    <section class="screen post-editor" data-screen="posts">
      <div class="split">
        <div class="pe-main">
          <p class="pe-back"><a class="back" href={href("posts")}>← Posts</a></p>
          {safe.prompt}
          <div class="pe-head">
            <h1 lang={mm}>{form.title || (rec ? "Untitled" : "New post")}</h1>
            <StatusPill status={status} />
          </div>
          <StatusLine body={form.body} state={auto.state} savedAt={auto.savedAt} error={auto.error}
            onUndo={auto.canUndo && auto.state === "saved" ? auto.undo : undefined}
            invalid={!!rec && safe.dirty && !valid} waitingNew={!rec && !valid} uploads={uploading} />
          {desktop && <EditorTabs tab={tab} onTab={setTab} what="post" />}
          <div id="epanel" role={desktop ? "tabpanel" : undefined} aria-labelledby={desktop ? (preview ? "etab-preview" : "etab-edit") : undefined}>
            {preview ? (
              <PreviewPane coll="posts" recordId={rec?.id ?? null} fields={() => fieldsOf(formRef.current, recRef.current?.date)} beforeBuild={() => auto.flush()} />
            ) : (<>
              <Field label="Title" required value={form.title} onInput={(v) => set({ title: v })} error={errors.title} inputRef={titleRef}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); bodyApi.current?.focus(); } }} />
              {!desktop && (
                <div class="pe-switch seg" role="group" aria-label="Write or preview">
                  <button type="button" aria-pressed={pane === "write"} onClick={() => setPane("write")}>Write</button>
                  <button type="button" aria-pressed={pane === "preview"} onClick={() => setPane("preview")}>Quick preview</button>
                </div>
              )}
              <div class={`pe-panes show-${quick ? "preview" : "write"}`}>
                <div class="pe-write">
                  <BodyEditor value={form.body} onChange={(v) => set({ body: v })} kind={editorKind} label="Body" lang={mm}
                    upload={uploadBody} onMath={() => { if (!formRef.current.math) setNow({ math: true }); }} titleFor={titleFor}
                    apiRef={bodyApi} onUploads={setUploading}
                    notice={mathFound && (
                      <p class="pe-math-found" role="status">
                        The text has math ($…$).{" "}
                        <button type="button" class="btn btn-quiet btn-inline" onClick={() => setNow({ math: true })}>Show math</button>
                      </p>
                    )} />
                </div>
                {!desktop && <Preview body={settledBody} math={form.math} images={images} lang={form.lang} />}
              </div>
            </>)}
          </div>
        </div>

        {coverFile && (
          <ImageDialog file={coverFile} title="Upload cover image" action="Use as cover"
            run={(alt, progress) => runCover(coverFile, alt, progress)}
            onClose={() => setCoverFile(null)} />
        )}
        <aside class="inspector pe-side" aria-label="Post details">
          <Help id="post-save" label="How saving works" class="pe-save-hint">{SAVE_HINT}</Help>
          <div class="row pe-actions">
            {rec && (status === "Changed" || status === "Leaving") && (
              <button type="button" class="btn btn-quiet" onClick={onDiscard}>Discard changes</button>
            )}
            {status !== "Leaving" && (
              <button type="button" class="btn btn-danger" onClick={onRemove}>{!rec ? "Cancel" : status === "New" ? "Delete" : "Remove"}</button>
            )}
            {rec && <button type="button" class="btn btn-quiet" onClick={onDuplicate}>Duplicate</button>}
          </div>
          {rec && published && (
            <p class="muted">
              Published {fmtDay(rec.published_at)}.
              {" "}Changed since: {rec.pending || rec.unpublish ? "yes" : "no"}.
            </p>
          )}
          <PublishAt coll="posts" rec={rec} onRec={(r) => { recRef.current = r; setRec(r); }} beforeSet={() => auto.flush()} />

          <Section title="Summary and tile" id="post-summary" open forceOpen={!!(serverErrs.summary || serverErrs.date || serverErrs.short_title)}>
            <Field label="Summary" multiline value={form.summary} onInput={(v) => set({ summary: v })} error={errors.summary}
              hint={`${form.summary.length.toLocaleString("en-US")} characters. Search results show about 160.`} />
            <Field label="Type">
              {(fid) => (
                <select id={fid} class="input" value={form.kind} onChange={(e) => setNow({ kind: (e.currentTarget as HTMLSelectElement).value })}>
                  {Object.entries(KIND_LABEL).map(([k, l]) => <option value={k}>{l}</option>)}
                </select>
              )}
            </Field>
            <Field label="Date" type="date" value={form.date} onInput={(v) => set({ date: v })} error={errors.date} />
            <Field
              label="Short title"
              value={form.short_title}
              error={errors.short_title}
              onInput={(v) => set({ short_title: v })}
              hint={`For tiles. ${form.short_title.length.toLocaleString("en-US")} of about ${SHORT_MAX} characters.`}
            />
            <div class="pe-tile" aria-label="Tile preview">
              <span class="pe-tile-h">Posts</span>
              <span class="pe-tile-t" lang={mm}>{tileTitle || "…"}</span>
            </div>
            {!form.short_title && form.title.length > SHORT_MAX && <p class="hint">Tiles cut long titles. Add a short title.</p>}
          </Section>

          <Section title="Cover image" id="post-cover" open forceOpen={!!errors.cover_alt}>
            <Field label="Cover image" hint={covers.length ? "One of this post's images." : "Add an image to the body first."}>
              {(fid) => (
                <select id={fid} class="input" value={form.cover} disabled={!covers.length && !form.cover}
                  onChange={(e) => setNow(pickCover(formRef.current, (e.currentTarget as HTMLSelectElement).value))}>
                  <option value="">No cover</option>
                  {form.cover && !covers.some((c) => c.value === form.cover) && <option value={form.cover}>{form.cover} (not among the images)</option>}
                  {covers.map((c) => <option value={c.value}>{c.value}</option>)}
                </select>
              )}
            </Field>
            {coverUrl && <img class="pe-cover" src={coverUrl} alt="" width={160} />}
            <p>
              <label class="btn btn-quiet upload-btn">Upload cover
                <input type="file" accept="image/*" aria-label="Upload cover image"
                  onChange={(e) => { const el = e.currentTarget as HTMLInputElement; const f = el.files?.[0]; el.value = ""; if (f) setCoverFile(f); }} />
              </label>
            </p>
            {form.cover && (
              <Field label="Cover alt text" required multiline value={form.cover_alt} error={errors.cover_alt}
                onInput={(v) => set({ cover_alt: v })} hint="Used by link previews and the Posts tile." />
            )}
          </Section>

          <Section title="Address and publishing" id="post-address" forceOpen={!!errors.url || !!serverErrs.url}>
            <Field
              label={locked ? "Address 🔒" : "Address"}
              required
              value={form.url}
              readOnly={locked}
              onInput={(v) => { setUrlTouched(true); set({ url: v.trim() }); }}
              error={errors.url}
              hint={published ? (
                <>
                  {locked ? "Locked (live). " : ""}
                  A change adds a redirect.
                  {oldUrl && form.url !== oldUrl && <> Old address: <code>{oldUrl}</code>.</>}
                </>
              ) : urlTouched ? undefined : "Made from the date and the title."}
            />
            {locked && <button type="button" class="btn btn-quiet" onClick={() => setUnlocked(true)}>Unlock</button>}
            <Field label="Language">
              {(fid) => (
                <select id={fid} class="input" value={form.lang} onChange={(e) => setNow({ lang: (e.currentTarget as HTMLSelectElement).value as Form["lang"] })}>
                  <option value="en">English</option>
                  <option value="mm">Burmese (မြန်မာ)</option>
                </select>
              )}
            </Field>
            {form.lang === "mm" && <MmOffNote on={mmLive} />}
            {form.lang === "en" ? (
              <div class="field">
                <span class="label">Burmese version</span>
                {twin ? (
                  <a href={href("posts", twin.id)} lang="my">{twin.title || twin.url}</a>
                ) : rec ? (
                  <button type="button" class="btn btn-quiet" onClick={createTwin}>Add Burmese version</button>
                ) : (
                  <p class="hint">Write a title first.</p>
                )}
              </div>
            ) : (
              <Field label="English original">
                {(fid) => (
                  <select id={fid} class="input" value={form.translation_of} onChange={(e) => setNow({ translation_of: (e.currentTarget as HTMLSelectElement).value })}>
                    <option value="">None</option>
                    {english.map((p) => <option value={p.id}>{p.title || p.url}</option>)}
                  </select>
                )}
              </Field>
            )}
            <div class="field pe-checks">{check("private", "Private")}</div>
            <div class="field pe-checks">
              {check("hide_duck", "Hide the duck")}
              <p class="hint">Serious post (no duck).</p>
            </div>
            {!form.hide_duck && (
              <DuckPicker label="Duck" auto="duck" dataKey="duck" value={form.duck || "auto"}
                hint="Automatic: the duck builds as the reader scrolls."
                error={postDuckProblem(form.duck)} onSet={(v) => setNow({ duck: v === "auto" ? "" : v })} />
            )}
            {(form.math || hasMath) && (
              <div class="field pe-checks">{check("math", "Show math ($…$) as formulas")}</div>
            )}
          </Section>

          <Section title="Writing editor" id="post-writing">
            <Field label="Editor on this device" hint="Automatic: Plain for Burmese on phones.">
              {(fid) => (
                <select id={fid} class="input" value={pref} onChange={(e) => { const v = (e.currentTarget as HTMLSelectElement).value as EditorPref; setPref(v); setPrefState(v); }}>
                  <option value="auto">Automatic (now: {chooseEditor("auto", burmeseText) === "rich" ? "Rich" : "Plain"})</option>
                  <option value="rich">Rich</option>
                  <option value="plain">Plain</option>
                </select>
              )}
            </Field>
          </Section>

          {postLine(weight, String(rec?.published?.url ?? rec?.url ?? "")) && <p class="hint" data-weight>{postLine(weight, String(rec?.published?.url ?? rec?.url ?? ""))} The budget counts the page without images.</p>}
          <WhyButton id={rec?.id} />
          <History coll="posts" rec={rec} onRestore={onRestore} />
        </aside>
        <SplitHandle />
      </div>
      {conflict.dialog}
    </section>
  );
}
