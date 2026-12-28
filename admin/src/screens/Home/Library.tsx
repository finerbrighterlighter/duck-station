/**
 * Add a tile: the gallery (tile templates step 4, 2026-12-04, decisions R1-Q5 / R2-Q6). It
 * replaces the step-2 grid of cards with size buttons.
 *
 *   - a search box (name, what the tile shows, category);
 *   - "Presets" on top: one card per saved preset (tile_presets) with Rename and Delete;
 *   - the templates by category (Work, Live, Personal, Fun, Filler: fit.ts CATEGORIES), each
 *     card with a live preview at the template's typical size (its first registry size);
 *   - a click (or Enter) on a card adds the tile at the end of the board in view, in that shape
 *     (Home.tsx onAdd); arrow keys move between the cards (Picker.tsx gridKeys);
 *   - desktop: a card can be dragged onto the board, onto a hole (it fills the hole when it
 *     fits) or onto a tile's edge or the strip under the board (it goes there in its own shape);
 *     the phone has no drag, only taps.
 * A template that can be on a board only once (Name) and is there already shows with the reason
 * and cannot be added (once per layout, R2-Q3).
 * Desktop: the gallery takes the panel beside the board (the board stays in view for the drag).
 * Phone: a full-screen sheet with 2 columns.
 */
import { useState } from "preact/hooks";
import { REGISTRY, onLayout, type LayoutName } from "@site/lib/tiles";
import { MULTI } from "./fields";
import { CATEGORIES, WHAT, categoryOf, grouped, matches } from "./fit";
import { Card, Sheet, gridKeys, offReason, type Choice } from "./Picker";
import { presetShape, type Preset } from "./presets";
import type { SiteData } from "./TileView";
import { ask } from "../../ui/ask";
import { Help } from "../../ui/Help";
import type { TileRec } from "../../records";

export { WHAT };

/** The types the owner can add to the board of layout `which` (Name once per layout). */
export function addable(tiles: TileRec[], which: LayoutName = "desktop"): string[] {
  const used = new Set<string>(tiles.filter((t) => !t.unpublish && onLayout(t, which)).map((t) => t.type));
  return Object.keys(REGISTRY).filter((type) => MULTI.has(type) || !used.has(type));
}

const catLabel = (type: string) => CATEGORIES.find((c) => c.id === categoryOf(type))?.label ?? "";

type Props = {
  tiles: TileRec[];
  which?: LayoutName;
  busy: boolean;
  /** add at the end of the board in view (a preset gives its settings and shape) */
  onAdd: (type: string, size?: string, preset?: Preset) => void;
  presets?: Preset[];
  onRenamePreset?: (p: Preset, name: string) => void;
  onDeletePreset?: (p: Preset) => void;
  /** the board's data, for the live previews (one load for every card) */
  data: SiteData;
  /** phone width: a full-screen sheet, taps only */
  phone?: boolean;
  onClose: () => void;
  /** desktop: a card drag starts (the choice) or ends (null) */
  onDrag?: (c: Choice | null) => void;
};

