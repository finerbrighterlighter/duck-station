/** Bullets of a CV entry: text, optional links (label + URL), add, remove, reorder. */
import { useId } from "preact/hooks";
import { moveItem, setIn } from "../../forms/json";
import { MoveButtons, useDragList } from "../../forms/Reorder";
import type { Bullet } from "./cv";

type Props = { label: string; bullets: Bullet[]; links: boolean; errors: Record<string, string>; errKey: string; onChange: (b: Bullet[]) => void };

export function Bullets(p: Props) {
  const id = useId();
  const move = (a: number, b: number) => p.onChange(moveItem(p.bullets, a, b));
  const drag = useDragList(move);
  const at = (i: number, patch: Partial<Bullet>) => p.onChange(setIn(p.bullets, [i], { ...p.bullets[i], ...patch }));
  return (
    <fieldset class="field cvb">
      <legend class="label">{p.label}</legend>
      {p.bullets.length === 0 && <p class="hint">No bullets.</p>}
      <ol class="cvb-list">
        {p.bullets.map((b, i) => (
          <li class="cvb-item" {...drag.row(i)}>
            <label class="label" for={`${id}-${i}`}>Bullet {i + 1}</label>
            <textarea id={`${id}-${i}`} class="input" rows={2} value={b.text}
              onInput={(e) => at(i, { text: (e.currentTarget as HTMLTextAreaElement).value })} />
            {p.links && b.links.map((l, j) => {
              const err = p.errors[`${p.errKey}.${i}.${j}`];
              return (
                <div class="cvb-link" role="group" aria-label={`Bullet ${i + 1}, link ${j + 1}`}>
                  <input class="input" aria-label={`Bullet ${i + 1}, link ${j + 1} text`} placeholder="Link text" value={l.label}
                    onInput={(e) => at(i, { links: setIn(b.links, [j, "label"], (e.currentTarget as HTMLInputElement).value) })} />
                  <input class="input" aria-label={`Bullet ${i + 1}, link ${j + 1} address`} placeholder="https://…" value={l.url}
                    aria-invalid={err ? true : undefined}
                    onInput={(e) => at(i, { links: setIn(b.links, [j, "url"], (e.currentTarget as HTMLInputElement).value) })} />
                  <MoveButtons i={j} n={b.links.length} what={`link ${j + 1} of bullet ${i + 1}`} onMove={(x, y) => at(i, { links: moveItem(b.links, x, y) })} />
                  <button type="button" class="btn btn-quiet" aria-label={`Remove link ${j + 1} of bullet ${i + 1}`}
                    onClick={() => at(i, { links: b.links.filter((_, k) => k !== j) })}>×</button>
                  {err && <p class="error">{err}</p>}
                </div>
              );
            })}
            <div class="row cvb-actions">
              {p.links && <button type="button" class="btn btn-quiet" onClick={() => at(i, { links: [...b.links, { label: "", url: "" }] })}>Add link</button>}
              <MoveButtons i={i} n={p.bullets.length} what={`bullet ${i + 1}`} onMove={move} />
              <button type="button" class="btn btn-danger" aria-label={`Remove bullet ${i + 1}`} onClick={() => p.onChange(p.bullets.filter((_, k) => k !== i))}>Remove</button>
            </div>
          </li>
        ))}
      </ol>
      <button type="button" class="btn btn-quiet" onClick={() => p.onChange([...p.bullets, { text: "", links: [] }])}>Add bullet</button>
    </fieldset>
  );
}
