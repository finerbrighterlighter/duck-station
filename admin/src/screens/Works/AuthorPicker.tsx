/**
 * Author picker: ordered rows, one per PERSON. Each row: the person, a checkbox per
 * affiliation of that person (which apply to THIS work), "+ New affiliation",
 * Highlight, Earlier / Later (drag on desktop), Remove. Under the rows: search
 * people by name, or "New person" (name, ORCID optional) when nobody matches.
 * A row with no affiliation ticked shows a red note; the work still saves.
 */
import { useState } from "preact/hooks";
import { addAffiliation, moveRow, newPerson, searchPeople, type Person, type Row } from "./authors";
import { affKey } from "@site/lib/people";

type Props = {
  rows: Row[];
  people: Person[];
  onChange: (rows: Row[], people: Person[]) => void;
};

let made = 0;

export function AuthorPicker({ rows, people, onChange }: Props) {
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [newOrcid, setNewOrcid] = useState("");
  const [drag, setDrag] = useState<number | null>(null);
  const byKey = new Map(people.map((p) => [p.key, p]));
  const inRows = new Set(rows.map((r) => r.person));
  const hits = searchPeople(query, people).filter((p) => !inRows.has(p.key)).slice(0, 8);

  const setRow = (i: number, patch: Partial<Row>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)), people);
  const addRow = (p: Person, ppl = people) => {
    onChange([...rows, { uid: `n${++made}`, person: p.key, affiliations: p.affiliations.length === 1 ? [p.affiliations[0].key] : [], highlight: p.self, note: "" }], ppl);
    setQuery("");
  };

  const createPerson = () => {
    if (!newName.trim()) return;
    const p = newPerson(newName, newOrcid, people);
    addRow(p, [...people, p]);
    setCreating(false);
    setNewName("");
    setNewOrcid("");
  };

  return (
    <fieldset class="authors-picker">
      <legend class="label">Authors ({rows.length})</legend>
      <ol class="author-rows">
        {rows.map((r, i) => (
          <AuthorRow
            key={r.uid}
            n={i + 1}
            count={rows.length}
            row={r}
            person={byKey.get(r.person)}
            dragging={drag === i}
            onRow={(patch) => setRow(i, patch)}
            onPerson={(p, patch) => onChange(rows.map((x, j) => (j === i ? { ...x, ...patch } : x)), people.map((q) => (q.key === p.key ? p : q)))}
            onMove={(d) => onChange(moveRow(rows, i, i + d), people)}
            onRemove={() => onChange(rows.filter((_, j) => j !== i), people)}
            onDragStart={() => setDrag(i)}
            onDrop={() => { if (drag !== null) onChange(moveRow(rows, drag, i), people); setDrag(null); }}
          />
        ))}
      </ol>

      <div class="field author-add">
        <label class="label" for="author-search">Add author</label>
        <input id="author-search" class="input" placeholder="Type a name" value={query}
          onInput={(e) => setQuery((e.currentTarget as HTMLInputElement).value)} />
        {query.trim() && (
          <ul class="author-hits" aria-label="People found">
            {hits.map((p) => (
              <li key={p.key}>
                <button type="button" class="btn btn-quiet" onClick={() => addRow(p)}>
                  {p.name} <span class="muted">({p.affiliations.length} {p.affiliations.length === 1 ? "affiliation" : "affiliations"})</span>
                </button>
              </li>
            ))}
            {!hits.length && <li class="muted">Nobody found.</li>}
          </ul>
        )}
        {!creating ? (
          <button type="button" class="btn btn-quiet" onClick={() => { setCreating(true); setNewName(query); }}>New person</button>
        ) : (
          <div class="author-new" role="group" aria-label="New person">
            <label class="label" for="author-new-name">Name</label>
            <input id="author-new-name" class="input" value={newName} onInput={(e) => setNewName((e.currentTarget as HTMLInputElement).value)} />
            <label class="label" for="author-new-orcid">ORCID (optional)</label>
            <input id="author-new-orcid" class="input" placeholder="0000-0000-0000-0000" value={newOrcid}
              onInput={(e) => setNewOrcid((e.currentTarget as HTMLInputElement).value)} />
            <div class="row">
              <button type="button" class="btn" disabled={!newName.trim()} onClick={createPerson}>Add person</button>
              <button type="button" class="btn btn-quiet" onClick={() => setCreating(false)}>Cancel</button>
            </div>
          </div>
        )}
      </div>
    </fieldset>
  );
}

type RowProps = {
  n: number;
  count: number;
  row: Row;
  person: Person | undefined;
  dragging: boolean;
  onRow: (patch: Partial<Row>) => void;
  onPerson: (p: Person, patch: Partial<Row>) => void;
  onMove: (d: -1 | 1) => void;
  onRemove: () => void;
  onDragStart: () => void;
  onDrop: () => void;
};

