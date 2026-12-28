/**
 * Work editor (mockup admin-phone.png screen 2). `id` is a works record id or "new".
 *
 * Every edit saves by itself (UX redesign Q3, ui/autosave.tsx): createDraft / save, pending
 * only, with "Saved" and Undo on the save line (the last save burst; Undo never deletes a record).
 * A new work is made at the first save with a title. New people from the author list are
 * made after the work, in one batch; people this editor made that no work uses any more
 * (after an Undo, a second fill, a discard) are deleted (Phase 0 bug 8).
 * Remove → markRemove; Discard changes → discard. A picked PDF uploads at once.
 * The address follows the title for New works; a published address is locked until
 * Unlock, and a change adds one redirect from the live address.
 *
 * Order (Q6, Q9): the content first (type, title, venue, date, authors, abstract), then
 * folded sections: identifiers and links, the PDF, address and tile, facts,
 * topics. A new work shows identifiers and links first (owner-efficiency C5): a DOI or
 * PubMed ID fills the rest. Desktop: "Edit" | "Preview" tabs (preview/PreviewPane.tsx). "Publish at" (Q8)
 * sits in the side panel.
 */
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { discard, list, listCached, markRemove, save, createDraft } from "../../data";
import { PEOPLE_FIELDS, WORKS_FIELDS } from "../../lists";
import { pb } from "../../pb";
import { go, href } from "../../route";
import { statusOf } from "../../status";
import { Field, History, StatusPill, allowLeave, toast, useConflict, useEditorSafety, askDiscard, LoadError } from "../../ui";
import { WhyButton } from "../../ui/Why";
import { useAutosave, type SaveResult } from "../../ui/autosave";
import { noteOwnSave } from "../../ui/Conflict";
import { adoptNew, EditorTabs, freeUrl, SaveBar, SaveLine, Section, serverFieldErrors, timing, useDesktop, type EditorTab } from "../../forms/editor";
import { PublishAt } from "../../forms/PublishAt";
import { PreviewPane } from "../../preview/PreviewPane";
import { duplicateWork } from "../../duplicate";
import { doiError, normaliseDoi, normalisePmid, pmidError } from "@site/lib/identifiers";
import { EXHIBITION_LABEL_MAX } from "@site/lib/exhibition";
import { Identifiers } from "./Identifiers";
import { Links, linkErrors, linksForSave, linksFrom, type LinkRow } from "./Links";
import type { PmidWork } from "./pubmed";
import { slugOfUrl, TYPE_LABEL, WORK_TYPES, workUrl, type DoiWork, type Researcher } from "./doi";
import { FactsSlots, factsForSave, factsFrom, type Facts } from "./FactsSlots";
import { dropOrphanPeople, freePdfPath, moveAddress, removePdf, savePeople, uploadPdf } from "./saveWork";
import { PdfControl, type PdfStage } from "../../media/PdfControl";
import { AuthorPicker } from "./AuthorPicker";
import { authorsForSave, peopleFrom, rowsFrom, rowsFromDoi, type Person, type Row } from "./authors";
import { Tags } from "./Tags";
import "./works.css";
import { SplitHandle } from "../../ui/layout";
import { Help } from "../../ui/Help";
import { merged, type InstitutionRec, type WorkRec } from "../../records";
import { getRecord } from "../../data";

type Form = {
  type: string; title: string; short_title: string; exhibition_label: string; venue: string; date: string; doi: string; pmid: string; url: string;
  institution: string; authors: Row[]; abstract: string; pdf_path: string; facts: Facts; steps: unknown;
  conditions: string[]; datasource: string[]; methods: string[]; links: LinkRow[];
};

/** Fields a lookup (Fill from DOI / PubMed ID) may fill. */
type FillKey = "doi" | "title" | "venue" | "date" | "abstract" | "authors";
type Incoming = Partial<Record<Exclude<FillKey, "authors">, string>> & { authors?: { rows: Row[]; people: Person[] } };
/** A filled value that differs from what the owner already typed: asked, never replaced silently. */
type Ask = { key: FillKey; label: string; from: string; to: string };
const FILL_LABEL: Record<FillKey, string> = {
  doi: "DOI", title: "title", venue: "journal", date: "date", abstract: "abstract", authors: "authors",
};

