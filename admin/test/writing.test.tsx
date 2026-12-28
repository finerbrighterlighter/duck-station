// @pb
/**
 * Writing Phase 1 (docs/plans/done/2026-12-04-writing-and-tile-settings.md): the body editor
 * adapter with both editors (Rich: CodeMirror; Plain: a textarea): paste a URL, the upload
 * placeholder through later edits, the "/" menu (keyboard and screen-reader roles),
 * shortcuts, list indent, the "c" guard, the status counts (Burmese syllables as the site),
 * Undo semantics (outside changes are not in the editor's history) and composition safety.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/preact";
import { useState } from "preact/hooks";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { EditorView } from "@codemirror/view";
import { undo } from "@codemirror/commands";
import { acceptCompletion, completionStatus, currentCompletions } from "@codemirror/autocomplete";
import {
  handlePasteText, insertLink, insertPlaceholder, listIndent, minimalDiff, placeholder, replacePlaceholder,
  setImageAlt, textareaAdapter, toggleMark, type BodyAdapter,
} from "../src/writing/adapter";
import { filterSlash, runSlash, slashAt, SLASH_ITEMS, type SlashCtx } from "../src/writing/slash";
import { makeRich } from "../src/writing/rich";
import { BodyEditor, loadRich } from "../src/writing/BodyEditor";
import { countBody, countLabel } from "../src/writing/StatusLine";
import { chooseEditor, mostlyMyanmar } from "../src/writing/prefs";
import { newPostKey } from "../src/ui/Shell";
import { searchTargets } from "../src/writing/LinkSearch";
import { uploadWarnings } from "../src/screens/Publish/warnings";
import { minutes } from "@site/lib/posts";

// jsdom has no layout; CodeMirror measures text ranges
const rect = { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() {} };
(Range.prototype as any).getClientRects ??= () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] });
(Range.prototype as any).getBoundingClientRect ??= () => rect;

const wait = (ms: number) => act(() => new Promise((ok) => setTimeout(ok, ms)));
const ctx = (): SlashCtx & { calls: string[] } => {
  const calls: string[] = [];
  return { calls, pickImage: (p) => calls.push(`image@${p}`), pickLink: (k, p) => calls.push(`${k}@${p}`), needMath: () => calls.push("math") };
};

/** One editor of each kind, with `text` and the selection [from, to). */
type Made = { a: BodyAdapter; text: () => string; changes: string[]; view?: EditorView; done: () => void };
function makePlain(text: string, from = text.length, to = from): Made {
  const ta = document.createElement("textarea");
  document.body.append(ta);
  ta.value = text;
  const changes: string[] = [];
  ta.addEventListener("input", () => changes.push(ta.value));
  const a = textareaAdapter(ta);
  ta.setSelectionRange(from, to);
  return { a, text: () => ta.value, changes, done: () => ta.remove() };
}
function makeRichEd(text: string, from = text.length, to = from): Made {
  const host = document.createElement("div");
  document.body.append(host);
  const changes: string[] = [];
  const r = makeRich(host, {
    doc: text, label: "Body (Markdown)", selection: { from, to },
    hooks: { onChange: (v) => changes.push(v), onPaste: () => false, onDrop: () => false, slash: () => ctx() },
  });
  return { a: r.adapter, text: () => r.adapter.getText(), changes, view: r.view, done: () => { r.destroy(); host.remove(); } };
}
const KINDS: [string, typeof makePlain][] = [["Plain", makePlain], ["Rich", makeRichEd]];

afterEach(() => { cleanup(); vi.restoreAllMocks(); document.body.innerHTML = ""; });

