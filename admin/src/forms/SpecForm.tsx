/**
 * A form from a field list, for flat records (institutions, blood centres, redirects).
 * Each field names a path in the record (["data", "mm", "phone"]); Save writes the
 * top-level fields with the changed paths and keeps every other key as stored.
 * Every edit saves by itself (record.tsx); `required` fields show a "required" mark.
 *
 *   <SpecForm coll="institutions" id={id} specs={INSTITUTION} title={(f) => f.name} back={…} … />
 */
import type { ComponentChildren } from "preact";
import { Field, StatusPill } from "../ui";
import { MediaPathInput } from "../media/MediaPathPicker";
import { getIn, setIn } from "./json";
import { FormGate, RecordActions, useRecordForm, type RecordForm } from "./record";
import { fieldsOf, type CollName, type Rec } from "../records";
import "./forms.css";

export type Spec = {
  path: string[];
  label: string;
  kind?: "text" | "long" | "url" | "number" | "select" | "bool" | "readonly" | "media";
  stripLeadingSlash?: boolean;
  options?: { value: string; label: string }[];
  hint?: string;
  lang?: string;
  /** a heading before this field */
  group?: string;
  /** a select whose values are numbers */
  num?: boolean;
  /** the record cannot be saved without it (marked "required") */
  required?: boolean;
};
export type SpecValues = Record<string, any>;

const keyOf = (s: Spec) => s.path.join(".");
const EMPTY = (v: unknown) => v === "" || v == null;

export function specForm(specs: Spec[], r: Rec | null, defaults: SpecValues = {}): SpecValues {
  const out: SpecValues = {};
  for (const s of specs) {
    const v = r ? getIn(r, s.path) : defaults[keyOf(s)];
    out[keyOf(s)] = s.kind === "bool" ? Boolean(v) : s.kind === "number" ? (v == null || v === "" ? "" : String(v)) : v == null ? "" : String(v);
  }
  return out;
}

export function specFields(specs: Spec[], form: SpecValues, rec: Rec | null): Record<string, unknown> {
  const r = rec && fieldsOf(rec);
  const out: Record<string, unknown> = {};
  for (const s of specs) {
    if (s.kind === "readonly") continue;
    const top = s.path[0];
    if (!(top in out)) out[top] = r?.[top] ?? (s.path.length > 1 ? {} : "");
    let v: unknown = form[keyOf(s)];
    if (s.kind === "number" || s.num) v = String(v ?? "").trim() === "" ? null : Number(v);
    else if (typeof v === "string") v = s.kind === "long" ? v.replace(/\s+$/, "") : v.trim();
    const stored = r ? getIn(r, s.path) : undefined;
    if (EMPTY(v) && EMPTY(stored) && stored !== undefined) v = stored; // keep a stored null as null
    if (s.path.length === 1) out[top] = v;
    else out[top] = setIn(out[top] ?? {}, s.path.slice(1), v);
  }
  return out;
}

type Props<C extends CollName> = {
  coll: C;
  id: string;
  specs: Spec[];
  screen: string;
  title: (v: SpecValues) => string;
  back: string;
  backLabel: string;
  defaults?: SpecValues;
  validate?: (v: SpecValues, r: Rec | null) => Record<string, string>;
  warnings?: (v: SpecValues) => string[];
  onCreated?: (id: string) => void;
  onDeleted?: () => void;
  side?: (f: RecordForm<SpecValues, C>) => ComponentChildren;
  intro?: ComponentChildren;
};

