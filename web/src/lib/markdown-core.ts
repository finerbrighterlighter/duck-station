/**
 * Markdown renderer for post and page bodies (Task 7; Task 8 pages use it too).
 *
 *   render(body, { math, images }) -> HTML string
 *   renderWithToc(body, opts)      -> { html, headings }   (h2/h3 ids for the post TOC)
 *
 * Syntax: CommonMark + GFM (tables, strikethrough, autolinks) + remark-directive,
 * with these directives:
 *
 *   :::gallery{match="glob" page="..."}  ::: -> <figure class="gallery"> of matching images
 *   :::figure{num="1" src="a.png"} caption ::: -> <figure id="figure-1"> + "Figure 1." caption
 *   ::figure{src="a.jpg" caption="c"}          -> same, caption from the attribute
 *   ![alt](a.jpg "c") alone in a paragraph     -> <figure class="post-figure">, alt kept, caption "c"
 *   ::youtube{id="ID"}                         -> thumbnail link to YouTube (CSP: no frames)
 *   :::opening ... :::  /  :opening[...]       -> opening words
 *   :::pull ... :::                            -> navy pull quote
 *   ---                                        -> visible "~" section break
 *
 * `images` maps the names the author wrote (original file names, e.g. "bds_convo (1).JPG")
 * to public hrefs. Gallery globs match those names, case-insensitive, with `*`, `?`
 * and `{a,b}` (Hugo Resources.Match rules). Markdown images whose url is a key are
 * rewritten too.
 *
 * This file is the renderer without KaTeX; `markdown.ts` adds it (the site and most callers
 * import that). Math (`$...$`, `$$...$$`) renders to KaTeX HTML at build time only when `math` is
 * true; the page then links /vendor/katex/katex.min.css. Raw HTML in a body passes
 * through (the owner writes the bodies).
 *
 * A directive name the renderer does not know (for example "Note:this" in prose)
 * goes back to its source text: nothing is dropped silently.
 */
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import remarkDirective from "remark-directive";
import remarkMath from "remark-math";
import remarkRehype from "remark-rehype";
import rehypeStringify from "rehype-stringify";
import { globToRegExp } from "./glob";

export { globToRegExp };

export interface RenderOptions {
  math?: boolean;
  images?: Record<string, string>;
  /** The rehype-katex plugin. markdown.ts always passes it; the admin passes it only
   *  after it loads (a preview with math), so katex stays out of the other screens. */
  katex?: unknown;
}

export interface Heading {
  depth: 2 | 3;
  id: string;
  text: string;
}

type Node = { type: string; [k: string]: any };

// ------------------------------------------------------------------ helpers

/** Heading id from its text, as hugo_between post_toc.js (Unicode letters kept). */
export function slugify(text: string): string {
  return (
    text
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^\p{L}\p{M}\p{N}]+/gu, "-")
      .replace(/^-+|-+$/g, "") || "section"
  );
}

/** "bds_convo (1).JPG" -> "bds convo (1)" (a plain label when nothing better exists). */
function labelFromName(name: string): string {
  return name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
}

function textOf(node: Node): string {
  if (node.type === "text" || node.type === "inlineCode") return node.value ?? "";
  return (node.children ?? []).map(textOf).join(" ");
}

function hText(node: Node): string {
  if (node.type === "text") return node.value ?? "";
  return (node.children ?? []).map(hText).join("");
}

const el = (tagName: string, properties: Record<string, any>, children: Node[] = []): Node => ({
  type: "element", tagName, properties, children,
});

// ------------------------------------------------------------------ remark: directives

