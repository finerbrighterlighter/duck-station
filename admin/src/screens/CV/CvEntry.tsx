/**
 * One CV entry as a form: the fields of its section, bullets with links, a live
 * mini-preview as the CV page shows it. #/cv/<id>, #/cv/new?section=education.
 */
import { useEffect, useRef } from "preact/hooks";
import { list } from "../../data";
import { RecordActions, FormGate, useRecordForm } from "../../forms/record";
import { OrderedTags } from "../../forms/OrderedTags";
import { humanKey } from "../../forms/TypedValue";
import { go, href } from "../../route";
import { Field, StatusPill } from "../../ui";
import { Bullets } from "./Bullets";
import { CvPreview } from "./CvPreview";
import { FIELDS, fieldsOf, formOf, isSection, MAIN, sectionName, validateCv, type CvForm, type FieldSpec, type Section } from "./cv";
import "../../forms/forms.css";
import { SplitHandle } from "../../ui/layout";

export function CvEntry({ id, section: sec0 }: { id: string; section?: string }) {
  const section: Section = isSection(sec0) ? sec0 : "interests";
  // the order of a new entry: after the section's last one. Save waits for the answer, so a
  // Save before the list loads still gets the right order (it wrote 0 before).
  const orderAsk = useRef<{ section: string; order: Promise<number> } | null>(null);
  const nextOrder = () => {
    if (orderAsk.current?.section !== section) {
      const order = list("cv_entries", { filter: `section = "${section}"` })
        .then((rs) => rs.reduce((m, r) => Math.max(m, (Number(r.order) || 0) + 1), 0))
        .catch((e) => { orderAsk.current = null; throw e; }); // Save shows the error; the next Save asks again
      orderAsk.current = { section, order };
    }
    return orderAsk.current.order;
  };
  const f = useRecordForm<CvForm, "cv_entries">({
    coll: "cv_entries",
    id,
    key: id === "new" ? `form/cv_entries/new:${section}` : undefined,
    toForm: (r) => formOf(r, section),
    toFields: async (form, r) => fieldsOf(r ? form : { ...form, order: await nextOrder() }, r),
    validate: (form) => validateCv(form),
    onCreated: (r) => go("cv", r.id),
    onDeleted: () => go("cv"),
  });

  useEffect(() => { if (id === "new") void nextOrder(); }, [id, section]);

  return (
    <FormGate f={f} back={href("cv")} backLabel="CV">
      {() => {
        const form = f.form;
        const specs = FIELDS[form.section];
        const known = new Set(specs.map((s) => s.key));
        const extra = Object.keys(form.values).filter((k) => !known.has(k));
        const setVal = (k: string, v: unknown) => f.set((x) => ({ ...x, values: { ...x.values, [k]: v } }));
        const setValNow = (k: string, v: unknown) => f.setNow((x) => ({ ...x, values: { ...x.values, [k]: v } }));
        const title = String(form.values[MAIN[form.section]] || "") || (f.isNew ? "New entry" : "Untitled entry");
        return (
          <section class="screen rf" data-screen="cv" data-form="cv-entry">
            <div class="split">
              <div class="rf-main">
                <p><a class="back" href={href("cv")}>← CV</a></p>
                {f.prompt}
                <div class="rf-head">
                  <h1>{sectionName(form.section)} · {title}</h1>
                  <StatusPill status={f.status} />
                </div>
                <div class="rf-grid">
                  {specs.map((s) => <CvField spec={s} value={form.values[s.key]} error={f.errors[s.key]} errors={f.errors} required={s.key === MAIN[form.section]}
                    onChange={(v) => setVal(s.key, v)} onChangeNow={(v) => setValNow(s.key, v)} />)}
                </div>
                {extra.length > 0 && (
                  <div class="field rf-extra">
                    <p class="label">Other fields (Advanced)</p>
                    <dl>{extra.map((k) => <><dt>{humanKey(k)}</dt><dd>{JSON.stringify(form.values[k])}</dd></>)}</dl>
                  </div>
                )}
              </div>
              <aside class="inspector" aria-label="Entry actions and preview">
                <RecordActions f={f} yaml={f.rec ? href("text", "cv_entries", f.rec.id) : undefined}>
                  <h2 class="rf-side-h">Preview</h2>
                  <CvPreview form={form} />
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

function CvField(p: {
  spec: FieldSpec; value: any; error?: string; errors: Record<string, string>; required?: boolean;
  onChange: (v: any) => void; onChangeNow: (v: any) => void;
}) {
  const s = p.spec;
  const req = p.required;
  switch (s.kind) {
    case "bullets":
      return <div class="rf-wide"><Bullets label={s.label} bullets={p.value ?? []} links={!!s.links} errors={p.errors} errKey={s.key} onChange={p.onChange} /></div>;
    case "items":
      return <div class="rf-wide"><OrderedTags label={s.label} items={p.value ?? []} onChange={p.onChangeNow} />{p.error && <p class="error">{p.error}</p>}</div>;
    case "bool":
      return (
        <div class="field rf-wide">
          <label><input type="checkbox" checked={!!p.value} onChange={(e) => p.onChangeNow((e.currentTarget as HTMLInputElement).checked)} /> {s.label}</label>
          {s.hint && <p class="hint">{s.hint}</p>}
        </div>
      );
    case "long":
      return <div class="rf-wide"><Field label={s.label} multiline value={p.value} onInput={p.onChange} error={p.error} hint={s.hint} required={req} /></div>;
    case "date":
      return <Field label={s.label} type="date" value={p.value} onInput={p.onChange} error={p.error} hint={s.hint} required={req} />;
    case "url":
      return <Field label={s.label} type="url" value={p.value} onInput={p.onChange} error={p.error} hint={s.hint ?? "A full link (https://…) or an address (/…)."} required={req} />;
    case "year":
      return <Field label={s.label} value={p.value} onInput={p.onChange} error={p.error} hint={s.hint} maxLength={4} required={req} />;
    case "time":
      return <Field label={s.label} value={p.value} onInput={p.onChange} error={p.error} hint={s.hint ?? "For example “2021 - Present” or “2019 - 2021”."} required={req} />;
    default:
      return <Field label={s.label} value={p.value} onInput={p.onChange} error={p.error} hint={s.hint} required={req} />;
  }
}
