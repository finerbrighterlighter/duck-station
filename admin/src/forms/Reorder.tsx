/**
 * Reorder controls for list rows: "↑ Earlier" / "↓ Later" buttons (every width) and
 * drag and drop (desktop mouse). `useDragList(onMove)` gives the props for each row:
 *
 *   const drag = useDragList((from, to) => setList(moveItem(list, from, to)));
 *   <li {...drag.row(i)}> … <MoveButtons i={i} n={list.length} what="bullet 2" onMove={…} /></li>
 */
import { useState } from "preact/hooks";

export function useDragList(onMove: (from: number, to: number) => void) {
  const [from, setFrom] = useState<number | null>(null);
  return {
    dragging: from,
    row: (i: number) => ({
      draggable: true,
      "data-dragging": from === i ? "true" : undefined,
      onDragStart: (e: DragEvent) => { e.dataTransfer?.setData("text/plain", String(i)); setFrom(i); },
      onDragOver: (e: DragEvent) => e.preventDefault(),
      onDrop: (e: DragEvent) => {
        e.preventDefault();
        if (from !== null && from !== i) onMove(from, i);
        setFrom(null);
      },
      onDragEnd: () => setFrom(null),
    }),
  };
}

export function MoveButtons(p: { i: number; n: number; what: string; onMove: (from: number, to: number) => void; disabled?: boolean }) {
  return (
    <span class="mv">
      <button type="button" class="btn btn-quiet" aria-label={`Move ${p.what} earlier`} disabled={p.disabled || p.i === 0}
        onClick={() => p.onMove(p.i, p.i - 1)}>↑<span class="mv-word"> Earlier</span></button>
      <button type="button" class="btn btn-quiet" aria-label={`Move ${p.what} later`} disabled={p.disabled || p.i === p.n - 1}
        onClick={() => p.onMove(p.i, p.i + 1)}>↓<span class="mv-word"> Later</span></button>
    </span>
  );
}