function remarkHtb(opts: RenderOptions, source: string) {
  const images = opts.images ?? {};
  const names = Object.keys(images);
  const lookup = (src: string): string | undefined => {
    if (images[src]) return images[src];
    const k = names.find((n) => n.toLowerCase() === src.toLowerCase());
    return k ? images[k] : undefined;
  };

  const original = (node: Node): string =>
    node.position ? source.slice(node.position.start.offset, node.position.end.offset) : "";

  const figure = (node: Node, num: string | undefined, src: string, caption: Node[]): void => {
    const href = lookup(src) ?? src;
    const id = num ? `figure-${num}` : undefined;
    const capId = num ? `figure-${num}-caption` : undefined;
    node.data = {
      hName: "figure",
      hProperties: { className: ["post-figure"], id, "aria-labelledby": capId },
    };
    const label: Node[] = num
      ? [{ type: "strong", data: { hProperties: { className: ["figure-label"] } }, children: [{ type: "text", value: `Figure ${num}.` }] }, { type: "text", value: " " }]
      : [];
    node.children = [
      { type: "image", url: href, alt: "", data: { hProperties: { loading: "lazy", decoding: "async" } } },
      ...(label.length || caption.length
        ? [{ type: "figcaption", data: { hName: "figcaption", hProperties: { id: capId } }, children: [...label, ...caption] }]
        : []),
    ];
  };

  function visit(node: Node, parent: Node | null, index: number): void {
    if (node.type === "image" && node.url && lookup(node.url)) node.url = lookup(node.url);

    // ![alt](src "caption") alone in its paragraph: the title is the caption, the alt stays
    const only = node.type === "paragraph" && node.children?.length === 1 ? node.children[0] : null;
    if (only?.type === "image" && only.title) {
      node.data = { hName: "figure", hProperties: { className: ["post-figure"] } };
      node.children = [
        { type: "image", url: lookup(only.url) ?? only.url, alt: only.alt ?? "", data: { hProperties: { loading: "lazy", decoding: "async" } } },
        { type: "figcaption", data: { hName: "figcaption" }, children: [{ type: "text", value: only.title }] },
      ];
      return;
    }

    if (node.type === "textDirective" || node.type === "leafDirective" || node.type === "containerDirective") {
      const a: Record<string, string> = node.attributes ?? {};
      const name = node.name;
      const kind = node.type;

      if (name === "gallery" && kind !== "textDirective") {
        const re = globToRegExp(a.match || "*");
        const hits = names.filter((n) => re.test(n));
        node.data = {
          hName: "figure",
          hProperties: { className: ["gallery"] },
          hChildren: hits.map((n) =>
            el("a", { href: images[n] }, [
              el("img", { src: images[n], alt: labelFromName(n), loading: "lazy", decoding: "async" }),
            ])),
        };
        node.children = [];
        return;
      }
      if (name === "figure" && kind !== "textDirective") {
        let caption: Node[] = [];
        if (kind === "containerDirective") {
          // caption = the phrasing content of the inner paragraphs
          caption = (node.children ?? []).flatMap((c: Node, i: number) =>
            c.type === "paragraph" ? [...(i ? [{ type: "text", value: " " }] : []), ...c.children] : [c]);
        } else if (a.caption) {
          caption = [{ type: "text", value: a.caption }];
        }
        caption.forEach((c, i) => visit(c, null, i));
        figure(node, a.num, a.src ?? "", caption);
        return;
      }
      if (name === "youtube" && kind === "leafDirective" && a.id) {
        const id = encodeURIComponent(a.id);
        node.data = {
          hName: "figure",
          hProperties: { className: ["youtube"] },
          hChildren: [
            el("a", { href: `https://www.youtube.com/watch?v=${id}`, rel: "noopener" }, [
              el("img", { src: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, alt: "", loading: "lazy", width: 480, height: 360 }),
              el("span", { className: ["yt-label"] }, [{ type: "text", value: "Watch the video on YouTube" }]),
            ]),
          ],
        };
        node.children = [];
        return;
      }
      if (name === "opening" && kind === "containerDirective") {
        node.data = { hName: "div", hProperties: { className: ["opening"] } };
      } else if (name === "opening" && kind === "textDirective") {
        node.data = { hName: "span", hProperties: { className: ["opening-words"] } };
      } else if (name === "pull" && kind === "containerDirective") {
        node.data = { hName: "div", hProperties: { className: ["pull"] } };
      } else if (parent) {
        // unknown: give the author's text back
        const text = original(node);
        parent.children[index] = kind === "textDirective"
          ? { type: "text", value: text }
          : { type: "paragraph", children: [{ type: "text", value: text }] };
        return;
      }
    }
    (node.children ?? []).forEach((c: Node, i: number) => visit(c, node, i));
  }

  return (tree: Node) => visit(tree, null, 0);
}

// ------------------------------------------------------------------ rehype: headings, breaks

function rehypeHtb(headings: Heading[]) {
  return (tree: Node) => {
    const used = new Set<string>();
    const walk = (node: Node, parent: Node | null, index: number) => {
      if (node.type === "element") {
        if (node.tagName === "h1") node.tagName = "h2"; // the page title is the only h1
        if (node.tagName === "h2" || node.tagName === "h3") {
          const text = hText(node).trim();
          let id = node.properties?.id || slugify(text);
          const base = id;
          for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
          used.add(id);
          node.properties = { ...node.properties, id };
          if (text) headings.push({ depth: node.tagName === "h2" ? 2 : 3, id, text });
        }
        if (node.tagName === "hr" && parent) {
          parent.children[index] = el("div", { className: ["break"], role: "separator" }, [
            el("span", { ariaHidden: "true" }, [{ type: "text", value: "~" }]),
          ]);
          return;
        }
        if (node.tagName === "pre") {
          // a long code line scrolls inside the block on phones: keyboard users reach it by
          // Tab (axe scrollable-region-focusable, a11y at 390 px, 2026-12-03); like tables below.
          // Mermaid fences are pre blocks too; mermaid-init-v2.js replaces them with the diagram.
          node.properties = { ...node.properties, tabIndex: 0, role: "region", ariaLabel: "Code" };
        }
        if (node.tagName === "table" && parent) {
          // wide tables scroll inside their own box on phones
          parent.children[index] = el("div", { className: ["table-wrap"], tabIndex: 0, role: "region", ariaLabel: "Table" }, [node]);
        }
      }
      (node.children ?? []).forEach((c: Node, i: number) => walk(c, node, i));
    };
    walk(tree, null, 0);
  };
}

// ------------------------------------------------------------------ public API

export function renderWithToc(body: string, opts: RenderOptions = {}): { html: string; headings: Heading[] } {
  const headings: Heading[] = [];
  const src = body ?? "";
  let p: any = unified().use(remarkParse).use(remarkGfm).use(remarkDirective);
  if (opts.math) p = p.use(remarkMath);
  p = p
    .use(() => remarkHtb(opts, src))
    .use(remarkRehype, { allowDangerousHtml: true });
  if (opts.math && opts.katex) p = p.use(opts.katex, { throwOnError: false, strict: "ignore" });
  p = p.use(() => rehypeHtb(headings)).use(rehypeStringify, { allowDangerousHtml: true });
  const html = String(p.processSync(src));
  return { html, headings };
}

export function render(body: string, opts: RenderOptions = {}): string {
  return renderWithToc(body, opts).html;
}

/** Plain text of a Markdown body (reading time, summaries). */
export function plainText(body: string): string {
  const tree = unified().use(remarkParse).use(remarkGfm).use(remarkDirective).parse(body ?? "") as Node;
  return textOf(tree);
}
