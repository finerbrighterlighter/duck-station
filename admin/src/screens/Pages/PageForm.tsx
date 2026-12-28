/**
 * One page: title, description, Markdown body (Write / Preview tabs, the site's renderer),
 * and the structured `data` fields of its kind. The Blood page also lists the donation
 * centres (with their order) and edits the gallery: add photos (media/ImageDialog: alt text
 * required, WebP full + 480 px thumbnail as the importer), remove photos, alt texts, order.
 * Protected documents: institution, "private" and the disclosure flag; the password hash
 * and the file path stay read-only.
 * Every change saves by itself (forms/record.tsx). Desktop: "Edit" | "Preview" tabs, the
 * preview is the real page built from the form (preview/PreviewPane.tsx).
 */
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { list, save } from "../../data";
import { uploadGalleryPhoto } from "../../media/actions";
import { ImageDialog } from "../../media/ImageDialog";
import { toast, ask } from "../../ui";
import { getIn, moveItem, setIn } from "../../forms/json";
import { FormGate, RecordActions, useRecordForm } from "../../forms/record";
import { MoveButtons, useDragList } from "../../forms/Reorder";
import { humanKey } from "../../forms/TypedValue";
import { pb } from "../../pb";
import { go, href } from "../../route";
import { statusOf } from "../../status";
import type { BloodCentreRec, InstitutionRec, PageRec } from "../../records";
import { Field, StatusPill } from "../../ui";
import { EditorTabs, Section, useDesktop, type EditorTab } from "../../forms/editor";
import { PreviewPane } from "../../preview/PreviewPane";
import { MarkdownField } from "../Text/MarkdownField";
import { DATA_KEYS, FIXED_KEYS, galleryProblems, pageForm, pageFields, pageKind, twinUrl, validatePage, type GalleryPhoto, type PageForm as Form } from "./pages";
import "../../forms/forms.css";
import { SplitHandle } from "../../ui/layout";
import { MmOffNote, useBurmeseLive } from "../../burmese";
import { TimelinePanel } from "./Timeline";
import { Help } from "../../ui/Help";

