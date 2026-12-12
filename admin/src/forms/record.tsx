/**
 * One record in a form (Round C; save at once since the UX redesign, Q3):
 *
 *   const f = useRecordForm({ coll: "cv_entries", id, toForm, toFields, validate, onCreated });
 *   f.form / f.set(patch) / f.setNow(patch) / f.errors / f.discard() / f.remove() / f.restore(fields)
 *   <RecordActions f={f} yaml={href("text", coll, id)} />   save state, Discard, Remove, Advanced, History
 *
 * - Every edit saves by itself (ui/autosave.tsx): typing waits a moment (`set`), a click
 *   or a pick saves at once (`setNow`). The save line says "Saved" and has Undo. There is no Save
 *   button. A save only writes a pending change (data.ts); the site changes at Publish.
 * - A field error holds the save and marks the field; nothing half-done is stored.
 * - A new record ("new") is made at the first save with the required fields filled.
 *   Then the address changes to the new id and the editor stays (editor.tsx `adoptNew`).
 * - Local copy, "Restore unsaved draft?", the leave guard and Ctrl/Cmd+S: ui/safety.tsx.
 * - The conflict check (someone else saved in between): ui/Conflict.tsx.
 * - An expired login opens the log-in dialog (data.ts → session.ts withAuth).
 * - History "Restore this version" puts the version's fields in the form; the autosave saves them.
 *
 * `toFields(form, rec)` gets the stored record, so a form keeps the keys it does not show
 * (unknown keys stay as they are; edit them in Advanced).
 *
 * Two forms on one record (Settings, 2026-12-07: Based in and Working hours on the settings record;
 * Contacts and Profile on the profile record): each `toFields` reads the record fresh and changes only
 * its own keys, so neither drops the other's change. Saves of one record run one at a time
 * (`oneAtATime`: the fresh read and the save of one form finish before the next form reads). After a
 * save, every other open form of the same record takes the stored `updated` (`ownSaved`), so the
 * conflict check does not ask about this browser's own save.
 */
import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { createDraft, discard as discardRec, markRemove, save as saveRec } from "../data";
import { pb } from "../pb";
import { statusOf, type Rec, type Status } from "../status";
import { getRecord } from "../data";
import { merged, type CollName, type Records } from "../records";
import { History, allowLeave, toast, useConflict, useEditorSafety } from "../ui";
import { useAutosave } from "../ui/autosave";
import { WhyButton } from "../ui/Why";
import { noteOwnSave } from "../ui/Conflict";
import { adoptNew, SaveLine, timing } from "./editor";
import { errText } from "./json";

export type Errors = Record<string, string>;

export type RecordFormOpts<F, C extends CollName = CollName> = {
  coll: C;
  /** record id, or "new" */
  id: string;
  /** local draft key; default `form/<coll>/<id>` */
  key?: string;
  toForm: (r: Records[C] | null) => F;
  /** may wait (e.g. for a value the new record needs, like the CV entry's order) */
  toFields: (f: F, r: Records[C] | null) => Record<string, unknown> | Promise<Record<string, unknown>>;
  validate?: (f: F, r: Records[C] | null) => Errors;
  /** after a new record is made (e.g. open its address; the editor stays mounted when the screen keys it by editorKey) */
  onCreated?: (r: Records[C]) => void;
  /** after a draft is deleted */
  onDeleted?: () => void;
  /** after any successful save */
  onSaved?: (r: Records[C]) => void;
};

export type RecordForm<F, C extends CollName = CollName> = ReturnType<typeof useRecordForm<F, C>>;

/** The open forms: a save tells the others on the same record (they take its `updated`). */
type Open<C extends CollName> = { adopt: (r: Records[C]) => void };
const forms: { [C in CollName]: Set<Open<C>> } = {
  works: new Set(), posts: new Set(), pages: new Set(), cv_entries: new Set(), tiles: new Set(), files: new Set(),
  redirects: new Set(), blood_centres: new Set(), institutions: new Set(), researchers: new Set(),
  profile: new Set(), settings: new Set(), publishes: new Set(),
};
function ownSaved<C extends CollName>(coll: C, r: Records[C], from: Open<C>) {
  const open: Set<Open<C>> = forms[coll];
  for (const f of open) if (f !== from) f.adopt(r);
}
/** One save at a time per record: a form reads the record fresh and stores it before the next form reads it. */
const queues = new Map<string, Promise<unknown>>();
function oneAtATime<T>(key: string, job: () => Promise<T>): Promise<T> {
  const run = (queues.get(key) ?? Promise.resolve()).then(job, job);
  const tail = run.catch(() => {});
  queues.set(key, tail);
  void tail.then(() => { if (queues.get(key) === tail) queues.delete(key); });
  return run;
}

