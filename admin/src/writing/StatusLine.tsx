/**
 * The writing status line (Writing Phase 1), always in view: sticky at the top of the text
 * column on desktop, a small pill under the page header on the phone.
 *
 *   Saved 14:05 · Undo · 1,234 words · 6 min
 *
 * Undo is the save line's (ui/autosave.tsx): it goes back one save burst. The text's own
 * Undo is Ctrl/Cmd+Z in the editor. Counts follow the site (@site/lib/reading): words for
 * English, syllables for Burmese (the line-break rule), and the same reading time as the
 * post page. They are counted after typing pauses (`useSettled`), not on every key.
 */
import { useEffect, useMemo, useState } from "preact/hooks";
import { plainText } from "@site/lib/markdown-core";
import { countText, readingMinutes } from "@site/lib/reading";
import type { AutosaveState } from "../ui/autosave";
import { href } from "../route";

/** `value`, but only after it has not changed for `ms` (heavy work waits for a pause in typing). */
export function useSettled<T>(value: T, ms = 400): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    if (v === value) return;
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value]);
  return v;
}

export type Counts = { words: number; syllables: number; minutes: number };

export function countBody(body: string): Counts {
  const plain = plainText(body);
  return { ...countText(plain), minutes: readingMinutes(plain) };
}

/** "1,234 words · 6 min", or syllables when the text is mostly Burmese. */
export function countLabel(c: Counts): string {
  const n = (x: number) => x.toLocaleString("en-US");
  const main = c.syllables > c.words
    ? `${n(c.syllables)} ${c.syllables === 1 ? "syllable" : "syllables"}${c.words ? `, ${n(c.words)} ${c.words === 1 ? "word" : "words"}` : ""}`
    : `${n(c.words)} ${c.words === 1 ? "word" : "words"}`;
  return `${main} · ${c.minutes} min`;
}

const hhmm = (t: number) => new Date(t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

export function saveText(state: AutosaveState, at: number, error: string, waitingNew?: boolean, invalid?: boolean): string {
  if (waitingNew) return "Not saved. Fill the required fields.";
  if (invalid) return "Not saved. Fix the marked fields.";
  return state === "waiting" ? "Editing…"
    : state === "saving" ? "Saving…"
    : state === "saved" ? `Saved ${hhmm(at)}`
    : state === "error" ? error ? `Could not save: ${error}` : "Not saved"
    : "All changes saved";
}

export function StatusLine(p: {
  body: string;
  state: AutosaveState; savedAt: number; error: string;
  onUndo?: () => void;
  waitingNew?: boolean; invalid?: boolean;
  uploads: number;
}) {
  const settled = useSettled(p.body);
  const counts = useMemo(() => {
    try { return countBody(settled); } catch { return null; }
  }, [settled]);
  const bad = p.invalid || p.state === "error";
  return (
    <div class={`we-status${bad ? " we-status-bad" : ""}`}>
      <span class={`we-save save-${p.state}`} role="status" aria-live="polite">{saveText(p.state, p.savedAt, p.error, p.waitingNew, p.invalid)}</span>
      {p.onUndo && <button type="button" class="btn-link save-undo" aria-label="Undo the last save" onClick={p.onUndo}>Undo</button>}
      {p.state === "saved" && !bad && <a class="save-pub" href={href("publish")}>Publish</a>}
      {p.uploads > 0 && <span class="we-up">{p.uploads === 1 ? "1 image uploading" : `${p.uploads} images uploading`}</span>}
      {counts && <span class="we-count">{countLabel(counts)}</span>}
    </div>
  );
}
