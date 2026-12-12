/**
 * Tiles A (2026-12-05, plan docs/plans/done/2026-12-05-tiles-a.md D6, D9): the two day lists of the settings
 * record, one Settings tab each.
 *   watches  [{name, movement, photo, active}]  Watch of the day (model names only; photo: a site path from Media)
 *   words    [{word, ipa, gloss}]               Dagens ord (seeded with the nine vowels of the wiki page)
 * The tiles pick one entry per UTC day, in list order (web/src/lib/tiles-a.ts pickOfDay).
 */
import { moveItem, setIn } from "../../forms/json";
import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import { ItemList, removeItem } from "../../forms/kit/List";
import { Card, Section } from "../../forms/kit/parts";

type Field = { key: string; label: string; hint?: string; kind?: "bool"; lang?: string; req?: boolean };
type Row = Record<string, any>;

const WATCH: Field[] = [
  { key: "name", label: "Model", hint: "Model name only, for example Seiko 5.", req: true },
  { key: "movement", label: "Movement", hint: "For example automatic, quartz." },
  { key: "photo", label: "Image", hint: "Media address, for example /docs/home/watch.webp. Wide tiles show it." },
  { key: "active", label: "In the pick", kind: "bool" },
];
const WORD: Field[] = [
  { key: "word", label: "Word", lang: "nb", req: true },
  { key: "ipa", label: "Sound (IPA)", hint: "For example /ˈkuːsəli/." },
  { key: "gloss", label: "Meaning", hint: "Short, for example “cosy, roughly”." },
];

/** {"watches.<i>.name": message}: a row without its required text, a photo that is not a site path. */
export function dayListProblems(data: Record<string, any>): Record<string, string> {
  const e: Record<string, string> = {};
  (Array.isArray(data?.watches) ? data.watches : []).forEach((w: Row, i: number) => {
    if (!String(w?.name ?? "").trim()) e[`watches.${i}.name`] = "Write the model name.";
    const p = String(w?.photo ?? "").trim();
    if (p && !/^\/[^/\s]\S*$/.test(p) && !/^https:\/\/\S+$/.test(p)) e[`watches.${i}.photo`] = "Use an address (/docs/…) or an https:// link.";
  });
  (Array.isArray(data?.words) ? data.words : []).forEach((w: Row, i: number) => {
    if (!String(w?.word ?? "").trim()) e[`words.${i}.word`] = "Write the word.";
  });
  return e;
}

function DayList(p: { id: string; title: string; hint: ComponentChildren; what: string; fields: Field[]; blank: Row; rows: Row[]; errors: Record<string, string>; onChange: (r: Row[]) => void; summary: (x: Row) => string }) {
  const r = p.rows;
  const at = (i: number, k: string, v: unknown) => p.onChange(setIn(r, [i, k], v));
  const [open, setOpen] = useState<string | null>(null);
  const bad = (i: number) => Object.keys(p.errors).some((k) => k.startsWith(`${p.id}.${i}.`));
  const Cap = p.what[0].toUpperCase() + p.what.slice(1);
  const [{ key: first }] = p.fields;
  const name = (x: Row, i: number) => `${Cap} ${i + 1}${x[first] ? ` · ${x[first]}` : ""}`;
  const firstBad = r.map((_, i) => (bad(i) ? `r${i}` : "")).find(Boolean) ?? null;
  return (
    <Section id={`set-${p.id}`} title={p.title} why={p.hint}>
      <Card>
        <ItemList label={p.title} items={r} keyOf={(_, i) => `r${i}`} name={name}
          title={(x) => String(x[first] ?? "").trim() || `New ${p.what}`}
          summary={(x) => (bad(r.indexOf(x)) ? <span class="error">Needs a look</span> : p.summary(x))}
          lead="number" empty="Nothing yet." open={open ?? firstBad} onOpen={setOpen}
          onMove={(a, b) => p.onChange(moveItem(r, a, b))}
          menu={(x, i) => [removeItem(name(x, i).toLowerCase(), () => p.onChange(r.filter((_, j) => j !== i)))]}
          form={(x, i) => (
            <fieldset class="ielts-set kwide kday" aria-label={name(x, i)}>
              <legend class="kl-legend">{name(x, i)}</legend>
              {p.fields.map((f) => f.kind === "bool"
                ? <div class="field"><label><input type="checkbox" checked={x[f.key] !== false} onChange={(e) => at(i, f.key, (e.currentTarget as HTMLInputElement).checked)} /> {f.label}</label></div>
                : (
                  <div class="field">
                    <label class={`label${f.req ? " req" : ""}`} for={`${p.id}-${i}-${f.key}`}>{f.label}</label>
                    <input id={`${p.id}-${i}-${f.key}`} class="input" lang={f.lang} value={String(x[f.key] ?? "")} aria-required={f.req ? "true" : undefined}
                      aria-invalid={p.errors[`${p.id}.${i}.${f.key}`] ? true : undefined}
                      onInput={(e) => at(i, f.key, (e.currentTarget as HTMLInputElement).value)} />
                    {f.hint && <p class="hint">{f.hint}</p>}
                  </div>
                ))}
              {Object.entries(p.errors).filter(([k]) => k.startsWith(`${p.id}.${i}.`)).map(([, m]) => <p class="error kwide">{m}</p>)}
            </fieldset>
          )}
          footer={<div class="ka-btns"><button type="button" class="btn" onClick={() => { p.onChange([...r, { ...p.blank }]); setOpen(`r${r.length}`); }}>+ {Cap}</button></div>} />
      </Card>
    </Section>
  );
}

export function WatchesSection(p: { rows: Row[]; errors: Record<string, string>; onChange: (r: Row[]) => void }) {
  return <DayList id="watches" title="Watches" what="watch" fields={WATCH} blank={{ name: "", movement: "", active: true }} {...p}
    hint="One watch per day (UTC), in this order. None ticked: the tile hides."
    summary={(x) => [x.movement, x.active === false ? "not in the pick" : ""].filter(Boolean).join(" · ")} />;
}

export function WordsSection(p: { rows: Row[]; errors: Record<string, string>; onChange: (r: Row[]) => void }) {
  return <DayList id="words" title="Norwegian words" what="word" fields={WORD} blank={{ word: "", ipa: "", gloss: "" }} {...p}
    hint="One word per day (UTC), in this order. No words: the tile hides."
    summary={(x) => [x.ipa, x.gloss].filter(Boolean).join(" · ")} />;
}