export function PageEditor({ id }: { id: string }) {
  const mmLive = useBurmeseLive();
  const [all, setAll] = useState<PageRec[]>([]);
  const [token, setToken] = useState("");
  const [tab, setTab] = useState<EditorTab>("edit");
  const desktop = useDesktop();
  const f = useRecordForm<Form, "pages">({
    coll: "pages",
    id,
    toForm: pageForm,
    toFields: pageFields,
    validate: validatePage,
    onDeleted: () => go("pages"),
  });
  useEffect(() => {
    list("pages", { sort: "url" }).then(setAll).catch(() => {});
    pb.files.getToken().then(setToken).catch(() => {});
  }, [id]);

  return (
    <FormGate f={f} back={href("pages")} backLabel="Pages">
      {() => {
        const rec = f.rec!;
        const form = f.form;
        const kind = pageKind(rec);
        const mm = rec.lang === "mm";
        const twin = all.find((p) => p.url === twinUrl(rec.url));
        const setData = (path: string[], v: unknown) => f.set((x) => ({ ...x, data: setIn(x.data, path, v) }));
        const setDataNow = (path: string[], v: unknown) => f.setNow((x) => ({ ...x, data: setIn(x.data, path, v) }));
        const dataText = (path: string[]) => String(getIn(form.data, path) ?? "");
        const shown = new Set([...DATA_KEYS[kind], ...FIXED_KEYS]);
        const rest = Object.keys(form.data).filter((k) => !shown.has(k));
        const preview = desktop && tab === "preview";
        return (
          <section class="screen rf" data-screen="pages" data-form={`page-${kind}`}>
            <div class="split">
              <div class="rf-main">
                <p><a class="back" href={href("pages")}>← Pages</a></p>
                {f.prompt}
                <div class="rf-head"><h1 lang={mm ? "my" : undefined}>{form.title || rec.url}</h1><StatusPill status={f.status} /></div>
                <p class="muted"><code>{rec.url}</code> · {mm ? "Burmese" : "English"}
                  {twin && <> · <a href={href("pages", twin.id)}>{mm ? "English version" : "Burmese version"}</a></>}
                </p>
                {mm && <MmOffNote on={mmLive} />}
                {desktop && <EditorTabs tab={tab} onTab={setTab} what="page" />}
                <div id="epanel" role={desktop ? "tabpanel" : undefined} aria-labelledby={desktop ? (preview ? "etab-preview" : "etab-edit") : undefined}>
                {preview ? (
                  <PreviewPane coll="pages" recordId={rec.id} fields={() => pageFields(f.form, f.rec)} beforeBuild={() => f.auto.flush()} />
                ) : (<>
                <Field label="Title" required value={form.title} error={f.errors.title} onInput={(v) => f.set({ title: v })} />
                {kind !== "document" && (
                  <Field label="Description" multiline value={dataText(["description"])} error={f.errors.description}
                    onInput={(v) => setData(["description"], v)}
                    hint={`${dataText(["description"]).length.toLocaleString("en-US")} characters. Search results show it.`} />
                )}
                {kind === "cv" && (
                  <Field label="Intro (left column)" multiline value={dataText(["intro"])} onInput={(v) => setData(["intro"], v)}
                    hint="Empty: the site's default intro." />
                )}
                {kind === "blood" && (
                  <div class="rf-grid">
                    <Field label="Centres heading" value={dataText(["blood", "title"])} onInput={(v) => setData(["blood", "title"], v)} />
                    <Field label="Gallery heading" value={dataText(["gallery_title"])} onInput={(v) => setData(["gallery_title"], v)} hint="Empty: “Gallery”." />
                    <div class="rf-wide">
                      <Field label="Intro under the title" multiline value={dataText(["blood", "intro"])} onInput={(v) => setData(["blood", "intro"], v || null)}
                        hint="Empty: the site's default intro." />
                    </div>
                  </div>
                )}
                {kind === "blood" && !mm && (
                  /* tiles A (2026-12-05): data.blood.donations of the English record, read by the Blood donations tile */
                  <fieldset class="field rf-grid" data-group="donations">
                    <legend class="label">Donations (Blood donations tile)</legend>
                    <Field label="Donations so far" type="number" value={dataText(["blood", "donations", "count"])}
                      onInput={(v) => setData(["blood", "donations", "count"], v === "" ? null : Number(v))} hint="Empty: the tile says “No count yet.”" />
                    <Field label="Last donation" type="date" value={dataText(["blood", "donations", "last"])}
                      onInput={(v) => setData(["blood", "donations", "last"], v)} />
                    <Field label="Days between donations" type="number" value={dataText(["blood", "donations", "gap_days"])}
                      onInput={(v) => setData(["blood", "donations", "gap_days"], v === "" ? null : Number(v))}
                      hint="Empty: 90 days." />
                  </fieldset>
                )}

                <div class="field">
                  <p class="label">Body</p>
                  <MarkdownField label="Body" value={form.body} onChange={(v) => f.set({ body: v })} math />
                  {kind === "document" && <p class="hint">Visitors see the PDF after the password. Leave the body empty.</p>}
                </div>

                {isAbout(rec.url) && (
                  <Section title="Timeline" id="page-timeline" open>
                    <TimelinePanel body={form.body} config={form.data.timeline} mm={mm}
                      onSet={(change, now) => (now ? f.setNow : f.set)((x) => ({ ...x, data: withTimeline(x.data, change(x.data?.timeline)) }))} />
                  </Section>
                )}

                {kind === "document" && (
                  <Section title="Protected document" id="page-document" open>
                    <DocumentFields form={form} setData={setDataNow} />
                  </Section>
                )}

                {kind === "blood" && form.gallery && (
                  <Section title={`Gallery (${form.gallery.length.toLocaleString("en-US")} photos)`} id="page-gallery" open>
                    <Gallery rec={rec} token={token} photos={form.gallery}
                      onChange={(g) => f.set({ gallery: g })} onChangeNow={(g) => f.setNow({ gallery: g })} />
                  </Section>
                )}

                {rest.length > 0 && (
                  <Section title="Other data" id="page-other" hint="Edit in Advanced.">
                    <div class="field rf-extra">
                      <dl>{rest.map((k) => <><dt>{humanKey(k)}</dt><dd><code>{JSON.stringify(form.data[k])}</code></dd></>)}</dl>
                    </div>
                  </Section>
                )}
                </>)}
                </div>
              </div>
              <aside class="inspector" aria-label="Page actions">
                <RecordActions f={f} yaml={href("text", "pages", rec.id)} noRemove>
                  <p class="hint">Change the address and language in Advanced.</p>
                  {kind === "blood" && <Centres mm={mm} />}
                </RecordActions>
              </aside>
              <SplitHandle />
            </div>
            {f.dialog}
          </section>
        );
      }}
    </FormGate>
  );
}