const TOPICS = [
  ["conditions", "Conditions"], ["datasource", "Data sources"], ["methods", "Methods"],
] as const;

const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);

function formFrom(rec: WorkRec | null, people: Person[]): Form {
  return {
    type: rec?.type || "journal",
    title: rec?.title ?? "",
    short_title: rec?.short_title ?? "",
    exhibition_label: rec?.exhibition_label ?? "",
    venue: rec?.venue ?? "",
    date: (rec?.date ?? "").slice(0, 10),
    doi: rec?.doi ?? "",
    pmid: rec?.pmid ?? "",
    url: rec?.url ?? "",
    institution: rec?.institution ?? "",
    authors: rowsFrom(rec?.authors, people),
    abstract: rec?.abstract ?? "",
    pdf_path: rec?.pdf_path ?? "",
    facts: factsFrom(rec?.facts),
    steps: rec?.steps, // retired "data steps" (no editor since 2026-12-03): saved back as stored
    conditions: strs(rec?.conditions),
    datasource: strs(rec?.datasource),
    methods: strs(rec?.methods),
    links: linksFrom(rec?.sources),
  };
}

/** Field errors of a work form; an error holds the save. */
export function workErrors(form: Form): Record<string, string> {
  const e: Record<string, string> = {};
  if (!form.title.trim()) e.title = "Write a title.";
  if (form.exhibition_label.trim().length > EXHIBITION_LABEL_MAX) e.exhibition_label = `Use ${EXHIBITION_LABEL_MAX} characters or fewer.`;
  if (form.date && !/^\d{4}-\d{2}-\d{2}$/.test(form.date)) e.date = "Use the form YYYY-MM-DD.";
  if (!/^\/works\/[a-z]+\/[^/\s]+\/$/.test(form.url)) e.url = "The address looks like /works/journal/2026_title_words/.";
  if (doiError(form.doi)) e.doi = doiError(form.doi);
  if (pmidError(form.pmid)) e.pmid = pmidError(form.pmid);
  for (const [k, v] of Object.entries(linkErrors(form.links))) e[`link:${k}`] = v;
  return e;
}

/** The stored steps as every save wrote them: titled rows, trimmed, at most five. */
function stepsForSave(v: unknown): { title: string; detail: string }[] {
  return (Array.isArray(v) ? v : [])
    .filter((s) => s && typeof s === "object")
    .map((s) => ({ title: String(s.title ?? "").trim(), detail: String(s.detail ?? "").trim() }))
    .filter((s) => s.title)
    .slice(0, 5);
}

/** The record fields a form writes (also the Preview's input). */
function fieldsOf(form: Form): Record<string, unknown> {
  return {
    type: form.type,
    title: form.title.trim(),
    short_title: form.short_title.trim(),
    exhibition_label: form.exhibition_label.trim(),
    venue: form.venue.trim(),
    date: form.date ? `${form.date} 00:00:00.000Z` : "",
    doi: normaliseDoi(form.doi),
    pmid: normalisePmid(form.pmid),
    sources: linksForSave(form.links),
    url: form.url,
    slug: slugOfUrl(form.url),
    institution: form.institution,
    authors: authorsForSave(form.authors),
    abstract: form.abstract,
    pdf_path: form.pdf_path,
    facts: factsForSave(form.facts),
    steps: stepsForSave(form.steps),
    conditions: form.conditions,
    datasource: form.datasource,
    methods: form.methods,
  };
}

/** What the autosave compares for people: the data, not the bookkeeping (id, dirty). */
const peopleData = (ppl: Person[]) => ppl.map((p) => ({ key: p.key, name: p.name, orcid: p.orcid, affiliations: p.affiliations }));

/** The site's tile cut rule for works without a short title (web/src/components/tiles/Works.astro). */
export function tileTitle(title: string, short: string, n = 48): string {
  if (short) return short;
  if (title.length <= n) return title;
  const cut = title.slice(0, n);
  const sp = cut.lastIndexOf(" ");
  return cut.slice(0, sp > 20 ? sp : n).replace(/[,:;\s]+$/, "") + "…";
}