describe.each(KINDS)("adapter: %s", (_name, make) => {
  test("bold and italic wrap, and take the marks off again", () => {
    const e = make("make this bold", 10, 14);
    toggleMark(e.a, "**", "bold text");
    expect(e.text()).toBe("make this **bold**");
    expect(e.a.getSelection()).toEqual({ from: 12, to: 16 });
    toggleMark(e.a, "**", "bold text");
    expect(e.text()).toBe("make this bold");
    const i = make("x", 1);
    toggleMark(i.a, "*", "italic text");
    expect(i.text()).toBe("x*italic text*");
    // italic inside bold does not take a star of the bold mark
    const b = make("a **word** b", 4, 8);
    toggleMark(b.a, "*", "i");
    expect(b.text()).toBe("a ***word*** b");
  });

  test("Ctrl+K: [text](https://) with the address selected", () => {
    const e = make("see the docs", 8, 12);
    insertLink(e.a);
    expect(e.text()).toBe("see the [docs](https://)");
    const s = e.a.getSelection();
    expect(e.text().slice(s.from, s.to)).toBe("https://");
  });

  test("Tab / Shift+Tab indent list items only", () => {
    const e = make("- one\n- two\n- three", 8);
    expect(listIndent(e.a, 1)).toBe(true);
    expect(e.text()).toBe("- one\n  - two\n- three");
    expect(listIndent(e.a, -1)).toBe(true);
    expect(e.text()).toBe("- one\n- two\n- three");
    const o = make("1. a\n2. b", 0, 9);
    listIndent(o.a, 1);
    expect(o.text()).toBe("   1. a\n   2. b");
    const p = make("plain text", 3);
    expect(listIndent(p.a, 1)).toBe(false); // Tab leaves the editor
    expect(p.text()).toBe("plain text");
  });

  test("paste a URL over selected text: [text](url); on an empty line: a link; else as is", () => {
    const e = make("read the paper today", 9, 14);
    expect(handlePasteText(e.a, "https://doi.org/10.1/x")).toBe(true);
    expect(e.text()).toBe("read the [paper](https://doi.org/10.1/x) today");
    const l = make("first\n\n", 7);
    expect(handlePasteText(l.a, " https://htunteza.com/posts/a/ ", { title: () => "A post" })).toBe(true);
    expect(l.text()).toBe("first\n\n[A post](https://htunteza.com/posts/a/)");
    const m = make("in the middle of text", 6);
    expect(handlePasteText(m.a, "https://x.y/")).toBe(false); // the browser pastes it as it is
    const plain = make("word", 0, 4);
    expect(handlePasteText(plain.a, "https://x.y/", { plain: true })).toBe(false); // Ctrl+Shift+V
  });

  test("U+200B is stripped on paste only", () => {
    const e = make("", 0);
    expect(handlePasteText(e.a, "မြန်​မာ")).toBe(true);
    expect(e.text()).toBe("မြန်မာ");
    // typing (the iOS Myanmar keyboard's placeholder U+200B + U+1031) is never touched
    e.a.replaceRange(e.text().length, e.text().length, "​ေ");
    expect(e.text()).toBe("မြန်မာ​ေ");
  });

  test("an upload placeholder survives 20 edits and becomes the image where it now is", () => {
    const e = make("para one\n\npara two", 9);
    insertPlaceholder(e.a, 9, 7);
    expect(e.text()).toBe(`para one\n\n${placeholder(7)}\n\npara two`); // a paragraph of its own
    for (let i = 0; i < 20; i++) {
      const t = e.text();
      if (i % 3 === 0) e.a.replaceRange(0, 0, `${i} `); // before it
      else if (i % 3 === 1) e.a.replaceRange(t.length, t.length, ` ${i}`); // after it
      else e.a.replaceRange(0, 2, ""); // a deletion before it
    }
    const before = e.text().indexOf(placeholder(7));
    expect(before).toBeGreaterThan(0);
    expect(replacePlaceholder(e.a, 7, "![A duck](duck_x1.webp)")).toBe(true);
    expect(e.text().indexOf("![A duck](duck_x1.webp)")).toBe(before);
    expect(setImageAlt(e.a, "duck_x1.webp", "Two ducks")).toBe(true);
    expect(e.text()).toContain("![Two ducks](duck_x1.webp)");
  });

  test("an upload that ends while the owner types elsewhere keeps the cursor there", () => {
    const e = make("intro\n\nmore", 5);
    insertPlaceholder(e.a, 5, 4);
    const t = e.text();
    e.a.replaceRange(t.length, t.length, " typing"); // the cursor is now at the end, after the placeholder
    const end = e.text().length;
    replacePlaceholder(e.a, 4, "![x](a_long_stored_name.webp)");
    const shift = "![x](a_long_stored_name.webp)".length - placeholder(4).length;
    expect(e.a.getSelection()).toEqual({ from: end + shift, to: end + shift });
    setImageAlt(e.a, "a_long_stored_name.webp", "A longer alt");
    expect(e.a.getSelection().to).toBe(e.text().length);
  });

  test("a failed upload removes the placeholder and its line", () => {
    const e = make("a\n\nb", 2);
    insertPlaceholder(e.a, 2, 3);
    expect(e.text()).toBe(`a\n\n${placeholder(3)}\n\nb`);
    replacePlaceholder(e.a, 3, "");
    expect(e.text()).toBe("a\n\nb");
    expect(replacePlaceholder(e.a, 99, "x")).toBe(false); // deleted by the owner: not inserted
  });

  test("the '/' menu items insert the site's blocks", () => {
    const e = make("/tab", 4);
    const s = slashAt(e.text(), 4)!;
    expect(s).toEqual({ from: 0, query: "tab" });
    const c = ctx();
    runSlash(e.a, filterSlash("tab")[0], { from: s.from, to: 4 }, c);
    expect(e.text()).toBe("| Column | Column |\n| --- | --- |\n| Cell | Cell |");
    const m = make("x\n/", 3);
    runSlash(m.a, SLASH_ITEMS.find((i) => i.id === "math")!, { from: 2, to: 3 }, c);
    expect(m.text()).toBe("x\n$$\nx^2\n$$");
    expect(c.calls).toContain("math");
    const w = make("/work", 5);
    runSlash(w.a, SLASH_ITEMS.find((i) => i.id === "work")!, { from: 0, to: 5 }, c);
    expect(w.text()).toBe("");
    expect(c.calls).toContain("works@0");
  });

  test("an outside change is a minimal diff and waits while an input method composes", async () => {
    const e = make("hello world", 11);
    const kick = () => {
      if (e.view) { (e.view as any).inputState.composing = -1; e.view.dispatch({}); }
      else { (document.querySelector("textarea") as HTMLTextAreaElement).dispatchEvent(new Event("compositionend")); }
    };
    if (e.view) (e.view as any).inputState.composing = 1;
    else (document.querySelector("textarea") as HTMLTextAreaElement).dispatchEvent(new Event("compositionstart"));
    expect(e.a.composing()).toBe(true);
    e.a.setText("hello there world");
    expect(e.text()).toBe("hello world"); // nothing changes under the composition
    // the composition goes on at the end: its text stays, the outside change goes in around it
    if (e.view) e.view.dispatch({ changes: { from: 11, insert: "!!" } });
    else { const ta = document.querySelector("textarea") as HTMLTextAreaElement; ta.value += "!!"; }
    kick();
    await waitFor(() => expect(e.text()).toBe("hello there world!!"));
  });
});

