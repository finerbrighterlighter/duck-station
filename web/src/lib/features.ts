/**
 * Extras a post body may need: KaTeX math and Mermaid diagrams.
 *
 * Math stays opt-in: the stored `math` flag of a post decides on the site, because
 * prices ("$6 for 6 months ($1/month)") look like math to remark-math. `findsMath`
 * only tells the admin that the body seems to have math, so it can offer the flag.
 *
 * Mermaid is automatic: a page loads mermaid-init-v2.js when its rendered HTML has a
 * ```mermaid fence (`mermaidIn`), or when the stored `mermaid` flag is on.
 */
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import remarkDirective from "remark-directive";
import remarkMath from "remark-math";

type Node = { type: string; value?: string; position?: any; children?: Node[] };

const parser = unified().use(remarkParse).use(remarkGfm).use(remarkDirective).use(remarkMath);

const SPACE = /\s/;
const DIGIT = /[0-9]/;

function inlineMathCounts(node: Node, src: string): boolean {
  const start: number | undefined = node.position?.start?.offset;
  const end: number | undefined = node.position?.end?.offset;
  if (start === undefined || end === undefined) return false;
  let n = 0;
  while (src[start + n] === "$") n++;
  const inner = src.slice(start + n, end - n);
  if (!inner.trim()) return false;
  if (n >= 2) return true;
  if (SPACE.test(inner[0]) || SPACE.test(inner[inner.length - 1])) return false;
  return !DIGIT.test(src[end] ?? "");
}

/**
 * True when the body seems to have math. The body is parsed with the renderer's
 * remark plugins plus remark-math, so `$` in code spans, fenced code, raw HTML text
 * or escaped (`\$`) never counts.
 *   - a `$$ ... $$` block, or inline `$$...$$`, counts when its content is not blank;
 *   - inline `$...$` counts only by the Pandoc rule: no white space just inside either
 *     dollar, and no digit just after the closing dollar ("$5 and $10" is prices).
 * `\(...\)` and `\[...\]` never count: remark-math does not render them.
 */
export function findsMath(body: string | null | undefined): boolean {
  const src = body ?? "";
  if (!src.includes("$")) return false;
  let found = false;
  const walk = (node: Node): void => {
    if (found) return;
    if (node.type === "math" && (node.value ?? "").trim()) found = true;
    else if (node.type === "inlineMath" && inlineMathCounts(node, src)) found = true;
    for (const c of node.children ?? []) walk(c);
  };
  walk(parser.parse(src) as Node);
  return found;
}

/** True when rendered post HTML has a ```mermaid fence (what mermaid-init-v2.js looks for). */
export function mermaidIn(html: string | null | undefined): boolean {
  return /<code[^>]*\bclass="[^"]*\blanguage-mermaid\b/.test(html ?? "");
}
