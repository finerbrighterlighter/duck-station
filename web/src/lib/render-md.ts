/**
 * Markdown for Task 8 pages (about, credits, feeds).
 *
 * Uses Task 7's `markdown.render(body, {math, images})` when `src/lib/markdown.ts`
 * exists, so directives render the same as in posts. Without it (Task 7 not
 * merged yet) a plain remark -> rehype pipeline renders the text.
 */
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkDirective from "remark-directive";
import remarkRehype from "remark-rehype";
import rehypeStringify from "rehype-stringify";

type RenderFn = (body: string, opts: { math: boolean; images: Record<string, string> }) => string | Promise<string>;

const shared = import.meta.glob<{ render?: RenderFn }>("./markdown.ts");

const plain = unified()
  .use(remarkParse)
  .use(remarkDirective)
  .use(remarkRehype, { allowDangerousHtml: true })
  .use(rehypeStringify, { allowDangerousHtml: true });

let chosen: Promise<RenderFn> | null = null;

function pick(): Promise<RenderFn> {
  chosen ??= (async () => {
    const load = shared["./markdown.ts"];
    const mod = load ? await load() : null;
    if (mod?.render) return mod.render;
    return (body: string) => String(plain.processSync(body));
  })();
  return chosen;
}

export async function renderMarkdown(
  body: string,
  opts: { math?: boolean; images?: Record<string, string> } = {},
): Promise<string> {
  if (!body) return "";
  const render = await pick();
  return await render(body, { math: opts.math ?? false, images: opts.images ?? {} });
}

/** Markdown -> plain text (feeds, llms-full.txt). */
export function plainText(md: string): string {
  return (md ?? "")
    .replace(/<[^>]+>/g, "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^:{2,}.*$/gm, "")
    .replace(/[*_`#>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
