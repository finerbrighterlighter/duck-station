/**
 * The alt-text prompt for every image upload (post Image button, cover, Blood gallery,
 * media library). It shows the picked file, asks for alt text (required: the button stays
 * off while it is empty; a suggestion from the file name is offered but must be taken on
 * purpose), then runs the upload with a progress bar.
 *
 *   <ImageDialog file={f} title="Add an image" action="Insert" run={async (alt, progress) => …}
 *     onClose={() => setFile(null)} />
 *
 * `askAlt={false}` (Replace) skips the alt text: the replaced image keeps its alt text.
 */
import { useEffect, useMemo, useState } from "preact/hooks";
import { Modal } from "../ui/Modal";
import { Duck } from "../duck";
import { checkImageInput, mb, suggestAlt, type Progress } from "./image";
import "./media.css";

export function ImageDialog(p: {
  file: File;
  title: string;
  action: string;
  askAlt?: boolean;
  initialAlt?: string;
  note?: string;
  run: (alt: string, progress: Progress) => Promise<void>;
  onClose: (done: boolean) => void;
}) {
  const askAlt = p.askAlt !== false;
  const [alt, setAlt] = useState(p.initialAlt ?? "");
  const [step, setStep] = useState<{ text: string; f: number } | null>(null);
  const [error, setError] = useState("");
  const bad = useMemo(() => checkImageInput(p.file), [p.file]);
  const url = useMemo(() => {
    if (bad || typeof URL.createObjectURL !== "function") return "";
    try { return URL.createObjectURL(p.file); } catch { return ""; } // no preview is fine
  }, [p.file, bad]);
  useEffect(() => () => { if (url) URL.revokeObjectURL?.(url); }, [url]);
  const suggestion = suggestAlt(p.file.name);
  const busy = step !== null && !error;
  const missing = askAlt && !alt.trim();

  const go = async (e: Event) => {
    e.preventDefault();
    if (bad || missing || busy) return;
    setError("");
    setStep({ text: "Starting", f: 0 });
    try {
      await p.run(alt.trim(), (text, f) => setStep({ text, f }));
      p.onClose(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setStep(null);
    }
  };

  return (
    <Modal title={p.title} onCancel={busy ? undefined : () => p.onClose(false)} class="img-dialog">
      <form onSubmit={go}>
        <div class="img-dialog-body">
          {url ? <img class="img-preview" src={url} alt="" /> : <div class="img-preview img-preview-none" aria-hidden="true"><Duck v="photographer" size={48} />No preview</div>}
          <div>
            <p class="muted"><code>{p.file.name}</code> · {mb(p.file.size)}</p>
            {bad && <p class="error" role="alert">{bad}</p>}
            {p.note && <p class="hint">{p.note}</p>}
            {askAlt && !bad && (
              <div class="field">
                <label class="label" for="img-alt">Alt text (required)</label>
                <textarea id="img-alt" class="input" rows={3} value={alt} required aria-required="true" disabled={busy}
                  aria-describedby="img-alt-hint" onInput={(e) => setAlt((e.currentTarget as HTMLTextAreaElement).value)} />
                <p id="img-alt-hint" class="hint">Describe the image for people who cannot see it.</p>
                {suggestion && !alt.trim() && (
                  <p class="hint">Suggestion from the file name: “{suggestion}”{" "}
                    <button type="button" class="btn btn-quiet btn-inline" onClick={() => setAlt(suggestion)}>Use and edit</button></p>
                )}
                {missing && <p class="error" id="img-alt-err">Type the alt text first.</p>}
              </div>
            )}
          </div>
        </div>
        {step && !error && (
          <div class="img-progress" role="status" aria-live="polite">
            <progress max={1} value={step.f} aria-label="Upload progress" />
            <span>{step.text}… {Math.round(step.f * 100)}%</span>
          </div>
        )}
        {error && <p class="error" role="alert">{error}</p>}
        <div class="modal-actions">
          <button type="submit" class="btn btn-main" disabled={!!bad || missing || busy}>{busy ? "Working…" : p.action}</button>
          <button type="button" class="btn btn-quiet" disabled={busy} onClick={() => p.onClose(false)}>Cancel</button>
        </div>
      </form>
    </Modal>
  );
}
