/**
 * About timeline settings (owner, 2026-12-05): the "Timeline" section of the Pages editor for
 * /about/ and /mm/about/. It scans the body in the editor (the draft, not the published body) for
 * h2 headings with the site's renderer (@site/lib/markdown-core, so the ids are the page's ids)
 * and lists one row per heading in body order, then the Next stop tile when no heading names its
 * place, then saved rows whose heading is gone ("Missing heading", Remove).
 *
 * A row: Show, Sup label, Label, Sub label and Duck. Empty fields and "Automatic" keep the
 * automatic look (the placeholders show it); only changed values go to `data.timeline`
 * (web/src/lib/about.ts patchTimeline), so an untouched page builds as before. The scan follows
 * the body by itself one second after typing stops; "Rescan headings" scans at once. Rows are
 * keyed by heading id, so a rescan keeps focus and the values in the other rows.
 * Beside the rows: a small look-alike of the site's timeline panel with the settings applied.
 */
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { renderWithToc } from "@site/lib/markdown-core";
import {
  NEXT_ID, candidates, chosenDucks, knownDuck, moveTimelineRow, patchTimeline, placeNowId, removeTimelineRow, timeline, timelineConfig, timelineTable,
  type Candidate, type TimelineRow,
} from "@site/lib/about";
import { markSections, sectionDucks } from "@site/lib/duck-map";
import { KIT_DUCKS } from "@site/lib/tile-options";
import { kitDuckSrc } from "@site/lib/tile-duck";
import { t } from "@site/i18n/catalog";
import type { Tile } from "@site/lib/pb";
import { list } from "../../data";
import { DuckPicker } from "../Home/DuckPicker";
import "./timeline.css";
import { Help } from "../../ui/Help";

/** The site's section ducks come from web/public/ducks; the kit list names the same files. */
const AVAILABLE: ReadonlySet<string> = new Set(["duck", ...KIT_DUCKS]);
/** Wait after the last body change before the scan follows (owner, 2026-12-05: about 1 s). */
export const timelineScan = { ms: 1000 };

type Props = {
  body: string;
  config: unknown;
  mm: boolean;
  /**
   * A change of the config, as a function of the latest saved-or-waiting config (two quick edits
   * never lose one); `now`: a click (saves at once), else typing (saves after a pause).
   */
  onSet: (change: (config: unknown) => TimelineRow[], now: boolean) => void;
};

/** One text field. It keeps what the owner types (spaces too); the config stores the trimmed text. */
function TextCell(p: { label: string; name: string; stored: string; auto: string; onText: (v: string) => void }) {
  const [v, setV] = useState(p.stored);
  // a change from outside (Discard, History, another tab) replaces the field; typing does not
  useEffect(() => { if (v.trim() !== p.stored) setV(p.stored); }, [p.stored]);
  return (
    <label class="tl-f">
      <span>{p.label}</span>
      <input class="input" type="text" value={v} placeholder={p.auto} aria-label={`${p.label} of ${p.name}`}
        onInput={(e) => { const x = (e.currentTarget as HTMLInputElement).value; setV(x); p.onText(x); }} />
    </label>
  );
}

