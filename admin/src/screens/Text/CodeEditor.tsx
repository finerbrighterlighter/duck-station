/**
 * CodeMirror 6 editor for YAML or Markdown: line numbers, syntax colours, and an
 * optional error line (red gutter marker + underline from @codemirror/lint).
 * The parent owns the text; the editor reports every change with `onChange`.
 * Tests reach the view with `EditorView.findFromDOM(el.querySelector(".cm-editor"))`.
 */
import { useEffect, useRef } from "preact/hooks";
import { EditorView, keymap, lineNumbers } from "@codemirror/view";
import { EditorState } from "@codemirror/state";
import { history, historyKeymap, insertNewlineAndIndent } from "@codemirror/commands";
import { syntaxHighlighting, defaultHighlightStyle } from "@codemirror/language";
import { lintGutter, lintKeymap, setDiagnostics } from "@codemirror/lint";
import { yaml } from "@codemirror/lang-yaml";
import { markdown } from "@codemirror/lang-markdown";

/**
 * basicSetup, trimmed (Writing Phase 1): the post body editor (writing/rich.ts) shares this
 * CodeMirror chunk, and the parts of basicSetup it does not use (folding, bracket closing,
 * completion, multiple cursors, the search panel, the full keymap) would grow that chunk past
 * its 115 KB gzip budget. Kept: line numbers, history, colours, Enter keeps the indent.
 */
const setup = [
  lineNumbers(), history(), syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
  keymap.of([{ key: "Enter", run: insertNewlineAndIndent }, ...historyKeymap, ...lintKeymap]),
];

type Props = {
  value: string;
  onChange: (v: string) => void;
  lang: "yaml" | "markdown";
  label: string;
  /** 1-based line to mark as wrong, with its message. */
  error?: { line: number; message: string } | null;
  describedBy?: string;
};

export function CodeEditor(p: Props) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const onChange = useRef(p.onChange);
  onChange.current = p.onChange;

  useEffect(() => {
    const attrs: Record<string, string> = { "aria-label": p.label };
    if (p.describedBy) attrs["aria-describedby"] = p.describedBy;
    const v = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: p.value,
        extensions: [
          setup,
          p.lang === "yaml" ? yaml() : markdown(),
          lintGutter(),
          EditorView.lineWrapping,
          EditorView.contentAttributes.of(attrs),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) onChange.current(u.state.doc.toString());
          }),
        ],
      }),
    });
    view.current = v;
    return () => { v.destroy(); view.current = null; };
  }, [p.lang]);

  // text replaced from outside (load, save, discard)
  useEffect(() => {
    const v = view.current;
    if (v && v.state.doc.toString() !== p.value) {
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: p.value } });
    }
  }, [p.value]);

  useEffect(() => {
    const v = view.current;
    if (!v) return;
    const e = p.error;
    if (!e || e.line < 1 || e.line > v.state.doc.lines) {
      v.dispatch(setDiagnostics(v.state, []));
      return;
    }
    const line = v.state.doc.line(e.line);
    v.dispatch(setDiagnostics(v.state, [{ from: line.from, to: line.to, severity: "error", message: e.message }]));
  }, [p.error?.line, p.error?.message, p.value]);

  return <div class={`code code-${p.lang}`} ref={host} data-error-line={p.error?.line ?? undefined} />;
}
