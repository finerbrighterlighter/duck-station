/**
 * The "/" menu (Writing Phase 1): on an empty line, "/" opens a short menu of the site's
 * real blocks (web/src/lib/markdown.ts). Rich shows it with @codemirror/autocomplete
 * (rich.ts), Plain with a listbox under the toolbar (BodyEditor.tsx); both run the same items.
 *
 *   slashAt(text, cursor)      the "/query" being typed on an empty line, or null
 *   filterSlash(query)         the items that match, best first
 *   runSlash(a, item, range, ctx)  replace "/query" with the block (or start the item's action)
 */
import type { BodyAdapter, Range } from "./adapter";

export type SlashCtx = {
  /** pick an image file and upload it at `pos` */
  pickImage: (pos: number) => void;
  /** search works or posts, then insert a link at `pos` */
  pickLink: (kind: "works" | "posts", pos: number) => void;
  /** the post needs the math styles (Math block) */
  needMath: () => void;
};

export type SlashItem = {
  id: string;
  label: string;
  hint: string;
  keywords: string;
  /** a block: its text and the part to select (offsets in the text) */
  block?: { text: string; sel?: [number, number] };
  action?: (ctx: SlashCtx, pos: number) => void;
};

const sel = (text: string, part: string): { text: string; sel: [number, number] } => {
  const i = text.indexOf(part);
  return { text, sel: [i, i + part.length] };
};

export const SLASH_ITEMS: SlashItem[] = [
  { id: "heading", label: "Heading", hint: "## Section title", keywords: "heading title h2 section", block: sel("## Heading", "Heading") },
  { id: "image", label: "Image", hint: "Upload an image", keywords: "image picture photo upload", action: (c, p) => c.pickImage(p) },
  { id: "gallery", label: "Gallery", hint: "All the post's images in a grid", keywords: "gallery grid photos", block: { text: ':::gallery{match="*"}\n:::' } },
  { id: "figure", label: "Figure", hint: "Numbered figure with a caption", keywords: "figure caption numbered", block: sel(':::figure{num="1" src="image.webp"}\nCaption\n:::', "image.webp") },
  { id: "pull", label: "Pull quote", hint: "Navy pull quote", keywords: "pull quote quotation", block: sel(":::pull\nQuote\n:::", "Quote") },
  { id: "math", label: "Math block", hint: "$$ formula $$", keywords: "math formula equation latex katex", block: sel("$$\nx^2\n$$", "x^2") },
  { id: "mermaid", label: "Mermaid", hint: "Diagram from text", keywords: "mermaid diagram chart flow", block: sel("```mermaid\nflowchart LR\n  A --> B\n```", "A --> B") },
  { id: "table", label: "Table", hint: "Two columns", keywords: "table columns rows grid", block: sel("| Column | Column |\n| --- | --- |\n| Cell | Cell |", "Column") },
  { id: "youtube", label: "YouTube", hint: "Video link with a thumbnail", keywords: "youtube video", block: sel('::youtube{id="VIDEO_ID"}', "VIDEO_ID") },
  { id: "work", label: "Link a work", hint: "Search your works", keywords: "work paper cite citation publication link", action: (c, p) => c.pickLink("works", p) },
  { id: "post", label: "Link a post", hint: "Search your posts", keywords: "post essay link article", action: (c, p) => c.pickLink("posts", p) },
];

/** The "/query" typed on an otherwise empty line, ending at the cursor. */
export function slashAt(text: string, cursor: number): { from: number; query: string } | null {
  const lineStart = text.lastIndexOf("\n", cursor - 1) + 1;
  const nl = text.indexOf("\n", cursor);
  const lineEnd = nl < 0 ? text.length : nl;
  if (text.slice(cursor, lineEnd).trim()) return null;
  const m = /^\/([\p{L}\p{N} ]{0,20})$/u.exec(text.slice(lineStart, cursor));
  return m ? { from: lineStart, query: m[1] } : null;
}

/** Items for `query`: label prefix first, then a word of the label or a keyword. */
export function filterSlash(query: string): SlashItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return SLASH_ITEMS;
  const score = (it: SlashItem) => {
    const l = it.label.toLowerCase();
    if (l.startsWith(q)) return 3;
    if (l.split(" ").some((w) => w.startsWith(q))) return 2;
    if (it.keywords.split(" ").some((w) => w.startsWith(q))) return 1;
    return 0;
  };
  return SLASH_ITEMS.map((it) => ({ it, s: score(it) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).map((x) => x.it);
}

/** Run an item: "/query" (`range`) becomes the block, or goes and the item's action starts there. */
export function runSlash(a: BodyAdapter, item: SlashItem, range: Range, ctx: SlashCtx): void {
  if (item.action) {
    a.replaceRange(range.from, range.to, "");
    item.action(ctx, range.from);
    return;
  }
  const b = item.block!;
  const t = a.getText();
  const tail = t.slice(range.to).startsWith("\n") || range.to === t.length ? "" : "\n";
  const s = b.sel ?? [b.text.length, b.text.length];
  a.replaceRange(range.from, range.to, b.text + tail, { from: range.from + s[0], to: range.from + s[1] });
  if (item.id === "math") ctx.needMath();
}

/** The toolbar's "/" button: a "/" on an empty line at the cursor (a new line when the line has text). */
export function startSlash(a: BodyAdapter): void {
  const t = a.getText();
  const { to } = a.getSelection();
  const lineStart = t.lastIndexOf("\n", to - 1) + 1;
  const nl = t.indexOf("\n", to);
  const lineEnd = nl < 0 ? t.length : nl;
  if (!t.slice(lineStart, lineEnd).trim()) a.replaceRange(lineStart, lineEnd, "/");
  else a.replaceRange(lineEnd, lineEnd, "\n\n/");
}

/** Fuzzy match: every character of `q` in order in `text`; a lower score is better (-1: no match). */
export function fuzzyScore(text: string, q: string): number {
  const t = text.toLowerCase();
  const s = q.toLowerCase().trim();
  if (!s) return 0;
  const at = t.indexOf(s);
  if (at >= 0) return at === 0 ? 0 : 1 + at / 1000;
  let i = 0;
  let gaps = 0;
  let last = -1;
  for (const ch of s) {
    if (ch === " ") continue;
    const k = t.indexOf(ch, i);
    if (k < 0) return -1;
    if (last >= 0) gaps += k - last - 1;
    last = k;
    i = k + 1;
  }
  return 10 + gaps;
}
