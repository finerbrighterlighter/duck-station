/**
 * The body editor adapter (Writing Phase 1). Both body editors, Rich (CodeMirror, rich.ts)
 * and Plain (a textarea, `textareaAdapter` below), expose the same small interface, so every
 * writing feature is written once against it: the shortcuts, paste a URL over a selection,
 * image paste and drop with an upload placeholder, the "/" menu and the toolbar.
 *
 *   a.getText() / a.getSelection()      the body and the selection (UTF-16 offsets)
 *   a.replaceRange(from, to, text, sel) a user edit: it goes into the editor's own undo history
 *   a.setText(text)                     an outside change (server Undo, "take theirs", restore):
 *                                       a minimal diff, not in the undo history, never while composing
 *   a.composing()                       an input method (IME) is composing now
 *
 * The helpers below take an adapter and return true when they handled the key or event.
 */

export type Range = { from: number; to: number };

export interface BodyAdapter {
  readonly kind: "rich" | "plain";
  getText(): string;
  getSelection(): Range;
  /** A user edit: replace [from, to) with `text`, then select `sel` (offsets in the new text; default: the cursor after the text). */
  replaceRange(from: number, to: number, text: string, sel?: Range): void;
  /** A user edit that is not where the writer types (an upload ends, alt text set): the selection moves with the text, the focus stays where it is. */
  replaceQuiet(from: number, to: number, text: string): void;
  /** An outside change: not in the undo history; waits while an input method composes. */
  setText(text: string): void;
  focus(): void;
  composing(): boolean;
  /** The text offset under a drop (null: use the selection). */
  posAtDrop(e: DragEvent): number | null;
}

/** Insert `text` at `pos` (cursor after it). */
export function insertAt(a: BodyAdapter, pos: number, text: string): void {
  a.replaceRange(pos, pos, text);
}

// ------------------------------------------------------------------ diff

/** The one changed span between `a` and `b`: common prefix and suffix left out. */
export function minimalDiff(a: string, b: string): { from: number; to: number; insert: string } | null {
  if (a === b) return null;
  let i = 0;
  const n = Math.min(a.length, b.length);
  while (i < n && a.charCodeAt(i) === b.charCodeAt(i)) i++;
  let j = 0;
  while (j < n - i && a.charCodeAt(a.length - 1 - j) === b.charCodeAt(b.length - 1 - j)) j++;
  return { from: i, to: a.length - j, insert: b.slice(i, b.length - j) };
}

// ------------------------------------------------------------------ inline marks

/**
 * Bold (`**`) or italic (`*`): wrap the selection, or take the marks away when the
 * selection already has them (inside or just around it). No selection: a placeholder, selected.
 */
export function toggleMark(a: BodyAdapter, mark: string, placeholder: string): boolean {
  const t = a.getText();
  const { from, to } = a.getSelection();
  const sel = t.slice(from, to);
  const m = mark.length;
  // italic must not take one star of a bold mark
  const lone = (before: number, after: number) => m > 1 || (t[before] !== "*" && t[after] !== "*");
  if (sel.length >= 2 * m && sel.startsWith(mark) && sel.endsWith(mark) && lone(from + 1, to - 2)) {
    const inner = sel.slice(m, sel.length - m);
    a.replaceRange(from, to, inner, { from, to: from + inner.length });
    return true;
  }
  if (from >= m && t.slice(from - m, from) === mark && t.slice(to, to + m) === mark && lone(from - 2, to + 1)) {
    a.replaceRange(from - m, to + m, sel, { from: from - m, to: to - m });
    return true;
  }
  const inner = sel || placeholder;
  a.replaceRange(from, to, mark + inner + mark, { from: from + m, to: from + m + inner.length });
  return true;
}

/** Ctrl/Cmd+K: `[selection](https://)` with the address selected, or `[link text](https://)` with the text selected. */
export function insertLink(a: BodyAdapter): boolean {
  const t = a.getText();
  const { from, to } = a.getSelection();
  const sel = t.slice(from, to);
  if (sel && !sel.includes("\n")) {
    const url = "https://";
    const start = from + sel.length + 3;
    a.replaceRange(from, to, `[${sel}](${url})`, { from: start, to: start + url.length });
  } else {
    const text = "link text";
    a.replaceRange(from, to, `[${text}](https://)`, { from: from + 1, to: from + 1 + text.length });
  }
  return true;
}

// ------------------------------------------------------------------ lists

const LIST_ITEM = /^(\s*)([-*+]|\d{1,9}[.)])(\s+)/;

/** The start offsets of the selection's lines (a selection that ends at a line start leaves that line out). */
function linesOf(t: string, from: number, to: number): number[] {
  const last = to > from && t[to - 1] === "\n" ? to - 1 : to;
  const out = [t.lastIndexOf("\n", from - 1) + 1];
  for (let nl = t.indexOf("\n", out[0]); nl >= 0 && nl < last; nl = t.indexOf("\n", nl + 1)) out.push(nl + 1);
  return out;
}

