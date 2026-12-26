/**
 * "Coming up on Phone / Desktop" and "Not on the board now" (owner requests 2026-12-04; decisions
 * "Coming up", "When it ends"). Each row names the tile by its own name (coming.ts tileLabel) and
 * says what happens on that date (comingText). Open, Preview and "Remove…" sit in one compact row;
 * "Remove…" is a disclosure (details/summary: keyboard and screen reader ready) with the choices of
 * coming.ts queueActions. Each choice is a pending edit with Undo (Home.tsx runs it); it asks first
 * only when a tile goes. A successor of another size has a one-line note with "Match the size of …".
 */
import { useState } from "preact/hooks";
import { onLayout, slotOf, type LayoutName } from "@site/lib/tiles";
import { statusOf } from "../../status";
import { StatusPill } from "../../ui/StatusPill";
import { day } from "./Board";
import { comingText, matchSize, offText, queueActions, sizeNote, tileLabel, type Coming, type QueueAction } from "./coming";
import { Help } from "../../ui/Help";
import type { TileRec } from "../../records";

type Props = {
  coming: Coming[];
  tiles: TileRec[];
  /** ids of the tiles on the board in view now */
  shown: Set<string>;
  which: LayoutName;
  whichName: string;
  now: Date;
  busy: boolean;
  selected?: string;
  previewAt: string | null;
  onPreview: (at: string | null) => void;
  onOpen: (id: string) => void;
  onAction: (a: QueueAction) => void;
  onMatch: (c: Coming) => void;
};

/** "Remove…": the choices of a row, in a disclosure. */
function RemoveMenu({ name, actions, busy, onAction }: { name: string; actions: QueueAction[]; busy: boolean; onAction: (a: QueueAction) => void }) {
  const [open, setOpen] = useState(false);
  if (!actions.length) return null;
  return (
    <details class="home-coming-more" open={open} onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !open) return;
        setOpen(false);
        (e.currentTarget as HTMLElement).querySelector("summary")?.focus();
      }}>
      <summary class="btn btn-quiet">Change…<span class="sr-only"> {name}</span></summary>
      <ul class="home-coming-menu" aria-label={`Change choices for ${name}`}>
        {actions.map((a) => (
          <li>
            <button type="button" class="btn btn-quiet" disabled={busy} onClick={() => { setOpen(false); onAction(a); }}>{a.label}</button>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** The row text: the tile by name and size, then what happens. */
function What({ c, which }: { c: Coming; which: LayoutName }) {
  return (
    <>
      <strong>{tileLabel(c.tile)}</strong> ({slotOf(c.tile, which).size}) <span class="muted">{comingText(c, which)}</span>
    </>
  );
}

/** The note of a successor of another size, with its fix. */
function SizeNote({ c, which, busy, onMatch }: { c: Coming; which: LayoutName; busy: boolean; onMatch: (c: Coming) => void }) {
  if (c.kind !== "replaces" || !c.differs) return null;
  const can = !!matchSize(c, which);
  const pred = tileLabel(c.replaces!);
  return (
    <p class="home-coming-note">
      {sizeNote(c, which)}{" "}
      {can
        ? <button type="button" class="btn btn-quiet" disabled={busy} onClick={() => onMatch(c)}>Match the size of {pred}</button>
        : <span>{tileLabel(c.tile)} has no {slotOf(c.replaces!, which).size} size. Pick another tile, or resize {pred}.</span>}
    </p>
  );
}

export function ComingUp(p: Props) {
  const { coming, which } = p;
  // not shown on this board for a date, a successor or removal (a tile of the other layout only is in "Add tiles from")
  const off = p.tiles.filter((t) => !p.shown.has(t.id) && t.settings?.filler === undefined && onLayout(t, which));
  const rowOf = (t: TileRec) => coming.find((c) => c.tile.id === t.id && c.kind !== "ends");
  /** The choices for a tile off the board: its row's, else (a successor whose predecessor has no end; an ended tile) the same kinds. */
  const offActions = (t: TileRec): QueueAction[] => {
    if (t.unpublish) return [];
    const row = rowOf(t);
    if (row) return queueActions(row);
    const pred = p.tiles.find((o) => o.successor === t.id && !o.unpublish);
    if (pred) return queueActions({ kind: "replaces", tile: t, replaces: pred, from: "", standIn: null, moves: 0 }).slice(0, 2);
    if (t.show_until || t.type === "Countdown") return queueActions({ kind: "ends", tile: t, from: "", standIn: null, moves: 0 });
    return [];
  };
  return (
    <>
      <section class="home-off home-coming" aria-labelledby="home-coming-h">
        <h2 id="home-coming-h">Coming up</h2>
        {coming.length === 0 ? (
          <p class="muted">Nothing coming up.</p>
        ) : (
          <>
            <Help id="coming-up">Preview shows the board on that day.</Help>
            <ol class="list home-coming-list">
              {coming.map((c) => (
                <li class="home-coming-row" data-tile-id={c.tile.id} data-kind={c.kind}>
                  <span class="home-coming-when">{day(c.from)}</span>
                  <div class="home-coming-what">
                    <What c={c} which={which} />
                    <SizeNote c={c} which={which} busy={p.busy} onMatch={p.onMatch} />
                  </div>
                  <div class="home-coming-btns">
                    <button type="button" class="btn btn-quiet" aria-label={`Open ${tileLabel(c.tile)}`} onClick={() => p.onOpen(c.tile.id)}>Open</button>
                    <button type="button" class="btn btn-quiet" aria-pressed={p.previewAt === c.from ? "true" : "false"}
                      aria-label={`Preview the board on ${day(c.from)}`} onClick={() => p.onPreview(p.previewAt === c.from ? null : c.from)}>
                      Preview
                    </button>
                    <RemoveMenu name={tileLabel(c.tile)} actions={queueActions(c)} busy={p.busy} onAction={p.onAction} />
                  </div>
                </li>
              ))}
            </ol>
          </>
        )}
      </section>

      {off.length > 0 && (
        <section class="home-off" aria-labelledby="home-off-h">
          <h2 id="home-off-h">Not on the board now</h2>
          <ul class="list home-off-list">
            {off.map((t) => (
              <li class="home-off-row" data-tile-id={t.id}>
                <button type="button" class="home-off-item" aria-pressed={p.selected === t.id ? "true" : "false"} onClick={() => p.onOpen(t.id)}>
                  <span><strong>{tileLabel(t)}</strong> ({slotOf(t, which).size})</span>
                  <span class="muted">{offText(t, p.tiles, p.now, rowOf(t), which)}</span>
                  <span class="pill-slot"><StatusPill status={statusOf(t)} /></span>
                </button>
                <RemoveMenu name={tileLabel(t)} actions={offActions(t)} busy={p.busy} onAction={p.onAction} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