export function SpecForm<C extends CollName>(p: Props<C>) {
  const f = useRecordForm<SpecValues, C>({
    coll: p.coll,
    id: p.id,
    toForm: (r) => specForm(p.specs, r, p.defaults),
    toFields: (v, r) => specFields(p.specs, v, r),
    validate: p.validate,
    onCreated: (r) => p.onCreated?.(r.id),
    onDeleted: p.onDeleted,
  });
  return (
    <FormGate f={f} back={p.back} backLabel={p.backLabel}>
      {() => {
        const warn = p.warnings?.(f.form) ?? [];
        return (
          <section class="screen rf" data-screen={p.screen} data-form={p.coll}>
            <div class="split">
              <div class="rf-main">
                <p><a class="back" href={p.back}>← {p.backLabel}</a></p>
                {f.prompt}
                <div class="rf-head"><h1>{p.title(f.form) || "New item"}</h1><StatusPill status={f.status} /></div>
                {p.intro}
                <div class="rf-grid">
                  {p.specs.map((s) => <SpecField s={s} f={f} />)}
                </div>
                {warn.length > 0 && <ul class="rf-warn" role="status">{warn.map((w) => <li>{w}</li>)}</ul>}
              </div>
              <aside class="inspector" aria-label="Item actions">
                <RecordActions f={f} yaml={f.rec ? `#/text/${p.coll}/${f.rec.id}` : undefined}>{p.side?.(f)}</RecordActions>
              </aside>
            </div>
            {f.dialog}
          </section>
        );
      }}
    </FormGate>
  );
}

export function SpecField<C extends CollName>({ s, f, noGroup }: { s: Spec; f: RecordForm<SpecValues, C>; noGroup?: boolean }) {
  const k = keyOf(s);
  const v = f.form[k];
  const set = (x: unknown) => f.set((o) => ({ ...o, [k]: x }));
  const setNow = (x: unknown) => f.setNow((o) => ({ ...o, [k]: x }));
  const head = s.group && !noGroup ? <h2 class="rf-group rf-wide">{s.group}</h2> : null;
  const err = f.errors[k];
  let el;
  if (s.kind === "bool") {
    el = <div class="field"><label><input type="checkbox" checked={!!v} onChange={(e) => setNow((e.currentTarget as HTMLInputElement).checked)} /> {s.label}</label>{s.hint && <p class="hint">{s.hint}</p>}</div>;
  } else if (s.kind === "select") {
    const opts = s.options ?? [];
    el = (
      <Field label={s.label} hint={s.hint} error={err} required={s.required}>
        {(id) => (
          <select id={id} class="input" value={v} aria-required={s.required || undefined} onChange={(e) => setNow((e.currentTarget as HTMLSelectElement).value)}>
            {!opts.some((o) => o.value === v) && <option value={v}>{v || "(none)"}</option>}
            {opts.map((o) => <option value={o.value}>{o.label}</option>)}
          </select>
        )}
      </Field>
    );
  } else if (s.kind === "media") {
    el = (
      <Field label={s.label} hint={s.hint} error={err} required={s.required}>
        {(id) => <MediaPathInput id={id} value={v} stripLeadingSlash={s.stripLeadingSlash} invalid={!!err} required={s.required} onInput={set} />}
      </Field>
    );
  } else if (s.kind === "long") {
    el = (
      <Field label={s.label} hint={s.hint} error={err} required={s.required}>
        {(id) => <textarea id={id} class="input" rows={3} lang={s.lang} value={v} aria-invalid={err ? true : undefined} aria-required={s.required || undefined}
          onInput={(e) => set((e.currentTarget as HTMLTextAreaElement).value)} />}
      </Field>
    );
  } else {
    el = (
      <Field label={s.label} hint={s.hint} error={err} required={s.required}>
        {(id) => <input id={id} class="input" lang={s.lang} value={v} readOnly={s.kind === "readonly"} aria-invalid={err ? true : undefined} aria-required={s.required || undefined}
          type={(s.kind === "number" ? "number" : s.kind === "url" ? "url" : "text") as any}
          onInput={(e) => set((e.currentTarget as HTMLInputElement).value)} />}
      </Field>
    );
  }
  return <>{head}<div class={s.kind === "long" ? "rf-wide" : undefined}>{el}</div></>;
}
