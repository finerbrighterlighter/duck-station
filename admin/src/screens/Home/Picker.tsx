/**
 * Tile templates step 4 (2026-12-04, decisions R1-Q5 / R2-Q6): "Fill this hole".
 *
 * A click or tap on a dashed Empty area or on "Room to grow" (Board.tsx) opens HolePicker. It
 * shows only the templates and presets that fit that exact shape (fit.ts fits), each previewed
 * at that shape with the board's own data (TileView through TilePreview), grouped by category
 * (Work, Live, Personal, Fun, Filler), presets first. A pick makes the tile in that hole on the
 * board in view (Home.tsx fillHole: one write, an Undo toast).
 *
 * Shared with the gallery (Library.tsx): Card (one template or preset with a live preview),
 * LazyPreview (renders the preview only when the card scrolls near the screen) and gridKeys
 * (arrow keys move between the cards; Home and End).
 *
 * Phone (max-width 760 px): a full-screen sheet with 2 columns. Desktop: a modal. Escape or
 * Close shuts it, and the focus goes back to the hole.
 */
import type { ComponentChildren } from "preact";
import { useEffect, useId, useRef, useState } from "preact/hooks";
import { REGISTRY, categoryColour, type LayoutName, type TileSpan } from "@site/lib/tiles";
import { TilePreview, previewBox } from "./Board";
import { WHAT, fits, grouped, starterSettings, templateTile } from "./fit";
import { presetShape, type Preset } from "./presets";
import type { SiteData } from "./TileView";
import { spanLabel } from "./stage";
import type { TileRec } from "../../records";

/** One choice in a picker: a template, or a preset (its type and settings). */
export type Choice = { type: string; preset?: Preset };

/** The preview: an empty box of the right size until the card comes near the screen. */
export function LazyPreview({ t, which, data, maxWidth, maxHeight }: { t: TileRec; which: LayoutName; data: SiteData; maxWidth: number; maxHeight: number }) {
  const box = previewBox(t, which, maxWidth, maxHeight);
  const ref = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState(() => typeof IntersectionObserver !== "function");
  useEffect(() => {
    if (on || !ref.current) return;
    const io = new IntersectionObserver((es) => {
      if (es.some((e) => e.isIntersecting)) { setOn(true); io.disconnect(); }
    }, { rootMargin: "240px" });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [on]);
  return (
    <div ref={ref} class="pk-prev" style={{ width: `${box.width}px`, height: `${box.height}px` }} aria-hidden="true">
      {on && <TilePreview t={t} data={data} which={which} maxWidth={maxWidth} maxHeight={maxHeight} />}
    </div>
  );
}

/**
 * Arrow keys in a card grid (the element with this handler holds `.pk-card` buttons): Left / Right
 * one card, Up / Down one row (the cards that share the first card's top in that list), Home / End.
 */
export function gridKeys(e: KeyboardEvent) {
  const keys = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"];
  if (!keys.includes(e.key) || e.altKey || e.ctrlKey || e.metaKey) return;
  const host = e.currentTarget as HTMLElement;
  const cards = [...host.querySelectorAll<HTMLElement>(".pk-card")];
  const at = cards.indexOf(document.activeElement as HTMLElement);
  if (at < 0) return;
  const list = cards[at].closest("ul");
  const inList = list ? [...list.querySelectorAll<HTMLElement>(".pk-card")] : [cards[at]];
  const top = inList[0]?.offsetTop ?? 0;
  const laidOut = inList.some((c) => c.offsetWidth > 0);
  const cols = laidOut ? Math.max(1, inList.filter((c) => c.offsetTop === top).length) : 1;
  const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols };
  const next = e.key === "Home" ? 0 : e.key === "End" ? cards.length - 1 : Math.min(cards.length - 1, Math.max(0, at + step[e.key]));
  e.preventDefault();
  cards[next]?.focus();
  cards[next]?.scrollIntoView?.({ block: "nearest" });
}

type CardProps = {
  choice: Choice;
  which: LayoutName;
  data: SiteData;
  /** the shape to preview (none: the template's or preset's own shape) */
  shape?: TileSpan;
  /** why it cannot be added (Name once per layout); empty: it can */
  off?: string;
  busy?: boolean;
  /** the accessible name of the card button */
  label: string;
  onPick: (c: Choice) => void;
  /** desktop gallery: the card can be dragged onto the board */
  onDrag?: (c: Choice | null) => void;
  maxWidth: number;
  maxHeight: number;
  children?: ComponentChildren;
};

/** The stand-in record a card previews: a preset as saved, a template with its starter settings (fit.ts). */
export function choiceTile(c: Choice, which: LayoutName, shape?: TileSpan, data?: SiteData): TileRec {
  if (c.preset) {
    const s = presetShape(c.preset, which);
    return templateTile(c.type, which, { shape: shape ?? s.span, size: shape ? undefined : s.size, settings: c.preset.settings, id: `preset-${c.preset.id}` });
  }
  return templateTile(c.type, which, { shape, settings: starterSettings(c.type, data) });
}