function AuthorRow(p: RowProps) {
  const { row, person, n } = p;
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState("");
  const [key, setKey] = useState("");
  const [keyTouched, setKeyTouched] = useState(false);
  const name = person?.name || row.person;
  const taken = person?.affiliations.map((a) => a.key) ?? [];
  const autoKey = text.trim() ? affKey(text, taken) : "";

  const toggle = (k: string, on: boolean) =>
    p.onRow({ affiliations: on ? [...row.affiliations, k].filter((x, i, a) => a.indexOf(x) === i) : row.affiliations.filter((x) => x !== k) });

  const add = () => {
    if (!person || !text.trim()) return;
    const made = addAffiliation(person, text, keyTouched ? key : "");
    p.onPerson(made.person, { affiliations: [...row.affiliations, made.key] });
    setAdding(false);
    setText("");
    setKey("");
    setKeyTouched(false);
  };

  return (
    <li class={`author-row${p.dragging ? " dragging" : ""}`} role="group" aria-label={`Author ${n}: ${name}`}
      draggable onDragStart={(e) => { e.dataTransfer?.setData("text/plain", String(n)); p.onDragStart(); }}
      onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); p.onDrop(); }}>
      <div class="row author-head">
        <span class="author-n" aria-hidden="true">{n}</span>
        <strong>{name}</strong>
        {row.note === "check" && <span class="pill pill-check">Review</span>}
        {row.note === "choose" && <span class="pill pill-check">Choose affiliation</span>}
        {!person && <span class="pill pill-check">Unknown person</span>}
      </div>
      {person && (
        <fieldset class="author-affs">
          <legend class="sr">Affiliations of {name} for this work</legend>
          {person.affiliations.map((a) => {
            const id = `aff-${row.uid}-${a.key}`;
            return (
              <div class="check" key={a.key}>
                <input id={id} type="checkbox" checked={row.affiliations.includes(a.key)}
                  onChange={(e) => toggle(a.key, (e.currentTarget as HTMLInputElement).checked)} />
                <label for={id}>{a.text} <code class="muted">{a.key}</code></label>
              </div>
            );
          })}
          {!adding ? (
            <button type="button" class="btn btn-quiet btn-inline" aria-label={`New affiliation for ${name}`} onClick={() => setAdding(true)}>+ New affiliation</button>
          ) : (
            <div class="author-new-aff" role="group" aria-label={`New affiliation for ${name}`}>
              <label class="label" for={`aff-text-${row.uid}`}>Affiliation text</label>
              <input id={`aff-text-${row.uid}`} class="input" value={text} onInput={(e) => setText((e.currentTarget as HTMLInputElement).value)} />
              <label class="label" for={`aff-key-${row.uid}`}>Short ID</label>
              <input id={`aff-key-${row.uid}`} class="input" value={keyTouched ? key : autoKey}
                onInput={(e) => { setKeyTouched(true); setKey((e.currentTarget as HTMLInputElement).value); }} />
              <div class="row">
                <button type="button" class="btn" disabled={!text.trim()} onClick={add}>Add affiliation</button>
                <button type="button" class="btn btn-quiet" onClick={() => setAdding(false)}>Cancel</button>
              </div>
            </div>
          )}
        </fieldset>
      )}
      {person && row.affiliations.length === 0 && (
        <p class="error">No affiliation ticked. Publish shows a warning.</p>
      )}
      <div class="row author-actions">
        <span class="check">
          <input id={`hl-${row.uid}`} type="checkbox" checked={row.highlight} onChange={(e) => p.onRow({ highlight: (e.currentTarget as HTMLInputElement).checked })} />
          <label for={`hl-${row.uid}`}>Highlight</label>
        </span>
        <span class="check">
          <input id={`co-${row.uid}`} type="checkbox" checked={!!row.corresponding} onChange={(e) => p.onRow({ corresponding: (e.currentTarget as HTMLInputElement).checked })} />
          <label for={`co-${row.uid}`}>Corresponding</label>
        </span>
        <button type="button" class="btn btn-quiet" aria-label={`Move author ${n} earlier`} disabled={n === 1} onClick={() => p.onMove(-1)}>↑ Earlier</button>
        <button type="button" class="btn btn-quiet" aria-label={`Move author ${n} later`} disabled={n === p.count} onClick={() => p.onMove(1)}>↓ Later</button>
        <button type="button" class="btn btn-quiet author-remove" aria-label={`Remove author ${n}`} onClick={p.onRemove}>Remove</button>
      </div>
    </li>
  );
}