/**
 * Tab / Shift+Tab inside a list: indent or outdent the list items of the selection by the
 * width of their marker ("- " = 2, "1. " = 3). Outside a list: false (Tab moves the focus).
 * Escape, then Tab, also leaves a list (rich.ts: CodeMirror's tab focus mode; Plain: BodyEditor).
 */
export function listIndent(a: BodyAdapter, dir: 1 | -1): boolean {
  const t = a.getText();
  const { from, to } = a.getSelection();
  const starts = linesOf(t, from, to);
  const lineAt = (s: number) => t.slice(s, t.indexOf("\n", s) < 0 ? t.length : t.indexOf("\n", s));
  if (!starts.some((s) => LIST_ITEM.test(lineAt(s)))) return false;
  // one edit for the whole block, so it undoes in one step
  const blockFrom = starts[0];
  const lastStart = starts[starts.length - 1];
  const blockTo = t.indexOf("\n", lastStart) < 0 ? t.length : t.indexOf("\n", lastStart);
  const lines = t.slice(blockFrom, blockTo).split("\n");
  let shiftFrom = 0;
  let shiftTotal = 0;
  const out = lines.map((line, i) => {
    const m = LIST_ITEM.exec(line);
    if (!m) return line;
    const width = m[2].length + Math.min(m[3].length, 4);
    let next = line;
    if (dir > 0) next = " ".repeat(width) + line;
    else {
      const lead = m[1].length;
      const cut = Math.min(lead, width);
      next = line.slice(cut);
    }
    const d = next.length - line.length;
    if (i === 0) shiftFrom = d;
    shiftTotal += d;
    return next;
  });
  const text = out.join("\n");
  if (text === t.slice(blockFrom, blockTo)) return true; // already at the left edge: keep the focus here
  a.replaceRange(blockFrom, blockTo, text, {
    from: Math.max(blockFrom, from + shiftFrom),
    to: Math.max(blockFrom, to + shiftTotal),
  });
  return true;
}

// ------------------------------------------------------------------ paste

const URL_ONLY = /^(https?:\/\/[^\s<>()]+|www\.[^\s<>()]+\.[^\s<>()]+)$/i;
/** U+200B (zero-width space): the site puts its own at Burmese syllable breaks; a pasted one is noise. */
const ZWSP = /\u200B/g;

/** Text from the clipboard as the body should get it: U+200B taken out (paste only, never typing). */
export function cleanPaste(text: string): string {
  return text.replace(ZWSP, "");
}

/**
 * A paste of plain text. Returns true when it was handled here (the caller prevents the
 * browser's paste): a URL over selected text gives `[text](url)`; a URL on an empty line
 * gives a link (`title` names a site address, e.g. a post); text with U+200B goes in without it.
 * `plain` (Ctrl+Shift+V): no link, only the U+200B rule.
 */
export function handlePasteText(a: BodyAdapter, raw: string, o: { plain?: boolean; title?: (url: string) => string | undefined } = {}): boolean {
  const text = cleanPaste(raw);
  const { from, to } = a.getSelection();
  const t = a.getText();
  const url = text.trim();
  if (!o.plain && URL_ONLY.test(url)) {
    const href = /^www\./i.test(url) ? `https://${url}` : url;
    const sel = t.slice(from, to);
    if (sel && !sel.includes("\n") && !URL_ONLY.test(sel.trim())) {
      a.replaceRange(from, to, `[${sel}](${href})`);
      return true;
    }
    const lineStart = t.lastIndexOf("\n", from - 1) + 1;
    const lineEnd = t.indexOf("\n", to) < 0 ? t.length : t.indexOf("\n", to);
    if (!t.slice(lineStart, from).trim() && !t.slice(to, lineEnd).trim()) {
      const label = o.title?.(href) || href;
      a.replaceRange(from, to, `[${label}](${href})`, { from: from + 1, to: from + 1 + label.length });
      return true;
    }
  }
  if (text !== raw) {
    a.replaceRange(from, to, text);
    return true;
  }
  return false;
}

// ------------------------------------------------------------------ upload placeholders

/** The text that stands for an image while it uploads. */
export const placeholder = (n: number) => `![Uploading…](pending-${n})`;
export const PENDING_RE = /!\[[^\]]*\]\(pending-\d+\)/;

/** Put the placeholder for upload `n` at `pos` as a paragraph of its own. It is found by its text later. */
export function insertPlaceholder(a: BodyAdapter, pos: number, n: number): void {
  const t = a.getText();
  const before = t.slice(0, pos);
  const after = t.slice(pos);
  const lead = before === "" || before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n";
  const tail = after === "" || after.startsWith("\n\n") ? "" : after.startsWith("\n") ? "\n" : "\n\n";
  a.replaceRange(pos, pos, `${lead}${placeholder(n)}${tail}`);
}

