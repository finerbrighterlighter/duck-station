/**
 * One list for every Settings list (docs/plans/done/2026-12-07-settings-ui.md, "List"):
 *
 *   <ItemList label="Conditions" items={xs} keyOf={(x) => x} name={(x) => x} title={(x) => x}
 *     summary={(x) => "6 works"} lead="number" onMove={(a, b) => …} menu={(x, i) => [removeItem(…)]}
 *     form={(x, i) => <fields/>} chips={(x) => …} />
 *
 * - Drag: the ⋮⋮ handle (pointer: mouse, pen or finger). Keyboard: Alt+↑ / Alt+↓ on the row moves it;
 *   the focus stays on the row and a screen reader hears the new place.
 * - Lead: a number (the place in the list) or an icon.
 * - Title and summary wrap at word ends, never inside a word.
 * - `form`: selecting the row opens its fields inline (yellow ground); one row is open at a time.
 * - ⋯ menu: rare actions. Remove asks to confirm inside the menu.
 */
import type { ComponentChildren } from "preact";
import { useEffect, useId, useRef, useState } from "preact/hooks";

export type MenuItem = { label: string; run: () => void; danger?: boolean; confirm?: string };

/** The usual Remove action: asks "Remove “x”?" first. */
export const removeItem = (what: string, run: () => void): MenuItem => ({ label: "Remove", run, danger: true, confirm: `Remove ${what}?` });

type Props<T> = {
  label: string;
  items: T[];
  keyOf: (t: T, i: number) => string;
  /** plain text name of a row, for aria labels ("Hypertension", "contact 3") */
  name: (t: T, i: number) => string;
  title: (t: T, i: number) => ComponentChildren;
  summary?: (t: T, i: number) => ComponentChildren;
  lead?: "number" | ((t: T, i: number) => ComponentChildren);
  chips?: (t: T, i: number) => ComponentChildren;
  onMove?: (from: number, to: number) => void;
  menu?: (t: T, i: number) => MenuItem[];
  form?: (t: T, i: number) => ComponentChildren;
  /** the row opens this address instead (a record with its own editor) */
  href?: (t: T, i: number) => string;
  /** the open row (controlled); else the list keeps it */
  open?: string | null;
  onOpen?: (key: string | null) => void;
  empty?: ComponentChildren;
  /** extra content after the rows, inside the card (an Add row) */
  footer?: ComponentChildren;
  class?: string;
};

export function ItemList<T>(p: Props<T>) {
  const [own, setOwn] = useState<string | null>(null);
  const open = p.open !== undefined ? p.open : own;
  const setOpen = (k: string | null) => { if (p.onOpen) p.onOpen(k); else setOwn(k); };
  const [drag, setDrag] = useState<{ from: number; over: number } | null>(null);
  const [said, setSaid] = useState("");
  const rows = useRef<HTMLOListElement>(null);
  const focusKey = useRef<string | null>(null);
  const keys = p.items.map((t, i) => p.keyOf(t, i));

  // after a keyboard move: the focus follows the row to its new place
  useEffect(() => {
    if (!focusKey.current || !rows.current) return;
    const want = focusKey.current;
    const li = [...rows.current.children].find((x) => (x as HTMLElement).dataset.row === want);
    const el = li?.querySelector<HTMLElement>(".kl-main");
    focusKey.current = null;
    el?.focus();
  });

  const move = (from: number, to: number) => {
    if (!p.onMove || to < 0 || to >= p.items.length || to === from) return;
    focusKey.current = keys[from];
    p.onMove(from, to);
    setSaid(`${p.name(p.items[from], from)}: place ${to + 1} of ${p.items.length}.`);
  };
  const onKey = (i: number) => (e: KeyboardEvent) => {
    if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    move(i, e.key === "ArrowUp" ? i - 1 : i + 1);
  };

  // pointer drag on the handle: the row under the pointer is the drop place
  const startDrag = (i: number) => (e: PointerEvent) => {
    if (!p.onMove || e.button > 0) return;
    e.preventDefault();
    const handle = e.currentTarget as HTMLElement;
    handle.setPointerCapture?.(e.pointerId);
    let over = i;
    setDrag({ from: i, over: i });
    const at = (y: number) => {
      const lis = [...(rows.current?.children ?? [])] as HTMLElement[];
      let n = lis.length - 1;
      for (let j = 0; j < lis.length; j++) {
        const r = lis[j].getBoundingClientRect();
        if (y < r.top + r.height / 2) { n = j; break; }
      }
      return n;
    };
    const onMoveP = (ev: PointerEvent) => { over = at(ev.clientY); setDrag({ from: i, over }); };
    const done = (ev: PointerEvent) => {
      handle.removeEventListener("pointermove", onMoveP);
      handle.removeEventListener("pointerup", done);
      handle.removeEventListener("pointercancel", done);
      setDrag(null);
      if (ev.type === "pointerup" && over !== i) move(i, over);
    };
    handle.addEventListener("pointermove", onMoveP);
    handle.addEventListener("pointerup", done);
    handle.addEventListener("pointercancel", done);
  };

  return (
    <div class={`kl ${p.class ?? ""}`} data-dragging={drag ? "true" : undefined}>
      {p.items.length === 0 && p.empty && <p class="kl-empty">{p.empty}</p>}
      {p.items.length > 0 && (
        <ol class="kl-rows" ref={rows} aria-label={p.label}>
          {p.items.map((t, i) => {
            const k = keys[i];
            const isOpen = !!p.form && open === k;
            const menu = p.menu?.(t, i) ?? [];
            const lead = p.lead === "number" ? <span class="kl-n">{i + 1}</span> : p.lead ? <span class="kl-ico" aria-hidden="true">{p.lead(t, i)}</span> : null;
            const body = <><span class="kl-title">{p.title(t, i)}</span>{p.summary && <span class="kl-sum">{p.summary(t, i)}</span>}</>;
            const hint = p.onMove ? " Alt and arrow keys move it." : "";
            return (
              <li key={k} class="kl-row" data-row={k} data-open={isOpen ? "true" : undefined}
                data-drag-from={drag?.from === i ? "true" : undefined}
                data-drop={drag && drag.over === i && drag.from !== i ? (drag.over < drag.from ? "before" : "after") : undefined}>
                <div class="kl-line">
                  {p.onMove && (
                    <span class="kl-drag" aria-hidden="true" title="Drag to move" onPointerDown={startDrag(i)}>⋮⋮</span>
                  )}
                  {lead}
                  {p.href ? (
                    <a class="kl-main" href={p.href(t, i)}>{body}</a>
                  ) : p.form ? (
                    <button type="button" class="kl-main" aria-expanded={isOpen ? "true" : "false"} aria-label={`${p.name(t, i)}.${isOpen ? " Close." : " Open to edit."}${hint}`}
                      onClick={() => setOpen(isOpen ? null : k)} onKeyDown={onKey(i)}>{body}</button>
                  ) : (
                    <span class="kl-main" tabIndex={p.onMove ? 0 : undefined} aria-label={p.onMove ? `${p.name(t, i)}.${hint}` : undefined} onKeyDown={onKey(i)}>{body}</span>
                  )}
                  {p.chips && <span class="kl-chips">{p.chips(t, i)}</span>}
                  {p.form && <span class="kl-caret" aria-hidden="true">{isOpen ? "▴" : "▾"}</span>}
                  {menu.length > 0 && <RowMenu name={p.name(t, i)} items={menu} />}
                </div>
                {isOpen && <div class="kl-form">{p.form!(t, i)}</div>}
              </li>
            );
          })}
        </ol>
      )}
      {p.footer}
      <p class="kl-said" role="status" aria-live="polite">{said}</p>
    </div>
  );
}

