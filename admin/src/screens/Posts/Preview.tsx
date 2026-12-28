/**
 * Live preview of a post body with the site's own renderer (@site/lib/markdown),
 * so galleries, figures, pull quotes and math look as they will on the site.
 *
 * Math renders only when the post's `math` flag is on (props.math), as on the site;
 * KaTeX loads then (writing/markdown.ts).
 * ```mermaid fences become diagrams, as on the site (@site/lib/features mermaidIn), with
 * the Mermaid build the site loads (mermaid-init-v2.js: jsDelivr, pinned major), imported
 * only when the body has a fence.
 */
import { useEffect, useRef } from "preact/hooks";
import { mermaidIn } from "@site/lib/features";
import { pb } from "../../pb";
import { Duck } from "../../duck";
import { useMarkdown } from "../../writing/markdown";
import type { PostRec } from "../../records";

/**
 * Names the author may write -> file URLs: stored names, plus the original names the
 * importer kept in the snapshot (`image_names`), as web/src/lib/posts.ts imageMap.
 * `token` is a PocketBase file token: drafts are not readable without one.
 */
export function imageUrls(rec: PostRec | null, token = ""): Record<string, string> {
  if (!rec) return {};
  const stored: string[] = ([] as string[]).concat(rec.images ?? []);
  const url = (name: string) => pb.files.getURL(rec, name, token ? { token } : undefined);
  const out: Record<string, string> = {};
  const names: Record<string, string> = rec.image_names ?? rec.published?.image_names ?? {};
  for (const [orig, st] of Object.entries(names)) if (stored.includes(st)) out[orig] = url(st);
  for (const st of stored) out[st] = url(st);
  return out;
}

/** The Mermaid ES module the site loads (web/public/js/mermaid-init-v2.js). */
export const MERMAID_URL = "https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs";

type Mermaid = {
  initialize: (cfg: Record<string, unknown>) => void;
  render: (id: string, src: string) => Promise<{ svg: string }>;
};

const importMermaid = (): Promise<Mermaid> =>
  import(/* @vite-ignore */ MERMAID_URL).then((m: any) => m.default as Mermaid);
let loadMermaid: () => Promise<Mermaid> = importMermaid;
let mermaidOnce: Promise<Mermaid> | null = null;

/** Tests: replace the Mermaid loader (null restores the jsDelivr import). */
export function setMermaidLoader(fn: (() => Promise<Mermaid>) | null): void {
  loadMermaid = fn ?? importMermaid;
  mermaidOnce = null;
}

let runs = 0;

/** Replace each `pre > code.language-mermaid` in `root` with its diagram; a failed one stays code. */
async function drawMermaid(root: HTMLElement, alive: () => boolean): Promise<void> {
  const codes = Array.from(root.querySelectorAll("pre > code.language-mermaid"));
  if (!codes.length) return;
  let mermaid: Mermaid;
  try {
    mermaid = await (mermaidOnce ??= loadMermaid().catch((err) => { mermaidOnce = null; throw err; }));
  } catch {
    return; // offline or blocked: the fences stay as code
  }
  if (!alive()) return;
  mermaid.initialize({ startOnLoad: false, theme: "neutral" });
  const run = ++runs;
  for (const [i, code] of codes.entries()) {
    try {
      const { svg } = await mermaid.render(`pe-mermaid-${run}-${i}`, code.textContent ?? "");
      if (!alive()) return;
      const pre = code.parentElement;
      if (!pre?.isConnected) continue;
      const div = document.createElement("div");
      div.className = "mermaid";
      div.innerHTML = svg;
      pre.replaceWith(div);
    } catch {
      // a diagram with a syntax error stays as code
    }
  }
}

export function Preview(props: { body: string; math: boolean; images: Record<string, string>; lang: "en" | "mm" }) {
  const html = useMarkdown(props.body, { math: props.math, images: props.images });
  const mermaid = mermaidIn(html);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!mermaid || !box.current) return;
    let alive = true;
    void drawMermaid(box.current, () => alive);
    return () => { alive = false; };
  }, [html, mermaid]);
  return (
    <section class="pe-preview prose" aria-label="Preview" lang={props.lang === "mm" ? "my" : "en"}>
      {props.body.trim()
        ? <div ref={box} dangerouslySetInnerHTML={{ __html: html }} />
        : <p class="muted adm-empty"><Duck v="writer" size={48} />Nothing to preview.</p>}
    </section>
  );
}