/** One card: a live preview, the name, one line on what it shows; the whole card is the Add button. */
export function Card(p: CardProps) {
  const spec = REGISTRY[p.choice.type];
  const t = choiceTile(p.choice, p.which, p.shape, p.data);
  const off = !!p.off;
  return (
    <li class={`pk-item${off ? " pk-off" : ""}`} data-type={p.choice.type} data-preset={p.choice.preset?.id}>
      <button
        type="button"
        class="pk-card"
        aria-label={p.label}
        aria-disabled={off || p.busy ? "true" : undefined}
        aria-describedby={off ? `${t.id}-why` : undefined}
        draggable={!!p.onDrag && !off}
        onClick={() => { if (!off && !p.busy) p.onPick(p.choice); }}
        onDragStart={(e) => {
          if (off || !p.onDrag) { e.preventDefault(); return; }
          e.dataTransfer?.setData("text/plain", `template:${p.choice.preset ? `preset:${p.choice.preset.id}` : p.choice.type}`);
          if (e.dataTransfer) e.dataTransfer.effectAllowed = "copy";
          p.onDrag(p.choice);
        }}
        onDragEnd={() => p.onDrag?.(null)}
      >
        <LazyPreview t={t} which={p.which} data={p.data} maxWidth={p.maxWidth} maxHeight={p.maxHeight} />
        <span class="pk-name">
          <span class={`lib-dot c-${categoryColour(p.choice.type)}`} aria-hidden="true" />
          {p.choice.preset ? p.choice.preset.name : spec?.label ?? p.choice.type}
        </span>
        <span class="pk-what">{p.choice.preset ? `Preset · ${spec?.label ?? p.choice.type}` : WHAT[p.choice.type] ?? ""}</span>
        {off && <span class="pk-why" id={`${t.id}-why`}>{p.off}</span>}
      </button>
      {p.children}
    </li>
  );
}

/** Why a template cannot be added on this board, or "" (Name: once per layout). */
export const offReason = (type: string, can: Set<string>, which: LayoutName) =>
  can.has(type) ? "" : `Already on the ${which} board. Each board shows this tile once.`;

/** Phone: a full-screen sheet; desktop: a modal. Escape closes; the focus goes back to `back`. */
function Sheet(p: { title: string; sub?: string; onClose: () => void; back?: HTMLElement | null; children: ComponentChildren; class?: string }) {
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const back = p.back ?? (document.activeElement as HTMLElement | null);
    (ref.current?.querySelector<HTMLElement>(".pk-card:not([aria-disabled])") ?? ref.current?.querySelector<HTMLElement>("button"))?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); p.onClose(); } };
    addEventListener("keydown", onKey);
    return () => { removeEventListener("keydown", onKey); if (back?.isConnected) back.focus?.(); };
  }, []);
  return (
    <div class="modal-back pk-back" onClick={(e) => { if (e.target === e.currentTarget) p.onClose(); }}>
      <div ref={ref} class={`modal modal-wide pk-sheet${p.class ? ` ${p.class}` : ""}`} role="dialog" aria-modal="true" aria-labelledby={`${id}-t`}>
        <div class="row pk-head">
          <h2 id={`${id}-t`}>{p.title}</h2>
          <button type="button" class="btn btn-quiet pk-close" onClick={p.onClose}>Close</button>
        </div>
        {p.sub && <p class="hint pk-sub">{p.sub}</p>}
        {p.children}
      </div>
    </div>
  );
}

type HoleProps = {
  shape: TileSpan;
  which: LayoutName;
  /** true: the room to grow under the board, not a hole */
  room?: boolean;
  /** the types this board can still take (Library addable) */
  can: Set<string>;
  presets: Preset[];
  data: SiteData;
  busy: boolean;
  /** the hole button: the focus goes back there on close */
  back?: HTMLElement | null;
  phone: boolean;
  onPick: (c: Choice) => void;
  onClose: () => void;
};

/** "Fill this hole": the templates and presets that fit the hole's exact shape, previewed at that shape. */
export function HolePicker(p: HoleProps) {
  const size = spanLabel(p.shape);
  const types = Object.keys(REGISTRY).filter((t) => fits(t, p.shape, p.which));
  const shelf = p.presets.filter((x) => REGISTRY[x.type] && fits(x.type, p.shape, p.which));
  const groups = grouped(types);
  const maxWidth = p.phone ? 160 : 240;
  const maxHeight = p.phone ? 120 : 150;
  const card = (c: Choice) => {
    const name = c.preset ? `preset ${c.preset.name}` : REGISTRY[c.type].label;
    return (
      <Card choice={c} which={p.which} data={p.data} shape={p.shape} off={offReason(c.type, p.can, p.which)} busy={p.busy}
        label={`Add ${name} here`} onPick={p.onPick} maxWidth={maxWidth} maxHeight={maxHeight} />
    );
  };
  return (
    <Sheet
      title={p.room ? `Add tile in free space (${size})` : `Fill this gap (${size})`}
      sub={`Only tiles that fit ${size} (columns × rows) show.`}
      onClose={p.onClose} back={p.back} class="pk-hole"
    >
      <div class="pk-body" onKeyDown={(e) => gridKeys(e as unknown as KeyboardEvent)}>
        {types.length === 0 && shelf.length === 0 && (
          <p class="muted">No tile fits this gap. Resize a tile next to it.</p>
        )}
        {shelf.length > 0 && (
          <section class="pk-group pk-shelf" aria-labelledby="pk-hole-presets">
            <h3 id="pk-hole-presets">Presets</h3>
            <ul class="pk-grid">{shelf.map((x) => card({ type: x.type, preset: x }))}</ul>
          </section>
        )}
        {groups.map((g) => (
          <section class="pk-group" aria-labelledby={`pk-hole-${g.cat.id}`}>
            <h3 id={`pk-hole-${g.cat.id}`}>{g.cat.label}</h3>
            <ul class="pk-grid">{g.types.map((type) => card({ type }))}</ul>
          </section>
        ))}
      </div>
    </Sheet>
  );
}

export { Sheet };
