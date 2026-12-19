/**
 * The post body editor (Writing Phase 1): a toolbar (B, I, Link, Image, "/"), the editor
 * (Rich: CodeMirror, loaded on demand from rich.ts; Plain: a textarea), the "/" menu, image
 * paste and drop with inline alt text, and "Link a work / post". Every feature goes through
 * the adapter (adapter.ts), so both editors have it; in-place styling is Rich only.
 *
 * The parent owns the text (`value`, `onChange`). A `value` that differs from the editor's
 * text is an outside change (server Undo, "take theirs", restore): `adapter.setText`.
 *
 * Images: a paste or a drop (or the Image button, or "/" Image) puts `![Uploading…](pending-N)`
 * at the cursor or the drop point and uploads through `upload` (the WebP pipeline,
 * media/image.ts: EXIF and GPS go, at most 2,000 px). The placeholder is found by its text
 * when the upload ends, wherever later edits moved it, and becomes `![alt](stored name)`;
 * a failed upload removes it. The alt text is asked for in a row under the editor
 * (no modal): typed before the upload ends, it goes in with the image; after, it is set in place.
 */
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import { checkImageInput, suggestAlt } from "../media/image";
import { toast } from "../ui/Toast";
import { uploadsRunning } from "../ui/safety";
import { Help } from "../ui/Help";
import {
  cleanAlt, handlePasteText, insertLink, insertPlaceholder, listIndent, replacePlaceholder,
  setImageAlt, textareaAdapter, toggleMark, type BodyAdapter,
} from "./adapter";
import { filterSlash, runSlash, slashAt, startSlash, type SlashCtx, type SlashItem } from "./slash";
import { LinkSearch, type LinkTarget } from "./LinkSearch";
import type { EditorKind } from "./prefs";
import "./writing.css";

type RichMod = typeof import("./rich");
let richMod: RichMod | null = null;
/** Load the Rich editor's chunk (BodyEditor starts it; tests may await it). */
export const loadRich = (): Promise<RichMod> => import("./rich").then((m) => (richMod = m));

export type BodyApi = { focus: () => void; adapter: () => BodyAdapter | null };

type Upload = { n: number; name: string; url: string; stored?: string; alt: string; state: "uploading" | "done" | "error"; error?: string };

let seq = 0;
/** The next upload number: above every `pending-N` already in the text (a saved body may keep one from an earlier visit). */
function nextSeq(text: string): number {
  for (const m of text.matchAll(/\]\(pending-(\d+)\)/g)) seq = Math.max(seq, Number(m[1]));
  return ++seq;
}

/** Image files of a clipboard or a drop (none when the clipboard also has plain text: then the text wins). */
function imageFiles(dt: DataTransfer | null, textWins: boolean): File[] {
  if (!dt) return [];
  if (textWins && dt.getData("text/plain")) return [];
  return Array.from(dt.files ?? []).filter((f) => f.type.startsWith("image/"));
}

