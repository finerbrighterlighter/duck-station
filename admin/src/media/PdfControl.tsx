/**
 * The work PDF as a file control (Round D): the current file (name, size, Open), Replace,
 * Remove (pending). A replacement keeps the public path /docs/<name>.pdf; the new content
 * goes live at Publish. Picking checks the PDF magic bytes and warns when the picked name
 * differs from the current public path's name.
 *
 * The control only stages the choice; the work editor writes it on Save (saveWork.ts).
 * "Manage in Media" opens the media library on this file (#/media?q=<name>), where its
 * Used by list links back to the work (UX redesign 2026-12-03).
 */
import { useEffect, useState } from "preact/hooks";
import { list } from "../data";
import type { FileRec } from "../records";
import { pb, pbFileUrl, ensureFileToken } from "../pb";
import { hrefWithQuery } from "../route";
import { fmtSize } from "./library";
import { baseName, docsPath, isPdf, nameWarning } from "./pdf";
import "./media.css";

export type PdfStage = { file: File | null; removed: boolean };

/** Public path after the staged change. */
export function stagedPath(current: string, s: PdfStage): string {
  if (s.removed) return "";
  if (s.file) return current || docsPath(s.file.name);
  return current;
}

/** The media library, searched for this file: #/media?q=<file name>. */
export function mediaHref(path: string): string {
  return hrefWithQuery("media", { q: baseName(path) });
}

export function PdfControl(p: {
  path: string; // the work's stored pdf_path
  stage: PdfStage;
  error?: string;
  onStage: (s: PdfStage) => void;
  onError: (msg: string) => void;
  /** check before accepting a new path (another work's file) */
  checkPath?: (path: string) => Promise<string>;
}) {
  const [rec, setRec] = useState<FileRec | null>(null);
  const [size, setSize] = useState<number | undefined>();
  const [warn, setWarn] = useState("");
  useEffect(() => {
    setRec(null);
    setSize(undefined);
    if (!p.path) return;
    list("files", { filter: pb.filter("path = {:p}", { p: p.path }) }).then(async ([r]) => {
      setRec(r ?? null);
      if (!r) return;
      try {
        const s = await pb.send<{ sizes: Record<string, number> }>("/api/media/sizes", { method: "GET" });
        setSize(s.sizes?.[`files/${r.id}/${r.file}`]);
      } catch { /* optional */ }
    }).catch(() => {});
  }, [p.path]);

  const pick = async (file: File | undefined) => {
    p.onError("");
    setWarn("");
    if (!file) return;
    if (!(await isPdf(file))) {
      p.onError(`${file.name} is not a PDF. Pick the PDF file itself.`);
      return;
    }
    const target = p.path || docsPath(file.name);
    if (!p.path && p.checkPath) {
      const msg = await p.checkPath(target);
      if (msg) { p.onError(msg); return; }
    }
    setWarn(nameWarning(p.path, file));
    p.onStage({ file, removed: false });
  };

  useEffect(() => { void ensureFileToken(); }, []);
  const url = rec?.file ? pbFileUrl(rec, rec.file) : "";
  const shown = stagedPath(p.path, p.stage);
  return (
    <div class="field pdfc" role="group" aria-labelledby="pdfc-l">
      <p class="label" id="pdfc-l">PDF</p>
      {p.path && !p.stage.removed && (
        <div class="pdfc-row">
          <span class="pdfc-name">{baseName(p.path)}</span>
          {size != null && <span class="muted">{fmtSize(size)}</span>}
          {url && <a class="btn btn-quiet" href={url} target="_blank" rel="noopener">Open</a>}
          <a class="btn btn-quiet" href={mediaHref(p.path)}>Manage in Media</a>
          {!rec && <span class="error">No file at this address.</span>}
        </div>
      )}
      {shown && <p class="hint">Address: <code>{shown}</code></p>}
      {!p.path && !p.stage.file && <p class="hint">No PDF. The work page shows no Download button.</p>}
      {p.stage.file && <p class="hint">On save: {p.path ? "replace the content with" : "upload"} <code>{p.stage.file.name}</code> ({fmtSize(p.stage.file.size)}).</p>}
      {p.stage.removed && <p class="hint"><code>{p.path}</code> leaves the site when you publish, if nothing else uses it.</p>}
      {warn && <p class="warn" role="status">{warn}</p>}
      {p.error && <p class="error" role="alert">{p.error}</p>}
      <div class="pdfc-row">
        <label class="btn btn-quiet upload-btn">{p.path ? "Replace" : "Upload PDF"}
          <input id="work-pdf" type="file" accept="application/pdf,.pdf" aria-label={p.path ? "Replace PDF" : "Upload PDF"}
            onChange={(e) => { const el = e.currentTarget as HTMLInputElement; void pick(el.files?.[0]); el.value = ""; }} />
        </label>
        {p.path && !p.stage.removed && <button type="button" class="btn btn-quiet btn-danger" aria-label="Remove PDF" onClick={() => { setWarn(""); p.onStage({ file: null, removed: true }); }}>Remove</button>}
        {(p.stage.file || p.stage.removed) && <button type="button" class="btn btn-quiet" onClick={() => { setWarn(""); p.onError(""); p.onStage({ file: null, removed: false }); }}>Undo</button>}
      </div>
    </div>
  );
}
