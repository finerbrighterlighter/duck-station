/**
 * The site's Markdown renderer for the admin previews (Posts quick preview, the Text
 * Markdown field). It renders with `@site/lib/markdown-core`, which has no KaTeX; when the
 * record's `math` flag is on, the first render loads `@site/lib/markdown` (core + KaTeX)
 * and its CSS, then renders again. So KaTeX (about 75 KB gzip) loads only for a preview
 * with math, and never on Station, Board, Publish, Works or Media.
 */
import { useEffect, useMemo, useState } from "preact/hooks";
import { render as renderCore, type RenderOptions } from "@site/lib/markdown-core";

type Full = typeof import("@site/lib/markdown");
let full: Full | null = null;
let once: Promise<Full> | null = null;

/** Load the renderer with KaTeX (once). */
export function loadMath(): Promise<Full> {
  once ??= Promise.all([import("@site/lib/markdown"), import("katex/dist/katex.min.css")])
    .then(([m]) => (full = m))
    .catch((err) => { once = null; throw err; });
  return once;
}

const failed = (err: unknown) =>
  `<p class="error">Could not show the preview: ${String((err as Error)?.message ?? err).replace(/</g, "&lt;")}</p>`;

/** HTML of `body`, as the site renders it. Math shows once KaTeX has loaded. */
export function useMarkdown(body: string, opts: { math: boolean; images: Record<string, string> }): string {
  const [ready, setReady] = useState(!!full);
  const [loadError, setLoadError] = useState(false);
  const needMath = opts.math && !ready;
  useEffect(() => {
    if (!needMath) return;
    let alive = true;
    // a failed load (offline, or chunks renamed by a new build) tries again when the body changes
    loadMath().then(() => { if (alive) { setReady(true); setLoadError(false); } }, () => alive && setLoadError(true));
    return () => { alive = false; };
  }, [needMath, loadError ? body : ""]);
  return useMemo(() => {
    const o: RenderOptions = { math: opts.math, images: opts.images };
    try {
      if (opts.math && full) return full.render(body, o);
      const html = renderCore(body, o);
      return opts.math && loadError ? `<p class="error">Could not load the math. Reload the page.</p>${html}` : html;
    } catch (err) {
      return failed(err);
    }
  }, [body, opts.math, opts.images, ready, loadError]);
}