/** The ⋯ menu of a row. A `confirm` item asks inside the menu first. */
export function RowMenu({ name, items }: { name: string; items: MenuItem[] }) {
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState<MenuItem | null>(null);
  const box = useRef<HTMLSpanElement>(null);
  const id = useId();
  const close = () => { setOpen(false); setAsking(null); };
  useEffect(() => {
    if (!open) return;
    const out = (e: Event) => { if (box.current && !box.current.contains(e.target as Node)) close(); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { close(); box.current?.querySelector<HTMLElement>(".kl-more")?.focus(); } };
    document.addEventListener("pointerdown", out);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", out); document.removeEventListener("keydown", esc); };
  }, [open]);
  useEffect(() => { if (open) box.current?.querySelector<HTMLElement>(".kl-menu button")?.focus(); }, [open, asking]);
  return (
    <span class="kl-menu-box" ref={box}>
      <button type="button" class="kl-more" aria-haspopup="true" aria-expanded={open ? "true" : "false"} aria-controls={id}
        aria-label={`More for ${name}`} onClick={() => (open ? close() : setOpen(true))}>⋯</button>
      {open && (
        <div class="kl-menu" id={id} role="group" aria-label={`Actions for ${name}`}>
          {asking ? (
            <>
              <p class="kl-ask">{asking.confirm}</p>
              <button type="button" class="btn btn-danger" onClick={() => { const it = asking; close(); it.run(); }}>{asking.label}</button>
              <button type="button" class="btn btn-quiet" onClick={() => setAsking(null)}>Cancel</button>
            </>
          ) : items.map((it) => (
            <button type="button" class={`kl-menu-item${it.danger ? " kl-danger" : ""}`}
              onClick={() => { if (it.confirm) setAsking(it); else { close(); it.run(); } }}>{it.label}</button>
          ))}
        </div>
      )}
    </span>
  );
}

/** A chip: solid = on, dashed = off. Selecting it toggles. */
export function Chip(p: { on: boolean; label: string; name: string; onToggle?: () => void; disabled?: boolean }) {
  if (!p.onToggle || p.disabled) return <span class="kc" data-on={p.on ? "true" : "false"} aria-hidden={p.disabled ? "true" : undefined} data-na={p.disabled ? "true" : undefined}>{p.label}</span>;
  return (
    <button type="button" class="kc" data-on={p.on ? "true" : "false"} aria-pressed={p.on ? "true" : "false"}
      aria-label={`${p.label}: show ${p.name}`} onClick={p.onToggle}>{p.label}</button>
  );
}
