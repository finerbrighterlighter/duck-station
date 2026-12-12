/**
 * One record as YAML (and its long Markdown field in a second tab).
 * Every edit saves by itself when the YAML reads well (UX redesign Q3, ui/autosave.tsx):
 * a pending change, not live until the Publish screen. A YAML error holds the save.
 * Discard changes goes back to the published snapshot; Remove marks the record for
 * removal at the next publish. A published address is locked until Unlock;
 * a changed address adds a redirect from the live address.
 */
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { pb } from "../../pb";
import { createDraft, discard, getRecord, labelOf, list, markRemove, save } from "../../data";
import { statusOf } from "../../status";
import { fieldsOf, merged, type CollName, type Rec } from "../../records";
import { go, href } from "../../route";
import { History, StatusPill, allowLeave, toast, useConflict, useEditorSafety } from "../../ui";
import { useAutosave } from "../../ui/autosave";
import { noteOwnSave } from "../../ui/Conflict";
import { adoptNew, SaveLine, timing } from "../../forms/editor";
import { CodeEditor } from "./CodeEditor";
import { MarkdownField } from "./MarkdownField";
import {
  COLLECTIONS, MARKDOWN_FIELD, changedKeys, describeChange, editableFields, editableKeys, fileFields, fromYaml,
  template, toYaml, urlLocked,
} from "./yamlRecord";
import { editHref } from "../Publish/ChangeRow";
import "./text.css";

type Props = { coll: CollName; id: string };

/** 1-based line of a top-level `key:` in the YAML text. */
function lineOfKey(text: string, key: string): number {
  const i = text.split("\n").findIndex((l) => l.startsWith(`${key}:`));
  return i < 0 ? 1 : i + 1;
}

/** Post images: names the author wrote -> file URLs (as web/src/lib/posts.ts imageMap). */
function imageMap(rec: Rec): Record<string, string> {
  const out: Record<string, string> = {};
  const stored = ([] as unknown[]).concat(fieldsOf(rec).images ?? []).filter((x): x is string => typeof x === "string");
  const names = rec.published?.image_names ?? {};
  for (const [orig, st] of Object.entries(names)) if (typeof st === "string" && stored.includes(st)) out[orig] = pb.files.getURL(rec, st);
  for (const st of stored) out[st] = pb.files.getURL(rec, st);
  return out;
}

/** Point the live address at the new one: one redirect per old address. */
async function addRedirect(from: string, to: string): Promise<void> {
  const esc = from.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  const [old] = await list("redirects", { filter: `from = "${esc}"` });
  if (from === to) {
    if (old && old.published == null) await discard("redirects", old.id); // address changed back
    return;
  }
  if (old) {
    if (old.to !== to || old.code !== 301) await save("redirects", old.id, { from, to, code: 301 });
  } else {
    await createDraft("redirects", { from, to, code: 301 });
  }
}

