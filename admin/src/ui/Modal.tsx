/** A modal dialog over the page (the form under it stays as it is). Escape = onCancel. */
import type { ComponentChildren } from "preact";
import { useEffect, useId, useRef } from "preact/hooks";

export function Modal(p: { title: string; icon?: ComponentChildren; onCancel?: () => void; children?: ComponentChildren; wide?: boolean; class?: string }) {
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>("input, button, [href], select, textarea")?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && p.onCancel) { e.preventDefault(); p.onCancel(); } };
    addEventListener("keydown", onKey);
    return () => { removeEventListener("keydown", onKey); back?.focus?.(); };
  }, []);
  return (
    <div class="modal-back">
      <div ref={ref} class={`modal${p.wide ? " modal-wide" : ""}${p.class ? ` ${p.class}` : ""}`} role="dialog" aria-modal="true" aria-labelledby={`${id}-t`}>
        <h2 id={`${id}-t`}>{p.icon}{p.title}</h2>
        {p.children}
      </div>
    </div>
  );
}
