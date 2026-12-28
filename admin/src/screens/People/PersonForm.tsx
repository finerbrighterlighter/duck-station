/**
 * One person (researcher): name, ORCID (checked, with Open), the "self" flag, and the
 * affiliations {key, text} (add, edit, remove, reorder). An affiliation that a work
 * ticks keeps its key and cannot be removed here. "Merge into…" handles duplicates.
 */
import { useEffect, useState } from "preact/hooks";
import { affiliationsOf, affKey } from "@site/lib/people";
import { list, listCached } from "../../data";
import { PEOPLE_FIELDS, WORK_AUTHORS_FIELDS } from "../../lists";
import { moveItem, setIn } from "../../forms/json";
import { FormGate, RecordActions, useRecordForm } from "../../forms/record";
import { MoveButtons, useDragList } from "../../forms/Reorder";
import { go, href } from "../../route";
import { Field, StatusPill } from "../../ui";
import { MergeDialog } from "./MergeDialog";
import { affUse, orcidId, orcidProblem, worksOf } from "./people";
import "../../forms/forms.css";
import { SplitHandle } from "../../ui/layout";
import type { ResearcherRec, WorkRec } from "../../records";

type Aff = { key: string; text: string; stored: boolean };
export type PersonForm = { name: string; short_name: string; key: string; url: string; orcid: string; self: boolean; affiliations: Aff[] };

export function personForm(r: ResearcherRec | null): PersonForm {
  return {
    name: r?.name ?? "", short_name: r?.short_name ?? "", key: r?.key ?? "", url: r?.url ?? "", orcid: r?.orcid ?? "",
    self: Boolean(r?.self),
    affiliations: affiliationsOf(r as any).map((a) => ({ ...a, stored: true })),
  };
}

export function personFields(f: PersonForm): Record<string, unknown> {
  return {
    name: f.name.trim(), short_name: f.short_name.trim(), key: f.key.trim(), url: f.url.trim(), orcid: orcidId(f.orcid), self: f.self,
    affiliations: f.affiliations.map((a) => ({ key: a.key.trim(), text: a.text.trim() })),
  };
}

export function validatePerson(f: PersonForm, others: ResearcherRec[]): Record<string, string> {
  const e: Record<string, string> = {};
  if (!f.name.trim()) e.name = "Write the name.";
  const key = f.key.trim();
  if (!/^[a-z0-9][a-z0-9-]*$/.test(key)) e.key = "Use lower-case letters, digits and hyphens, for example “attia”.";
  else if (others.some((o) => o.key === key)) e.key = "Another person has this ID.";
  const o = orcidProblem(f.orcid);
  if (o) e.orcid = o;
  const seen = new Set<string>();
  f.affiliations.forEach((a, i) => {
    if (!a.text.trim()) e[`aff.${i}`] = "Write the affiliation text, or remove the row.";
    else if (!/^[a-z0-9][a-z0-9-]*$/.test(a.key.trim())) e[`aff.${i}`] = "The ID needs lower-case letters, digits and hyphens.";
    else if (seen.has(a.key.trim())) e[`aff.${i}`] = "Two affiliations have this ID.";
    seen.add(a.key.trim());
  });
  return e;
}

