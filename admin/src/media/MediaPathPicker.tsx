/**
 * Reusable Media image picker beside a path input (backend pass 2026-12-27).
 * Lets the owner select any uploaded Media image (Profile photo, Institution logo,
 * Watch image) without hunting for its path in Media first.
 */
import { useEffect, useState } from "preact/hooks";
import { listCached } from "../data";
import type { FileRec } from "../records";

const IMAGE_EXT = /\.(avif|gif|jpe?g|png|svg|webp)$/i;
const FIELDS = { fields: "id,path,file,unpublish" };

export function mediaImagePaths(files: FileRec[], stripSlash = false): string[] {
  return files
    .filter((f) => !f.unpublish && f.file && IMAGE_EXT.test(String(f.path ?? "")))
    .map((f) => {
      const p = String(f.path ?? "").trim();
      return stripSlash ? p.replace(/^\/+/, "") : p;
    })
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b));
}

export function MediaPathInput(p: {
  id: string;
  value: string;
  files?: FileRec[];
  stripLeadingSlash?: boolean;
  invalid?: boolean;
  required?: boolean;
  onInput: (v: string) => void;
}) {
  const [loaded, setLoaded] = useState<FileRec[]>(p.files ?? []);
  useEffect(() => {
    if (p.files) { setLoaded(p.files); return; }
    listCached("files", FIELDS).then(setLoaded).catch(() => {});
  }, [p.files]);
  const options = mediaImagePaths(loaded, p.stripLeadingSlash);
  return (
    <div class="row">
      <input
        id={p.id}
        class="input"
        type="text"
        value={p.value}
        aria-invalid={p.invalid ? true : undefined}
        aria-required={p.required ? "true" : undefined}
        onInput={(e) => p.onInput((e.currentTarget as HTMLInputElement).value)}
      />
      {options.length > 0 && (
        <select
          class="input"
          aria-label="Choose from Media"
          value={options.includes(p.value) ? p.value : ""}
          onChange={(e) => {
            const v = (e.currentTarget as HTMLSelectElement).value;
            if (v) p.onInput(v);
          }}
        >
          <option value="">Media…</option>
          {options.map((path) => <option key={path} value={path}>{path}</option>)}
        </select>
      )}
    </div>
  );
}
