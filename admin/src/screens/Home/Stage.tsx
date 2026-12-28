/**
 * Stage: an iframe as wide as the site's reference width (1440 / 1920 px desktop, 390 px
 * phone), with the site's own tile CSS, scaled to fit the board column. Inside it `vw`
 * and the width media queries resolve exactly as on the site, and nothing of the admin's
 * CSS leaks in (or out). The children render into the iframe body with Preact's render.
 * The stage is a picture only (aria-hidden, no pointer events): the board above it
 * (Board.tsx) takes clicks, drags and the keyboard, and names the tiles.
 */
import type { ComponentChildren } from "preact";
import { render } from "preact";
import { useLayoutEffect, useRef, useState } from "preact/hooks";

type Props = {
  width: number; height: number; scale: number; css: string; children: ComponentChildren;
  /** after each render, and once the iframe's fonts have loaded: the iframe document (the board measures the Text tiles, textFit.ts) */
  onRendered?: (doc: Document) => void;
};

export function Stage({ width, height, scale, css, children, onRendered }: Props) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [doc, setDoc] = useState<Document | null>(null);

  // the iframe's document (again after a load event: some browsers replace the first about:blank)
  useLayoutEffect(() => {
    const f = frame.current;
    if (!f) return;
    const init = () => {
      const d = f.contentDocument;
      if (!d || !d.body) return;
      if (!d.getElementById("stage-css")) {
        d.documentElement.lang = "en";
        const base = d.createElement("base");
        base.href = document.baseURI;
        const style = d.createElement("style");
        style.id = "stage-css";
        d.head.append(base, style);
      }
      setDoc(d);
    };
    init();
    f.addEventListener("load", init);
    return () => {
      f.removeEventListener("load", init);
      const d = f.contentDocument;
      if (d?.body) render(null, d.body);
    };
  }, []);

  useLayoutEffect(() => {
    const s = doc?.getElementById("stage-css");
    if (s && s.textContent !== css) s.textContent = css;
  }, [doc, css]);

  // every render: the tiles into the iframe body
  const told = useRef(onRendered);
  told.current = onRendered;
  // the measure waits for the next frame, so a drag or resize measures once per frame at most
  const frameReq = useRef(0);
  useLayoutEffect(() => {
    if (!doc?.body) return;
    render(<>{children}</>, doc.body);
    if (!told.current || frameReq.current) return;
    frameReq.current = requestAnimationFrame(() => { frameReq.current = 0; told.current?.(doc); });
  });
  useLayoutEffect(() => () => cancelAnimationFrame(frameReq.current), []);
  // web fonts change line breaks: measure again when the iframe's fonts are in
  useLayoutEffect(() => {
    if (!doc?.fonts) return;
    let live = true;
    doc.fonts.ready.then(() => { if (live) told.current?.(doc); }).catch(() => {});
    const again = () => told.current?.(doc);
    doc.fonts.addEventListener?.("loadingdone", again);
    return () => { live = false; doc.fonts.removeEventListener?.("loadingdone", again); };
  }, [doc, css]);

  return (
    <div class="stage" style={{ width: `${width * scale}px`, height: `${height * scale}px` }} aria-hidden="true">
      <iframe
        ref={frame}
        class="stage-frame"
        title="Board preview"
        tabIndex={-1}
        style={{ width: `${width}px`, height: `${height}px`, transform: `scale(${scale})` }}
      />
    </div>
  );
}