export function PersonEditor({ id }: { id: string }) {
  const [people, setPeople] = useState<ResearcherRec[]>([]);
  const [works, setWorks] = useState<WorkRec[]>([]);
  const [merging, setMerging] = useState(false);
  const [keyTouched, setKeyTouched] = useState(false);
  const f = useRecordForm<PersonForm, "researchers">({
    coll: "researchers",
    id,
    toForm: personForm,
    toFields: personFields,
    validate: (form, r) => validatePerson(form, people.filter((p) => p.id !== r?.id)),
    onCreated: (r) => go("people", r.id),
    onDeleted: () => go("people"),
  });
  const reload = () => {
    // people fresh (the key check and Save need every person); the works from the People list's cached query, newest first
    list("researchers", { sort: "name", fields: PEOPLE_FIELDS }).then(setPeople).catch(() => {});
    listCached("works", { fields: WORK_AUTHORS_FIELDS })
      .then((w) => setWorks([...w].sort((a, b) => String(b.date ?? "").localeCompare(String(a.date ?? "")))))
      .catch(() => {});
  };
  useEffect(reload, [id]);

  return (
    <FormGate f={f} back={href("people")} backLabel="People">
      {() => {
        const form = f.form;
        const me = { key: f.rec?.key ?? form.key, affiliations: f.rec?.affiliations ?? [] };
        const used = f.rec ? worksOf(works, f.rec.key) : [];
        const orcidErr = orcidProblem(form.orcid); // live: the message goes as soon as the iD is right
        const set = f.set;
        const setAff = (i: number, patch: Partial<Aff>) => set((x) => ({ ...x, affiliations: setIn(x.affiliations, [i], { ...x.affiliations[i], ...patch }) }));
        const moveAff = (a: number, b: number) => f.setNow((x) => ({ ...x, affiliations: moveItem(x.affiliations, a, b) }));
        return (
          <section class="screen rf" data-screen="people" data-form="person">
            <div class="split">
              <div class="rf-main">
                <p><a class="back" href={href("people")}>← People</a></p>
                {f.prompt}
                <div class="rf-head"><h1>{form.name || "New person"}</h1><StatusPill status={f.status} /></div>
                <div class="rf-grid">
                  <Field label="Name" required value={form.name} error={f.errors.name}
                    onInput={(v) => set((x) => ({ ...x, name: v, key: f.isNew && !keyTouched ? autoKey(v, people) : x.key }))} />
                  <Field label="Short name (family name)" value={form.short_name} onInput={(v) => set({ short_name: v })} hint="Used in short author lists." />
                  <Field label="ID" required value={form.key} readOnly={!f.isNew} error={f.errors.key}
                    onInput={(v) => { setKeyTouched(true); set({ key: v.trim() }); }}
                    hint={f.isNew ? "Works use this ID." : "Locked: works use this ID."} />
                  <Field label="ORCID iD" value={form.orcid} error={orcidErr || undefined} onInput={(v) => set({ orcid: v })}
                    hint={!orcidErr && form.orcid.trim()
                      ? <a href={`https://orcid.org/${orcidId(form.orcid)}`} target="_blank" rel="noreferrer">Open the ORCID page</a>
                      : "For example 0000-0002-1825-0097, or paste the link."} />
                  <Field label="Web page (optional)" type="url" value={form.url} onInput={(v) => set({ url: v })} />
                  <div class="field">
                    <label><input type="checkbox" checked={form.self} onChange={(e) => f.setNow({ self: (e.currentTarget as HTMLInputElement).checked })} /> This is me</label>
                    <p class="hint">Author lists highlight this person.</p>
                  </div>
                </div>

                <AffList form={form} me={me} works={works} errors={f.errors} onSet={setAff} onMove={moveAff}
                  onRemove={(i) => f.setNow((x) => ({ ...x, affiliations: x.affiliations.filter((_, j) => j !== i) }))}
                  onAdd={() => set((x) => ({ ...x, affiliations: [...x.affiliations, { key: "", text: "", stored: false }] }))} />
              </div>
              <aside class="inspector" aria-label="Person actions">
                <RecordActions f={f} yaml={f.rec ? href("text", "researchers", f.rec.id) : undefined}>
                  {f.rec && (
                    <div class="field">
                      <p class="label">Used in {used.length.toLocaleString("en-US")} work{used.length === 1 ? "" : "s"}</p>
                      {used.length > 0 && (
                        <details><summary>Show the works</summary>
                          <ul class="rf-links">{used.map((w) => <li><a href={href("works", w.id)}>{w.short_title || w.title || w.url}</a></li>)}</ul>
                        </details>
                      )}
                      <button type="button" class="btn btn-quiet" disabled={f.busy || f.safe.dirty || !!f.rec.unpublish} onClick={() => setMerging(true)}>Merge into…</button>
                      {f.safe.dirty && <p class="hint">Merge is off until your changes save{f.valid ? "" : ". Fix the marked fields first"}.</p>}
                    </div>
                  )}
                </RecordActions>
              </aside>
              <SplitHandle />
            </div>
            {f.dialog}
            {merging && f.rec && (
              <MergeDialog source={f.rec} people={people} works={works} onCancel={() => setMerging(false)}
                onDone={(tid) => { setMerging(false); f.safe.reset(f.form); go("people", tid); }} />
            )}
          </section>
        );
      }}
    </FormGate>
  );
}

