/**
 * The vCard photo (owner, 2026-12-07): an image from Media or a new upload, and its square crop
 * (Cropper.tsx). profile.data.picks.vcard_photo names the image by its Media address; empty = the
 * profile photo (identity.photo). The publish crops the image by the saved fractions and makes a
 * 256 px JPEG (py/htb/vcard.py). An upload goes to Media as the Photo tile does (/docs/home/).
 */
import { useState } from "preact/hooks";
import { ImageDialog } from "../../media/ImageDialog";
import type { FileRec } from "../../records";
import { toast } from "../../ui";
import type { Crop } from "@site/lib/crop";
import { freeHomePath, imageFiles, photoUrl, uploadTilePhoto } from "../Home/photo";
import { Cropper } from "./Cropper";

export function VcardPhoto(p: { files: FileRec[]; photo: string; base: string; crop: Crop | null; onFiles: (f: FileRec[]) => void; onChange: (photo: string, crop: Crop | null) => void }) {
  const [picking, setPicking] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const shown = p.photo || p.base;
  const url = photoUrl(shown, p.files);
  const images = imageFiles(p.files);
  return (
    <div class="field ct-photo" role="group" aria-labelledby="ct-photo-label" data-vcard-photo>
      <span class="label" id="ct-photo-label">Photo</span>
      <p class="hint">{p.photo ? <code>{p.photo}</code> : <>Profile photo: <code>{p.base || "none"}</code></>}</p>
      {url && <Cropper key={url} src={url} crop={p.crop} onChange={(c) => p.onChange(p.photo, c)} />}
      <div class="row">
        <button type="button" class="btn btn-quiet" aria-expanded={picking ? "true" : "false"} onClick={() => setPicking(!picking)}>
          {picking ? "Hide Media images" : "Choose from Media"}
        </button>
        <label class="btn btn-quiet tf-upload">
          Upload image
          <input type="file" accept="image/*" class="tf-file" aria-label="Upload image"
            onChange={(e) => { const f = (e.currentTarget as HTMLInputElement).files?.[0]; if (f) setFile(f); (e.currentTarget as HTMLInputElement).value = ""; }} />
        </label>
        {p.photo && <button type="button" class="btn btn-quiet" onClick={() => p.onChange("", null)}>Use profile photo</button>}
      </div>
      {picking && (
        images.length ? (
          <ul class="tf-pick" aria-label="Images in Media">
            {images.map((f) => (
              <li>
                <button type="button" class="tf-pick-item" aria-pressed={f.path === shown ? "true" : "false"} aria-label={`Use ${f.path}`}
                  onClick={() => { p.onChange(f.path === p.base ? "" : String(f.path), null); setPicking(false); }}>
                  <img src={photoUrl(f.path, p.files)} alt="" loading="lazy" />
                  <span>{String(f.path).split("/").pop()}{f.published == null ? " · New" : ""}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : <p class="hint">No images in Media. Upload one.</p>
      )}
      {file && (
        <ImageDialog file={file} title="Upload vCard photo" action="Upload" askAlt={false}
          note={`Saves as ${freeHomePath(file.name, p.files)} (New).`}
          run={async (_alt, progress) => {
            const rec = await uploadTilePhoto(file, p.files, { onProgress: progress });
            p.onFiles([...p.files, rec]);
            p.onChange(String(rec.path), null);
            setPicking(false);
            toast("Uploaded.");
          }}
          onClose={() => setFile(null)} />
      )}
    </div>
  );
}