export function TimelinePanel(p: Props) {
  const [scanned, setScanned] = useState(p.body);
  const [tiles, setTiles] = useState<Tile[]>([]);
  /** null while the tiles load; false when they could not load */
  const [tilesOk, setTilesOk] = useState<boolean | null>(null);
  /** what the Rescan button found (the only text read out; a scan after typing stays quiet) */
  const [said, setSaid] = useState("");
  useEffect(() => { list("tiles").then((r) => { setTiles(r as unknown as Tile[]); setTilesOk(true); }).catch(() => setTilesOk(false)); }, []);
  useEffect(() => {
    if (p.body === scanned) return;
    const id = setTimeout(() => setScanned(p.body), timelineScan.ms);
    return () => clearTimeout(id);
  }, [p.body, scanned]);

  const { headings, html } = useMemo(() => renderWithToc(scanned), [scanned]);
  const now = useMemo(() => new Date(), [tiles]);
  const cands = useMemo(() => candidates(headings, tiles, now, p.config), [headings, tiles, now, p.config]);
  const autoDucks = useMemo(() => sectionDucks(markSections(html, AVAILABLE)), [html]);
  // the Next stop row's settings are not "missing" until the tiles say there is no Next stop now
  const rows = timelineTable(cands, p.config).filter((r) => r.candidate || r.id !== NEXT_ID || tilesOk === true);
  /** the heading that took the Next stop (same place), if any */
  const merged = cands.find((c) => c.stop.next && c.id !== NEXT_ID);
  const h2ids = new Set(headings.filter((h) => h.depth === 2).map((h) => h.id));
  /** "Off duty" twice gives off-duty and off-duty-2: the settings follow the position */
  const twin = (id: string) => { const m = /^(.+)-\d+$/.exec(id); return !!m && h2ids.has(m[1]); };
  const twinBase = (id: string) => [...h2ids].some((x) => twin(x) && x.replace(/-\d+$/, "") === id);
  // a renamed heading: the ids that left and came in with the last scan
  const prevIds = useRef<Set<string> | null>(null);
  const [moved, setMoved] = useState<{ gone: Set<string>; added: string[] }>({ gone: new Set(), added: [] });
  useEffect(() => {
    const ids = new Set(headings.filter((h) => h.depth === 2).map((h) => h.id));
    const old = prevIds.current;
    if (old) setMoved({ gone: new Set([...old].filter((i) => !ids.has(i))), added: [...ids].filter((i) => !old.has(i)) });
    prevIds.current = ids;
  }, [headings]);
  const saved = new Set(timelineConfig(p.config).map((r) => r.id));
  const newOnes = moved.added.filter((i) => !saved.has(i));
  const moveTo = newOnes.length === 1 ? cands.find((c) => c.id === newOnes[0]) : undefined;
  const lang = p.mm ? "mm" : "en";
  const nextText = t(lang, "about.next_stop");

  const patch = (c: Candidate, change: Partial<TimelineRow>, now: boolean) => p.onSet((cfg) => patchTimeline(cfg, c.id, change, c.show), now);
  const rescan = () => {
    const n = renderWithToc(p.body).headings.filter((h) => h.depth === 2).length;
    setScanned(p.body);
    setSaid(`Rescanned: ${n} heading${n === 1 ? "" : "s"}.`);
  };

  return (
    <div class="tl-set">
      <div class="tl-set-main">
        <p class="hint">One row per ## heading.</p>
        <Help id="timeline">Empty fields and “Automatic” keep the automatic look shown in grey. Desktop shows the duck of the section in view (the small ducks in the preview). Phones show the duck of the place now (the big duck), also when its line is hidden.</Help>
        {tilesOk === false && <p class="error" role="alert">Could not load the Next stop tile. Reload the page.</p>}
        <p class="tl-set-bar">
          <button type="button" class="btn btn-quiet" onClick={rescan}>Rescan headings</button>
          <span class="hint">{scanned === p.body ? `${cands.filter((c) => c.id !== NEXT_ID).length} headings found.` : "The body changed: rescanning…"}</span>
          <span class="sr" aria-live="polite">{said}</span>
        </p>
        <ul class="tl-rows" aria-label="Timeline stops">
          {rows.map((r) => {
            const c = r.candidate;
            if (!c) {
              const nextGone = r.id === NEXT_ID;
              return (
                <li key={r.id} class="tl-row tl-missing" data-id={r.id}>
                  <span class="tl-row-h">{nextGone
                    ? <strong>Next stop row{merged ? "" : " (no Next stop now)"}</strong>
                    : <><strong>Missing heading</strong> <code>{r.id}</code></>}</span>
                  <span class="hint">{!nextGone
                    ? "No heading in the body has this ID now. This row does nothing."
                    : merged
                      ? `“${merged.heading}” shows the Next stop now. This row fills its empty date and sub label.`
                      : "No Next stop now. This row works again when the tile shows one."}</span>
                  <span class="tl-missing-b">
                    {moveTo && moved.gone.has(r.id) && (
                      <button type="button" class="btn btn-quiet" onClick={() => p.onSet((cfg) => moveTimelineRow(cfg, r.id, moveTo.id), true)}>
                        Move row to “{moveTo.heading}”
                      </button>
                    )}
                    <button type="button" class="btn btn-quiet btn-danger" aria-label={nextGone ? "Remove the Next stop row" : `Remove the row of missing heading ${r.id}`}
                      onClick={() => p.onSet((cfg) => removeTimelineRow(cfg, r.id), true)}>Remove</button>
                  </span>
                </li>
              );
            }
            const row = r.row ?? { id: r.id };
            const shown = typeof row.show === "boolean" ? row.show : c.show;
            const isNext = c.id === NEXT_ID;
            const name = isNext ? `Next stop tile (${c.stop.place})` : c.heading ?? c.id;
            const text = (k: "sup" | "label" | "sub", label: string, auto: string) => (
              <TextCell label={label} name={name} stored={row[k] ?? ""} auto={auto} onText={(v) => patch(c, { [k]: v }, false)} />
            );
            const badDuck = row.duck && row.duck !== "auto" && !knownDuck(row.duck);
            return (
              <li key={r.id} class={`tl-row${shown ? "" : " tl-off"}`} data-id={r.id}>
                <span class="tl-row-h">
                  <label class="tl-show">
                    <input type="checkbox" checked={shown} aria-label={`Show ${name}`}
                      onChange={(e) => patch(c, { show: (e.currentTarget as HTMLInputElement).checked }, true)} />
                    <span>Show</span>
                  </label>
                  <span class="tl-name">{name}</span>
                  {!c.show && !isNext && <span class="hint" title="Not a “Place, years” heading">(hidden by default)</span>}
                  {!isNext && (twin(c.id) || twinBase(c.id)) && <span class="hint tl-twin">Heading used 2 times. The row follows the position.</span>}
                  {isNext
                    ? <span class="hint tl-noduck">No duck. Set it on the Next stop tile.</span>
                    : <span class="tl-duck"><DuckPicker label="Duck" value={row.duck || "auto"} auto={autoDucks.get(c.id) ?? "duck"} dataKey={`tl-duck-${c.id}`}
                        error={badDuck ? `“${row.duck}” is not a kit duck; the site uses Automatic.` : undefined}
                        onSet={(v) => patch(c, { duck: v }, true)} /></span>}
                </span>
                <span class="tl-fields">
                  {text("sup", "Sup label", c.stop.when)}
                  {text("label", "Label", c.stop.place)}
                  {text("sub", "Sub label", c.stop.next ? nextText : "")}
                </span>
              </li>
            );
          })}
        </ul>
      </div>
      <TimelinePreview headings={headings} html={html} tiles={tiles} now={now} config={p.config} nextText={nextText} />
    </div>
  );
}