/** The About page and its Burmese twin have the timeline (templates/about/index.astro). */
export const isAbout = (url: unknown) => url === "/about/" || url === "/mm/about/";

/** `data` with the timeline settings; no rows: no key (the page builds as before). */
export function withTimeline(data: Record<string, any>, rows: unknown[]): Record<string, any> {
  const { timeline: _old, ...rest } = data ?? {};
  return rows.length ? { ...rest, timeline: rows } : rest;
}

function DocumentFields({ form, setData }: { form: Form; setData: (p: string[], v: unknown) => void }) {
  const [insts, setInsts] = useState<InstitutionRec[]>([]);
  useEffect(() => { list("institutions", { sort: "name" }).then(setInsts).catch(() => {}); }, []);
  const doc = form.data.protected_document ?? {};
  const inst = String(form.data.institution ?? "");
  return (
    <div class="rf-grid">
      <Field label="Institution">
        {(fid) => (
          <select id={fid} class="input" value={inst} onChange={(e) => setData(["institution"], (e.currentTarget as HTMLSelectElement).value)}>
            {!insts.some((i) => i.key === inst) && <option value={inst}>{inst || "(none)"}</option>}
            {insts.map((i) => <option value={i.key}>{i.name}</option>)}
          </select>
        )}
      </Field>
      <Field label="Document ID" value={String(doc.document_id ?? "")} readOnly hint="Read-only." />
      <div class="rf-wide"><Field label="PDF address" value={String(doc.document_path ?? "")} readOnly hint="Read-only." /></div>
      <div class="field">
        <label><input type="checkbox" checked={!!form.data.private} onChange={(e) => setData(["private"], (e.currentTarget as HTMLInputElement).checked)} /> Private</label>
        <p class="hint">Not in lists or the sitemap.</p>
      </div>
      <div class="field">
        <label><input type="checkbox" checked={!!doc.accepted_public_disclosure}
          onChange={(e) => setData(["protected_document", "accepted_public_disclosure"], (e.currentTarget as HTMLInputElement).checked)} /> Allow on the public site</label>
        <p class="hint">Publish stops when this is off.</p>
      </div>
    </div>
  );
}

/**
 * Gallery: add photos, remove photos, alt text and order. A photo without its files on
 * the record is marked. New photos go first (newest first, as the importer); their files
 * upload at once, and every gallery change saves by itself. A removed photo's files stay in
 * the media library as "Not used" (delete them there), so Discard can still go back.
 */
