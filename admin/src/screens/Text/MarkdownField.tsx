/**
 * Markdown tab: a CodeMirror Markdown editor and a live preview made by the
 * site's own renderer (@site/lib/markdown), so the preview matches the site.
 * Write / Preview are tabs at every width (Round A: the editor keeps the full width).
 */
import { useState } from "preact/hooks";
import { useMarkdown } from "../../writing/markdown";
import { CodeEditor } from "./CodeEditor";

type Props = {
  label: string;
  value: string;
  onChange: (v: string) => void;
  math?: boolean;
  images?: Record<string, string>;
};

const NO_IMAGES: Record<string, string> = {};

export function MarkdownField(p: Props) {
  const [view, setView] = useState<"write" | "preview">("write");
  const html = useMarkdown(p.value ?? "", { math: !!p.math, images: p.images ?? NO_IMAGES });

  return (
    <div class="md-field" data-view={view}>
      <div class="seg md-switch" role="group" aria-label="Show">
        <button type="button" aria-pressed={view === "write"} onClick={() => setView("write")}>Write</button>
        <button type="button" aria-pressed={view === "preview"} onClick={() => setView("preview")}>Preview</button>
      </div>
      <div class="md-panes">
        <div class="md-write">
          <CodeEditor lang="markdown" label={p.label} value={p.value} onChange={p.onChange} />
        </div>
        <div class="md-preview prose" aria-label="Preview" role="region" dangerouslySetInnerHTML={{ __html: html }} />
      </div>
    </div>
  );
}
