/**
 * The Rich body editor: CodeMirror 6 in Markdown mode (Writing Phase 1). BodyEditor.tsx
 * loads this module on demand, so it builds as its own chunk (budget 115 KB gzip with the
 * CodeMirror chunks it shares with the Text screen).
 *
 * The setup comes from the Phase 0.5 spike (admin/spike/editor.ts): no basicSetup;
 * `markdownLanguage` with no code languages; lang-html replaced by its tag parser only
 * (vite.config.ts alias, src/writing/html-lite.ts); history; line wrapping; the browser's
 * spellcheck and autocorrect; in-place styling (headings larger, bold bold, links tinted,
 * marks dimmed; the editor's box is in writing.css, so its CSS is not in this chunk). Backspace stays the browser's own (spike: parity with the textarea), apart
 * from lang-markdown's keymap: Enter continues a list or a quote; Backspace at a list
 * marker takes the marker away.
 * Focus goes through `view.focus()`: the spike lost the first key after a load with
 * `contentDOM.focus()`.
 *
 * Outside changes (`adapter.setText`) go in as one minimal change with
 * `addToHistory: false`, so CodeMirror's Undo never undoes a server Undo or a restore, and
 * never while an input method composes (they wait for the composition to end).
 */
import { EditorView, keymap } from "@codemirror/view";
import { EditorState, Transaction, Annotation, ChangeSet } from "@codemirror/state";
import {
  history, historyKeymap, selectAll, cursorDocStart, cursorDocEnd, selectDocStart, selectDocEnd,
} from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { autocompletion, startCompletion, type CompletionContext, type CompletionResult } from "@codemirror/autocomplete";
import { tags as t } from "@lezer/highlight";
import { insertLink, listIndent, minimalDiff, toggleMark, type BodyAdapter } from "./adapter";
import { filterSlash, runSlash, slashAt, type SlashCtx } from "./slash";

const mdStyle = HighlightStyle.define([
  { tag: t.heading1, fontSize: "1.5em", fontWeight: "700" },
  { tag: t.heading2, fontSize: "1.3em", fontWeight: "700" },
  { tag: [t.heading3, t.heading4], fontSize: "1.15em", fontWeight: "700" },
  { tag: t.strong, fontWeight: "700" },
  { tag: t.emphasis, fontStyle: "italic" },
  { tag: [t.link, t.url], color: "var(--navy)" },
  { tag: t.quote, color: "var(--muted)", fontStyle: "italic" },
  { tag: t.monospace, fontFamily: "var(--mono, ui-monospace, monospace)", fontSize: "0.92em" },
  { tag: [t.processingInstruction, t.labelName, t.meta], color: "var(--muted)" },
]);

/** Marks a transaction made by `setText` (an outside change): the editor does not report it back. */
const outside = Annotation.define<boolean>();

export type RichHooks = {
  onChange: (text: string) => void;
  /** true: handled (the browser's paste or drop does not run) */
  onPaste: (e: ClipboardEvent, a: BodyAdapter) => boolean;
  onDrop: (e: DragEvent, a: BodyAdapter) => boolean;
  slash: () => SlashCtx;
};