function Gallery(p: {
  rec: PageRec; token: string; photos: GalleryPhoto[];
  /** typing (alt text): saves after a pause */
  onChange: (g: GalleryPhoto[]) => void;
  /** add, remove, move: saves at once */
  onChangeNow: (g: GalleryPhoto[]) => void;
}) {
  const move = (a: number, b: number) => p.onChangeNow(moveItem(p.photos, a, b));
  const drag = useDragList(move);
  const [latest, setLatest] = useState<PageRec>(p.rec);
  useEffect(() => setLatest(p.rec), [p.rec]);
  const latestRef = useRef(latest);
  latestRef.current = latest;
  const photosRef = useRef(p.photos);
  photosRef.current = p.photos;
  const [queue, setQueue] = useState<File[]>([]);
  const stored = useMemo(() => new Set<string>(latest.images ?? []), [latest]);
  const notes = galleryProblems(p.photos);
  const remove = async (i: number) => {
    const g = p.photos[i];
    if (!(await ask({ title: `Remove photo ${i + 1}?`, body: "It leaves the site when you publish.", yes: "Remove" }))) return;
    p.onChangeNow(p.photos.filter((_, j) => j !== i));
  };
  return (
    <div class="field gal">
      <p class="hint">Each new photo needs alt text.</p>
      <p>
        <label class="btn btn-quiet upload-btn">Upload photos
          <input type="file" accept="image/*" multiple aria-label="Upload photos to the gallery"
            onChange={(e) => { const el = e.currentTarget as HTMLInputElement; const fs = [...(el.files ?? [])]; el.value = ""; setQueue((q) => [...q, ...fs]); }} />
        </label>
      </p>
      {notes.map((n) => <p class="error">{n}</p>)}
      <ol class="gal-list">
        {p.photos.map((g, i) => {
          const ok = stored.has(g.thumb) && stored.has(g.full);
          return (
            <li class="gal-item" {...drag.row(i)}>
              {ok
                ? <img src={pb.files.getURL(latest, g.thumb, p.token ? { token: p.token } : undefined)} alt="" width={120} height={120} loading="lazy" />
                : <span class="gal-missing">File missing: the photo is hidden</span>}
              <div class="gal-fields">
                <label class="label" for={`gal-alt-${i}`}>Photo {i + 1} alt text{g.date ? ` (${g.date})` : ""}</label>
                <textarea id={`gal-alt-${i}`} class="input" rows={2} value={g.alt ?? ""}
                  onInput={(e) => p.onChange(setIn(p.photos, [i], { ...g, alt: (e.currentTarget as HTMLTextAreaElement).value }))} />
                <span class="mv">
                  <MoveButtons i={i} n={p.photos.length} what={`photo ${i + 1}`} onMove={move} />
                  <button type="button" class="btn btn-quiet btn-danger" aria-label={`Remove photo ${i + 1}`} onClick={() => remove(i)}>Remove</button>
                </span>
              </div>
            </li>
          );
        })}
      </ol>
      {queue[0] && (
        <ImageDialog key={`${queue[0].name}-${queue.length}`} file={queue[0]} title={`Upload photo${queue.length > 1 ? ` (${queue.length - 1} more)` : ""}`} action="Add to gallery"
          run={async (alt, progress) => {
            const { rec, entry } = await uploadGalleryPhoto(latestRef.current, queue[0], alt, { onProgress: progress });
            latestRef.current = rec;
            setLatest(rec);
            p.onChangeNow([entry, ...photosRef.current]);
            toast("Uploaded.");
          }}
          onClose={() => setQueue((q) => q.slice(1))} />
      )}
    </div>
  );
}

/** Centres in list order: `order`, then name (as the site, web/src/lib/pb.ts). */
export function centreOrder(recs: BloodCentreRec[]): BloodCentreRec[] {
  const o = (r: BloodCentreRec) => (typeof r.order === "number" ? r.order : Number.POSITIVE_INFINITY);
  return [...recs].sort((a, b) => o(a) - o(b) || String(a.name ?? "").localeCompare(String(b.name ?? "")));
}

/** Each centre whose place changed: {id: new order}. */
export function centreOrders(recs: BloodCentreRec[]): Record<string, number> {
  const out: Record<string, number> = {};
  recs.forEach((r, i) => { if (r.order !== i) out[r.id] = i; });
  return out;
}

/** The donation centres (blood_centres) that the Blood pages list, with their order. */
function Centres({ mm }: { mm: boolean }) {
  const [recs, setRecs] = useState<BloodCentreRec[] | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () => list("blood_centres").then((r) => setRecs(centreOrder(r))).catch(() => setRecs([]));
  useEffect(() => { load(); }, []);
  /** A move saves the new order at once (pending until Publish). */
  const move = async (a: number, b: number) => {
    if (!recs || busy) return;
    const next = moveItem(recs, a, b);
    setRecs(next);
    setBusy(true);
    try {
      for (const [id, order] of Object.entries(centreOrders(next))) await save("blood_centres", id, { order });
      toast("Order saved.");
      await load();
    } catch (e) {
      toast(`Could not save the order: ${e instanceof Error ? e.message : String(e)}`, "error");
      await load();
    } finally {
      setBusy(false);
    }
  };
  const drag = useDragList((a, b) => void move(a, b));
  return (
    <div class="field">
      <h2 class="rf-side-h">Donation centres</h2>
      <Help id="centres">Both Blood pages list these centres in this order{mm ? ", with their Burmese fields" : ""}. Drag to change the order.</Help>
      {!recs ? <p class="muted">Loading…</p> : (
        <ol class="list centres-list" aria-label="Donation centres">
          {recs.map((c, i) => (
            <li {...drag.row(i)}>
              <a href={href("pages", "centre", c.id)}><span>{c.name}</span><StatusPill status={statusOf(c)} /></a>
              <MoveButtons i={i} n={recs.length} what={c.name || `centre ${i + 1}`} onMove={(a, b) => void move(a, b)} disabled={busy} />
            </li>
          ))}
        </ol>
      )}
      <p><a class="btn btn-quiet" href={href("pages", "centre", "new")}>New centre</a></p>
    </div>
  );
}
