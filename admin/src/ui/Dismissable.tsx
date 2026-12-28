/**
 * Dismissable warnings (2026-12-06), shared by the Station and the Publish screen.
 *
 *   const d = useDismissed();                 the dismissed keys (loaded once per session)
 *   const { shown, hidden } = d.split(warns);
 *   <DismissButton text={w.text} onClick={() => d.dismiss(w)} />    saves at once; toast with Undo
 *   <DismissedList items={hidden} onShow={(w) => d.restore(w.key)} />   "Dismissed (n)" disclosure
 *
 * `ready` is false until the list has loaded; counts wait for it so a dismissed warning never
 * flashes into the count.
 */
import { useEffect, useState } from "preact/hooks";
import { dismissWarning, loadDismissed, onDismissed, shortText, splitDismissed, undismissWarning, type Dismissal } from "../dismiss";
import { toast } from "./Toast";

export function useDismissed() {
  const [list, setList] = useState<Dismissal[] | null>(null);
  useEffect(() => {
    const off = onDismissed(setList);
    void loadDismissed().then(setList);
    return off;
  }, []);
  const errText = (e: unknown) => String((e as any)?.message ?? e);
  return {
    ready: list !== null,
    list: list ?? [],
    split: <T extends { key: string }>(warns: T[]) => splitDismissed(warns, list ?? []),
    dismiss: async (w: { key: string; text: string }) => {
      try {
        await dismissWarning(w.key);
        toast("Warning dismissed.", "ok", { label: "Undo", run: () => { void undismissWarning(w.key).catch((e) => toast(`Could not undo: ${errText(e)}`, "error")); } });
      } catch (e) {
        toast(`Could not dismiss: ${errText(e)}`, "error");
      }
    },
    restore: async (key: string) => {
      try { await undismissWarning(key); } catch (e) { toast(`Could not show it again: ${errText(e)}`, "error"); }
    },
  };
}

export function DismissButton({ text, onClick }: { text: string; onClick: () => void }) {
  return (
    <button type="button" class="dismiss-btn" aria-label={`Dismiss warning: ${shortText(text)}`} title="Dismiss" onClick={onClick}>
      <span aria-hidden="true">×</span>
    </button>
  );
}

export function DismissedList<T extends { key: string; text: string }>({ items, onShow }: { items: T[]; onShow: (w: T) => void }) {
  if (!items.length) return null;
  return (
    <details class="dismissed">
      <summary>Dismissed ({items.length.toLocaleString("en-US")})</summary>
      <p class="hint">Hidden until the warning changes.</p>
      <ul>
        {items.map((w) => (
          <li key={w.key}>
            <span>{w.text}</span>
            <button type="button" class="btn btn-quiet btn-inline" aria-label={`Show again: ${shortText(w.text)}`} onClick={() => onShow(w)}>Show again</button>
          </li>
        ))}
      </ul>
    </details>
  );
}