export function BodyEditor(p: {
  value: string;
  onChange: (v: string) => void;
  kind: EditorKind;
  label: string;
  lang?: string;
  /** upload one image; resolves with the stored file name */
  upload: (file: File) => Promise<string>;
  /** the post needs the math styles (the "/" Math block) */
  onMath: () => void;
  /** the title of a site address (a pasted link to one of the posts or works) */
  titleFor?: (url: string) => string | undefined;
  apiRef?: { current: BodyApi | null };
  /** under the toolbar (e.g. "Math found") */
  notice?: ComponentChildren;
  onUploads?: (n: number) => void;
}) {
  const id = useId();
  const props = useRef(p);
  props.current = p;
  const ta = useRef<HTMLTextAreaElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const adapter = useRef<BodyAdapter | null>(null);
  const richView = useRef<import("@codemirror/view").EditorView | null>(null);
  const [rich, setRich] = useState<RichMod | null>(richMod);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const uploadsRef = useRef(uploads);
  uploadsRef.current = uploads;
  const [link, setLink] = useState<{ kind: "works" | "posts"; pos: number } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const filePos = useRef<number | null>(null);
  const plainPaste = useRef(0);
  const escAt = useRef(0);
  const taFocused = useRef(false);
  // Plain "/" menu
  const [menu, setMenu] = useState<{ from: number; query: string; at: number } | null>(null);
  /** Escape closed the menu for this "/query" (typing on reopens it) */
  const dismissed = useRef("");

  const useRich = p.kind === "rich" && !!rich;
  useEffect(() => {
    if (p.kind !== "rich" || rich) return;
    let alive = true;
    loadRich().then((m) => alive && setRich(m), (e) => toast(`Could not load Rich editor: ${e?.message ?? e}. Plain editor in use.`, "error"));
    return () => { alive = false; };
  }, [p.kind]);

  const running = uploads.filter((u) => u.state === "uploading").length;
  useEffect(() => { p.onUploads?.(running); }, [running]);

  // ---------------------------------------------------------------- uploads

  const patch = (n: number, x: Partial<Upload>) => setUploads((us) => us.map((u) => (u.n === n ? { ...u, ...x } : u)));
  /** take a row away (and its preview image) */
  const dropRow = (n: number) => setUploads((us) => us.filter((u) => {
    if (u.n === n && u.url) URL.revokeObjectURL?.(u.url);
    return u.n !== n;
  }));

  const uploadAt = async (file: File, pos: number) => {
    const a = adapter.current;
    if (!a) return;
    const bad = checkImageInput(file);
    if (bad) { toast(bad, "error"); return; }
    const n = nextSeq(a.getText());
    let url = "";
    try { url = typeof URL.createObjectURL === "function" ? URL.createObjectURL(file) : ""; } catch { url = ""; }
    insertPlaceholder(a, pos, n);
    setUploads((us) => [...us, { n, name: file.name, url, alt: "", state: "uploading" }]);
    uploadsRunning.n += 1;
    try {
      const stored = await props.current.upload(file);
      const alt = uploadsRef.current.find((u) => u.n === n)?.alt ?? "";
      const cur = adapter.current;
      if (!cur) return; // the editor is gone: the image stays in the post's images
      if (!replacePlaceholder(cur, n, `![${cleanAlt(alt)}](${stored})`)) {
        toast(`${file.name} uploaded; its line was deleted. Pick it in Media.`);
        dropRow(n);
        return;
      }
      if (alt.trim()) dropRow(n);
      else patch(n, { state: "done", stored });
    } catch (err) {
      if (adapter.current) replacePlaceholder(adapter.current, n, "");
      const msg = err instanceof Error ? err.message : String(err);
      patch(n, { state: "error", error: msg });
      toast(`Could not upload ${file.name}: ${msg}`, "error");
    } finally {
      uploadsRunning.n -= 1;
    }
  };

  const commitAlt = (u: Upload, alt: string) => {
    if (u.state === "done" && u.stored && adapter.current) setImageAlt(adapter.current, u.stored, alt);
    if (u.state === "uploading") patch(u.n, { alt });
    else dropRow(u.n);
  };

  // ---------------------------------------------------------------- paste and drop

  const onPaste = (e: ClipboardEvent, a: BodyAdapter): boolean => {
    const files = imageFiles(e.clipboardData, true);
    if (files.length) {
      const { from, to } = a.getSelection();
      if (to > from) a.replaceRange(from, to, "");
      const at = a.getSelection().to;
      for (const f of [...files].reverse()) void uploadAt(f, at); // each goes in before the one after it: their order stays
      return true;
    }
    const text = e.clipboardData?.getData("text/plain") ?? "";
    if (!text) return false;
    const plain = Date.now() - plainPaste.current < 1000;
    plainPaste.current = 0;
    return handlePasteText(a, text, { plain, title: props.current.titleFor });
  };
  const onDrop = (e: DragEvent, a: BodyAdapter): boolean => {
    const files = imageFiles(e.dataTransfer, false);
    if (!files.length) return false;
    const pos = a.posAtDrop(e) ?? a.getSelection().to;
    for (const f of [...files].reverse()) void uploadAt(f, pos);
    return true;
  };

  // ---------------------------------------------------------------- "/" menu and links

  const slashCtx = (): SlashCtx => ({
    pickImage: (pos) => { filePos.current = pos; fileInput.current?.click(); },
    pickLink: (kind, pos) => setLink({ kind, pos }),
    needMath: () => props.current.onMath(),
  });

  const pickLink = (t: LinkTarget) => {
    const l = link;
    setLink(null);
    const a = adapter.current;
    if (!l || !a) return;
    const title = t.title.replace(/[[\]]/g, "");
    a.replaceRange(l.pos, l.pos, `[${title}](${t.url})`);
    a.focus();
  };

  const toolSlash = () => {
    const a = adapter.current;
    if (!a) return;
    startSlash(a);
    a.focus();
    if (a.kind === "rich" && richView.current && rich) rich.openSlash(richView.current);
    else checkMenu();
  };

  // ---------------------------------------------------------------- shortcuts (both editors)

  const onKeyCapture = (e: KeyboardEvent) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.shiftKey && !e.altKey && e.key.toLowerCase() === "v") plainPaste.current = Date.now();
    if (e.key === "Escape") escAt.current = Date.now();
  };

  // Plain: the textarea's keys (Rich has them in its keymap, rich.ts)
  const onPlainKey = (e: KeyboardEvent) => {
    const a = adapter.current;
    if (!a || e.isComposing || e.keyCode === 229) return;
    if (menu && filterSlash(menu.query).length) {
      const items = filterSlash(menu.query);
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const d = e.key === "ArrowDown" ? 1 : -1;
        setMenu({ ...menu, at: (menu.at + d + items.length) % Math.max(1, items.length) });
        return;
      }
      if ((e.key === "Enter" || e.key === "Tab") && items[menu.at]) {
        e.preventDefault();
        pickSlash(items[menu.at]);
        return;
      }
      if (e.key === "Escape") { e.preventDefault(); dismissed.current = `${menu.from}/${menu.query}`; setMenu(null); return; }
    }
    const mod = (e.ctrlKey || e.metaKey) && !e.altKey;
    const k = e.key.toLowerCase();
    let done = false;
    if (mod && !e.shiftKey && k === "b") done = toggleMark(a, "**", "bold text");
    else if (mod && !e.shiftKey && k === "i") done = toggleMark(a, "*", "italic text");
    else if (mod && !e.shiftKey && k === "k") done = insertLink(a);
    else if (e.key === "Tab" && !mod && Date.now() - escAt.current > 2000) done = listIndent(a, e.shiftKey ? -1 : 1);
    if (done) e.preventDefault();
  };

  const pickSlash = (it: SlashItem) => {
    const a = adapter.current;
    if (!a || !menu) return;
    const range = { from: menu.from, to: a.getSelection().to };
    setMenu(null);
    runSlash(a, it, range, slashCtx());
  };

  const checkMenu = () => {
    const el = ta.current;
    if (!el || p.kind === "rich") return;
    const s = slashAt(el.value, el.selectionEnd ?? 0);
    if (!s || el.selectionStart !== el.selectionEnd) { setMenu(null); return; }
    if (dismissed.current === `${s.from}/${s.query}`) { setMenu(null); return; }
    dismissed.current = "";
    setMenu((m) => ({ from: s.from, query: s.query, at: m && m.from === s.from && m.query === s.query ? m.at : 0 }));
  };

  // ---------------------------------------------------------------- the editor itself

  // Plain: the textarea is the editor (not controlled: outside changes go through setText)
  useLayoutEffect(() => {
    if (useRich || !ta.current) return;
    const el = ta.current;
    el.value = props.current.value;
    const a = textareaAdapter(el);
    adapter.current = a;
    const paste = (e: ClipboardEvent) => { if (onPaste(e, a)) e.preventDefault(); };
    const drop = (e: DragEvent) => { if (onDrop(e, a)) e.preventDefault(); };
    el.addEventListener("paste", paste);
    el.addEventListener("drop", drop);
    return () => {
      el.removeEventListener("paste", paste);
      el.removeEventListener("drop", drop);
      if (adapter.current === a) adapter.current = null;
    };
  }, [useRich]);

  // Rich: CodeMirror in `host`
  useLayoutEffect(() => {
    if (!useRich || !rich || !host.current) return;
    const prev = ta.current;
    const sel = prev ? { from: prev.selectionStart, to: prev.selectionEnd } : undefined;
    const r = rich.makeRich(host.current, {
      doc: props.current.value,
      lang: props.current.lang,
      label: props.current.label,
      describedBy: `${id}-hint`,
      selection: sel && sel.to <= props.current.value.length ? sel : undefined,
      hooks: {
        onChange: (v) => props.current.onChange(v),
        onPaste,
        onDrop,
        slash: slashCtx,
      },
    });
    richView.current = r.view;
    adapter.current = r.adapter;
    if (taFocused.current) { taFocused.current = false; r.view.focus(); } // the Rich editor loaded while the owner typed
    return () => {
      if (adapter.current === r.adapter) adapter.current = null;
      richView.current = null;
      r.destroy();
    };
  }, [useRich, rich, p.lang]);

  // the text changed outside the editor: put it in (no undo step; waits for a composition).
  // A layout effect: it runs right after the render that has the value, never later with a
  // stale one (a late effect would put an old value back over newer typing, and the two
  // could then take turns without end).
  useLayoutEffect(() => {
    const a = adapter.current;
    if (a && a.getText() !== p.value) a.setText(p.value);
  }, [p.value]);

  useEffect(() => {
    if (p.apiRef) p.apiRef.current = { focus: () => adapter.current?.focus(), adapter: () => adapter.current };
  });

  const items = useMemo(() => (menu ? filterSlash(menu.query) : []), [menu?.query]);
  const menuOpen = !!menu && items.length > 0;
  const run = (fn: (a: BodyAdapter) => boolean) => () => { const a = adapter.current; if (a) { fn(a); a.focus(); } };

  return (
    <div class="we" onKeyDownCapture={onKeyCapture}>
      <div class="pe-toolbar" role="toolbar" aria-label="Formatting">
        <button type="button" class="btn btn-quiet pe-tool" aria-label="Bold" title="Bold (Ctrl+B)" onClick={run((a) => toggleMark(a, "**", "bold text"))}><b>B</b></button>
        <button type="button" class="btn btn-quiet pe-tool" aria-label="Italic" title="Italic (Ctrl+I)" onClick={run((a) => toggleMark(a, "*", "italic text"))}><i>I</i></button>
        <button type="button" class="btn btn-quiet pe-tool" aria-label="Link" title="Link (Ctrl+K)" onClick={run(insertLink)}>Link</button>
        <label class="btn btn-quiet pe-tool pe-upload" title="Upload image">
          Image
          <input ref={fileInput} type="file" accept="image/*" class="pe-file" aria-label="Image"
            onCancel={() => { filePos.current = null; }}
            onClick={(e) => { if (e.isTrusted) filePos.current = null; } /* the toolbar button: the cursor, not an old "/" place */}
            onChange={(e) => {
              const el = e.currentTarget as HTMLInputElement;
              const f = el.files?.[0];
              el.value = "";
              const a = adapter.current;
              if (!f || !a) return;
              const pos = Math.min(filePos.current ?? a.getSelection().to, a.getText().length);
              filePos.current = null;
              void uploadAt(f, pos);
            }} />
        </label>
        <button type="button" class="btn btn-quiet pe-tool" aria-label="Insert" title="Insert (type /)" onClick={toolSlash}>/</button>
      </div>
      {p.notice}
      <div class="field we-field">
        <label class="label" for={useRich ? undefined : `${id}-ta`} id={`${id}-l`}>{p.label}</label>
        {useRich ? (
          <div ref={host} class="we-rich" lang={p.lang} />
        ) : (
          <textarea
            id={`${id}-ta`} ref={ta} class="input pe-body" lang={p.lang} spellcheck aria-describedby={`${id}-hint`}
            aria-autocomplete="list" aria-expanded={menuOpen} aria-controls={menuOpen ? `${id}-slash` : undefined}
            aria-activedescendant={menuOpen ? `${id}-s${menu!.at}` : undefined}
            onInput={(e) => { props.current.onChange((e.currentTarget as HTMLTextAreaElement).value); checkMenu(); }}
            onKeyDown={onPlainKey}
            onClick={checkMenu}
            onFocus={() => { taFocused.current = true; }}
            onBlur={() => { taFocused.current = false; setMenu(null); }}
          />
        )}
        {menuOpen && (
          <ul id={`${id}-slash`} class="we-slash" role="listbox" aria-label="Insert">
            {items.map((it, i) => (
              <li id={`${id}-s${i}`} role="option" aria-selected={i === menu!.at} class={i === menu!.at ? "on" : ""}
                onMouseDown={(e) => { e.preventDefault(); pickSlash(it); }}>
                <span>{it.label}</span> <span class="muted">{it.hint}</span>
              </li>
            ))}
          </ul>
        )}
        <p class="hint" id={`${id}-hint`}>Type / to insert headings, images and more.</p>
        <Help id="body-editor">The text is Markdown. Paste or drop an image to upload it. In a list, Tab indents; press Esc, then Tab, to exit the text.</Help>
      </div>
      {uploads.length > 0 && (
        <section class="we-alts" aria-label="Alt text for new images">
          {uploads.map((u) => <AltRow key={u.n} u={u} onDone={(alt) => commitAlt(u, alt)} onDismiss={() => dropRow(u.n)} />)}
        </section>
      )}
      {link && <LinkSearch kind={link.kind} onPick={pickLink} onClose={() => { setLink(null); adapter.current?.focus(); }} />}
    </div>
  );
}