describe("Rich: CodeMirror history and keys", () => {
  test("an outside change (server Undo, restore) is not in the editor's undo history", () => {
    const e = makeRichEd("one", 3);
    e.a.replaceRange(3, 3, " two"); // a user edit
    e.a.setText("zero one two"); // an outside change
    expect(e.changes).toEqual(["one two"]); // the outside change is not reported back
    undo(e.view!);
    expect(e.text()).toBe("zero one"); // the user's edit goes; the outside change stays
  });

  test("Ctrl+B, Ctrl+I and Ctrl+K run in the editor", () => {
    const e = makeRichEd("make this bold", 10, 14);
    const key = (k: string) => e.view!.contentDOM.dispatchEvent(new KeyboardEvent("keydown", { key: k, keyCode: k.toUpperCase().charCodeAt(0), ctrlKey: true, bubbles: true, cancelable: true }));
    key("b");
    expect(e.text()).toBe("make this **bold**");
    key("i");
    expect(e.text()).toBe("make this ***bold***");
    const l = makeRichEd("link me", 5, 7);
    l.view!.contentDOM.dispatchEvent(new KeyboardEvent("keydown", { key: "k", keyCode: 75, ctrlKey: true, bubbles: true, cancelable: true }));
    expect(l.text()).toBe("link [me](https://)");
  });

  test("Tab indents in a list; Escape then Tab leaves it alone (focus moves)", () => {
    const e = makeRichEd("- a\n- b", 7);
    const tab = () => e.view!.contentDOM.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", keyCode: 9, bubbles: true, cancelable: true }));
    tab();
    expect(e.text()).toBe("- a\n  - b");
    e.view!.contentDOM.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", keyCode: 27, bubbles: true, cancelable: true }));
    tab();
    expect(e.text()).toBe("- a\n  - b");
  });

  test("the '/' menu: autocomplete with listbox and option roles; Enter picks", async () => {
    const e = makeRichEd("", 0);
    e.view!.dispatch({ changes: { from: 0, insert: "/he" }, selection: { anchor: 3 }, userEvent: "input.type" });
    await waitFor(() => expect(completionStatus(e.view!.state)).toBe("active"), { timeout: 2000 });
    expect(currentCompletions(e.view!.state)[0].label).toBe("Heading");
    await waitFor(() => expect(document.querySelector(".cm-tooltip-autocomplete ul[role=listbox]")).toBeTruthy());
    expect(document.querySelectorAll(".cm-tooltip-autocomplete li[role=option]").length).toBeGreaterThan(0);
    expect(e.view!.contentDOM.getAttribute("aria-autocomplete")).toBe("list");
    expect(e.view!.contentDOM.getAttribute("aria-controls")).toBeTruthy();
    await waitFor(() => expect(acceptCompletion(e.view!)).toBe(true));
    expect(e.text()).toBe("## Heading");
  });
});

