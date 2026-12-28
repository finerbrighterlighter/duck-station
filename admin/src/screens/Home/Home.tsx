/**
 * Home board screen (Task 2): board preview with a Phone / Desktop switch,
 * the tile inspector, reorder (drag, or Move earlier / later), and the
 * library of tile types. Every write goes through data.ts (pending until Publish).
 * Tile templates step 2 (2026-12-04): each tile record belongs to one layout. The Phone /
 * Desktop switch picks the board, and every edit changes that board's records only. "Copy
 * this arrangement to the other layout" gives the other board this board's places and shapes
 * (copyArrangement: it moves the matching records and copies the rest). Per tile, "Copy to
 * Phone / Desktop" makes or overwrites a separate record. Presets (presets.ts) save a tile's
 * settings and add new tiles from them.
 * v3: the board is in grid cells (spans); warnings count empty areas per layout; the
 * files records feed the Photo previews and the Photo image picker.
 * Deterministic board (owner request 2026-12-03): the board draws the site's tiles at a
 * reference width (Desktop 1440 or 1920 px, Phone 390 px); the open inspector's unsaved
 * fields show on the board at once (onDraft); a drag or Shift+Arrow resize saves the new
 * span as a pending change (onResize) and, when that tile's inspector is open, updates
 * its Width and Height (shapePatch).
 * Tile templates step 4 (2026-12-04): "+ Add a tile" opens the gallery (Library.tsx) in the panel
 * beside the board (phone: a full-screen sheet); a hole on the board opens the hole picker
 * (Picker.tsx); fillHole and onDropNew make the new tile with one write and an Undo toast.
 * Coming up (owner requests 2026-12-04, decisions "Coming up", "When it ends"): coming.ts comingUp
 * lists what happens to the board in view later (a tile starts, replaces another, or ends), in date
 * order, by the site's rules; ComingUp.tsx draws it and "Not on the board now". A replaced tile shows
 * "⇢ then: <name> (from <date>)" on its board chip. Each row has Open, Preview (the board drawn at
 * that date; "Back to now" ends it) and Remove… (onQueue: pending edits with Undo); a successor of
 * another size has "Match the size of …" (onMatch).
 */
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { createDraft, discard, listCached, markRemove, save, type ListOpts } from "../../data";
import type { Rect } from "./layout";
import { duplicateTile } from "../../duplicate";
import { statusOf, visible } from "../../status";
import { allowLeave, clearDraft, toast, useConflict } from "../../ui";
import { ask } from "../../ui/ask";
import { ifLeaving } from "../../ui/safety";
import { go, href, type Route } from "../../route";
import { isTileType } from "@site/lib/tile-types";
import { REGISTRY, onLayout, slotOf, tileColour, validSpan, type TileColour, type TileSpan } from "@site/lib/tiles";
import { autoColour, isPinned, successorColours, type AutoStyle } from "@site/lib/auto-colour";
import { AutoColour } from "./AutoColour";
import { Board, TilePreview, day, tileName } from "./Board";
import { Inspector, type ShapePatch, type TileFields } from "./Inspector";
import { Library, addable } from "./Library";
import { HolePicker, type Choice } from "./Picker";
import { holePlacement, holeShape, positionAt, sizeFor, fits, starterSettings } from "./fit";
import {
  addableFrom, areas, badTiles, copyArrangement, copyFields, counterpart, holes, insertOrder, lastPosition, layout, layoutFields,
  layoutOfColumns, movable, otherLayout, overwriteFields, ownLayout, pairWarnings, reorderFields, slotFor, swapPositions, tileWarningItems,
  withSlot, type InsertSide,
} from "./layout";
import { setListData } from "./layout";
import { comingUp, matchSize, tileLabel, type Coming, type Edit, type QueueAction } from "./coming";
import { ComingUp } from "./ComingUp";
import { createPreset, deletePreset, listPresets, presetShape, renamePreset, type Preset } from "./presets";
import { type UnsplashPhoto } from "./photo";
import { nowPhotos } from "@site/lib/unsplash-pick";
import { loadCitations, loadFeeds, loadNow, type Feeds, type NowData } from "./now";
import type { SiteData } from "./TileView";
import { DESKTOP_WIDTHS, spanLabel } from "./stage";
import "./home.css";
import { SplitHandle } from "../../ui/layout";
import { Help, Notes } from "../../ui/Help";
import { homeLine, useWeight } from "../../weight";
import { useDismissed } from "../../ui/Dismissable";
import { warnKey } from "../../dismiss";
import { PHONE_MEDIA } from "@site/lib/breakpoints";
import { merged, type FileRec, type PostRec, type TileRec, type WorkRec } from "../../records";
import type { TileSize } from "@site/lib/pb";

/**
 * UX redesign Q1 (2026-12-03): the lists come from the session cache (data.ts listCached),
 * with only the fields the board and the inspector read. `published.title` / `published.path`
 * is a small marker: null for a record that is not live, {...} for one that is (statusOf and
 * isGone need it; the full snapshot holds the whole post body).
 */
export const TILE_OPTS: ListOpts = { sort: "position" };
// every field a tile renderer reads (TileView.tsx: Works, Featured paper, Text feeds; Cited by
// citedTotal needs doi and authors; Posts listed() sorts archive posts at their era)
export const WORK_OPTS: ListOpts = { sort: "-date", fields: "collectionId,title,short_title,date,venue,type,subtype,facts,doi,authors,published.title" };
export const POST_OPTS: ListOpts = { sort: "-date", fields: "collectionId,title,short_title,date,cover,images,image_names,lang,private,archive,published.title" };
export const FILE_OPTS: ListOpts = { fields: "collectionId,path,file,published.path" };

const PHONE = PHONE_MEDIA;
const phoneWidth = () => typeof matchMedia === "function" && matchMedia(PHONE).matches;

/** True at phone width; follows the window when it is resized or turned. */
export function usePhone(): boolean {
  const [phone, setPhone] = useState(phoneWidth);
  useEffect(() => {
    if (typeof matchMedia !== "function") return;
    const m = matchMedia(PHONE);
    const fn = () => setPhone(m.matches);
    m.addEventListener?.("change", fn);
    return () => m.removeEventListener?.("change", fn);
  }, []);
  return phone;
}

