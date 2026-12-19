/**
 * A square crop on an image (vCard photo, owner 2026-12-07). The value is fractions of the
 * image (web/src/lib/crop.ts), so it fits any copy of the image; null = the centred largest square.
 * Drag the square to move it; the Size slider (or + and -) changes it; arrow keys move it
 * (Shift: 10 times further). The preview shows the 256 px result in a circle, as phones show
 * contact photos. Reset goes back to null.
 */
import { useRef, useState } from "preact/hooks";
import { cropBox, moveCrop, resizeCrop, type Crop } from "@site/lib/crop";

const VIEW = 260; // px, the longer side of the shown image
const PREVIEW = 96; // px
const STEP = 0.02; // arrow key step, fraction of the shorter side

/** The new crop after a key, or null for a key the cropper does not use. */
export function cropKey(crop: Crop | null, w: number, h: number, key: string, shift = false): Crop | null {
  const d = STEP * (shift ? 5 : 1);
  const size = cropBox(crop, w, h).side / Math.min(w, h);
  switch (key) {
    case "ArrowLeft": return moveCrop(crop, w, h, -d, 0);
    case "ArrowRight": return moveCrop(crop, w, h, d, 0);
    case "ArrowUp": return moveCrop(crop, w, h, 0, -d);
    case "ArrowDown": return moveCrop(crop, w, h, 0, d);
    case "+": case "=": return resizeCrop(crop, w, h, size + 0.05);
    case "-": case "_": return resizeCrop(crop, w, h, size - 0.05);
    default: return null;
  }
}

export function Cropper(p: { src: string; crop: Crop | null; onChange: (c: Crop | null) => void }) {
  const [nat, setNat] = useState<{ w: number; h: number } | null>(null);
  const drag = useRef<{ x: number; y: number; crop: Crop | null } | null>(null);
  const w = nat?.w ?? 1, h = nat?.h ?? 1;
  const scale = nat ? VIEW / Math.max(w, h) : 1;
  const box = cropBox(p.crop, w, h);
  const size = Math.round((box.side / Math.min(w, h)) * 100);
  const pv = PREVIEW / box.side;
  return (
    <div class="crop" data-cropper>
      <div class="crop-stage" style={nat ? { width: `${w * scale}px`, height: `${h * scale}px` } : undefined}>
        <img src={p.src} alt="" draggable={false} onLoad={(e) => { const i = e.currentTarget as HTMLImageElement; setNat({ w: i.naturalWidth || 1, h: i.naturalHeight || 1 }); }} />
        {nat && (
          <div class="crop-box" role="group" tabIndex={0} aria-label="Crop area" aria-describedby="crop-hint"
            data-crop-box style={{ left: `${box.left * scale}px`, top: `${box.top * scale}px`, width: `${box.side * scale}px`, height: `${box.side * scale}px` }}
            onKeyDown={(e) => { const c = cropKey(p.crop, w, h, e.key, e.shiftKey); if (c) { e.preventDefault(); p.onChange(c); } }}
            onPointerDown={(e) => { drag.current = { x: e.clientX, y: e.clientY, crop: p.crop }; (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId); }}
            onPointerMove={(e) => {
              const d = drag.current;
              if (!d) return;
              const short = Math.min(w, h) * scale;
              p.onChange(moveCrop(d.crop, w, h, (e.clientX - d.x) / short, (e.clientY - d.y) / short));
            }}
            onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} />
        )}
      </div>
      <div class="crop-side">
        <div class="crop-preview" aria-hidden="true" data-crop-preview
          style={nat ? { backgroundImage: `url("${p.src}")`, backgroundSize: `${w * pv}px ${h * pv}px`, backgroundPosition: `${-box.left * pv}px ${-box.top * pv}px` } : undefined} />
        <label class="label" for="crop-size">Size</label>
        <input id="crop-size" type="range" min={10} max={100} step={1} value={size} disabled={!nat}
          onInput={(e) => p.onChange(resizeCrop(p.crop, w, h, Number((e.currentTarget as HTMLInputElement).value) / 100))} />
        <button type="button" class="btn btn-quiet" disabled={!p.crop} onClick={() => p.onChange(null)}>Reset</button>
        <p class="hint" id="crop-hint">Drag the square, or use the arrow keys. Plus and minus change the size.</p>
      </div>
    </div>
  );
}
