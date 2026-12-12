/**
 * Tile duck option (2026-12-04; web/src/lib/tile-duck.ts): the duck picker of the "duck" option
 * kind (SchemaForm). The option row shows the label, a thumbnail of the duck in use and a
 * "Choose" button; the button opens a grid of buttons: "Automatic" first, then every kit duck
 * (kit-ducks.json, written by ops/sync_ducks.py) grouped by the kit's group, with a search box
 * (name, group, role, tags). Keyboard: Tab or the arrow keys move between ducks, Enter picks,
 * Esc closes and gives focus back to the button. Thumbnails: admin/public/ducks (filled ducks).
 * More ducks pass (2026-12-04): also the post editor's "Duck" (auto = the master) and the Name tile
 * rules table under Settings, Ducks (no auto: a rule always names a kit duck).
 */
import { useEffect, useId, useRef, useState } from "preact/hooks";
import kitDucks from "@site/lib/kit-ducks.json";
import "./duck-pick.css";
import { kitDuckSrc } from "@site/lib/tile-duck";

type KitDuck = { name: string; group: string; role: string; tags: string[] };
export const KIT: KitDuck[] = kitDucks as KitDuck[];

const thumb = (v: string) => kitDuckSrc(v, import.meta.env.BASE_URL);
const nameOf = (v: string) => v.replace(/-/g, " ");

/** The ducks that match `q` (every word in the name, group, role or tags), grouped in kit order. */
export function duckGroups(q: string): [string, KitDuck[]][] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const hit = (d: KitDuck) => {
    const text = `${d.name} ${nameOf(d.name)} ${d.group} ${d.role} ${d.tags.join(" ")}`.toLowerCase();
    return words.every((w) => text.includes(w));
  };
  const out = new Map<string, KitDuck[]>();
  for (const d of KIT.filter(hit)) out.set(d.group, [...(out.get(d.group) ?? []), d]);
  return [...out];
}

type Props = {
  label: string;
  hint?: string;
  error?: string;
  /** the stored value ("auto" or a kit name) */
  value: string;
  /** the Automatic duck (a kit name); null: no "Automatic" choice */
  auto: string | null;
  /** data-key of the field (tests, the form's error focus) */
  dataKey?: string;
  onSet: (v: string) => void;
};

export function DuckPicker(p: Props) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const opener = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const auto = p.auto;
  const current = p.value === "auto" && auto ? auto : p.value || "duck";
  useEffect(() => { if (open) search.current?.focus(); }, [open]);

  const close = () => { setOpen(false); setQ(""); opener.current?.focus(); };
  const pick = (v: string) => { p.onSet(v); close(); };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); return; }
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    const target = e.target as HTMLElement;
    if (!step || !target.classList.contains("duck-pick-b")) return;
    const all = [...(panel.current?.querySelectorAll<HTMLButtonElement>(".duck-pick-b") ?? [])];
    const i = all.indexOf(target as HTMLButtonElement);
    all[Math.max(0, Math.min(all.length - 1, i + step))]?.focus();
    e.preventDefault();
  };
  const groups = duckGroups(q);
  const button = (v: string, text: string, img: string) => (
    <button type="button" class="duck-pick-b" data-duck={v} aria-pressed={p.value === v} onClick={() => pick(v)}>
      <img src={thumb(img)} alt="" width={48} height={48} loading="lazy" />
      <span>{text}</span>
    </button>
  );

  return (
    <div class="field home-opt duck-pick" data-key={p.dataKey ?? "duck_variant"}>
      <span class="label" id={`${id}-l`}>{p.label}</span>
      <span class="duck-pick-row">
        <img class="duck-pick-now" src={thumb(current)} alt="" width={40} height={40} />
        <span class="duck-pick-name" id={`${id}-v`}>{p.value === "auto" && auto ? `Automatic (${nameOf(auto)})` : nameOf(current)}</span>
        <button type="button" class="btn btn-quiet" ref={opener} aria-expanded={open} aria-controls={`${id}-p`}
          aria-labelledby={`${id}-l ${id}-v`} aria-describedby={p.hint ? `${id}-h` : undefined}
          onClick={() => (open ? close() : setOpen(true))}>Choose</button>
      </span>
      {p.hint && <p class="hint" id={`${id}-h`}>{p.hint}</p>}
      {p.error && <p class="error">{p.error}</p>}
      {open && (
        <div class="duck-pick-panel" id={`${id}-p`} role="group" aria-label="Pick a duck" ref={panel} onKeyDown={onKey}>
          <label class="duck-pick-search">
            <span>Search</span>{" "}
            <input type="search" class="input" ref={search} value={q} placeholder="norway, book, job…"
              onInput={(e) => setQ((e.currentTarget as HTMLInputElement).value)} />
          </label>
          {auto && <div class="duck-pick-grid" data-group="auto">{button("auto", `Automatic (${nameOf(auto)})`, auto)}</div>}
          {groups.map(([g, ducks]) => (
            <section class="duck-pick-group" data-group={g}>
              <h4>{g}</h4>
              <div class="duck-pick-grid">{ducks.map((d) => button(d.name, nameOf(d.name), d.name))}</div>
            </section>
          ))}
          {!groups.length && <p class="hint">No duck matches “{q}”.</p>}
          <p><button type="button" class="btn btn-quiet" onClick={close}>Close</button></p>
        </div>
      )}
    </div>
  );
}