export function WorkEditor({ id }: { id: string }) {
  const [rec, setRec] = useState<WorkRec | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [institutions, setInstitutions] = useState<InstitutionRec[]>([]);
  const [allWorks, setAllWorks] = useState<WorkRec[]>([]);
  const [form, setForm] = useState<Form>(() => formFrom(null, []));
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [urlTouched, setUrlTouched] = useState(false);
  const [asks, setAsks] = useState<{ ask: Ask; value: Incoming }[]>([]);
  const [unlocked, setUnlocked] = useState(false);
  const [pdfStage, setPdfStage] = useState<PdfStage>({ file: null, removed: false });
  const [pdfError, setPdfError] = useState("");
  const [pdfBusy, setPdfBusy] = useState(false);
  const [doiWarning, setDoiWarning] = useState("");
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [tab, setTab] = useState<EditorTab>("edit");
  const [doiFirst] = useState(id === "new");
  const desktop = useDesktop();
  const recRef = useRef(rec);
  recRef.current = rec;
  const peopleRef = useRef(people);
  peopleRef.current = people;
  const formRef = useRef(form);
  formRef.current = form;
  const soon = useRef(false);
  /** people this editor made (key → id): deleted again when no work uses them */
  const madePeople = useRef(new Map<string, string>());
  const [serverErrs, setServerErrs] = useState<Record<string, string>>({});
  const conflict = useConflict();

  const errs = workErrors(form);
  const valid = Object.keys(errs).length === 0;
  const validRef = useRef(valid);
  validRef.current = valid;
  const loadedRef = useRef(loaded);
  loadedRef.current = loaded;

  // the people list travels with the form: a person made in the editor exists only here until the save
  const safe = useEditorSafety<{ form: Form; people: Person[] }>({
    key: `works/${id}`,
    value: { form, people },
    onRestore: (v) => { setPeople(v.people); setForm(v.form); setUrlTouched(true); },
    onSave: () => void auto.flush(),
    autosaved: () => loadedRef.current && validRef.current,
  });

  type Value = { form: Form; people: ReturnType<typeof peopleData> };
  const value: Value = useMemo(() => ({ form, people: peopleData(people) }), [form, people]);

  /** One autosave; a server field error shows at its field. */
  const store = async (v: Value): Promise<SaveResult<Value>> => {
    try {
      const ok = await storeOnce(v);
      setServerErrs({});
      return ok;
    } catch (err) {
      const fe = serverFieldErrors(err, { url: "Another work already uses this address. Change the address." }, { slug: "url" }, Object.keys(formFrom(null, [])));
      if (Object.keys(fe).length) { setServerErrs(fe); throw new Error("fix the marked field"); }
      throw err instanceof Error && !(err as any).response ? err : new Error(String((err as any)?.message ?? err));
    }
  };

  /** The address redirect, the work (made or saved), then its new people; then orphans go. */
  const storeOnce = async (v: Value): Promise<SaveResult<Value>> => {
    let f = v.form;
    const r0 = recRef.current;
    // an address that follows the title: "-2", "-3", … when another work has it
    if (!urlTouchedRef.current && !r0?.published && !r0?.url_locked && f.url !== r0?.url) {
      const url = await freeUrl("works", f.url, r0?.id ?? null);
      if (url !== f.url) {
        const was = f.url;
        f = { ...f, url };
        setForm((cur) => (cur.url === was ? { ...cur, url } : cur));
      }
    }
    const fields = fieldsOf(f);
    // another tab or device saved this work since it was opened: ask first (ui/Conflict.tsx)
    if (r0) {
      const c = await conflict.check("works", r0, fields);
      if (c.choice === "cancel") throw new Error("you selected Cancel. Edit again to save");
      if (c.choice === "theirs") { await load("reset"); toast("Loaded the saved version."); throw new Error("the saved version is loaded"); }
    }
    const live: string | undefined = r0?.published ? (r0.published.url ?? r0.url) : undefined;
    if (r0 && live !== undefined && f.url !== r0.url) {
      await moveAddress(live, f.url);
      fields.url_locked = true;
    }
    let made = false;
    if (r0) {
      const r = await save("works", r0.id, fields);
      noteOwnSave("works", r);
      recRef.current = r;
      setRec(r);
    } else {
      const rec = await createDraft("works", fields);
      noteOwnSave("works", rec);
      recRef.current = rec;
      setRec(rec);
      adoptNew(rec.id);
      allowLeave();
      go("works", rec.id); // the same editor stays (Works/index.tsx keys it by editorKey)
      made = true;
    }
    // the people after the work: a refused work leaves no new people behind
    const before = peopleRef.current;
    const stored = await savePeople(f.authors, before);
    for (const p of stored) if (p.id && !before.find((x) => x.key === p.key)?.id) madePeople.current.set(p.key, p.id);
    // the people as stored (ids, not dirty); people added meanwhile stay
    peopleRef.current = peopleRef.current.map((p) => stored.find((x) => x.key === p.key) ?? p);
    setPeople(peopleRef.current);
    safe.saved({ form: f, people: peopleRef.current });
    // people this editor made that no work uses any more go (best effort: the save itself is done)
    await dropMadePeople(new Set(f.authors.map((r) => r.person)));
    // no Undo for the save that made the work (Undo never deletes); an address made unique is what was stored
    return f === v.form ? (made ? "made" : true) : { stored: { ...v, form: f }, made };
  };

  /** Deleted people stay in the picker as not-yet-made (a pick makes them again). */
  const forget = (ppl: Person[], keys: string[]): Person[] => {
    for (const k of keys) madePeople.current.delete(k);
    return ppl.map((p) => (keys.includes(p.key) ? { ...p, id: "", dirty: true } : p));
  };

  /** Discard, Delete draft: the people this editor made that no work uses go. */
  const dropMadePeople = async (keep: Set<string>) => {
    try {
      const gone = await dropOrphanPeople(madePeople.current, keep);
      // from the people as they are now (a fill may have added some meanwhile)
      if (gone.length) { peopleRef.current = forget(peopleRef.current, gone); setPeople(peopleRef.current); }
    } catch { /* best effort: the People screen lists them */ }
  };

  const initial = useRef<Value | null>(null);
  const auto = useAutosave<Value>({
    value,
    ready: loaded && valid && !pdfBusy,
    save: store,
    delay: timing.typingMs,
    // the address stays as it was: an automatic one keeps following the title (and stays unique)
    onUndo: (back) => setForm(back.form),
  });

  const load = async (after: "open" | "reset" = "open") => {
    const rid = recRef.current?.id ?? (id === "new" ? null : id);
    try {
      const [r, ppl, works, insts] = await Promise.all([
        rid ? getRecord("works", rid) : Promise.resolve(null),
        // people fresh (a save writes their affiliations back); the works from the Works list's
        // cached query (no request when the list was open)
        list("researchers", { sort: "name", fields: PEOPLE_FIELDS }) as Promise<Researcher[]>,
        listCached("works", { sort: "-date,title", fields: WORKS_FIELDS }),
        listCached("institutions", { sort: "name", fields: "id,name,short_name,key" }),
      ]);
      recRef.current = r;
      setRec(r);
      const persons = peopleFrom(ppl);
      setPeople(persons);
      setInstitutions(insts);
      setAllWorks(works);
      const f = formFrom(r, persons);
      setForm(f);
      if (after === "open") safe.loaded({ form: f, people: persons });
      else safe.reset({ form: f, people: persons });
      const v = { form: f, people: peopleData(persons) };
      if (!r) initial.current = v;
      auto.reset(v);
      setUnlocked(false);
      setPdfStage({ file: null, removed: false });
      setPdfError("");
      // an existing address that does not follow the title was set by hand: keep it
      setUrlTouched(Boolean(r?.url) && r!.url !== workUrl(r!.type || "journal", r!.title ?? "", (r!.date ?? "").slice(0, 10)));
      setAsks([]);
      setLoaded(true);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e));
    }
  };
  useEffect(() => {
    // the id changed from "new" to the work this editor made: nothing to load
    if (recRef.current && recRef.current.id === id) return;
    void load("open");
  }, [id]);

  // setNow: save at once after the render that holds the change
  useEffect(() => {
    if (!soon.current) return;
    soon.current = false;
    void auto.now();
  }, [form, people]);

  const urlTouchedRef = useRef(urlTouched);
  urlTouchedRef.current = urlTouched;

  const status = rec ? statusOf(rec) : "New";
  const live: string | undefined = rec?.published ? (rec.published.url ?? rec.url) : undefined;
  const locked = Boolean(rec && (rec.published != null || rec.url_locked)) && !unlocked;

  /** Update fields; for New works the address follows type, title and date. */
  const patch = (p: Partial<Form>) => {
    if (Object.keys(p).some((k) => k in serverErrs)) setServerErrs((e) => { const n = { ...e }; for (const k of Object.keys(p)) delete n[k]; return n; });
    return setForm((f) => {
      const n = { ...f, ...p };
      if (!recRef.current?.published && !urlTouched && ("type" in p || "title" in p || "date" in p)) n.url = workUrl(n.type, n.title, n.date);
      formRef.current = n;
      return n;
    });
  };
  /** A click or a pick: save at once. */
  const patchNow = (p: Partial<Form>) => { soon.current = true; patch(p); };
  const setNow = (fn: (f: Form) => Form) => { soon.current = true; setForm(fn); };

  /** Put one filled value into the form (authors also bring their new people). */
  const take = (value: Incoming) => {
    soon.current = true;
    if (value.authors) {
      setPeople(value.authors.people);
      patch({ authors: value.authors.rows });
    }
    const { authors: _a, ...plain } = value;
    if (Object.keys(plain).length) patch(plain as Partial<Form>);
  };

  /**
   * A lookup result: empty fields fill at once; a field the owner already typed is
   * kept and asked about ("Replace title?"), never overwritten silently.
   */
  const applyFill = (inc: Incoming) => {
    const now: Incoming = {};
    const ask: { ask: Ask; value: Incoming }[] = [];
    const short = (v: string) => (v.length > 90 ? `${v.slice(0, 89)}…` : v);
    for (const key of ["doi", "title", "venue", "date", "abstract"] as const) {
      const to = (inc[key] ?? "").trim();
      const from = String(form[key] ?? "").trim();
      if (!to || to === from || (key === "doi" && normaliseDoi(from) === to)) continue;
      if (!from) now[key] = to;
      else ask.push({ ask: { key, label: FILL_LABEL[key], from: short(from), to: short(to) }, value: { [key]: to } });
    }
    if (inc.authors && inc.authors.rows.length) {
      const names = (rows: Row[], ppl: Person[]) => rows.map((r) => ppl.find((p) => p.key === r.person)?.name || r.person).join(", ");
      const same = inc.authors.rows.map((r) => r.person).join("|") === form.authors.map((r) => r.person).join("|");
      if (!form.authors.length) now.authors = inc.authors;
      else if (!same) {
        ask.push({
          ask: { key: "authors", label: FILL_LABEL.authors, from: short(names(form.authors, people)), to: short(names(inc.authors.rows, inc.authors.people)) },
          value: { authors: inc.authors },
        });
      }
    }
    take(now);
    setAsks(ask);
    const doi = (now.doi ?? (form.doi || inc.doi) ?? "").toLowerCase();
    const other = doi && allWorks.find((x) => x.doi && String(x.doi).toLowerCase() === doi && x.id !== rec?.id);
    setDoiWarning(other ? `Another work has this DOI: ${other.title}` : "");
  };

  const onFillDoi = (w: DoiWork, doi: string) => {
    // the PubMed ID found for the DOI fills an empty field (a typed one stays)
    if (w.pmid && !formRef.current.pmid.trim()) patch({ pmid: w.pmid });
    applyFill({ doi, title: w.title, venue: w.venue, date: w.date, abstract: w.abstract ?? "", authors: rowsFromDoi(w.authors, people) });
  };

  const onFillPmid = (w: PmidWork, doi: string, pmid: string) => {
    patch({ pmid });
    applyFill({ doi, title: w.title, venue: w.venue, date: w.date, abstract: w.abstract ?? "", authors: rowsFromDoi(w.authors, people) });
  };

  const answer = (i: number, replace: boolean) => {
    if (replace) take(asks[i].value);
    setAsks((a) => a.filter((_, j) => j !== i));
  };


  /**
   * The PDF control picked a file or Remove: it takes effect at once. A file uploads to
   * /docs/<name> (pending until Publish) and the work points at it; Remove clears the
   * path and marks the file for removal (unless another record uses it).
   */
  const onPdf = async (s: PdfStage) => {
    setPdfStage(s);
    if (!s.file && !s.removed) return;
    setPdfBusy(true);
    try {
      const old = formRef.current.pdf_path;
      if (s.file) {
        // a new file whose name another work (or file) has: renamed after the work's address
        const free = old ? { path: old, renamed: false } : await freePdfPath(s.file.name, slugOfUrl(formRef.current.url), recRef.current?.id ?? null);
        const path = free.path;
        await uploadPdf(path, s.file);
        patchNow({ pdf_path: path });
        toast(old ? "Replaced."
          : free.renamed ? `Uploaded as ${path.split("/").pop()}. ${s.file.name} was taken.`
          : "Uploaded.");
      } else if (old) {
        patchNow({ pdf_path: "" });
        const kept = await removePdf(old, recRef.current?.id ?? null);
        toast(kept.length ? `Removed from this work. The file stays: ${kept.join(", ")} use it.` : "Removed. The file leaves the site when you publish.");
      }
      setPdfStage({ file: null, removed: false });
    } catch (err) {
      setPdfError(`Could not change the PDF: ${err instanceof Error ? err.message : String(err)}`);
      setPdfStage({ file: null, removed: false });
    } finally {
      setPdfBusy(false);
    }
  };

  /** Delete a never-published work ("Delete draft" only). */
  const dropDraft = async (r: WorkRec) => {
    try {
      await auto.settled(); // a save in flight finishes first (its new people are then known)
      auto.reset(value); // nothing waits: leaving must not save again
      await markRemove("works", r.id);
      await dropMadePeople(new Set());
      safe.reset({ form: formRef.current, people: peopleRef.current });
      toast("Deleted.");
      allowLeave();
      go("works");
    } catch (err) {
      toast(`Could not delete: ${err instanceof Error ? err.message : String(err)}`, "error");
    }
  };

  const doRemove = async () => {
    if (!rec) return;
    if (!confirmRemove) { setConfirmRemove(true); return; }
    setConfirmRemove(false);
    if (rec.published == null) return dropDraft(rec);
    try {
      await auto.flush();
      const r = await markRemove("works", rec.id);
      noteOwnSave("works", r);
      recRef.current = r;
      setRec(r);
      toast("Removed. It leaves the site when you publish.");
    } catch (err) {
      toast(`Could not remove: ${err instanceof Error ? err.message : String(err)}`, "error");
    }
  };

  /** History: the version's fields go into the form; the autosave saves them (conflict check, redirect, Undo). */
  const onRestore = (fields: Record<string, unknown>) => {
    if (!rec) return;
    setUrlTouched(true);
    soon.current = true;
    setForm(formFrom(merged(rec, fields), people));
  };

  const onDuplicate = async () => {
    if (!rec) return;
    try {
      await auto.flush();
      const copy = await duplicateWork(recRef.current ?? rec);
      toast("Duplicated without DOI, PubMed ID and PDF.");
      go("works", copy.id);
    } catch (err) {
      toast(`Could not duplicate: ${err instanceof Error ? err.message : String(err)}`, "error");
    }
  };

  const doDiscard = async () => {
    if (!rec || !(await askDiscard())) return;
    try {
      await auto.settled();
      auto.reset(value);
      const liveUrl = rec.published?.url;
      await discard("works", rec.id);
      if (liveUrl) await moveAddress(liveUrl, liveUrl);
      toast("Changes discarded.");
      const made = madePeople.current;
      await load("reset");
      madePeople.current = made;
      await dropMadePeople(new Set(formRef.current.authors.map((r) => r.person)));
    } catch (err) {
      toast(`Could not discard: ${err instanceof Error ? err.message : String(err)}`, "error");
    }
  };

  if (loadError) return <section class="screen" data-screen="works"><LoadError what="the work" error={loadError} onRetry={() => location.reload()} /></section>;
  if (!loaded) return <section class="screen" data-screen="works"><p class="muted">Loading…</p></section>;

  const tagSuggestions = (k: (typeof TOPICS)[number][0]) =>
    [...new Set(allWorks.flatMap((w) => strs(w[k])))].sort((a, b) => a.localeCompare(b));
  const shortLen = form.short_title.trim().length;
  const exhLen = form.exhibition_label.trim().length;
  const errors: Record<string, string> = { ...serverErrs, ...(safe.dirty ? errs : {}) };
  const preview = desktop && tab === "preview";
  const isNew = !rec;
  const pdfName = form.pdf_path.split("/").pop() ?? "";
  const linkErrs = Object.fromEntries(Object.entries(errors).filter(([k]) => k.startsWith("link:")).map(([k, v]) => [k.slice(5), v]));

  // the DOI / PubMed box: first on a new work (it fills the rest), later for an existing one;
  // its place stays put while this editor is open (the first save must not move it)
  const ids = (
    <Section title="Identifiers and links" id={isNew ? undefined : "work-ids"} open={isNew}
      forceOpen={!!(errors.doi || errors.pmid || asks.length || Object.keys(linkErrs).length)}
      hint="Optional. Fill copies the title, journal, date and authors.">
      <Identifiers
        doi={form.doi} pmid={form.pmid} warning={doiWarning}
        onDoi={(v) => patch({ doi: v })} onPmid={(v) => patch({ pmid: v })}
        onFillDoi={onFillDoi} onFillPmid={onFillPmid}
      />
      {asks.length > 0 && (
        <div class="fill-asks" role="group" aria-label="Filled values that differ from yours">
          <p class="hint">Fill found different values. Choose one for each field.</p>
          <ul>
            {asks.map(({ ask }, i) => (
              <li key={ask.key} class="fill-ask">
                <p><strong>Replace {ask.label}?</strong></p>
                <p class="hint">Yours: {ask.from}<br />Found: {ask.to}</p>
                <div class="row">
                  <button type="button" class="btn btn-navy" onClick={() => answer(i, true)}>Replace {ask.label}</button>
                  <button type="button" class="btn btn-quiet" aria-label={`Keep mine: ${ask.label}`} onClick={() => answer(i, false)}>Keep mine</button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
      <Links rows={form.links} onChange={(links) => setForm((f) => ({ ...f, links }))} errors={linkErrs} />
    </Section>
  );

  return (
    <section class="screen" data-screen="works">
      <div class="split">
        <div class="work-form">
          <p><a class="back" href="#/works">← All works</a></p>
          {safe.prompt}
          <div class="row"><h1>{isNew ? "New work" : "Edit work"}</h1><StatusPill status={status} /></div>
          <SaveBar indicator={auto.indicator} invalid={!!rec && safe.dirty && !valid} waitingNew={!rec && !valid} />
          {isNew && <p class="muted">Paste a DOI or PubMed ID, then select Fill.</p>}
          {desktop && <EditorTabs tab={tab} onTab={setTab} what="work" />}
          <div id="epanel" role={desktop ? "tabpanel" : undefined} aria-labelledby={desktop ? (preview ? "etab-preview" : "etab-edit") : undefined}>
          {preview ? (
            <PreviewPane coll="works" recordId={rec?.id ?? null} fields={() => fieldsOf(formRef.current)} beforeBuild={() => auto.flush()} />
          ) : (<>
          {doiFirst && ids}
          <fieldset class="fsec-plain">
            <legend class="fsec-h">Content</legend>
            <Field label="Type">
              {(fid) => (
                <select id={fid} class="input" value={form.type} onChange={(e) => patchNow({ type: (e.currentTarget as HTMLSelectElement).value })}>
                  {WORK_TYPES.map((t) => <option value={t} key={t}>{TYPE_LABEL[t]}</option>)}
                </select>
              )}
            </Field>
            <Field label="Title" required value={form.title} onInput={(v) => patch({ title: v })} multiline={false} error={errors.title} />
            <div class="two">
              <Field label="Journal or venue" value={form.venue} onInput={(v) => patch({ venue: v })} error={errors.venue} />
              <Field label="Date" type="date" value={form.date} onInput={(v) => patch({ date: v })} error={errors.date} />
            </div>
            <Field label="Institution" hint="Empty: no institution mark on the work page.">
              {(fid) => (
                <select id={fid} class="input" value={form.institution}
                  onChange={(e) => patchNow({ institution: (e.currentTarget as HTMLSelectElement).value })}>
                  <option value="">None</option>
                  {institutions.map((i) => <option value={i.id} key={i.id}>{i.name || i.short_name || i.key}</option>)}
                </select>
              )}
            </Field>

            <AuthorPicker rows={form.authors} people={people}
              onChange={(rows, ppl) => { soon.current = true; setPeople(ppl); setForm((f) => ({ ...f, authors: rows })); }} />
            <Help id="work-authors">Tick the affiliations of each author for this work.</Help>

            <Field label="Abstract" value={form.abstract} multiline onInput={(v) => patch({ abstract: v })} />
          </fieldset>

          {!doiFirst && ids}

          <Section title="PDF" id="work-pdf" open={!!form.pdf_path}>
            <PdfControl path={form.pdf_path} stage={pdfStage} error={pdfError}
              onStage={(s) => void onPdf(s)} onError={setPdfError} />
            {pdfBusy && <p class="muted" role="status">Working on the PDF…</p>}
            {form.pdf_path && (
              <p><a class="back" href={`#/media?q=${encodeURIComponent(pdfName)}`}>Open in Media</a></p>
            )}
          </Section>

          <Section title="Address and tile" id="work-address" forceOpen={!!errors.url}>
            <Field
              label="Address" required value={form.url} readOnly={locked} error={errors.url}
              onInput={(v) => { setUrlTouched(true); setForm((f) => ({ ...f, url: v })); }}
              hint={rec?.published != null
                ? <>
                    {locked && <span>🔒 Locked (live). </span>}
                    <span>A change adds a redirect.</span>
                    {locked && <> <button type="button" class="btn btn-quiet btn-inline" onClick={() => setUnlocked(true)}>Unlock</button></>}
                  </>
                : urlTouched ? "Set by hand." : "Follows the type, year and title until the work is live."}
            />
            {live && <p class="hint">Live address: <code>{live}</code></p>}
            <Field label="Short title" value={form.short_title} onInput={(v) => patch({ short_title: v })}
              hint={`${shortLen} of about 40 characters. Empty: tiles cut the title.`} />
            <div class="tile-preview" aria-label="Tile preview">
              <span class="tp-k">Featured paper</span>
              <strong class="tp-title">{tileTitle(form.title, form.short_title.trim()) || "Title"}</strong>
              <span class="tp-sub">{TYPE_LABEL[form.type] ?? "Work"}{form.date ? `, ${form.date.slice(0, 4)}` : ""}</span>
            </div>
            <Field label="Exhibition label" value={form.exhibition_label} maxLength={EXHIBITION_LABEL_MAX} error={errors.exhibition_label}
              onInput={(v) => patch({ exhibition_label: v })}
              hint={`${exhLen} of ${EXHIBITION_LABEL_MAX} characters. Empty: the short title, else the title.`} />
          </Section>

          <Section title="Facts" id="work-facts">
            <FactsSlots facts={form.facts} onChange={(f) => setForm((x) => ({ ...x, facts: f }))} />
          </Section>

          <Section title="Topics" id="work-topics">
            {TOPICS.map(([k, label]) => (
              <Tags key={k} id={`work-${k}`} label={label} tags={form[k]} suggestions={tagSuggestions(k)}
                onChange={(t) => setNow((f) => ({ ...f, [k]: t }))} />
            ))}
          </Section>
          </>)}
          </div>
        </div>

        <aside class="inspector" aria-label="Work status and actions">
          <SaveLine indicator={auto.indicator} invalid={!!rec && safe.dirty && !valid} waitingNew={!rec && !valid} />
          <div class="actions">
            {status === "Changed" || status === "Leaving"
              ? <button type="button" class="btn btn-quiet" onClick={doDiscard}>Discard changes</button>
              : null}
            {rec && status !== "Leaving" && (
              <button type="button" class="btn btn-danger" onClick={doRemove}>
                {confirmRemove ? (rec.published == null ? "Delete this work?" : "Remove when you publish?") : status === "New" ? "Delete" : "Remove"}
              </button>
            )}
            {rec && <button type="button" class="btn btn-quiet" onClick={onDuplicate}>Duplicate</button>}
          </div>
          {rec && (
            <p class="hint"><a href={href("text", "works", rec.id)}>Edit in Advanced</a></p>
          )}
          <PublishAt coll="works" rec={rec} onRec={(r) => { recRef.current = r; setRec(r); }} beforeSet={() => auto.flush()} />
          <WhyButton id={rec?.id} />
          <History coll="works" rec={rec} onRestore={onRestore} />
        </aside>
        <SplitHandle />
      </div>
      {conflict.dialog}
    </section>
  );
}
