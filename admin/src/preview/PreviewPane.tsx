/**
 * Preview (UX redesign Q8): the real site page, built from the current form.
 *
 *   <PreviewPane coll="posts" recordId={rec?.id ?? null} fields={() => toFields(form, rec)} beforeBuild={auto.flush} />
 *
 * "Build preview" runs `beforeBuild`, then POST /api/preview {coll, id, fields}
 * (pb/pb_hooks/preview.pb.js runs `site preview`, a few seconds). The answer names a
 * private address /api/preview/<token>/<page>/; the pane shows it twice, at phone
 * (390 px) and desktop (1440 px) width, scaled to fit. Only the newest preview
 * exists, for 30 minutes. Nothing is published. Desktop only: the phone shows a note.
 * URLs stay relative: the admin runs on two origins.
 */
import { useEffect, useRef, useState } from "preact/hooks";
import { pb } from "../pb";
import "./preview.css";
import { DESKTOP_MEDIA } from "@site/lib/breakpoints";

export type PreviewProps = {
  coll: "posts" | "works" | "pages";
  /** the record id, or null for a record not stored yet */
  recordId: string | null;
  /** the unsaved form as record fields (the same shape a save writes) */
  fields: () => Record<string, unknown>;
  /** optional: runs before the build (e.g. the autosave flush) */
  beforeBuild?: () => Promise<unknown> | void;
};

export type PreviewResult = { url: string; path: string; ms: number };

/** The two widths (the layout check uses the same: ops/check_layout.js). */
export const FRAMES = [
  { key: "phone", label: "Phone", width: 390, height: 844 },
  { key: "desktop", label: "Desktop", width: 1440, height: 900 },
] as const;
const GAP = 16;
const WIDE = DESKTOP_MEDIA; // the same limit as the editor tabs (forms/editor.tsx)

/** One scale for both frames, so that they sit side by side in `width` px (never above 1). */
export function fitScale(width: number): number {
  const total = FRAMES.reduce((s, f) => s + f.width, 0);
  return Math.max(0.1, Math.min(1, (width - GAP) / total));
}

/** A failed preview request in plain words. */
export function previewError(e: unknown): string {
  const err = e as { status?: number; response?: { message?: string }; message?: string };
  const msg = (err?.response?.message || "").trim();
  switch (err?.status) {
    case 0:
      return "The server did not answer. Check the connection, then try again.";
    case 401:
    case 403:
      return "Session expired. Sign in again, then try again.";
    case 409:
      return `The server is busy: ${msg || "another preview is running"}. Try again in a moment.`;
    case 504:
      return "The preview took too long. Try again in a minute.";
    case 400:
      return `Could not make the preview: ${msg || "the server refused the form"}.`;
    default:
      return `Could not make the preview: ${msg || err?.message || "unknown error"}.`;
  }
}

/** POST /api/preview. Throws the PocketBase error (see previewError). */
export function requestPreview(coll: PreviewProps["coll"], id: string | null, fields: Record<string, unknown>): Promise<PreviewResult> {
  return pb.send<PreviewResult>("/api/preview", { method: "POST", body: { coll, id, fields } });
}

/** True on a wide window (no matchMedia, as in tests: wide). */
function useWide(): boolean {
  const get = () => typeof matchMedia !== "function" || matchMedia(WIDE).matches;
  const [wide, setWide] = useState(get);
  useEffect(() => {
    if (typeof matchMedia !== "function") return;
    const m = matchMedia(WIDE);
    const fn = () => setWide(m.matches);
    m.addEventListener?.("change", fn);
    return () => m.removeEventListener?.("change", fn);
  }, []);
  return wide;
}

const secs = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const clock = (d: Date) => d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

export function PreviewPane(p: PreviewProps) {
  const wide = useWide();
  const [busy, setBusy] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState("");
  const [res, setRes] = useState<(PreviewResult & { took: number; at: Date }) | null>(null);
  const [width, setWidth] = useState(1000);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const set = () => el.clientWidth > 0 && setWidth(el.clientWidth);
    set();
    if (typeof ResizeObserver !== "function") return;
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, [wide]);

  useEffect(() => {
    if (!busy) return;
    const t0 = Date.now();
    const t = setInterval(() => setElapsed(Date.now() - t0), 250);
    return () => clearInterval(t);
  }, [busy]);

  if (!wide) {
    return (
      <p class="muted preview-phone-note">
        Preview needs a wider screen.
      </p>
    );
  }

  async function build() {
    if (busy) return;
    setBusy(true);
    setElapsed(0);
    setError("");
    const t0 = Date.now();
    try {
      await p.beforeBuild?.();
      const r = await requestPreview(p.coll, p.recordId, p.fields());
      setRes({ ...r, took: Date.now() - t0, at: new Date() });
    } catch (e) {
      setError(previewError(e));
    } finally {
      setBusy(false);
    }
  }

  const scale = fitScale(width);
  return (
    <section class="preview-pane" aria-label="Preview on the site">
      <div class="preview-bar">
        <button type="button" class="btn btn-navy" onClick={build} disabled={busy} aria-busy={busy}>
          {busy ? "Making preview…" : res ? "Update preview" : "Make preview"}
        </button>
        <p class="muted preview-status" role="status" aria-live="polite">
          {busy
            ? `Making the page… ${secs(elapsed)} (about 5 s)`
            : res
              ? `Preview from ${clock(res.at)}, made in ${secs(res.took)}. Update it after more changes.`
              : "Shows the page as it will look after you publish."}
        </p>
      </div>
      {error && <p class="error" role="alert">{error}</p>}
      <div class="preview-frames" ref={box} style={{ gap: `${GAP}px` }}>
        {res && FRAMES.map((f) => (
          <figure class="preview-frame" key={f.key}>
            <figcaption>
              <span>{f.label} · {f.width} px</span>
              <a href={res.url} target="_blank" rel="noopener noreferrer">Open in a new tab</a>
            </figcaption>
            <div class="preview-clip" style={{ width: `${f.width * scale}px`, height: `${f.height * scale}px` }}>
              <iframe
                key={`${res.url}-${f.key}`}
                src={res.url}
                title={`Preview of ${res.path} at ${f.label.toLowerCase()} width`}
                sandbox="allow-scripts allow-popups"
                width={f.width}
                height={f.height}
                style={{ transform: `scale(${scale})` }}
              />
            </div>
          </figure>
        ))}
      </div>
    </section>
  );
}
