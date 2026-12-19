/**
 * "Auto colour" (plan docs/plans/done/2026-12-06-auto-colour.md, decisions "Auto colour"): one button with
 * a style menu (Bands, Split, Calm) above the board. A press shows a preview: the board draws the
 * suggested colours, changed tiles get a dashed outline, and this panel names the result in one line
 * and lists the changes. "Next suggestion" shows the next kept result (lib/auto-colour.ts, a fixed
 * order); Apply writes every change in one batch with one Undo (Home.tsx); Cancel ends it.
 * Only the open layout; pinned tiles (settings.colour_pin) never change.
 * Focus: Start moves it to Next suggestion; Apply and Cancel move it back to Auto colour. The status
 * region stays in the page and holds only the line, so a screen reader reads each new result once.
 */
import { useEffect, useRef } from "preact/hooks";
import { AUTO_STYLES, type AutoResult, type AutoStyle } from "@site/lib/auto-colour";
import type { TileColour } from "@site/lib/tiles";
import { Help } from "../../ui/Help";

export type AutoChange = { id: string; name: string; from: TileColour | "photo"; to: TileColour };

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function AutoColour(p: {
  style: AutoStyle;
  /** the preview is on */
  on: boolean;
  result: AutoResult | null;
  /** what Apply writes (changed tiles and their queued successors) */
  changes: AutoChange[];
  whichName: string;
  pinned: number;
  busy: boolean;
  onStyle: (style: AutoStyle) => void;
  onStart: () => void;
  onNext: () => void;
  onApply: () => void;
  onCancel: () => void;
}) {
  const r = p.result;
  const go = useRef<HTMLButtonElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const was = useRef(p.on);
  const owed = useRef(false);
  // a disabled button takes no focus: after Apply the focus waits until the save ends (busy)
  useEffect(() => {
    if (was.current !== p.on) owed.current = true;
    was.current = p.on;
    if (owed.current && !p.busy) { (p.on ? next : go).current?.focus(); owed.current = false; }
  }, [p.on, p.busy]);
  return (
    <section class="home-auto" aria-labelledby="home-auto-h">
      <div class="row home-auto-head">
        <h2 id="home-auto-h" class="sr-only">Auto colour</h2>
        <div class="seg" role="group" aria-label="Auto colour style">
          {AUTO_STYLES.map((s) => (
            <button type="button" aria-pressed={p.style === s.id ? "true" : "false"} title={s.hint} disabled={p.busy}
              onClick={() => p.onStyle(s.id)}>
              {s.label}
            </button>
          ))}
        </div>
        {!p.on && (
          <button type="button" ref={go} class="btn btn-navy home-auto-go" disabled={p.busy} onClick={p.onStart}>
            Auto colour
          </button>
        )}
        {p.on && (
          <>
            <button type="button" ref={next} class="btn home-auto-next" disabled={p.busy || !r || r.count < 2} onClick={p.onNext}>
              Next suggestion
            </button>
            <button type="button" class="btn btn-navy home-auto-apply" disabled={p.busy || p.changes.length === 0} onClick={p.onApply}>
              Apply{p.changes.length ? ` (${p.changes.length})` : ""}
            </button>
            <button type="button" class="btn btn-quiet home-auto-cancel" disabled={p.busy} onClick={p.onCancel}>Cancel</button>
          </>
        )}
      </div>
      {!p.on && (
        <Help id="auto-colour" label="About Auto colour">
          Colours the {p.whichName} board. You see a preview first.
          {p.pinned ? ` ${p.pinned} pinned tile${p.pinned === 1 ? "" : "s"} keep their colour.` : " A colour you set by hand is pinned and stays."}
        </Help>
      )}
      <div class={p.on && r ? "home-auto-out" : undefined}>
        <p class="home-auto-line" role="status">
          {p.on && r ? `Preview ${r.index + 1} of ${r.count}${r.count === 1 ? " (no other result)" : ""}. ${r.line}` : ""}
        </p>
        {p.on && r && p.changes.length > 0 && (
          <ul class="home-auto-list" aria-label="Changes">
            {p.changes.map((c) => <li>{c.name}: {cap(c.from)} → {cap(c.to)}</li>)}
          </ul>
        )}
      </div>
    </section>
  );
}