export function makeRich(parent: HTMLElement, o: {
  doc: string; lang?: string; label: string; describedBy?: string; selection?: { from: number; to: number };
  hooks: RichHooks;
}): { view: EditorView; adapter: BodyAdapter; destroy: () => void } {
  /** an outside change that came during a composition, mapped through the composed text since */
  let waiting: ChangeSet | null = null;
  // eslint-disable-next-line prefer-const
  let adapter: BodyAdapter;

  const slashSource = (ctx: CompletionContext): CompletionResult | null => {
    const s = slashAt(ctx.state.doc.toString(), ctx.pos);
    if (!s) return null;
    return {
      from: s.from,
      to: ctx.pos,
      filter: false,
      options: filterSlash(s.query).map((it, i) => ({
        label: it.label,
        detail: it.hint,
        boost: -i,
        apply: (_v: EditorView, _c: unknown, from: number, to: number) => runSlash(adapter, it, { from, to }, o.hooks.slash()),
      })),
    };
  };

  const run = (fn: (a: BodyAdapter) => boolean) => () => fn(adapter);
  const attrs: Record<string, string> = { spellcheck: "true", autocorrect: "on", autocapitalize: "sentences", "aria-label": o.label };
  if (o.lang) attrs.lang = o.lang;
  if (o.describedBy) attrs["aria-describedby"] = o.describedBy;

  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: o.doc,
      selection: o.selection ? { anchor: o.selection.from, head: o.selection.to } : undefined,
      extensions: [
        history(),
        autocompletion({ override: [slashSource], icons: false, activateOnTyping: true, closeOnBlur: true }),
        keymap.of([
          { key: "Mod-b", run: run((a) => toggleMark(a, "**", "bold text")), preventDefault: true },
          { key: "Mod-i", run: run((a) => toggleMark(a, "*", "italic text")), preventDefault: true },
          { key: "Mod-k", run: run(insertLink), preventDefault: true },
          { key: "Tab", run: run((a) => listIndent(a, 1)) },
          { key: "Shift-Tab", run: run((a) => listIndent(a, -1)) },
          // the keys that reach text CodeMirror has not drawn yet (a long body): the browser's own
          // Ctrl+A or Ctrl+End stop at the drawn part. Other cursor keys stay the browser's own.
          { key: "Mod-a", run: selectAll, preventDefault: true },
          { key: "Mod-Home", run: cursorDocStart, shift: selectDocStart, preventDefault: true },
          { key: "Mod-End", run: cursorDocEnd, shift: selectDocEnd, preventDefault: true },
          { mac: "Cmd-ArrowUp", run: cursorDocStart, shift: selectDocStart, preventDefault: true },
          { mac: "Cmd-ArrowDown", run: cursorDocEnd, shift: selectDocEnd, preventDefault: true },
          ...historyKeymap,
        ]),
        markdown({ base: markdownLanguage, completeHTMLTags: false, pasteURLAsLink: false }),
        syntaxHighlighting(mdStyle),
        EditorView.lineWrapping,
        EditorView.contentAttributes.of(attrs),
        EditorView.domEventHandlers({
          paste: (e) => { if (o.hooks.onPaste(e, adapter)) { e.preventDefault(); return true; } return false; },
          drop: (e) => { if (o.hooks.onDrop(e, adapter)) { e.preventDefault(); return true; } return false; },
          compositionend: () => { if (waiting !== null) setTimeout(flushWaiting, 0); return false; },
        }),
        EditorView.updateListener.of((u) => {
          if (waiting) for (const tr of u.transactions) if (tr.docChanged && !tr.annotation(outside)) waiting = waiting.map(tr.changes);
          if (u.docChanged && !u.transactions.some((tr) => tr.annotation(outside))) o.hooks.onChange(u.state.doc.toString());
          if (waiting !== null && !u.view.composing) flushWaiting();
        }),
      ],
    }),
  });

  function apply(text: string) {
    const d = minimalDiff(view.state.doc.toString(), text);
    if (!d) return;
    view.dispatch({
      changes: d,
      annotations: [Transaction.addToHistory.of(false), outside.of(true)],
    });
  }
  function flushWaiting() {
    if (waiting === null || view.composing) return;
    const w = waiting;
    waiting = null;
    view.dispatch({ changes: w, annotations: [Transaction.addToHistory.of(false), outside.of(true)] });
    // the parent has the composed text without the outside change: tell it the merged text
    o.hooks.onChange(view.state.doc.toString());
  }

  adapter = {
    kind: "rich",
    getText: () => view.state.doc.toString(),
    getSelection: () => { const r = view.state.selection.main; return { from: r.from, to: r.to }; },
    replaceRange(from, to, text, sel) {
      const end = from + text.length;
      view.dispatch({
        changes: { from, to, insert: text },
        selection: sel ? { anchor: sel.from, head: sel.to } : { anchor: end },
        scrollIntoView: true,
        userEvent: "input",
      });
      if (!view.hasFocus) view.focus();
    },
    replaceQuiet(from, to, text) {
      // no selection given: CodeMirror maps the writer's cursor through the change
      view.dispatch({ changes: { from, to, insert: text }, userEvent: "input" });
    },
    setText(text) {
      if (view.composing) {
        // the newest outside value wins; it is a change on the text as it is now
        const doc = view.state.doc.toString();
        const d = minimalDiff(doc, text);
        waiting = d ? ChangeSet.of(d, doc.length) : null; // it replaces an older waiting one (a full text holds both)
        return;
      }
      apply(text);
    },
    focus: () => view.focus(),
    composing: () => view.composing,
    posAtDrop: (e) => { try { return view.posAtCoords({ x: e.clientX, y: e.clientY }); } catch { return null; } },
  };
  return { view, adapter, destroy: () => view.destroy() };
}

/** Open the "/" menu (after the toolbar's "/" button put a "/" on an empty line). */
export function openSlash(view: EditorView): void {
  startCompletion(view);
}
