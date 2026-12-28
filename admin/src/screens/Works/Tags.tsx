/** Tag input: chips with a remove button, a text box with suggestions (datalist). */
import { useState } from "preact/hooks";

type Props = { label: string; id: string; tags: string[]; suggestions: string[]; onChange: (t: string[]) => void };

export function Tags({ label, id, tags, suggestions, onChange }: Props) {
  const [text, setText] = useState("");
  const add = () => {
    const t = text.trim();
    if (t && !tags.some((x) => x.toLowerCase() === t.toLowerCase())) onChange([...tags, t]);
    setText("");
  };
  const listId = `${id}-list`;
  return (
    <div class="field tags">
      <label class="label" for={id}>{label}</label>
      {tags.length > 0 && (
        <ul class="chips" aria-label={`${label}: chosen`}>
          {tags.map((t) => (
            <li key={t} class="chip">
              {t}
              <button type="button" aria-label={`Remove ${t}`} onClick={() => onChange(tags.filter((x) => x !== t))}>×</button>
            </li>
          ))}
        </ul>
      )}
      <div class="row">
        <input
          id={id} class="input tag-input" list={listId} value={text} placeholder="Type, then press Enter"
          onInput={(e) => setText((e.currentTarget as HTMLInputElement).value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }}
        />
        <button type="button" class="btn btn-quiet" aria-label={`Add to ${label}`} disabled={!text.trim()} onClick={add}>Add</button>
      </div>
      <datalist id={listId}>
        {suggestions.filter((s) => !tags.includes(s)).map((s) => <option key={s} value={s} />)}
      </datalist>
    </div>
  );
}
