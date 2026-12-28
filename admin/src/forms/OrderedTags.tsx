/**
 * An ordered list of short texts (tags, skill items, priority topics): add with
 * suggestions (datalist), remove, reorder (buttons and drag). The order is kept.
 */
import { useId, useState } from "preact/hooks";
import { moveItem } from "./json";
import { MoveButtons, useDragList } from "./Reorder";

type Props = { label: string; items: string[]; onChange: (items: string[]) => void; suggestions?: string[]; hint?: string; addLabel?: string };

export function OrderedTags(p: Props) {
  const id = useId();
  const [text, setText] = useState("");
  const move = (a: number, b: number) => p.onChange(moveItem(p.items, a, b));
  const drag = useDragList(move);
  const add = () => {
    const t = text.trim();
    if (t && !p.items.some((x) => x.toLowerCase() === t.toLowerCase())) p.onChange([...p.items, t]);
    setText("");
  };
  const listId = `${id}-list`;
  const free = (p.suggestions ?? []).filter((s) => !p.items.some((x) => x.toLowerCase() === s.toLowerCase()));
  return (
    <fieldset class="field otags">
      <legend class="label">{p.label}</legend>
      {p.items.length > 0 ? (
        <ol class="otags-list" aria-label={`${p.label}, in order`}>
          {p.items.map((t, i) => (
            <li key={t} class="otags-item" {...drag.row(i)}>
              <span class="otags-n" aria-hidden="true">{i + 1}</span>
              <span class="otags-t">{t}</span>
              <MoveButtons i={i} n={p.items.length} what={`“${t}”`} onMove={move} />
              <button type="button" class="btn btn-quiet" aria-label={`Remove “${t}”`} onClick={() => p.onChange(p.items.filter((_, j) => j !== i))}>×</button>
            </li>
          ))}
        </ol>
      ) : <p class="hint">None yet.</p>}
      <div class="row otags-add">
        <input
          id={id} class="input" list={listId} value={text} aria-label={`Add to ${p.label}`} placeholder="Type, then press Enter"
          onInput={(e) => setText((e.currentTarget as HTMLInputElement).value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }}
        />
        <button type="button" class="btn btn-quiet" disabled={!text.trim()} onClick={add}>{p.addLabel ?? "Add"}</button>
      </div>
      <datalist id={listId}>{free.map((s) => <option key={s} value={s} />)}</datalist>
      {free.length > 0 && (
        <div class="otags-sugg" aria-label={`Suggestions for ${p.label}`} role="group">
          {free.slice(0, 8).map((s) => (
            <button type="button" class="btn btn-quiet" onClick={() => p.onChange([...p.items, s])}>+ {s}</button>
          ))}
        </div>
      )}
      {p.hint && <p class="hint">{p.hint}</p>}
    </fieldset>
  );
}