/** A look-alike of the site's timeline panel (templates/about/index.astro), settings applied. */
function TimelinePreview(p: { headings: ReturnType<typeof renderWithToc>["headings"]; html: string; tiles: Tile[]; now: Date; config: unknown; nextText: string }) {
  const stops = timeline(p.headings, p.tiles, p.now, p.config);
  const ducks = sectionDucks(markSections(p.html, AVAILABLE, chosenDucks(p.config)));
  const nowId = placeNowId(p.headings, p.tiles, p.now);
  const nowDuck = (nowId && ducks.get(nowId)) || "duck";
  return (
    <aside class="tl-prev" aria-label="Timeline preview">
      <p class="tl-prev-h">Timeline (preview)</p>
      {!stops.length ? <p class="tl-prev-none">No stops. The page shows no timeline.</p> : (
        <ol>
          {stops.map((s) => (
            <li class={s.next ? "next" : undefined}>
              {s.when && <span class="when">{s.when}</span>}
              <span class="place">{s.place}</span>
              {(s.next || s.sub) && <span class="sub">{s.sub || p.nextText}</span>}
              {s.href && <img src={kitDuckSrc(ducks.get(decodeURIComponent(s.href.slice(1))) ?? "duck", import.meta.env.BASE_URL)} alt="" width={28} height={28} title="Section duck" />}
            </li>
          ))}
        </ol>
      )}
      <img class="tl-prev-duck" src={kitDuckSrc(nowDuck, import.meta.env.BASE_URL)} alt="" width={72} height={72} />
    </aside>
  );
}
