/** A modal dialog over the page (the form under it stays as it is). A native <dialog>: the browser
 *  keeps the focus inside and gives it back. Escape = onCancel; without onCancel (work in progress) it stays open. */
import type { ComponentChildren } from "preact";
import { useEffect, useId, useRef } from "preact/hooks";

const FIRST = "input, button, [href], select, textarea";

export function Modal(p: {
  title: string; icon?: ComponentChildren; onCancel?: () => void; children?: ComponentChildren; wide?: boolean; class?: string;
  /** the element that gets the focus first (a selector); default: the first control */
  focus?: string;
  /** where the focus goes on close; default: where it was */
  back?: HTMLElement | null;
  /** a select outside the box closes it too (a picker without text to lose) */
  light?: boolean;
  /** beside the title (a Close button) */
  head?: ComponentChildren;
}) {
  const id = useId();
  const ref = useRef<HTMLDialogElement>(null);
  const now = useRef(p);
  now.current = p;
  useEffect(() => {
    const el = ref.current!;
    const back = p.back ?? (document.activeElement as HTMLElement | null);
    if (typeof el.showModal === "function") el.showModal();
    else el.setAttribute("open", ""); // jsdom (tests)
    ((p.focus && el.querySelector<HTMLElement>(p.focus)) || el.querySelector<HTMLElement>(FIRST))?.focus();
    const stop = (e: Event) => { e.preventDefault(); now.current.onCancel?.(); };
    // the browser may close it itself on a second Escape: follow, or open it again while work runs
    const closed = () => { if (!el.isConnected) return; if (now.current.onCancel) now.current.onCancel(); else el.showModal?.(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && typeof el.showModal !== "function") stop(e); };
    el.addEventListener("cancel", stop);
    el.addEventListener("close", closed);
    addEventListener("keydown", key);
    return () => {
      el.removeEventListener("cancel", stop);
      el.removeEventListener("close", closed);
      removeEventListener("keydown", key);
      if (typeof el.close === "function" && el.open) el.close();
      if (back?.isConnected) back.focus?.();
    };
  }, []);
  const title = <h2 id={`${id}-t`}>{p.icon}{p.title}</h2>;
  return (
    <dialog ref={ref} class={`modal${p.wide ? " modal-wide" : ""}${p.class ? ` ${p.class}` : ""}`} aria-labelledby={`${id}-t`}
      onClick={(e) => { if (p.light && e.target === e.currentTarget) p.onCancel?.(); }}>
      {p.head ? <div class="row pk-head">{title}{p.head}</div> : title}
      {p.children}
    </dialog>
  );
}