export function Library(p: Props) {
  const which = p.which ?? "desktop";
  const can = new Set(addable(p.tiles, which));
  const [q, setQ] = useState("");
  const where: string = which;
  const types = Object.keys(REGISTRY).filter((t) => matches(q, REGISTRY[t].label, t, WHAT[t], catLabel(t)));
  const groups = grouped(types);
  const presets = (p.presets ?? []).filter((x) => matches(q, x.name, REGISTRY[x.type]?.label, x.type, "preset"));
  const maxWidth = p.phone ? 150 : 260;
  const maxHeight = p.phone ? 110 : 130;
  const drag = p.phone ? undefined : p.onDrag;
  const pick = (c: Choice) => p.onAdd(c.type, undefined, c.preset);

  const body = (
    <>
      <Help id="library">
        Select a tile to add it to the end of the {where} board.
        {p.phone ? " To fill a gap, select the gap on the board." : " You can also drag a tile onto a gap or onto a tile edge."}
      </Help>
      <label class="pk-search">
        <span>Search tiles</span>
        <input class="input" type="search" value={q} onInput={(e) => setQ((e.currentTarget as HTMLInputElement).value)} placeholder="clock, photo, papers…" />
      </label>
      <div class="pk-body" onKeyDown={(e) => gridKeys(e as unknown as KeyboardEvent)}>
        {p.presets && (
          <Presets {...p} which={which} can={can} list={presets} all={p.presets.length} drag={drag} maxWidth={maxWidth} maxHeight={maxHeight} pick={pick} />
        )}
        {groups.map((g) => (
          <section class="pk-group" aria-labelledby={`pk-gal-${g.cat.id}`}>
            <h3 id={`pk-gal-${g.cat.id}`}>{g.cat.label}</h3>
            <ul class="pk-grid" aria-label={`${g.cat.label} tiles`}>
              {g.types.map((type) => (
                <Card choice={{ type }} which={which} data={p.data} off={offReason(type, can, which)} busy={p.busy}
                  label={`Add ${REGISTRY[type].label}`} onPick={pick} onDrag={drag} maxWidth={maxWidth} maxHeight={maxHeight} />
              ))}
            </ul>
          </section>
        ))}
        {types.length === 0 && presets.length === 0 && <p class="muted">No tile matches “{q}”.</p>}
      </div>
    </>
  );

  if (p.phone) {
    return <Sheet title="Add tile" onClose={p.onClose} class="pk-gallery">{body}</Sheet>;
  }
  return (
    <section class="inspector home-library pk-gallery pk-panel" id="home-library" aria-labelledby="home-lib-h">
      <div class="row pk-head">
        <h2 id="home-lib-h">Add tile</h2>
        <button type="button" class="btn btn-quiet pk-close" onClick={p.onClose}>Close</button>
      </div>
      {body}
    </section>
  );
}

/** The presets shelf: one card per preset (Add), with Rename and Delete under it. */
function Presets(p: Props & {
  which: LayoutName; can: Set<string>; list: Preset[]; all: number; drag?: (c: Choice | null) => void;
  maxWidth: number; maxHeight: number; pick: (c: Choice) => void;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState("");
  return (
    <section class="pk-group pk-shelf home-presets" aria-labelledby="home-presets-h">
      <h3 id="home-presets-h">Presets</h3>
      {p.all === 0 ? (
        <p class="muted">No presets. Use “Save as preset” in tile settings.</p>
      ) : (
        <ul class="pk-grid">
          {p.list.map((x) => {
            const spec = REGISTRY[x.type];
            const shape = presetShape(x, p.which);
            const off = !spec ? "This tile type no longer exists." : offReason(x.type, p.can, p.which);
            return (
              <Card choice={{ type: x.type, preset: x }} which={p.which} data={p.data} off={off} busy={p.busy}
                label={`Add preset ${x.name}`} onPick={p.pick} onDrag={p.drag} maxWidth={p.maxWidth} maxHeight={p.maxHeight}>
                {editing === x.id ? (
                  <div class="row pk-preset-edit">
                    <input class="input" aria-label={`New name for ${x.name}`} value={name} maxLength={100}
                      onInput={(e) => setName((e.currentTarget as HTMLInputElement).value)} />
                    <button type="button" class="btn btn-quiet" disabled={p.busy || !name.trim()}
                      onClick={() => { p.onRenamePreset?.(x, name.trim()); setEditing(null); }}>Save name</button>
                    <button type="button" class="btn btn-quiet" onClick={() => setEditing(null)}>Cancel</button>
                  </div>
                ) : (
                  <div class="row pk-preset-tools">
                    <span class="muted">{shape.span ? `${shape.span.cols} × ${shape.span.rows}` : shape.size}</span>
                    <button type="button" class="btn btn-quiet" disabled={p.busy} aria-label={`Rename preset ${x.name}`}
                      onClick={() => { setEditing(x.id); setName(x.name); }}>Rename</button>
                    <button type="button" class="btn btn-quiet btn-danger" disabled={p.busy} aria-label={`Delete preset ${x.name}`}
                      onClick={async () => { if (await ask({ title: `Delete preset “${x.name}”?`, body: "Tiles made from it stay.", yes: "Delete" })) p.onDeletePreset?.(x); }}>Delete</button>
                  </div>
                )}
              </Card>
            );
          })}
        </ul>
      )}
    </section>
  );
}