/** #/home/tile/<id>: the tile the inspector edits (its own full screen on the phone). */
const selectedOf = (route?: Route) => (route?.params[0] === "tile" ? route.params[1] : undefined);

/** A template's name ("Clock"). */
const typeName = (type: string) => REGISTRY[type]?.label ?? type;

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Why a tile is not on the board at `now`. */
type RunOpts = {
  /** the tiles as they will be: the board shows them at once (rolled back on an error) */
  early?: TileRec[];
  /** an Undo button in the toast */
  undo?: () => void;
  /** disable the buttons while it runs (adds, removes, copies) */
  busy?: boolean;
};

export function Home({ route }: { route: Route }) {
  const [tiles, setTiles] = useState<TileRec[] | null>(null);
  const tilesRef = useRef<TileRec[] | null>(null);
  tilesRef.current = tiles;
  // a resize in progress on the board: the open inspector's Show list follows it at once
  const [liveShape, setLiveShape] = useState<{ id: string; span: TileSpan } | null>(null);
  /** Text tiles that do not fit on the board in view (Board onFit, textFit.ts) */
  const [fitNotes, setFitNotes] = useState<Map<string, string>>(() => new Map());
  const [works, setWorks] = useState<WorkRec[]>([]);
  const [files, setFiles] = useState<FileRec[]>([]);
  const [posts, setPosts] = useState<PostRec[]>([]);
  // Desktop reference width of the board (the site's rows grow with the width)
  const [refWidth, setRefWidth] = useState<number>(DESKTOP_WIDTHS[0]);
  // the open inspector's fields before they are stored: the board shows them at once
  const [draft, setDraft] = useState<{ id: string; fields: TileFields } | null>(null);
  const [patch, setPatch] = useState<ShapePatch | undefined>(undefined);
  // Listening, Watching and Reading on the board: now.json, as the site
  const [live, setLive] = useState<NowData>({});
  useEffect(() => { void loadNow().then(setLive); }, []);
  // random Photo previews: the photos section of the same now.json, read as the site build reads it
  const unsplash = useMemo<UnsplashPhoto[]>(() => nowPhotos(live.photos?.data?.items), [live]);
  // step 5: the OpenAlex counts of the last build, for the Cited by tile
  const [citations, setCitations] = useState<Record<string, number>>({});
  useEffect(() => { void loadCitations().then(setCitations); }, []);
  // Hugo tiles (2026-12-05): citation years, GitHub repos and the researchers, as the build reads them
  const [feeds, setFeeds] = useState<Feeds>({});
  useEffect(() => { void loadFeeds().then(setFeeds); }, []);
  // more ducks pass: the settings data, for the Name tile duck rules (the duck of the board's date)
  const [siteSettings, setSiteSettings] = useState<SiteData["settings"] | undefined>(undefined);
  setListData(siteSettings); // tiles A: empty Watch / Dagens ord tiles are left out, as on the site (layout.ts)
  useEffect(() => { void listCached("settings", { fields: "data" }).then((rs) => setSiteSettings(rs?.[0]?.data ?? undefined)).catch(() => {}); }, []);
  const [columns, setColumns] = useState<2 | 4>(phoneWidth() ? 2 : 4);
  const [presets, setPresets] = useState<Preset[]>([]);
  useEffect(() => { void listPresets().then(setPresets).catch(() => setPresets([])); }, []);
  // the selection follows the route (#/home/tile/<id>); a pick asks first when the inspector has unsaved changes
  const [selected, setSel] = useState<string | undefined>(() => selectedOf(route));
  useEffect(() => setSel(selectedOf(route)), [route.params.join("/")]);
  const setSelected = (id: string | undefined, guard = true) => {
    if (id === selected) return;
    if (guard) { ifLeaving(() => setSelected(id, false)); return; }
    allowLeave(); // the hash change below is already answered
    setSel(id);
    if (id) setGallery(false);
    if (id) go("home", "tile", id);
    else go("home");
  };
  const phone = usePhone();
  const conflict = useConflict();
  const [rev, setRev] = useState(0); // a new inspector state after discard, take theirs, history restore
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inflight = useRef(0);

  const loadTiles = async () => visible(await listCached("tiles", TILE_OPTS));
  useEffect(() => {
    void (async () => {
      try {
        const [t, w, f, ps] = await Promise.all([
          loadTiles(),
          listCached("works", WORK_OPTS).catch((): WorkRec[] => []),
          listCached("files", FILE_OPTS).catch((): FileRec[] => []),
          listCached("posts", POST_OPTS).catch((): PostRec[] => []),
        ]);
        setWorks(visible(w ?? []));
        setFiles(visible(f ?? []));
        setPosts(visible((ps ?? []).filter((x) => x.collectionName === "posts")));
        setTiles(t);
        setError("");
      } catch (e) {
        setError(`Could not load tiles: ${errText(e)}`);
      }
    })();
  }, []);
  // the other board: a tile of the board left behind gives way to its counterpart there, or closes
  useEffect(() => {
    const t = tilesRef.current?.find((x) => x.id === selected);
    if (!t || onLayout(t, layoutOfColumns(columns))) return;
    const twin = counterpart(t, tilesRef.current ?? []);
    setSelected(twin?.id, false);
  }, [columns]);
  // phone: the tile screen starts at the top
  useEffect(() => {
    if (phone && selected) try { scrollTo?.(0, 0); } catch { /* jsdom */ }
  }, [phone, selected]);
  // #/home?add=1 (Station "New tile", the phone "New +" menu): open the Add-a-tile gallery
  const adding = route.query?.add === "1";
  const [gallery, setGallery] = useState(adding);
  useEffect(() => { if (adding) setGallery(true); }, [adding]);
  // opened from a link: bring the gallery panel into view (the phone sheet covers the screen anyway)
  useEffect(() => {
    if (!adding || !gallery || !tiles) return;
    try { document.getElementById("home-library")?.scrollIntoView?.({ block: "nearest" }); } catch { /* jsdom */ }
  }, [adding, gallery, !!tiles]);
  // tile templates step 4: the hole picker (the hole, its button for the focus) and a gallery card in a drag
  const [hole, setHole] = useState<{ rect: Rect; room: boolean; el: HTMLElement } | null>(null);
  const [incoming, setIncoming] = useState<Choice | null>(null);
  // after a hole is filled: the new tile's block gets the focus
  const [focusId, setFocusId] = useState<string | null>(null);
  useEffect(() => {
    if (!focusId) return;
    const el = document.querySelector<HTMLElement>(`.tile-block[data-tile-id="${focusId}"]`);
    if (el) { el.focus(); setFocusId(null); }
  });

  /**
   * Desktop: bring a tile of the board into view (the window scrolls; the inspector is sticky
   * and scrolls on its own). `force`: the "Show tile" button, which also scrolls a tile that is
   * only partly in view. Smooth unless the visitor asks for less motion.
   */
  const showTile = (id: string, force = false) => {
    const el = document.querySelector<HTMLElement>(`.tile-block[data-tile-id="${id}"]`);
    if (!el || typeof el.scrollIntoView !== "function") return;
    const r = el.getBoundingClientRect();
    const top = 56; // the sticky top bar
    const inView = force ? r.top >= top && r.bottom <= innerHeight : r.bottom > top && r.top < innerHeight;
    if (inView) return;
    const calm = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ block: r.height > innerHeight - top ? "start" : "center", behavior: calm ? "auto" : "smooth" });
  };
  // once on select: a tile chosen from a link or the keyboard may be off screen
  useEffect(() => {
    if (phone || !selected || !tiles) return;
    const t = setTimeout(() => showTile(selected), 60);
    return () => clearTimeout(t);
  }, [phone, selected, !!tiles]);

  /** Put stored records over the tiles shown now (no request). */
  const put = (recs: TileRec[]) =>
    setTiles((ts) => ts && ts.map((t) => { const r = recs.find((x) => x.id === t.id); return r ? merged(t, r) : t; }));
  /** The tiles from the session cache (data.ts keeps it up to date after every write). */
  const resync = async () => {
    try { setTiles(await loadTiles()); } catch { /* keep what shows */ }
  };

  /**
   * A board write (UX redesign Q1). `early` shows at once; the write runs; the toast says it
   * is saved (with Undo when given). On an error the early tiles go back and a toast says why.
   * No list reloads from the server: the cache is updated in place.
   */
  const run = async (fn: () => Promise<unknown>, ok: string, o: RunOpts = {}): Promise<boolean> => {
    const before = (o.early ?? []).map((r) => tilesRef.current?.find((t) => t.id === r.id)).filter((t): t is TileRec => !!t);
    if (o.early) put(o.early);
    if (o.busy) setBusy(true);
    inflight.current++;
    let good = false;
    try {
      await fn();
      good = true;
      toast(ok, "ok", o.undo ? { label: "Undo", run: o.undo } : undefined);
    } catch (e) {
      if (before.length) put(before);
      toast(`Could not save: ${errText(e)}`, "error");
    } finally {
      inflight.current--;
      if (inflight.current === 0) await resync();
      if (o.busy) setBusy(false);
    }
    return good;
  };

  // one computation per change of the tiles, the works or the width (Q1)
  const now = useMemo(() => new Date(), [tiles]);
  // "Coming up" preview (decisions "Coming up"): the board as the site draws it at that time; null: now
  const [previewAt, setPreviewAt] = useState<string | null>(null);
  const boardNow = useMemo(() => (previewAt ? new Date(previewAt) : now), [previewAt, now]);
  const which = layoutOfColumns(columns);
  const calc = useMemo(() => {
    const ts = tiles ?? [];
    return {
      order: movable(ts, which),
      shown: new Set(layout(ts, columns, now, works).places.map((p) => p.tile.id)),
      bad: badTiles(ts),
      h2: holes(ts, 2, now, works).length,
      h4: holes(ts, 4, now, works).length,
      // board notes, keyed like the Station warnings (dismiss.ts): tiles:<id>:<kind>, a pair tiles:<d>+<p>:pair-differs
      warned: [
        ...ts.flatMap((t) => tileWarningItems(t, works, tileName(t)).map((w) => ({ ids: [t.id], key: warnKey("tiles", t.id, w.kind), text: w.text }))),
        ...pairWarnings(ts, tileName).map((w) => ({ ids: w.ids, key: warnKey("tiles", w.ids.join("+"), "pair-differs"), text: w.text })),
      ],
      fromOther: addableFrom(ts, which),
      copies: copyArrangement(ts, which),
    };
  }, [tiles, works, columns, now]);
  const dis = useDismissed();
  // a dismissed note no longer outlines its tile
  const warnedIds = useMemo(() => new Set(dis.split(calc.warned).shown.flatMap((w) => w.ids)), [calc, dis.list]);
  const weight = useWeight(); // page-weight headroom (streamline Q7)
  const [seed] = useState(() => Math.floor(Math.random() * 1e6));
  const siteData = useMemo<SiteData>(
    () => ({ works, posts, files, unsplash, live, now, seed, citations, feeds, tiles: tiles ?? [], settings: siteSettings }),
    [works, posts, files, unsplash, live, now, seed, citations, feeds, tiles, siteSettings],
  );
  // the board: stored tiles, with the open inspector's unsaved fields over the selected one
  const shownTiles = useMemo(
    () => (tiles && draft && draft.id === selected ? tiles.map((t) => (t.id === draft.id ? merged(t, draft.fields) : t)) : tiles ?? []),
    [tiles, draft, selected],
  );
  // "Coming up" on this layout, by the site's rules (layout.ts comingUp), and the badge per replaced tile
  const coming = useMemo(() => comingUp(shownTiles, which, now, works), [shownTiles, which, now, works]);
  // Auto colour (decisions "Auto colour"): the style, and the shown suggestion while the preview is on (null: off)
  const [autoStyle, setAutoStyle] = useState<AutoStyle>("bands");
  const [autoSeed, setAutoSeed] = useState<number | null>(null);
  // a layout switch, a "Coming up" date preview or another tile in the inspector ends the preview
  useEffect(() => setAutoSeed(null), [which, previewAt]);
  useEffect(() => { if (selected) setAutoSeed(null); }, [selected]);
  const autoRes = useMemo(
    () => (autoSeed === null || !tiles ? null : autoColour(layout(tiles, columns, now, works).places, { which, style: autoStyle, seed: autoSeed })),
    [autoSeed, autoStyle, tiles, columns, now, works, which],
  );
  // what Apply writes: the changed tiles, and the queued successors of changed tiles (they take the
  // predecessor's colour; a successor with no flat colour, a full-bleed photo, is left out)
  const autoEdits = useMemo(() => {
    if (!autoRes || !tiles) return [];
    const byId = new Map(tiles.map((t) => [t.id, t]));
    const moved: Record<string, TileColour> = Object.fromEntries(autoRes.changed.map((id) => [id, autoRes.colours[id]]));
    const mine = tiles.filter((t) => !t.unpublish && ownLayout(t) === which);
    const succ = successorColours(mine, moved);
    const pred = new Map(mine.filter((t) => t.successor && t.successor in succ).map((t) => [t.successor as string, t]));
    return [...Object.entries(moved), ...Object.entries(succ)].flatMap(([id, to]) => {
      const t = byId.get(id);
      const from = t ? tileColour(t) : "photo";
      if (!t || from === "photo" || from === to) return [];
      const p = pred.get(id);
      return [{ id, to, from, name: tileName(t) + (p && !(id in moved) ? ` (replaces ${tileName(p)})` : "") }];
    });
  }, [autoRes, tiles, which]);
  // the board in the preview: the suggested colours over the stored tiles
  const boardTiles = useMemo(
    () => (autoRes ? shownTiles.map((t) => (autoRes.colours[t.id] ? merged(t, { settings: { ...t.settings, colour: autoRes.colours[t.id] } }) : t)) : shownTiles),
    [autoRes, shownTiles],
  );
  const then = useMemo(() => new Map(coming.filter((c) => c.replaces).map((c) => [c.replaces!.id, { name: tileLabel(c.tile), from: c.from }])), [coming]);

  if (!tiles) {
    return (
      <section class="screen" data-screen="home">
        <h1>Board</h1>
        {error ? <p class="error">{error}</p> : <p class="muted">Loading…</p>}
      </section>
    );
  }

  // board names in text: "phone board", "desktop board" (lower case)
  const whichName: string = which;
  const otherName: string = otherLayout(which);
  const { order, shown, bad, h2, h4, warned, fromOther, copies } = calc;
  const sel = tiles.find((t) => t.id === selected);

  /** The tile that owns the place of `id` (a shown successor stands in its predecessor's place). */
  const anchor = (id: string) => order.find((t) => t.id === id) ?? order.find((t) => t.successor === id);

  /** Undo of a layout change: store the slots the tiles had before (all at once). */
  const putBack = (old: TileRec[], text: string) => () => {
    const fields = old.map((t) => ({ id: t.id, f: layoutFields(withSlot(t, ownLayout(t), {})) }));
    void run(() => Promise.all(fields.map(({ id, f }) => save("tiles", id, f))), text,
      { early: fields.map(({ id, f }) => merged(tilesRef.current!.find((t) => t.id === id)!, f)) });
  };

  /** Swap two tiles: both saves run at the same time, and the board shows the new order at once. */
  const swap = (a: TileRec, b: TileRec, dir: 1 | -1) => {
    const [pa, pb] = swapPositions(a, b, dir, which);
    const next: TileRec[] = [];
    if (pa !== slotOf(a, which).position) next.push(merged(a, layoutFields(withSlot(a, which, { position: pa }))));
    if (pb !== slotOf(b, which).position) next.push(merged(b, layoutFields(withSlot(b, which, { position: pb }))));
    if (!next.length) return Promise.resolve(true);
    return run(
      () => Promise.all(next.map((t) => save("tiles", t.id, layoutFields(withSlot(t, which, {}))))),
      "Order saved.",
      { early: next, undo: putBack([a, b], "Undone.") },
    );
  };

  const move = (dir: 1 | -1) => {
    const i = order.findIndex((t) => t.id === selected);
    const other = order[i + dir];
    if (i < 0 || !other) return;
    void swap(order[i], other, dir);
  };

  const onSwap = (from: string, to: string) => {
    const a = anchor(from);
    const b = anchor(to);
    if (!a || !b || a.id === b.id) return;
    void swap(a, b, order.indexOf(b) > order.indexOf(a) ? 1 : -1);
  };

  /**
   * Insert (owner request 2026-12-03): the dragged tile goes before or after the target (null:
   * last) in this layout's order; the tiles after it move one place on. Only the tiles whose
   * position changes are saved, all at once; one Undo puts all of them back.
   */
  const onInsert = (from: string, to: string | null, side: InsertSide) => {
    const a = anchor(from);
    const b = to ? anchor(to) : null;
    if (!a || (to && !b) || a.id === b?.id) return;
    const next = insertOrder(order, a.id, b?.id ?? null, side);
    const changed = reorderFields(order, next, which);
    if (!changed.length) return;
    const early = changed.map(({ tile, fields }) => merged(tile, fields));
    const place = next.findIndex((t) => t.id === a.id) + 1;
    void run(
      () => Promise.all(changed.map(({ tile, fields }) => save("tiles", tile.id, fields))),
      `${tileName(a)} moved to place ${place}.`,
      { early, undo: putBack(changed.map((c) => c.tile), "Undone.") },
    );
  };

  /**
   * "Remove from queue" and "Match the size" (decisions "Coming up"): pending edits (coming.ts), all
   * at once, with Undo in the toast; a choice that removes a tile asks first.
   */
  const runEdits = (edits: Edit[], text: string, undo?: Edit[], undoText = "Undone.") => {
    const exec = (es: Edit[]) => Promise.all(es.map((e) => (e.remove ? markRemove("tiles", e.id) : save("tiles", e.id, e.fields!))));
    const early = (es: Edit[]) => es.filter((e) => e.fields).map((e) => merged(tilesRef.current!.find((t) => t.id === e.id)!, e.fields ?? {}));
    return run(() => exec(edits), text, {
      busy: true, early: early(edits),
      undo: undo ? () => void run(() => exec(undo), undoText, { busy: true, early: early(undo) }) : undefined,
    });
  };
  const onQueue = async (a: QueueAction) => {
    if (a.confirm) {
      const at = a.confirm.indexOf("?") + 1;
      if (!(await ask({ title: a.confirm.slice(0, at), body: a.confirm.slice(at).trim(), yes: a.confirm.split(" ")[0] }))) return;
    }
    if (a.edits.some((e) => e.remove && e.id === selected)) setSelected(undefined, false);
    void runEdits(a.edits, a.done, a.undo);
  };
  const onMatch = (c: Coming) => {
    const m = matchSize(c, which);
    if (!m) return;
    void runEdits([m.edit], `${tileLabel(c.tile)} now has the size of ${tileLabel(c.replaces!)}.`, [m.undo]);
  };

  /** Alt+Arrow on the board: one place earlier or later (as Move earlier / later). */
  const onStep = (id: string, dir: 1 | -1) => {
    const a = anchor(id);
    const i = a ? order.indexOf(a) : -1;
    const other = order[i + dir];
    if (i < 0 || !other) return;
    void swap(order[i], other, dir);
  };

  /** The inspector's autosave; another tab's save in between asks first (ui/Conflict.tsx). True when stored. */
  const onSave = async (f: TileFields): Promise<boolean> => {
    const t = tilesRef.current?.find((x) => x.id === selected) ?? sel!;
    try {
      const c = await conflict.check("tiles", t, f);
      if (c.choice === "cancel") return false;
      if (c.choice === "theirs") {
        clearDraft(`tiles/${t.id}`);
        if (c.theirs) put([c.theirs]);
        setRev((r) => r + 1);
        toast("Loaded the saved version.");
        return false;
      }
      const rec = await save("tiles", t.id, f);
      put([rec]);
      clearDraft(`tiles/${t.id}`);
      return true;
    } catch (e) {
      toast(`Could not save: ${errText(e)}`, "error");
      return false;
    }
  };

  const onRemove = async () => {
    const isNew = statusOf(sel!) === "New";
    const id = sel!.id;
    await run(async () => {
      await markRemove("tiles", id);
      clearDraft(`tiles/${id}`);
    }, isNew ? "Deleted." : "Removed. It leaves the site when you publish.", { busy: true });
    if (isNew) setSelected(undefined, false);
    setRev((r) => r + 1);
  };

  const onDiscard = async () => {
    const id = sel!.id;
    await run(async () => { await discard("tiles", id); clearDraft(`tiles/${id}`); }, "Changes discarded.", { busy: true });
    setRev((r) => r + 1);
  };

  /** Undo of an add: the new tile goes again (a New record is deleted, data.ts markRemove). */
  const undoAdd = (id: string, text: string) => () => {
    if (selected === id || tilesRef.current?.some((t) => t.id === id && selectedOf(route) === id)) setSelected(undefined, false);
    void run(async () => {
      await markRemove("tiles", id);
      clearDraft(`tiles/${id}`);
      setTiles((ts) => ts && ts.filter((t) => t.id !== id));
    }, text);
  };

  /**
   * A new tile on the board in view only (a preset gives its settings and shape): last there, or
   * at `position` (a gallery card dropped on a tile's edge). One write; the toast has Undo.
   */
  const onAdd = (type: string, picked?: string, preset?: Preset, position?: number) => {
    let made = "";
    return run(async () => {
      const size = REGISTRY[type].sizes.find((s) => s === picked) ?? REGISTRY[type].sizes[0];
      const shape = preset ? presetShape(preset, which) : { size };
      const settings = preset ? structuredClone(preset.settings) : starterSettings(type, siteData);
      const rec = await createDraft("tiles", { type, ...layoutFields({ [which]: { ...shape, position: position ?? lastPosition(tiles, which) } }), settings });
      made = rec.id;
      setTiles((ts) => (ts && !ts.some((t) => t.id === rec.id) ? [...ts, rec] : ts));
      setSelected(rec.id, false);
    }, preset ? `Tile added from preset “${preset.name}”.` : "Tile added.",
    { busy: true, undo: () => made && undoAdd(made, "Undone.")() });
  };

  /**
   * "Fill this hole" (tile templates step 4): a new tile of the pick in the hole, in the hole's
   * exact shape, on the board in view only. Its position is the earliest place in the order where
   * the site's placement puts it into that hole (fit.ts holePlacement), so no other tile moves and
   * nothing else is written. One write; the toast has Undo. The focus goes to the new tile.
   */
  const fillHole = (rect: Rect, room: boolean, c: Choice) => {
    const shape = holeShape(rect);
    if (!fits(c.type, shape, which)) { toast(`${typeName(c.type)} does not fit this gap.`, "error"); return; }
    if (!addable(tiles, which).includes(c.type)) { toast(`${typeName(c.type)} is already on the ${whichName} board.`, "error"); return; }
    const at = holePlacement(tiles, order, columns, now, works, which, { row: rect.row, col: rect.col }, shape);
    const settings = c.preset ? structuredClone(c.preset.settings) : starterSettings(c.type, siteData);
    const name = c.preset ? `“${c.preset.name}”` : typeName(c.type);
    let made = "";
    setHole(null);
    void run(async () => {
      const rec = await createDraft("tiles", {
        type: c.type, ...layoutFields({ [which]: { position: at.position, size: sizeFor(shape, which), span: shape } }), settings,
      });
      made = rec.id;
      setTiles((ts) => (ts && !ts.some((t) => t.id === rec.id) ? [...ts, rec] : ts));
      setFocusId(rec.id);
    }, at.exact
      ? `${name} added ${room ? "below the board" : "in the gap"}.`
      : `${name} added in an earlier gap of the same shape.`,
    { busy: true, undo: () => made && undoAdd(made, "Undone.")() });
  };

  /** A gallery card dropped on the board (desktop): into a hole, or before / after a tile, or last. */
  const onDropNew = (to: { hole: Rect; room: boolean } | { target: string | null; side: InsertSide }) => {
    const c = incoming;
    setIncoming(null);
    if (!c) return;
    if ("hole" in to) { fillHole(to.hole, to.room, c); return; }
    if (!addable(tiles, which).includes(c.type)) { toast(`${typeName(c.type)} is already on the ${whichName} board.`, "error"); return; }
    const b = to.target ? anchor(to.target) : null;
    const i = b ? order.indexOf(b) + (to.side === "after" ? 1 : 0) : order.length;
    void onAdd(c.type, undefined, c.preset, positionAt(tiles, order, i, which));
  };

  /** "Add tiles from Desktop / Phone": a copy of each on this board, at its end, in their order. */
  const addFrom = (list: TileRec[]) =>
    run(async () => {
      const made: TileRec[] = [];
      for (const [n, t] of list.entries()) made.push(await createDraft("tiles", copyFields(t, which, lastPosition(tiles, which, n))));
      setTiles((ts) => ts && [...ts, ...made.filter((m) => !ts.some((t) => t.id === m.id))]);
    }, `${list.length === 1 ? tileName(list[0]) : `${list.length} tiles`} duplicated to the ${whichName} board.`, { busy: true });

  const onDuplicate = () =>
    run(async () => {
      const copy = await duplicateTile(sel!, tiles);
      setTiles((ts) => (ts && !ts.some((t) => t.id === copy.id) ? [...ts, copy] : ts));
      setSelected(copy.id, false);
    }, "Duplicated to the end of the board.", { busy: true });

  /** "Copy to Phone / Desktop": overwrite the matching tile there, or add a copy at the end. No link stays. */
  const onCopyOther = () => {
    const t = tilesRef.current?.find((x) => x.id === sel?.id) ?? sel!;
    const to = otherLayout(ownLayout(t));
    const toName: string = to;
    const twin = counterpart(t, tiles);
    return run(async () => {
      if (twin) put([await save("tiles", twin.id, overwriteFields(t, twin))]);
      else {
        const rec = await createDraft("tiles", copyFields(t, to, lastPosition(tiles, to)));
        setTiles((ts) => (ts && !ts.some((x) => x.id === rec.id) ? [...ts, rec] : ts));
      }
    }, twin ? `${tileName(t)} duplicated over the ${toName} tile.` : `${tileName(t)} duplicated to the end of the ${toName} board.`, { busy: true });
  };

  /** "Save as preset": the type, the settings and the suggested shape per layout. */
  const onSavePreset = async (name: string, settings: Record<string, unknown>): Promise<boolean> => {
    const t = merged(sel!, draft && draft.id === sel!.id ? draft.fields : {});
    const own = ownLayout(t);
    const to = otherLayout(own);
    const { hidden: _h, ...here } = slotOf(t, own);
    const twin = counterpart(t, tiles);
    const there = twin ? slotOf(twin, to) : slotFor(here, to);
    const shape = (s: { size: TileSize; span?: TileSpan }, w: typeof own) => (validSpan(s.span, w) ? { size: s.size, span: s.span } : { size: s.size });
    const { filler: _f, blank: _b, ...keep } = settings;
    try {
      const made = await createPreset({ name, type: t.type, settings: structuredClone(keep), shapes: { [own]: shape(here, own), [to]: shape(there, to) } });
      setPresets((ps) => [...ps.filter((x) => x.id !== made.id), made].sort((a, b) => a.name.localeCompare(b.name)));
      toast("Preset saved.", "ok");
      return true;
    } catch (e) {
      toast(`Could not save preset: ${errText(e)}`, "error");
      return false;
    }
  };
  const onRenamePreset = async (x: Preset, name: string) => {
    try {
      const made = await renamePreset(x.id, name);
      setPresets((ps) => ps.map((p) => (p.id === made.id ? made : p)).sort((a, b) => a.name.localeCompare(b.name)));
      toast("Preset renamed.", "ok");
    } catch (e) { toast(`Could not rename preset: ${errText(e)}`, "error"); }
  };
  const onDeletePreset = async (x: Preset) => {
    try {
      await deletePreset(x.id);
      setPresets((ps) => ps.filter((p) => p.id !== x.id));
      toast("Deleted.", "ok");
    } catch (e) { toast(`Could not delete preset: ${errText(e)}`, "error"); }
  };

  /** A drag or Shift+Arrow resize ended: the new span of this layout, saved as a pending change. */
  const onResize = async (id: string, span: TileSpan) => {
    const t = tiles.find((x) => x.id === id);
    if (!t) return;
    const fields = layoutFields(withSlot(t, which, { span }));
    const old = slotOf(t, which).span;
    const ok = await run(() => save("tiles", id, fields), `Shape saved: ${spanLabel(span)}.`, {
      early: [merged(t, fields)],
      undo: () => {
        putBack([t], "Undone.")();
        if (id === selected) setPatch((x) => ({ which, span: old, n: (x?.n ?? 0) + 1 }));
      },
    });
    if (ok && id === selected) setPatch((x) => ({ which, span, n: (x?.n ?? 0) + 1 }));
  };

  /**
   * Auto colour Apply: every changed tile of the preview and the queued successors of changed tiles
   * (they take the predecessor's colour) in one batch; one Undo puts the old settings back. Auto
   * colours are not pinned.
   */
  const onAutoApply = () => {
    if (!autoRes) return;
    const edits = autoEdits;
    setAutoSeed(null);
    if (!edits.length) return;
    // Undo puts back only the colour of each tile (a later edit of its other settings stays)
    const withColour = (id: string, c: TileColour | undefined) => {
      const cur = { ...((tilesRef.current!.find((t) => t.id === id)?.settings ?? {}) as Record<string, unknown>) };
      if (c) cur.colour = c; else delete cur.colour;
      return { id, f: { settings: cur } };
    };
    const oldColour = new Map(edits.map((e) => [e.id, tiles.find((t) => t.id === e.id)?.settings?.colour as TileColour | undefined]));
    const exec = (list: { id: string; f: { settings: Record<string, unknown> } }[]) => Promise.all(list.map(({ id, f }) => save("tiles", id, f)));
    const early = (list: { id: string; f: { settings: Record<string, unknown> } }[]) => list.map(({ id, f }) => merged(tilesRef.current!.find((t) => t.id === id)!, f));
    const neu = edits.map((e) => withColour(e.id, e.to));
    const label = autoRes.line.split(":")[0];
    void run(() => exec(neu), `${label} colours applied to ${edits.length} tile(s).`, {
      busy: true, early: early(neu),
      undo: () => {
        const old = edits.map((e) => withColour(e.id, oldColour.get(e.id)));
        void run(() => exec(old), "Undone.", { busy: true, early: early(old) });
      },
    });
  };

  /** The lock on a pinned tile: unpin it (the colour stays; Auto colour may change it later). One save, Undo. */
  const onUnpin = (id: string) => {
    const t = tiles.find((x) => x.id === id);
    if (!t) return;
    // the open inspector holds the tile's settings: close it first (it asks about unsaved changes)
    if (id === selected) { ifLeaving(() => { setSelected(undefined, false); unpin(t); }); return; }
    unpin(t);
  };
  const unpin = (t: TileRec) => {
    const id = t.id;
    const { colour_pin: _p, ...rest } = (t.settings ?? {}) as Record<string, unknown>;
    const back = { settings: t.settings ?? {} };
    void run(() => save("tiles", id, { settings: rest }), `${tileName(t)} unpinned. Auto colour can change it.`, {
      early: [merged(t, { settings: rest })],
      undo: () => void run(() => save("tiles", id, back), "Undone.", { early: [merged(t, back)] }),
    });
  };

  const onDraft = (f: TileFields) => setDraft(sel ? { id: sel.id, fields: f } : null);

  const onUploaded = (rec: FileRec) => setFiles((f) => [...f.filter((x) => x.id !== rec.id), rec]);

  const onCopy = () => {
    const old = copies.updates.map((c) => tiles.find((t) => t.id === c.id)!).filter(Boolean);
    return run(async () => {
      await Promise.all(copies.updates.map((c) => save("tiles", c.id, c.fields)));
      const made: TileRec[] = [];
      for (const f of copies.creates) made.push(await createDraft("tiles", f));
      if (made.length) setTiles((ts) => ts && [...ts, ...made.filter((m) => !ts.some((t) => t.id === m.id))]);
    }, `Duplicated to the ${otherName} board${copies.creates.length ? ` (${copies.creates.length} new tile(s))` : ""}.`,
    { early: copies.updates.map((c) => merged(tiles.find((t) => t.id === c.id)!, c.fields)), ...(copies.creates.length ? {} : { undo: putBack(old, "Undone.") }), busy: true });
  };

  const inspector = (top?: preact.ComponentChildren) => sel && (
    <Inspector
      key={`${sel.id}:${rev}`}
      tile={sel}
      fitNote={fitNotes.get(sel.id)}
      site={siteSettings}
      profile={feeds.profile}
      tiles={tiles}
      works={works}
      which={which}
      index={order.indexOf(sel)}
      count={order.length}
      files={files}
      onUploaded={onUploaded}
      busy={busy}
      onSave={onSave}
      onRestored={() => setRev((r) => r + 1)}
      onRemove={onRemove}
      onDiscard={onDiscard}
      onMove={move}
      onClose={() => setSelected(undefined)}
      onDuplicate={onDuplicate}
      onCopyOther={onCopyOther}
      onSavePreset={onSavePreset}
      onDraft={onDraft}
      shapePatch={patch}
      liveSpan={liveShape && liveShape.id === sel.id ? { which, span: liveShape.span } : undefined}
      top={top}
      onShow={phone ? undefined : () => showTile(sel.id, true)}
      pin={!phone}
    />
  );

  if (phone && sel) {
    const preview = shownTiles.find((t) => t.id === sel.id) ?? sel;
    return (
      <section class="screen home-tile-screen" data-screen="home" data-view="tile">
        <p><a class="back" href={href("home")}>← Board</a></p>
        {inspector(
          <div class="home-preview-bar">
            <TilePreview t={preview} data={siteData} which={ownLayout(preview)} />
          </div>,
        )}
        {conflict.dialog}
      </section>
    );
  }

  return (
    <section class="screen" data-screen="home">
      <div class={sel || (gallery && !phone) ? "split" : undefined}>
        <div>
          <div class="row home-head">
            <h1>Board</h1>
            <div class="row">
              <div class="seg" role="group" aria-label="Preview width">
                <button type="button" aria-pressed={columns === 2 ? "true" : "false"} onClick={() => setColumns(2)}>Phone</button>
                <button type="button" aria-pressed={columns === 4 ? "true" : "false"} onClick={() => setColumns(4)}>Desktop</button>
              </div>
              {columns === 4 && (
                <div class="seg home-width-ref" role="group" aria-label="Desktop screen width">
                  {DESKTOP_WIDTHS.map((w) => (
                    <button type="button" aria-pressed={refWidth === w ? "true" : "false"} onClick={() => setRefWidth(w)}>{w} px</button>
                  ))}
                </div>
              )}
              <button type="button" class="btn btn-navy home-add" aria-expanded={gallery ? "true" : "false"} aria-controls="home-library"
                onClick={() => {
                  if (gallery) { setGallery(false); return; }
                  const open = () => setGallery(true);
                  if (sel) ifLeaving(() => { setSelected(undefined, false); open(); }); else open();
                }}>
                + Add tile
              </button>
            </div>
          </div>
          <Help id="board-intro">
            <p>Select a tile to edit it, or a gap to fill it. Drag a tile to move it; drag an edge to change its shape.</p>
            <p>Publish stops if text does not fit a tile at 390, 1440 or 1920 px.</p>
          </Help>
          {homeLine(weight) && <p class="hint home-weight" data-weight>{homeLine(weight)} A new tile adds 1.3 to 1.5 KB.</p>}
          {error && <p class="error">{error}</p>}
          {(h2 > 0 || h4 > 0) && (
            <p class="error" role="alert">
              Gaps: {areas(h2)} on the phone board, {areas(h4)} on the desktop board. Resize or add a tile to fill them.
            </p>
          )}
          <Notes items={warned} class="home-warn" />
          {bad.map((t) => (isTileType(t.type) ? (
            <p class="error">
              {tileName(t)}: size “{t.size}” does not exist for this type. Pick another size.
            </p>
          ) : (
            // a stored type the registry lacks (records.ts keeps it; the site build stops on it): open it to remove it
            <p class="error home-unknown" data-tile-id={t.id}>
              <a href={href("home", "tile", t.id)}>Unknown type: {String(t.type)}</a>. The site cannot show it, and Publish stops on it. Open it and remove it.
            </p>
          )))}
          {previewAt && (
            <p class="home-preview-at" role="status">
              <span>Preview: the {whichName} board on {day(previewAt)}.</span>
              <button type="button" class="btn btn-quiet" onClick={() => setPreviewAt(null)}>Back to now</button>
            </p>
          )}
          <AutoColour
            style={autoStyle} on={autoSeed !== null} result={autoRes} whichName={whichName} busy={busy}
            pinned={order.filter((t) => isPinned(t)).length}
            changes={autoEdits}
            onStyle={(s) => { setAutoStyle(s); if (autoSeed !== null) setAutoSeed(0); }}
            onStart={() => {
              const start = () => setAutoSeed(0);
              if (sel) ifLeaving(() => { setSelected(undefined, false); start(); }); else start();
            }}
            onNext={() => setAutoSeed((n) => (n ?? 0) + 1)}
            onApply={onAutoApply}
            onCancel={() => setAutoSeed(null)}
          />
          <Board
            tiles={boardTiles} works={works} posts={posts} files={files} unsplash={unsplash} live={live} citations={citations} feeds={feeds} settings={siteSettings} warned={warnedIds}
            columns={columns} width={refWidth} now={boardNow} selected={selected} onSelect={setSelected} onSwap={onSwap} onResize={onResize}
            then={previewAt ? undefined : then}
            order={order} onInsert={onInsert} onStep={onStep}
            onLive={setLiveShape}
            onHole={(rect, el, room) => setHole({ rect, room, el })}
            incoming={incoming ? { type: incoming.type, label: incoming.preset ? incoming.preset.name : typeName(incoming.type) } : null}
            onDropNew={onDropNew}
            onFit={setFitNotes}
            marked={autoRes ? new Set(autoRes.changed) : undefined}
            onUnpin={onUnpin}
          />

          <div class="row home-copy">
            <button type="button" class="btn btn-quiet" disabled={busy || copies.updates.length + copies.creates.length === 0} onClick={onCopy}>
              Duplicate board to {otherName}
            </button>
            <span class="muted">
              {copies.updates.length + copies.creates.length === 0
                ? `The ${otherName} board has the same order.`
                : `${copies.updates.length} tile(s) move on the ${otherName} board${copies.creates.length ? `, ${copies.creates.length} new` : ""}.`}
            </span>
            <Help id="board-copy" label="About this button" class="home-copy-note">
              Matching tiles on the {otherName} board move to the same place; other tiles get a duplicate. The {otherName} board keeps its other tiles.{" "}
              {which === "desktop"
                ? "A shape 6 or more columns wide becomes full width on the phone; a narrower shape becomes 1 column."
                : "Each phone column becomes 3 desktop columns; heights stay."}
            </Help>
          </div>

          <ComingUp
            coming={coming} tiles={tiles} shown={shown} which={which} whichName={whichName} now={now} busy={busy} selected={selected}
            previewAt={previewAt} onPreview={setPreviewAt} onOpen={(id) => setSelected(id)} onAction={onQueue} onMatch={onMatch}
          />

          <section class="home-off home-from" aria-labelledby="home-from-h">
            <h2 id="home-from-h">Add from {otherName} board</h2>
            {fromOther.length === 0 ? (
              <p class="muted">All {otherName} tiles are on this board.</p>
            ) : (
              <>
                <ul class="list">
                  {fromOther.map((t) => (
                    <li class="row">
                      <span>{tileName(t)} ({slotOf(t, otherLayout(which)).size})</span>
                      <button type="button" class="btn btn-quiet" disabled={busy} aria-label={`Add duplicate of ${tileName(t)}`} onClick={() => addFrom([t])}>Add duplicate</button>
                    </li>
                  ))}
                </ul>
                <button type="button" class="btn" disabled={busy} onClick={() => addFrom(fromOther)}>Add all ({fromOther.length})</button>
              </>
            )}
          </section>

        </div>
        {sel && inspector(
          <div class="home-preview-bar home-insp-mini">
            <TilePreview t={boardTiles.find((t) => t.id === sel.id) ?? sel} data={siteData} which={which} maxWidth={290} maxHeight={120} />
          </div>,
        )}
        {!sel && gallery && (
          <Library
            tiles={tiles} which={which} busy={busy} onAdd={(type, size, preset) => void onAdd(type, size, preset)} data={siteData} phone={phone}
            presets={presets} onRenamePreset={onRenamePreset} onDeletePreset={onDeletePreset}
            onClose={() => { setGallery(false); if (adding) go("home"); }} onDrag={setIncoming}
          />
        )}
        {(sel || (gallery && !phone)) && <SplitHandle />}
      </div>
      {hole && (
        <HolePicker
          shape={holeShape(hole.rect)} which={which} room={hole.room} can={new Set(addable(tiles, which))} presets={presets} data={siteData}
          busy={busy} back={hole.el} phone={phone} onPick={(c) => fillHole(hole.rect, hole.room, c)} onClose={() => setHole(null)}
        />
      )}
      {conflict.dialog}
    </section>
  );
}
