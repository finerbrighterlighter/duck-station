/**
 * CV entries grouped by section (CV order). Reorder inside a section by drag or
 * "↑ Earlier" / "↓ Later": the order saves automatically (timing.typingMs after the last move,
 * as every other list; streamline 2026-12-08, audit C Q8), each moved entry a saved change.
 * Undo writes the order from before the moves back. Ctrl+S saves at once.
 * A failed save stops the autosave (no retry loop) until the next move or "Try again" in the toast.
 * The list loads only CV_FIELDS from the session cache (UX redesign Q1); gone entries are hidden.
 */
import { useEffect, useRef, useState } from "preact/hooks";
import { timing } from "../../forms/editor";
import { labelOf, save } from "../../data";
import { CV_FIELDS } from "../../lists";
import { errText, moveItem } from "../../forms/json";
import { MoveButtons, useDragList } from "../../forms/Reorder";
import { href } from "../../route";
import { statusOf } from "../../status";
import type { CvRec } from "../../records";
import { useCachedList } from "../../ui/ListFilters";
import { StatusPill, toast, useEditorSafety, LoadError } from "../../ui";
import { Help } from "../../ui/Help";
import { MAIN, newOrders, SECTIONS, sectionName, sortEntries, type Section } from "./cv";
import "../../forms/forms.css";
import "../../ui/lists.css";

type Groups = Record<Section, CvRec[]>;

function group(recs: CvRec[]): Groups {
  const g = Object.fromEntries(SECTIONS.map((s) => [s, [] as CvRec[]])) as Groups;
  for (const r of recs) (g[r.section as Section] ??= []).push(r);
  for (const s of SECTIONS) g[s] = sortEntries(g[s]);
  return g;
}
const idsOf = (g: Groups) => Object.fromEntries(SECTIONS.map((s) => [s, g[s].map((r) => r.id)]));

export function CvList() {
  const { recs, error: err, retry: reload } = useCachedList("cv_entries", { sort: "section,order", fields: CV_FIELDS });
  const [groups, setGroups] = useState<Groups | null>(null);
  const [busy, setBusy] = useState(false);
  const [rev, setRev] = useState(0);
  const [said, setSaid] = useState("");
  const [retry, setRetry] = useState(0);
  /** the last save failed: the autosave waits for a new move or "Try again" (no retry loop) */
  const failed = useRef(false);
  const seen = useRef(0);
  /** the stored order before this run of moves (id → order): what Undo writes back */
  const before = useRef<Record<string, number> | null>(null);
  const safe = useEditorSafety({ key: "form/cv_entries/order", value: groups ? idsOf(groups) : {}, onRestore: () => {}, onSave: () => void saveOrder() });

  useEffect(() => {
    const forced = seen.current !== rev; // Undo or after a save
    seen.current = rev;
    if (!recs || (!forced && safe.dirty && groups)) return; // a changed order waits for its autosave
    const g = group(recs);
    setGroups(g);
    safe.saved(idsOf(g)); // the stored order is the baseline; an order is not kept as a local draft
  }, [recs, rev]);

  // the autosave: one save a moment after the last move (a drag or several arrow presses save once)
  useEffect(() => {
    if (!groups || !safe.dirty || busy || failed.current) return;
    const t = setTimeout(() => void saveOrder(), timing.typingMs);
    return () => clearTimeout(t);
  }, [groups, safe.dirty, busy, retry]);

  const move = (s: Section, a: number, b: number) => {
    if (!before.current && recs) before.current = Object.fromEntries(recs.map((r) => [r.id, Number(r.order)]));
    failed.current = false;
    setSaid("");
    setGroups((g) => g && { ...g, [s]: moveItem(g[s], a, b) });
  };

  async function write(orders: Record<string, number>): Promise<number> {
    let n = 0;
    for (const [id, order] of Object.entries(orders)) {
      await save("cv_entries", id, { order });
      n++;
    }
    return n;
  }

  async function saveOrder() {
    if (!groups || busy) return;
    setBusy(true);
    try {
      const n = await write(Object.assign({}, ...SECTIONS.map((s) => newOrders(groups[s]))));
      failed.current = false;
      safe.saved(idsOf(groups));
      setSaid(n ? `Order saved (${n.toLocaleString("en-US")} entries).` : "");
      setRev((r) => r + 1);
    } catch (e) {
      failed.current = true;
      toast(`Could not save the order: ${errText(e)}`, "error", { label: "Try again", run: () => { failed.current = false; setRetry((r) => r + 1); } });
    } finally {
      setBusy(false);
    }
  }

  /** Undo: the orders from before the moves, for the entries whose order changed since. */
  async function undo() {
    const old = before.current;
    if (!old || !recs || busy) return;
    setBusy(true);
    try {
      const now = Object.fromEntries(recs.map((r) => [r.id, Number(r.order)]));
      await write(Object.fromEntries(Object.entries(old).filter(([id, o]) => id in now && now[id] !== o)));
      before.current = null;
      safe.saved({});
      setSaid("Order restored.");
      setRev((r) => r + 1);
    } catch (e) {
      toast(`Could not restore the order: ${errText(e)}`, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section class="screen cvl" data-screen="cv">
      <div class="row text-head">
        <h1>CV</h1>
        <a class="btn btn-quiet" href={href("text", "cv_entries")}>Advanced</a>
      </div>
      <p class="muted list-hint">Publications and conferences come from Works.</p>
      <Help id="cv-list">Drag a row or use the arrows to change the order. The order saves automatically. “Add to …” starts a new entry.</Help>
      {err && <LoadError what="the CV" error={err} onRetry={reload} />}
      {!groups && !err && <p class="muted">Loading…</p>}
      {groups && (safe.dirty || said) && (
        <div class="rf-orderbar" role="status">
          <span>{safe.dirty ? (failed.current ? "The order is not saved." : "Saving the order…") : said}</span>
          {before.current && !safe.dirty && <button type="button" class="btn btn-quiet" disabled={busy} onClick={() => void undo()}>Undo</button>}
        </div>
      )}
      {groups && SECTIONS.map((s) => <SectionList s={s} recs={groups[s]} busy={busy} onMove={(a, b) => move(s, a, b)} />)}
    </section>
  );
}

function SectionList(p: { s: Section; recs: CvRec[]; busy: boolean; onMove: (a: number, b: number) => void }) {
  const drag = useDragList(p.onMove);
  const name = sectionName(p.s);
  return (
    <section class="cvl-sec" aria-labelledby={`cvl-${p.s}`}>
      <div class="row cvl-head">
        <h2 id={`cvl-${p.s}`}>{name} <span class="muted">({p.recs.length.toLocaleString("en-US")})</span></h2>
        <a class="btn btn-quiet" href={`${href("cv", "new")}?section=${p.s}`}>Add to {name}</a>
      </div>
      {p.recs.length === 0 ? <p class="muted">No entries.</p> : (
        <ol class="list cvl-list" aria-label={`${name} entries`}>
          {p.recs.map((r, i) => {
            const text = String(r.fields?.[MAIN[p.s]] ?? "") || labelOf("cv_entries", r);
            return (
              <li class="cvl-row" {...drag.row(i)}>
                <a href={href("cv", r.id)}><span>{text}</span><StatusPill status={statusOf(r)} /></a>
                <MoveButtons i={i} n={p.recs.length} what={`“${text}”`} onMove={p.onMove} disabled={p.busy} />
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