describe("BodyEditor (both kinds)", () => {
  function Host(p: { kind: "rich" | "plain"; upload: (f: File) => Promise<string>; start?: string }) {
    const [v, setV] = useState(p.start ?? "");
    return <><BodyEditor value={v} onChange={setV} kind={p.kind} label="Body (Markdown)" upload={p.upload} onMath={() => {}} /><output data-testid="v">{v}</output></>;
  }
  const value = () => screen.getByTestId("v").textContent!;
  const png = (name = "duck pond.png") => new File([new Uint8Array([137, 80, 78, 71])], name, { type: "image/png" });

  beforeAll(async () => { await loadRich(); });

  test.each(["plain", "rich"] as const)("%s: a dropped image is a placeholder through 20 edits, then the image with its alt", async (kind) => {
    let finish!: (s: string) => void;
    const upload = vi.fn(() => new Promise<string>((ok) => { finish = ok; }));
    render(<Host kind={kind} upload={upload} start={"Intro.\n\nEnd."} />);
    const target = kind === "rich"
      ? await waitFor(() => document.querySelector(".cm-content") as HTMLElement)
      : screen.getByLabelText("Body (Markdown)");
    const file = png();
    const dt = { files: [file], getData: () => "", types: ["Files"] };
    fireEvent.drop(target, { dataTransfer: dt, clientX: 0, clientY: 0 });
    await waitFor(() => expect(value()).toMatch(/!\[Uploading…\]\(pending-\d+\)/));
    // the alt text, typed while it uploads
    fireEvent.input(screen.getByLabelText("Alt text for duck pond.png"), { target: { value: "A duck pond" } });
    fireEvent.submit(screen.getByLabelText("Alt text for duck pond.png").closest("form")!);
    // 20 edits around it
    const ed = (document.querySelector(".cm-editor") ? EditorView.findFromDOM(document.querySelector(".cm-editor") as HTMLElement) : null);
    for (let i = 0; i < 20; i++) {
      if (ed) ed.dispatch({ changes: { from: 0, insert: "x" } });
      else { const ta = target as HTMLTextAreaElement; ta.value = "x" + ta.value; fireEvent.input(ta); }
    }
    await act(async () => { finish("duck_pond_ab12.webp"); await Promise.resolve(); });
    await waitFor(() => expect(value()).toContain("![A duck pond](duck_pond_ab12.webp)"));
    expect(value()).not.toContain("pending-");
    expect(value().startsWith("x".repeat(20))).toBe(true);
    expect(screen.queryByLabelText("Alt text for duck pond.png")).toBeNull();
  });

  test.each(["plain", "rich"] as const)("%s: a failed upload removes its placeholder", async (kind) => {
    const upload = vi.fn(async () => { throw new Error("offline"); });
    render(<Host kind={kind} upload={upload} start="Text" />);
    await waitFor(() => expect(kind === "plain" || !!document.querySelector(".cm-content")).toBe(true));
    await act(async () => { fireEvent.change(screen.getByLabelText("Image"), { target: { files: [png("x.png")] } }); });
    await waitFor(() => expect(screen.getByText(/Could not upload: offline/)).toBeTruthy());
    expect(value()).toBe("Text");
  });

  test.each(["plain", "rich"] as const)("%s: paste a URL over a selection", async (kind) => {
    render(<Host kind={kind} upload={vi.fn()} start="read this now" />);
    let target: HTMLElement;
    if (kind === "rich") {
      target = await waitFor(() => document.querySelector(".cm-content") as HTMLElement);
      EditorView.findFromDOM(document.querySelector(".cm-editor") as HTMLElement)!.dispatch({ selection: { anchor: 5, head: 9 } });
    } else {
      target = screen.getByLabelText("Body (Markdown)");
      (target as HTMLTextAreaElement).setSelectionRange(5, 9);
    }
    fireEvent.paste(target, { clipboardData: { getData: (t: string) => (t === "text/plain" ? "https://example.org/" : ""), files: [] } });
    await waitFor(() => expect(value()).toBe("read [this](https://example.org/) now"));
  });

  test("Plain: the '/' menu is a listbox under the text; arrows move, Enter picks, Escape closes", async () => {
    render(<Host kind="plain" upload={vi.fn()} />);
    const ta = screen.getByLabelText("Body (Markdown)") as HTMLTextAreaElement;
    ta.value = "/";
    ta.setSelectionRange(1, 1);
    fireEvent.input(ta);
    const box = await screen.findByRole("listbox", { name: "Insert" });
    expect(ta.getAttribute("aria-expanded")).toBe("true");
    expect(ta.getAttribute("aria-controls")).toBe(box.id);
    expect(screen.getAllByRole("option").length).toBe(SLASH_ITEMS.length);
    expect(ta.getAttribute("aria-activedescendant")).toBe(screen.getAllByRole("option")[0].id);
    fireEvent.keyDown(ta, { key: "ArrowDown" });
    expect(screen.getAllByRole("option")[1].getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(ta, { key: "Escape" });
    expect(screen.queryByRole("listbox")).toBeNull();
    ta.value = "/pul";
    ta.setSelectionRange(4, 4);
    fireEvent.input(ta);
    await screen.findByRole("listbox");
    fireEvent.keyDown(ta, { key: "Enter" });
    expect(value()).toBe(":::pull\nQuote\n:::");
    expect(ta.value.slice(ta.selectionStart, ta.selectionEnd)).toBe("Quote");
  });

  test("Plain: a '/' line that matches no item leaves the arrow keys alone", async () => {
    render(<Host kind="plain" upload={vi.fn()} />);
    const ta = screen.getByLabelText("Body (Markdown)") as HTMLTextAreaElement;
    ta.value = "/usr";
    ta.setSelectionRange(4, 4);
    fireEvent.input(ta);
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(fireEvent.keyDown(ta, { key: "ArrowUp" })).toBe(true); // not prevented
  });

  test("a new upload number is above every pending-N already in the text", async () => {
    let finish!: (s: string) => void;
    const upload = vi.fn(() => new Promise<string>((ok) => { finish = ok; }));
    render(<Host kind="plain" upload={upload} start={"![Uploading…](pending-41)\n\nText"} />);
    const ta = screen.getByLabelText("Body (Markdown)") as HTMLTextAreaElement;
    ta.setSelectionRange(ta.value.length, ta.value.length);
    await act(async () => { fireEvent.change(screen.getByLabelText("Image"), { target: { files: [png("y.png")] } }); });
    expect(value()).toMatch(/pending-4[2-9]|pending-\d{3,}/);
    await act(async () => { finish("y_1.webp"); await Promise.resolve(); });
    await waitFor(() => expect(value()).toBe("![Uploading…](pending-41)\n\nText\n\n![](y_1.webp)"));
  });

  test("Plain: Ctrl+B / Ctrl+K / Tab in a list; Escape then Tab does not indent", async () => {
    render(<Host kind="plain" upload={vi.fn()} start={"- a\n- b"} />);
    const ta = screen.getByLabelText("Body (Markdown)") as HTMLTextAreaElement;
    ta.setSelectionRange(7, 7);
    fireEvent.keyDown(ta, { key: "Tab" });
    expect(value()).toBe("- a\n  - b");
    fireEvent.keyDown(ta, { key: "Escape" });
    fireEvent.keyDown(ta, { key: "Tab" });
    expect(value()).toBe("- a\n  - b");
    ta.setSelectionRange(0, 3);
    fireEvent.keyDown(ta, { key: "b", ctrlKey: true });
    expect(value()).toBe("**- a**\n  - b");
  });

  test("an outside value goes into the editor (Rich)", async () => {
    function Outer() {
      const [v, setV] = useState("first");
      return <><button onClick={() => setV("first and second")}>Restore</button><BodyEditor value={v} onChange={setV} kind="rich" label="Body (Markdown)" upload={vi.fn()} onMath={() => {}} /></>;
    }
    render(<Outer />);
    await waitFor(() => expect(document.querySelector(".cm-content")?.textContent).toBe("first"));
    fireEvent.click(screen.getByRole("button", { name: "Restore" }));
    await waitFor(() => expect(document.querySelector(".cm-content")?.textContent).toBe("first and second"));
  });
});

describe("helpers", () => {
  test("minimalDiff", () => {
    expect(minimalDiff("abc", "abc")).toBeNull();
    expect(minimalDiff("hello world", "hello there world")).toEqual({ from: 6, to: 6, insert: "there " });
  });

  test("status counts: words, Burmese syllables, the site's reading time", () => {
    const en = "One two three.";
    expect(countBody(en)).toMatchObject({ words: 3, syllables: 0, minutes: minutes(en) });
    expect(countLabel(countBody(en))).toBe("3 words · 1 min");
    const my = "မြန်မာစာ ရေးကြသည်။ ".repeat(80);
    const c = countBody(my);
    expect(c.syllables).toBe(6 * 80); // မြန် မာ စာ ရေး ကြ သည်: the line-break rule
    expect(c.minutes).toBe(minutes(my)); // the post page shows the same number
    expect(c.minutes).toBe(2); // 480 syllables at 300 a minute
    expect(countLabel(c)).toBe("480 syllables · 2 min");
  });

  test("Automatic editor: Plain for Burmese on touch devices only", () => {
    expect(chooseEditor("auto", true, true)).toBe("plain");
    expect(chooseEditor("auto", true, false)).toBe("rich");
    expect(chooseEditor("auto", false, true)).toBe("rich");
    expect(chooseEditor("rich", true, true)).toBe("rich");
    expect(chooseEditor("plain", false, false)).toBe("plain");
    expect(mostlyMyanmar("မြန်မာစာ with a few words")).toBe(false);
    expect(mostlyMyanmar("မြန်မာစာ ရေးကြသည် OK")).toBe(true);
  });

  test('"c": a new post, except in fields, the Rich editor, dialogs, with modifiers or while composing', () => {
    const ev = (target: EventTarget, o: KeyboardEventInit = {}) => {
      const e = new KeyboardEvent("keydown", { key: "c", bubbles: true, ...o });
      Object.defineProperty(e, "target", { value: target });
      return e;
    };
    const div = document.createElement("div");
    document.body.append(div);
    expect(newPostKey(ev(div))).toBe(true);
    expect(newPostKey(ev(div, { ctrlKey: true }))).toBe(false);
    expect(newPostKey(ev(div, { isComposing: true }))).toBe(false);
    for (const tag of ["input", "textarea", "select"]) {
      const el = document.createElement(tag);
      document.body.append(el);
      expect(newPostKey(ev(el))).toBe(false);
    }
    const ce = document.createElement("div");
    ce.setAttribute("contenteditable", "true");
    const inner = document.createElement("span");
    ce.append(inner);
    document.body.append(ce);
    expect(newPostKey(ev(inner))).toBe(false);
    const dlg = document.createElement("div");
    dlg.setAttribute("aria-modal", "true");
    document.body.append(dlg);
    expect(newPostKey(ev(div))).toBe(false);
  });

  test("Link a work: fuzzy search by title, DOI or PubMed ID", () => {
    const all = [
      { title: "Dengue in Bangkok", url: "/works/dengue/", extra: "10.1/dg 123456" },
      { title: "Malaria maps", url: "/works/malaria/", extra: "10.2/mm" },
    ];
    expect(searchTargets(all, "deng")[0].url).toBe("/works/dengue/");
    expect(searchTargets(all, "mlr")[0].url).toBe("/works/malaria/");
    expect(searchTargets(all, "123456")[0].url).toBe("/works/dengue/");
    expect(searchTargets(all, "zzz")).toEqual([]);
  });

  test("Publish warns about running uploads and unfinished placeholders", () => {
    expect(uploadWarnings([], 1)).toEqual(["An image is still uploading in a post. Wait for it, then publish."]);
    expect(uploadWarnings([{ id: "a", title: "Ducks", body: "x\n![Uploading…](pending-3)\n" } as any])[0]).toMatch(/Post “Ducks”: an image upload did not finish/);
    expect(uploadWarnings([{ id: "b", title: "Fine", body: "![a](b.webp)" } as any])).toEqual([]);
  });
});