export function RecordEditor({ coll, id }: Props) {
  const [rec, setRec] = useState<Rec | null>(id === "new" ? template(coll) : null);
  const [loadError, setLoadError] = useState("");
  const [yamlText, setYaml] = useState("");
  const [md, setMd] = useState("");
  const [tab, setTab] = useState<"yaml" | "markdown">("yaml");
  const [unlocked, setUnlocked] = useState(false);
  const [compare, setCompare] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const recRef = useRef(rec);
  recRef.current = rec;

  const mdField = MARKDOWN_FIELD[coll];
  const collLabel = COLLECTIONS.find((c) => c.coll === coll)?.label ?? coll;
  const isNew = !rec?.id;

  const conflict = useConflict();
  const text = { yaml: yamlText, md };

  // parse + address lock
  const parsed = useMemo(() => {
    if (!rec) return null;
    const r = fromYaml(yamlText, rec);
    if ("error" in r) return r;
    const fields = mdField ? { ...r.fields, [mdField]: md } : r.fields;
    if (urlLocked(rec) && !unlocked && "url" in fields && fields.url !== fieldsOf(rec).url) {
      const line = lineOfKey(yamlText, "url");
      return { error: `Line ${line}: the address is locked because it is live. Select Unlock address to change it.`, line };
    }
    return { fields };
  }, [rec, yamlText, md, unlocked]);
  const valid = !!parsed && !("error" in parsed);
  const okRef = useRef(false);
  okRef.current = loaded && valid;

  const safe = useEditorSafety<{ yaml: string; md: string }>({
    key: `text/${coll}/${id}`,
    value: text,
    onRestore: (v) => { setYaml(v.yaml); setMd(v.md); },
    onSave: () => void auto.flush(),
    autosaved: () => okRef.current,
  });

  /** Show a record; returns the editor text (the baseline for unsaved-change checks). */
  function load(r: Rec): { yaml: string; md: string } {
    const v = { yaml: toYaml(r, { omit: mdField ? [mdField] : [] }), md: mdField ? String(fieldsOf(r)[mdField] ?? "") : "" };
    recRef.current = r;
    setRec(r);
    setYaml(v.yaml);
    setMd(v.md);
    setUnlocked(false);
    return v;
  }

  /** One autosave: parse the text, then make the record or save it over the stored one. */
  const store = async (v: { yaml: string; md: string }): Promise<boolean> => {
    const r0 = recRef.current;
    if (!r0) return false;
    const p = fromYaml(v.yaml, r0);
    if ("error" in p) throw new Error(p.error);
    const fields = mdField ? { ...p.fields, [mdField]: v.md } : p.fields;
    if (!r0.id) {
      const made = await createDraft(coll, fields);
      noteOwnSave(coll, made);
      recRef.current = made;
      setRec(made);
      safe.saved(v);
      adoptNew(made.id);
      allowLeave();
      go("text", coll, made.id); // the same editor stays (Text/index.tsx keys it by editorKey)
      return true;
    }
    await persist(r0, fields, v);
    return true;
  };

  const auto = useAutosave<{ yaml: string; md: string }>({
    value: text,
    ready: loaded && valid,
    save: store,
    delay: timing.typingMs,
    onUndo: (back) => { setYaml(back.yaml); setMd(back.md); },
  });

  useEffect(() => {
    // the id changed from "new" to the record this editor made: nothing to load
    if (recRef.current?.id && recRef.current.id === id) return;
    if (id === "new") { const v = load(template(coll)); safe.loaded(v); auto.reset(v); setLoaded(true); return; }
    getRecord(coll, id).then(
      (r) => { const v = load(r); safe.loaded(v); auto.reset(v); setLoaded(true); },
      (e) => setLoadError(String(e?.message ?? e)),
    );
  }, [coll, id]);

  if (loadError) return <p class="error" role="alert">Could not open the item: {loadError}</p>;
  if (!rec || !parsed) return <p class="muted">Loading…</p>;

  const error = "error" in parsed ? parsed : null;
  const current = { ...editableFields(rec), ...("fields" in parsed ? parsed.fields : {}) };
  const status = isNew ? "New" : statusOf(rec);
  const files = fileFields(coll).filter((k) => k in rec);
  const label = isNew ? `New ${collLabel.toLowerCase()} item` : labelOf(coll, rec);

  /** Save `fields` over the stored record: conflict check, save, redirect for a moved address. */
  async function persist(r: Rec, fields: Record<string, unknown>, v: { yaml: string; md: string }) {
    const c = await conflict.check(coll, r, fields);
    if (c.choice === "cancel") throw new Error("you chose Cancel. Edit again to save");
    if (c.choice === "theirs" && c.theirs) {
      const t = load(c.theirs);
      safe.reset(t);
      auto.reset(t);
      toast("Loaded the saved version.");
      throw new Error("the saved version is loaded");
    }
    const liveUrl = r.published?.url;
    const url = fieldsOf(r).url;
    const saved = await save(coll, r.id, fields);
    noteOwnSave(coll, saved);
    if (urlLocked(r) && typeof liveUrl === "string" && liveUrl && typeof fields.url === "string" && fields.url !== url) {
      await addRedirect(liveUrl, fields.url);
    }
    // keep the text as typed (no reload while the owner types); only the record changes
    recRef.current = saved;
    setRec(saved);
    safe.saved(v);
  }

  /** History: the version's fields go into the text; the autosave saves them (with Undo). */
  function onRestore(fields: Record<string, unknown>) {
    if (!rec || isNew) return;
    const r = merged(rec, fields);
    setYaml(toYaml(r, { omit: mdField ? [mdField] : [] }));
    if (mdField) setMd(String(fieldsOf(r)[mdField] ?? ""));
    setTimeout(() => void auto.now(), 0);
  }

  async function onDiscard() {
    if (!rec) return;
    const draft = rec.published == null;
    if (!confirm(draft ? "Delete this item? You cannot undo this." : "Discard changes? The live version comes back.")) return;
    setBusy(true);
    try {
      auto.reset(text);
      await discard(coll, rec.id);
      if (draft) { safe.reset(text); toast("Deleted."); allowLeave(); go("text", coll); return; }
      const v = load(await getRecord(coll, rec.id));
      safe.reset(v);
      auto.reset(v);
      toast("Changes discarded.");
    } catch (e) {
      toast(`Could not discard: ${(e as Error).message}`, "error");
    } finally {
      setBusy(false);
    }
  }

  async function onRemove() {
    if (!rec || !confirm("Remove this item? It leaves the site when you publish.")) return;
    setBusy(true);
    try {
      await auto.flush();
      const v = load(await markRemove(coll, rec.id));
      safe.reset(v);
      auto.reset(v);
      toast("Removed. It leaves the site when you publish.");
    } catch (e) {
      toast(`Could not remove: ${(e as Error).message}`, "error");
    } finally {
      setBusy(false);
    }
  }

  const snapshot: Record<string, unknown> = {};
  if (rec.published) for (const k of editableKeys(rec)) snapshot[k] = rec.published[k];
  const diff = rec.published ? changedKeys(snapshot, current) : [];
  const errId = "text-yaml-error";

  return (
    <div class="split text-editor" data-screen-part="record">
      <div>
        <p class="muted"><a class="back" href={href("text", coll)}>← {collLabel}</a></p>
        {safe.prompt}
        <h1 class="row">
          <span>{label}</span> <StatusPill status={status} />
        </h1>

        {mdField && (
          <div class="seg text-tabs" role="tablist" aria-label="Edit as">
            <button type="button" role="tab" id="tab-yaml" aria-controls="panel-yaml" aria-selected={tab === "yaml"} aria-pressed={tab === "yaml"} onClick={() => setTab("yaml")}>YAML</button>
            <button type="button" role="tab" id="tab-md" aria-controls="panel-md" aria-selected={tab === "markdown"} aria-pressed={tab === "markdown"} onClick={() => setTab("markdown")}>Markdown</button>
          </div>
        )}

        <div id="panel-yaml" role={mdField ? "tabpanel" : undefined} aria-labelledby={mdField ? "tab-yaml" : undefined} hidden={tab !== "yaml"}>
          <CodeEditor
            lang="yaml"
            label={`${label} as YAML`}
            value={yamlText}
            onChange={setYaml}
            error={error ? { line: error.line, message: error.error } : null}
            describedBy={error ? errId : undefined}
          />
          {error
            ? <p class="error" id={errId} role="alert" data-line={error.line}>{error.error}</p>
            : <p class="hint">YAML: one <code>field: value</code> per line. Text with several lines uses <code>|</code> and an indent.</p>}
        </div>

        {mdField && (
          <div id="panel-md" role="tabpanel" aria-labelledby="tab-md" hidden={tab !== "markdown"}>
            <MarkdownField
              label={`${mdField} as Markdown`}
              value={md}
              onChange={setMd}
              math={coll === "posts" ? !!current.math : true}
              images={coll === "posts" ? imageMap(rec) : {}}
            />
          </div>
        )}
      </div>

      <aside class="inspector" aria-label="Item actions">
        <SaveLine indicator={auto.indicator} invalid={!isNew && safe.dirty && !valid} waitingNew={isNew && !valid} />
        <div class="row">
          {!isNew && (status === "Changed" || status === "Leaving") && (
            <button type="button" class="btn btn-quiet" onClick={onDiscard} disabled={busy}>Discard changes</button>
          )}
          {!isNew && status === "New" && (
            <button type="button" class="btn btn-danger" onClick={onDiscard} disabled={busy}>Delete</button>
          )}
          {!isNew && (status === "Live" || status === "Changed") && (
            <button type="button" class="btn btn-danger" onClick={onRemove} disabled={busy}>Remove</button>
          )}
        </div>
        {!isNew && !editHref(coll, rec.id).startsWith("#/text") && (
          <p><a class="back" href={editHref(coll, rec.id)}>Open as a form</a></p>
        )}

        {urlLocked(rec) && (
          <div class="field">
            <p class="label">Address</p>
            <p><code>{String(fieldsOf(rec).url ?? "")}</code> {unlocked ? "" : <span aria-label="locked">🔒</span>}</p>
            {!unlocked && <button type="button" class="btn btn-quiet" onClick={() => setUnlocked(true)}>Unlock address</button>}
            <p class="hint">Changing it adds a redirect from the old address.</p>
          </div>
        )}

        {files.length > 0 && (
          <div class="field">
            <p class="label">Files (read-only)</p>
            {files.map((k) => {
              const names = ([] as unknown[]).concat(fieldsOf(rec)[k] ?? []).filter(Boolean);
              return <p><strong>{k}:</strong> {names.length ? names.join(", ") : "none"}</p>;
            })}
          </div>
        )}

        {!isNew && (
          <div class="field">
            <button type="button" class="btn btn-quiet" aria-expanded={compare} onClick={() => setCompare(!compare)}>
              Compare with live
            </button>
            {compare && (
              <div class="compare" role="region" aria-label="Changes against the live version">
                {!rec.published
                  ? <p class="muted">Not live yet.</p>
                  : diff.length === 0
                    ? <p>No changes.</p>
                    : <ul>{diff.map((k) => <li><strong>{k}</strong>: {describeChange(snapshot[k], current[k])}</li>)}</ul>}
              </div>
            )}
          </div>
        )}
        {!isNew && <History coll={coll} rec={rec} onRestore={onRestore} busy={busy} />}
      </aside>
      {conflict.dialog}
    </div>
  );
}