function autoKey(name: string, people: ResearcherRec[]): string {
  const last = name.trim().split(/\s+/).at(-1) ?? "";
  const base = last.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "person";
  const taken = new Set(people.map((p) => p.key));
  let k = base;
  for (let n = 2; taken.has(k); n++) k = `${base}-${n}`;
  return k;
}

function AffList(p: {
  form: PersonForm; me: { key: string; affiliations: unknown[] }; works: WorkRec[]; errors: Record<string, string>;
  onSet: (i: number, patch: Partial<Aff>) => void; onMove: (a: number, b: number) => void; onRemove: (i: number) => void; onAdd: () => void;
}) {
  const drag = useDragList(p.onMove);
  const affs = p.form.affiliations;
  return (
    <fieldset class="field aff">
      <legend class="label">Affiliations ({affs.length.toLocaleString("en-US")})</legend>
      {affs.length === 0 && <p class="hint">No affiliation yet.</p>}
      <ol class="aff-list">
        {affs.map((a, i) => {
          const n = a.stored ? affUse(p.works, p.me, a.key).length : 0;
          const err = p.errors[`aff.${i}`];
          return (
            <li class="aff-item" {...drag.row(i)}>
              <div class="aff-fields">
                <div class="field aff-key">
                  <label class="label" for={`aff-k-${i}`}>Affiliation {i + 1} ID</label>
                  <input id={`aff-k-${i}`} class="input" value={a.key} readOnly={n > 0}
                    onInput={(e) => p.onSet(i, { key: (e.currentTarget as HTMLInputElement).value.trim() })} />
                </div>
                <div class="field aff-text">
                  <label class="label" for={`aff-t-${i}`}>Affiliation {i + 1}</label>
                  <textarea id={`aff-t-${i}`} class="input" rows={2} value={a.text} aria-invalid={err ? true : undefined}
                    onInput={(e) => {
                      const text = (e.currentTarget as HTMLTextAreaElement).value;
                      const others = affs.filter((_, j) => j !== i).map((x) => x.key);
                      p.onSet(i, a.stored ? { text } : { text, key: affKey(text, others) });
                    }} />
                </div>
              </div>
              {err && <p class="error">{err}</p>}
              <div class="row">
                <span class="muted">{n ? `Ticked in ${n.toLocaleString("en-US")} work${n === 1 ? "" : "s"}` : "Not ticked in a work"}</span>
                <MoveButtons i={i} n={affs.length} what={`affiliation ${i + 1}`} onMove={p.onMove} />
                <button type="button" class="btn btn-danger" disabled={n > 0} onClick={() => p.onRemove(i)}
                  aria-label={`Remove affiliation ${i + 1}`} title={n ? "Works tick this affiliation. Untick it in those works first." : undefined}>Remove</button>
              </div>
            </li>
          );
        })}
      </ol>
      <button type="button" class="btn btn-quiet" onClick={p.onAdd}>Add affiliation</button>
      <p class="hint">The first affiliation is the main one.</p>
    </fieldset>
  );
}
