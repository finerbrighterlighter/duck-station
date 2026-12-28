/**
 * Markdown renderer for post and page bodies, with KaTeX math (see markdown-core.ts for
 * the syntax). The admin imports markdown-core.ts directly and loads KaTeX only for a
 * preview with math.
 */
import rehypeKatex from "rehype-katex";
import { render as renderCore, renderWithToc as renderWithTocCore, type Heading, type RenderOptions } from "./markdown-core";

export * from "./markdown-core";

export function renderWithToc(body: string, opts: RenderOptions = {}): { html: string; headings: Heading[] } {
  return renderWithTocCore(body, { ...opts, katex: rehypeKatex });
}

export function render(body: string, opts: RenderOptions = {}): string {
  return renderCore(body, { ...opts, katex: rehypeKatex });
}
