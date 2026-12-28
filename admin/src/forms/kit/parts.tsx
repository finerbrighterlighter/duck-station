/**
 * Small shared parts of the Settings data-entry system (docs/plans/done/2026-12-07-settings-ui.md):
 *
 *   <Section id title why>…</Section>      two columns: the title and a one-line why left, the fields right
 *   <AddInput what="condition" onAdd suggestions />   an input with Add, and "+ x" suggestion chips
 *   <LabelField value options onChange />  a label dropdown (Work, Personal, …, Custom…) with a free text
 *   emailProblem(v), urlProblem(v)         the format checks under a field ("" when fine)
 */
import type { ComponentChildren } from "preact";
import { useId, useState } from "preact/hooks";
import "./kit.css";

export function Section(p: { id: string; title: string; why?: ComponentChildren; aside?: ComponentChildren; children: ComponentChildren; class?: string; data?: string }) {
  return (
    <section class={`ks ${p.class ?? ""}`} aria-labelledby={p.id} data-section={p.data}>
      <div class="ks-head">
        <h2 id={p.id}>{p.title}</h2>
        {p.why && <p class="ks-why">{p.why}</p>}
        {p.aside}
      </div>
      <div class="ks-body">{p.children}</div>
    </section>
  );
}

/** A white box around fields or a list. */
export const Card = (p: { children: ComponentChildren; class?: string }) => <div class={`kcard ${p.class ?? ""}`}>{p.children}</div>;

export function AddInput(p: { what: string; label: string; onAdd: (text: string) => void; suggestions?: string[]; has?: (text: string) => boolean; max?: number }) {
  const [text, setText] = useState("");
  const id = useId();
  const has = p.has ?? (() => false);
  const add = (t: string) => {
    const v = t.trim();
    if (v && !has(v)) p.onAdd(v);
    setText("");
  };
  const free = (p.suggestions ?? []).filter((s) => !has(s)).slice(0, p.max ?? 6);
  return (
    <div class="ka">
      <div class="ka-row">
        <input id={id} class="input" value={text} aria-label={`Add to ${p.label}`} placeholder={`Add a ${p.what}…`}
          onInput={(e) => setText((e.currentTarget as HTMLInputElement).value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(text); } }} />
        <button type="button" class="btn" disabled={!text.trim()} onClick={() => add(text)}>Add</button>
      </div>
      {text.trim() && has(text) && <p class="hint">Already in the list.</p>}
      {free.length > 0 && (
        <div class="ka-sugg" role="group" aria-label={`Suggestions for ${p.label}`}>
          {free.map((s) => <button type="button" class="ka-chip" onClick={() => add(s)}>+ {s}</button>)}
        </div>
      )}
    </div>
  );
}

export const LABELS = ["Work", "Personal", "Mobile", "Home"];
const CUSTOM = "\u0000custom";

/** A label: one of `options`, or Custom… with a text box. */
export function LabelField(p: { id: string; value: string; options?: string[]; onChange: (v: string) => void; label?: string }) {
  const opts = p.options ?? LABELS;
  const known = opts.includes(p.value);
  const [custom, setCustom] = useState(!known && p.value !== "");
  const sel = custom || (!known && p.value !== "") ? CUSTOM : p.value;
  return (
    <div class="field kf-label">
      <label class="label" for={p.id}>{p.label ?? "Label"}</label>
      <div class="kf-label-row">
        <select id={p.id} class="input" value={sel}
          onChange={(e) => {
            const v = (e.currentTarget as HTMLSelectElement).value;
            if (v === CUSTOM) { setCustom(true); if (known) p.onChange(""); } else { setCustom(false); p.onChange(v); }
          }}>
          {!known && !custom && p.value === "" && <option value="">Choose…</option>}
          {opts.map((o) => <option value={o}>{o}</option>)}
          <option value={CUSTOM}>Custom…</option>
        </select>
        {sel === CUSTOM && (
          <input class="input" aria-label="Custom label" value={p.value} placeholder="Label"
            onInput={(e) => p.onChange((e.currentTarget as HTMLInputElement).value)} />
        )}
      </div>
    </div>
  );
}

export const emailProblem = (v: string): string =>
  v.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()) ? "Write an email address, for example name@example.com." : "";

/** A web address: with https:// or http://, or a host name ("htunteza.com/cv/"). */
export const urlProblem = (v: string, needScheme = false): string => {
  const t = v.trim();
  if (!t) return "";
  if (needScheme) return /^https?:\/\/[^\s/]+\.[^\s]+$/i.test(t) ? "" : "Start the link with https://.";
  return /^(https?:\/\/)?[^\s/@]+\.[a-z]{2,}(\/\S*)?$/i.test(t) ? "" : "Write a web address, for example example.com.";
};
