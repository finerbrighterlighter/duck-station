/**
 * A typed form for a JSON value whose shape is known only from the data (settings
 * GitHub groups, …). The shape stays as it is: no new keys.
 *
 *   text          text box (a long text: text area; "#rrggbb": colour picker + text box)
 *   number        number box
 *   true / false  check box
 *   list of text  ordered list (add, remove, reorder)
 *   list of objects  one fold-out per item (add a blank copy of the first, remove, reorder)
 *   object        a group of fields
 */
import { useId } from "preact/hooks";
import { blankLike, moveItem, setIn } from "./json";
import { OrderedTags } from "./OrderedTags";
import { MoveButtons } from "./Reorder";

export function humanKey(k: string): string {
  const s = k.replace(/[_-]+/g, " ").trim();
  return s ? s[0].toUpperCase() + s.slice(1) : k;
}

const HEX = /^#[0-9a-f]{6}$/i;
const isScalar = (v: unknown) => v === null || ["string", "number", "boolean"].includes(typeof v);

/** A short name for one list item: its label, name, title, id or first text. */
export function itemName(v: any, i: number): string {
  if (v && typeof v === "object" && !Array.isArray(v)) {
    for (const k of ["label", "name", "title", "id", "date", "key"]) if (typeof v[k] === "string" && v[k]) return v[k];
    const s = Object.values(v).find((x) => typeof x === "string" && x);
    if (s) return String(s);
  }
  return `Item ${i + 1}`;
}

function Scalar(p: { label: string; value: any; onChange: (v: any) => void }) {
  const id = useId();
  const v = p.value;
  if (typeof v === "boolean") {
    return (
      <div class="field">
        <label><input type="checkbox" checked={v} onChange={(e) => p.onChange((e.currentTarget as HTMLInputElement).checked)} /> {p.label}</label>
      </div>
    );
  }
  if (typeof v === "number") {
    return (
      <div class="field">
        <label class="label" for={id}>{p.label}</label>
        <input id={id} class="input" type="number" step="any" value={String(v)}
          onInput={(e) => { const t = (e.currentTarget as HTMLInputElement).value; p.onChange(t === "" ? 0 : Number(t)); }} />
      </div>
    );
  }
  const s = v == null ? "" : String(v);
  const out = (t: string) => p.onChange(t === "" && v == null ? null : t);
  if (HEX.test(s)) {
    return (
      <div class="field tv-colour">
        <label class="label" for={id}>{p.label}</label>
        <span class="row">
          <input type="color" value={s.toLowerCase()} aria-label={`${p.label} colour`} onInput={(e) => out((e.currentTarget as HTMLInputElement).value)} />
          <input id={id} class="input" value={s} onInput={(e) => out((e.currentTarget as HTMLInputElement).value)} />
        </span>
      </div>
    );
  }
  const long = s.length > 80 || s.includes("\n");
  return (
    <div class="field">
      <label class="label" for={id}>{p.label}</label>
      {long
        ? <textarea id={id} class="input" rows={4} value={s} onInput={(e) => out((e.currentTarget as HTMLTextAreaElement).value)} />
        : <input id={id} class="input" value={s} onInput={(e) => out((e.currentTarget as HTMLInputElement).value)} />}
    </div>
  );
}

export function TypedValue(p: { label: string; value: any; onChange: (v: any) => void; depth?: number }) {
  const v = p.value;
  const depth = p.depth ?? 0;
  if (isScalar(v)) return <Scalar label={p.label} value={v} onChange={p.onChange} />;
  if (Array.isArray(v)) {
    if (v.every((x) => typeof x === "string")) {
      return <OrderedTags label={p.label} items={v} onChange={p.onChange} />;
    }
    if (v.every(isScalar)) {
      return (
        <fieldset class="field tv-group">
          <legend class="label">{p.label}</legend>
          {v.map((x, i) => <Scalar label={`${p.label} ${i + 1}`} value={x} onChange={(nv) => p.onChange(setIn(v, [i], nv))} />)}
        </fieldset>
      );
    }
    const move = (a: number, b: number) => p.onChange(moveItem(v, a, b));
    return (
      <fieldset class="field tv-group tv-list">
        <legend class="label">{p.label} ({v.length.toLocaleString("en-US")})</legend>
        {v.map((x, i) => (
          <details class="tv-item">
            <summary>{itemName(x, i)}</summary>
            <div class="row tv-item-actions">
              <MoveButtons i={i} n={v.length} what={itemName(x, i)} onMove={move} />
              <button type="button" class="btn btn-danger" onClick={() => p.onChange(v.filter((_, j) => j !== i))}>Remove</button>
            </div>
            <TypedValue label={itemName(x, i)} value={x} depth={depth + 1} onChange={(nv) => p.onChange(setIn(v, [i], nv))} />
          </details>
        ))}
        {v.length > 0 && (
          <button type="button" class="btn btn-quiet" onClick={() => p.onChange([...v, blankLike(v[0])])}>Add to {p.label.toLowerCase()}</button>
        )}
      </fieldset>
    );
  }
  return (
    <fieldset class={`field tv-group tv-depth-${Math.min(depth, 3)}`}>
      <legend class="label">{p.label}</legend>
      <div class="tv-fields">
        {Object.entries(v).map(([k, x]) => (
          <TypedValue label={humanKey(k)} value={x} depth={depth + 1} onChange={(nv) => p.onChange({ ...v, [k]: nv })} />
        ))}
      </div>
    </fieldset>
  );
}
