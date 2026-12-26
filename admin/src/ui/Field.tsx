/**
 * Labelled field. Without children it renders a text input (or a textarea with
 * `multiline`); with children, pass a render function that receives the id:
 *
 *   <Field label="Title" value={t} onInput={setT} />
 *   <Field label="Kind">{(id) => <select id={id}>…</select>}</Field>
 *
 * A date field keeps the native picker and shows the day as "3 Dec 2026" beside it
 * (the picker's own text follows the browser locale).
 *
 * `required` (UX redesign Q9) shows a visible "required" mark after the label and sets
 * `required` / aria-required on the input. The label text itself stays the same.
 */
import type { ComponentChildren, Ref } from "preact";
import { useId } from "preact/hooks";
import { fmtDay } from "./date";

type Props = {
  label: string;
  value?: string;
  onInput?: (v: string) => void;
  type?: "text" | "email" | "password" | "url" | "date" | "datetime-local" | "number" | "search";
  readOnly?: boolean;
  /** greyed out and skipped by Tab; say why in the hint */
  disabled?: boolean;
  multiline?: boolean;
  /** textarea rows (default 4) */
  rows?: number;
  placeholder?: string;
  hint?: ComponentChildren;
  error?: string;
  maxLength?: number;
  required?: boolean;
  children?: (id: string) => ComponentChildren;
  /** the input or textarea element */
  inputRef?: Ref<any>;
  onKeyDown?: (e: KeyboardEvent) => void;
};

export function Field(p: Props) {
  const id = useId();
  const hintId = p.hint ? `${id}-hint` : undefined;
  const errId = p.error ? `${id}-err` : undefined;
  const describedBy = [hintId, errId].filter(Boolean).join(" ") || undefined;
  const common = {
    id,
    class: "input",
    value: p.value ?? "",
    readOnly: p.readOnly,
    disabled: p.disabled,
    placeholder: p.placeholder,
    maxLength: p.maxLength,
    "aria-describedby": describedBy,
    "aria-invalid": p.error ? true : undefined,
    "aria-required": p.required ? true : undefined,
    required: p.required,
    onInput: (e: Event) => p.onInput?.((e.currentTarget as HTMLInputElement).value),
    ref: p.inputRef,
    onKeyDown: p.onKeyDown,
  };
  return (
    <div class="field">
      <label class="label" for={id}>{p.label}</label>{p.required && <span class="req">required</span>}
      {p.children ? p.children(id) : p.multiline ? <textarea rows={p.rows ?? 4} {...common} /> : p.type === "date" ? (
        <span class="date-row">
          <input {...(common as any)} type="date" />
          <span class="date-shown" aria-hidden="true">{fmtDay(p.value) || "No date"}</span>
        </span>
      ) : <input {...(common as any)} type={p.type ?? "text"} />}
      {p.hint && <p class="hint" id={hintId}>{p.hint}</p>}
      {p.error && <p class="error" id={errId}>{p.error}</p>}
    </div>
  );
}