/**
 * Upload `n` is done: its placeholder (wherever later edits moved it) becomes `md`.
 * `md` "" removes it with its line and one blank line (a failed upload). False: the owner deleted the placeholder.
 */
export function replacePlaceholder(a: BodyAdapter, n: number, md: string): boolean {
  const t = a.getText();
  const p = placeholder(n);
  const at = t.indexOf(p);
  if (at < 0) return false;
  let from = at;
  let to = at + p.length;
  if (!md) {
    const lineStart = t.lastIndexOf("\n", at - 1) + 1;
    const nl = t.indexOf("\n", to);
    const lineEnd = nl < 0 ? t.length : nl;
    if (!t.slice(lineStart, at).trim() && !t.slice(to, lineEnd).trim()) {
      from = lineStart;
      to = lineEnd < t.length ? lineEnd + 1 : lineEnd;
      if (to === t.length) { while (from > 0 && t[from - 1] === "\n") from -= 1; } // the last line: no trailing blank lines
      else if (from === 0) { while (t[to] === "\n") to += 1; } // the first line: no leading blank lines
      else if (t[from - 1] === "\n" && t[from - 2] === "\n" && t[to] === "\n") to += 1; // one blank line stays
    }
  }
  a.replaceQuiet(from, to, md);
  return true;
}

/** `![…](stored)` gets the alt text `alt`. False when the image is not in the text. */
export function setImageAlt(a: BodyAdapter, stored: string, alt: string): boolean {
  const t = a.getText();
  const esc = stored.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = new RegExp(`!\\[([^\\]]*)\\]\\(${esc}\\)`).exec(t);
  if (!m) return false;
  const from = m.index + 2;
  a.replaceQuiet(from, from + m[1].length, cleanAlt(alt));
  return true;
}

export const cleanAlt = (alt: string) => alt.replace(/[[\]\n]/g, " ").trim();

// ------------------------------------------------------------------ Plain: the textarea

/** The Plain editor: a textarea. Edits go through `insertText`, so the browser's own Undo keeps them. */
export function textareaAdapter(ta: HTMLTextAreaElement): BodyAdapter {
  let composing = false;
  /** an outside change that came during a composition: the text it was made on, and its target */
  let waiting: { base: string; target: string } | null = null;
  ta.addEventListener("compositionstart", () => { composing = true; });
  ta.addEventListener("compositionend", () => {
    composing = false;
    if (!waiting) return;
    const w = waiting;
    waiting = null;
    // after the browser's last input of the composition: put the outside change in around the composed text
    setTimeout(() => {
      const d = minimalDiff(w.base, w.target);
      if (!d) return;
      const cur = ta.value;
      const c = minimalDiff(w.base, cur); // what the composition changed
      let next: string | null = null;
      if (!c) next = w.target;
      else if (c.to <= d.from) { // the composition is before the outside change: shift it
        const k = c.insert.length - (c.to - c.from);
        next = cur.slice(0, d.from + k) + d.insert + cur.slice(d.to + k);
      } else if (c.from >= d.to) next = cur.slice(0, d.from) + d.insert + cur.slice(d.to);
      // the composition is inside the changed span: the composed text wins (it is what the owner sees)
      if (next !== null) setValue(next, true);
    }, 0);
  });
  const fire = () => ta.dispatchEvent(new Event("input", { bubbles: true }));
  /** `report`: tell the parent (the parent already has an outside value; a merged one it has not) */
  const setValue = (text: string, report = false) => {
    if (ta.value === text) return;
    const { selectionStart: s, selectionEnd: e } = ta;
    const d = minimalDiff(ta.value, text);
    ta.value = text;
    // keep the cursor where it was, moved by the change before it
    if (d) {
      const shift = (p: number) => (p <= d.from ? p : p >= d.to ? p + d.insert.length - (d.to - d.from) : d.from + d.insert.length);
      ta.setSelectionRange(shift(s), shift(e));
    }
    if (report) fire();
  };
  return {
    kind: "plain",
    getText: () => ta.value,
    getSelection: () => ({ from: ta.selectionStart ?? ta.value.length, to: ta.selectionEnd ?? ta.value.length }),
    replaceRange(from, to, text, sel) {
      if (document.activeElement !== ta) ta.focus();
      ta.setSelectionRange(from, to);
      let done = false;
      try { done = typeof document.execCommand === "function" && document.execCommand("insertText", false, text); } catch { done = false; }
      if (!done || ta.value.slice(from, from + text.length) !== text) {
        ta.setRangeText(text, from, to, "end");
        fire();
      }
      const end = from + text.length;
      ta.setSelectionRange(sel ? sel.from : end, sel ? sel.to : end);
    },
    replaceQuiet(from, to, text) {
      ta.setRangeText(text, from, to, "preserve");
      fire();
    },
    setText(text) {
      if (composing) { waiting = { base: waiting?.base ?? ta.value, target: text }; return; }
      setValue(text);
    },
    focus() { ta.focus(); },
    composing: () => composing,
    posAtDrop: () => null,
  };
}