/** One new image: its alt text, asked for in place (no dialog). */
function AltRow(p: { u: Upload; onDone: (alt: string) => void; onDismiss: () => void }) {
  const id = useId();
  const [alt, setAlt] = useState(p.u.alt);
  const sugg = suggestAlt(p.u.name);
  const status = p.u.state === "uploading" ? "Uploading…" : p.u.state === "error" ? `Could not upload: ${p.u.error}` : "Uploaded. Add the alt text.";
  if (p.u.state === "error") {
    return (
      <div class="we-alt we-alt-error" role="alert">
        <span><code>{p.u.name}</code> {status}</span>
        <button type="button" class="btn btn-quiet" onClick={p.onDismiss}>Dismiss</button>
      </div>
    );
  }
  const save = (e: Event) => { e.preventDefault(); if (alt.trim()) p.onDone(alt.trim()); };
  return (
    <form class="we-alt" onSubmit={save}>
      {p.u.url ? <img src={p.u.url} alt="" width={56} height={56} /> : <span class="we-alt-noimg" aria-hidden="true" />}
      <div class="we-alt-main">
        <label class="label" for={`${id}-a`}>Alt text for {p.u.name}</label>
        <div class="row">
          <input id={`${id}-a`} class="input" value={alt} aria-describedby={`${id}-s`}
            onInput={(e) => setAlt((e.currentTarget as HTMLInputElement).value)} />
          <button type="submit" class="btn btn-navy" disabled={!alt.trim()}>Set</button>
        </div>
        <p class="hint" id={`${id}-s`} role="status">{status} Describe the image for people who cannot see it.
          {sugg && !alt && <> <button type="button" class="btn-link" onClick={() => setAlt(sugg)}>Use “{sugg}”</button></>}
        </p>
      </div>
    </form>
  );
}