export function useRecordForm<F, C extends CollName = CollName>(o: RecordFormOpts<F, C>) {
  const [rec, setRec] = useState<Records[C] | null>(null);
  const [form, setForm] = useState<F>(() => o.toForm(null));
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [shown, setShown] = useState<Errors | null>(null);
  const [busy, setBusy] = useState(false);
  const formRef = useRef(form);
  formRef.current = form;
  const recRef = useRef(rec);
  recRef.current = rec;
  const optsRef = useRef(o);
  optsRef.current = o;
  const busyRef = useRef(false);
  /** the empty form of a record made here: Undo back to it deletes the new draft */
  const soon = useRef(false);
  const isNew = !rec && o.id === "new";
  // another form of this page stored the same record: keep the edits, take its `updated`
  const me = useRef<Open<C>>({ adopt: (r) => { if (recRef.current?.id === r.id) { recRef.current = r; setRec(r); } } });
  useEffect(() => {
    const open: Set<Open<C>> = forms[o.coll];
    open.add(me.current);
    return () => void open.delete(me.current);
  }, []);

  const errsNow: Errors = loaded ? (o.validate?.(form, rec) ?? {}) : {};
  const valid = Object.keys(errsNow).length === 0;
  const validRef = useRef(valid);
  validRef.current = valid;
  const loadedRef = useRef(loaded);
  loadedRef.current = loaded;

  const conflict = useConflict();
  const safe = useEditorSafety<F>({
    key: o.key ?? `form/${o.coll}/${o.id}`,
    value: form,
    onRestore: (v) => setForm(v),
    onSave: () => void auto.flush(),
    autosaved: () => loadedRef.current && validRef.current,
  });

  /** Show a stored record (load, take theirs, discard). */
  const show = (r: Records[C]) => {
    const f = optsRef.current.toForm(r);
    recRef.current = r;
    formRef.current = f;
    setRec(r);
    setForm(f);
    return f;
  };

  /** One autosave: create the record, or the conflict check and the save. */
  const store = async (f: F): Promise<boolean | "made"> => {
    const r = recRef.current;
    return r ? oneAtATime(`${optsRef.current.coll}/${r.id}`, () => storeOne(f)) : storeOne(f);
  };
  const storeOne = async (f: F): Promise<boolean | "made"> => {
    const r0 = recRef.current;
    const fields = await optsRef.current.toFields(f, r0);
    if (!r0) {
      const made = await createDraft(optsRef.current.coll, fields);
      noteOwnSave(optsRef.current.coll, made);
      recRef.current = made;
      setRec(made);
      safe.saved(f);
      adoptNew(made.id);
      allowLeave();
      optsRef.current.onSaved?.(made);
      optsRef.current.onCreated?.(made);
      return "made"; // no Undo for the save that made the record: Undo never deletes (Delete does)
    }
    const c = await conflict.check(optsRef.current.coll, r0, fields);
    if (c.choice === "cancel") throw new Error("you selected Cancel. Edit again to save");
    if (c.choice === "theirs" && c.theirs) {
      const t = show(c.theirs);
      safe.reset(t);
      autoRef.current?.reset(t);
      toast("Loaded the saved version.");
      throw new Error("the saved version is loaded");
    }
    const r = await saveRec(optsRef.current.coll, r0.id, fields);
    noteOwnSave(optsRef.current.coll, r);
    ownSaved(optsRef.current.coll, r, me.current);
    recRef.current = r;
    setRec(r);
    safe.saved(f);
    optsRef.current.onSaved?.(r);
    return true;
  };

  const auto = useAutosave<F>({
    value: form,
    ready: loaded && valid,
    save: store,
    delay: timing.typingMs,
    onUndo: (back) => {
      formRef.current = back;
      setForm(back);
    },
  });
  const autoRef = useRef(auto);
  autoRef.current = auto;

  useEffect(() => {
    // the id changed from "new" to the record this editor made: nothing to load
    if (recRef.current && recRef.current.id === o.id) return;
    let alive = true;
    if (o.id === "new") {
      const f = o.toForm(null);
      setForm(f);
      setLoaded(true);
      safe.loaded(f);
      auto.reset(f);
    } else {
      getRecord(o.coll, o.id).then(
        (r) => { if (!alive) return; const f = show(r); safe.loaded(f); auto.reset(f); setLoaded(true); },
        (e) => alive && setLoadError(errText(e)),
      );
    }
    return () => { alive = false; };
  }, [o.coll, o.id]);

  // setNow: save at once after the render that holds the change
  useEffect(() => {
    if (!soon.current) return;
    soon.current = false;
    void auto.now();
  }, [form]);

  const set = (patch: Partial<F> | ((f: F) => F)) => {
    setForm((f) => {
      const next = typeof patch === "function" ? (patch as (f: F) => F)(f) : { ...f, ...patch };
      formRef.current = next;
      return next;
    });
  };
  /** A click or a pick (checkbox, select, reorder, remove a row): save at once. */
  const setNow = (patch: Partial<F> | ((f: F) => F)) => { soon.current = true; set(patch); };

  const run = async <T,>(job: () => Promise<T>): Promise<T | null> => {
    if (busyRef.current) return null;
    busyRef.current = true;
    setBusy(true);
    try {
      return await job();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  /** Save what waits now (Ctrl/Cmd+S, before Preview). Returns the stored record, or null. */
  async function save(): Promise<Records[C] | null> {
    setShown(errsNow);
    if (!valid) { toast("Not saved. Fix the marked fields.", "error"); return null; }
    await auto.flush();
    return recRef.current;
  }

  async function discard() {
    const r0 = recRef.current;
    if (!r0) return;
    const draft = r0.published == null;
    if (!confirm(draft ? "Delete this item? You cannot undo this." : "Discard changes? The live version comes back.")) return;
    await run(async () => {
      try {
        auto.reset(formRef.current); // nothing waits: the unmount must not save again
        await discardRec(optsRef.current.coll, r0.id);
        if (draft) {
          safe.reset(formRef.current);
          toast("Deleted.");
          allowLeave();
          optsRef.current.onDeleted?.();
          return;
        }
        const f = show(await getRecord(optsRef.current.coll, r0.id));
        safe.reset(f);
        auto.reset(f);
        toast("Changes discarded.");
      } catch (e) {
        toast(`Could not discard: ${errText(e)}`, "error");
      }
    });
  }

  async function remove() {
    const r0 = recRef.current;
    if (!r0 || !confirm("Remove this item? It leaves the site when you publish.")) return;
    await run(async () => {
      try {
        await auto.flush();
        const f = show(await markRemove(optsRef.current.coll, r0.id));
        safe.reset(f);
        auto.reset(f);
        toast("Removed. It leaves the site when you publish.");
      } catch (e) {
        toast(`Could not remove: ${errText(e)}`, "error");
      }
    });
  }

  /** History: put the version's fields in the form; the autosave saves them (with Undo). */
  function restore(fields: Record<string, unknown>) {
    const r0 = recRef.current;
    if (!r0) return;
    setNow(optsRef.current.toForm(merged(r0, fields)));
  }

  // errors show once the form differs from the stored one (or after Ctrl/Cmd+S)
  const errors: Errors = safe.dirty || shown ? errsNow : {};
  const setErrors = (e: Errors) => setShown(e);
  const status: Status = rec ? statusOf(rec) : "New";
  return {
    coll: o.coll, isNew, rec, form, set, setNow, errors, setErrors, busy, loaded, loadError, status,
    valid, dirty: safe.dirty, save, discard, remove, restore, run, show, auto,
    prompt: safe.prompt, dialog: conflict.dialog, safe,
  };
}

/** The save state of a record form, for the side panel. */
export function RecordSave<F, C extends CollName>({ f }: { f: RecordForm<F, C> }) {
  return <SaveLine indicator={f.auto.indicator} invalid={f.dirty && !f.valid && !!f.rec} waitingNew={!f.rec && !f.valid} />;
}

/** Save state, Discard, Remove, Advanced and History, for the side panel of a form. */
export function RecordActions<F, C extends CollName>(p: { f: RecordForm<F, C>; yaml?: string; children?: ComponentChildren; noRemove?: boolean }) {
  const { f } = p;
  return (
    <div class="rf-actions">
      <RecordSave f={f} />
      <div class="row">
        {f.rec && (f.status === "Changed" || f.status === "Leaving") && (
          <button type="button" class="btn btn-quiet" onClick={() => void f.discard()} disabled={f.busy}>Discard changes</button>
        )}
        {f.rec && f.status === "New" && (
          <button type="button" class="btn btn-danger" onClick={() => void f.discard()} disabled={f.busy}>Delete</button>
        )}
        {f.rec && !p.noRemove && (f.status === "Live" || f.status === "Changed") && (
          <button type="button" class="btn btn-danger" onClick={() => void f.remove()} disabled={f.busy}>Remove</button>
        )}
      </div>
      {p.children}
      {p.yaml && f.rec && (
        <p class="rf-yaml"><a class="back" href={p.yaml}>Edit in Advanced</a></p>
      )}
      {f.rec && <WhyButton id={f.rec.id} />}
      {f.rec && <History coll={f.coll} rec={f.rec} onRestore={f.restore} busy={f.busy} />}
    </div>
  );
}

/** Loading and load-error states shared by the forms. */
export function FormGate<F, C extends CollName>(p: { f: RecordForm<F, C>; back: string; backLabel: string; children: () => ComponentChildren }) {
  if (p.f.loadError) return (
    <section class="screen">
      <p class="error" role="alert">Could not open the item: {p.f.loadError}</p>
      <p><a class="back" href={p.back}>← {p.backLabel}</a></p>
    </section>
  );
  if (!p.f.loaded) return <p class="muted">Loading…</p>;
  return <>{p.children()}</>;
}
