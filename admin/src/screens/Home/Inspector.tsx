/**
 * Inspector: edit one tile. Form order (tile templates step 3, 2026-12-04, decision "Tile editor (Q6)"):
 *   1. View (generated from the template's schema, SchemaForm part="view")
 *   2. the type's content fields: the Photo and Text forms, the FeaturedPaper work and headline,
 *      the plain fields (fields.ts: place, when, text, detail, status, ...; split-flap fields
 *      stop at their limit)
 *   3. the generated content options (SchemaForm part="options": the template's own options,
 *      then Label and Live dot)
 *   4. Show (list tiles), Show from / Show until, the tile that replaces it when it ends, and the
 *      Burmese label (tiles.i18n.mm.label, web/src/lib/tile-i18n.ts; only while the Burmese site is on)
 *   0. "Look" (2026-12-06), near the top: the colour (Default = the type's category colour, or a
 *      colour in settings.colour) and the template's look options (SchemaForm part="look")
 *   5. "Layout": size, shape, order
 * List tiles (registry maxCount) get "Show": 1 to the size's maximum, or empty for the maximum.
 * With a free span the maximum comes from the span (spancaps.json); during a resize on the
 * board (liveSpan) the list follows the span at once.
 * FeaturedPaper gets a work picker and a headline, prefilled from the work's short
 * title (or the start of its title) when the headline is empty.
 * Save keeps the change private (pending) until Publish; position is changed
 * only by Move earlier / Move later and by drag on the board.
 * Tile templates step 2 (2026-12-04): each tile record belongs to one layout, so the
 * inspector edits that layout only: Size, Width and Height, Colour (settings.colour) and
 * the order. "Copy to Phone / Desktop" makes or overwrites a separate record on the other
 * layout; "Copy settings from the other layout" takes the counterpart's content into this
 * form; a phone/desktop pair that differs on content shows a warning. "Save as preset"
 * stores this tile's settings in `tile_presets`.
 * v3 ("OsloMet pass"): Width and Height give a free span (layout[which].span; "Use the
 * size's shape" drops it), White is a colour, and Photo, Text and big covers have their own
 * forms (TileForms.tsx).
 * Deterministic board (2026-12-03): every change goes to the board at once (onDraft, before
 * Save); a resize on the board (shapePatch) sets this layout's Width and Height here. That
 * resize is already saved, so a form with no other change stays clean.
 *
 * UX redesign (2026-12-03):
 *   Q3  no Save button: every change saves by itself (ui/autosave.tsx). Typing waits 800 ms,
 *       a click or a pick saves at once. The save line says "Saved" and has Undo. The conflict check
 *       (Home onSave) and the local draft (useEditorSafety, `autosaved`) stay.
 *   Q6  the content fields come first; "Look and layout" (size, shape, colours, order) comes
 *       next, folded in a <details> (its open state is kept in localStorage).
 */
import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import {
  GRID_COLS, MAX_SPAN_ROWS, REGISTRY, ROW_UNITS, SPANS, TILE_COLOURS, bigCoverCounts, categoryColour, cutWords, forLayout,
  layoutNameOf, maxCountAny, showCount, sizeSpan, slotOf, type LayoutName, type LayoutSlot, type TileColour, type TileLayouts, type TileSpan,
} from "@site/lib/tiles";
import type { TileSize } from "@site/lib/pb";
import { Field, History, StatusPill, useEditorSafety } from "../../ui";
import { WhyButton } from "../../ui/Why";
import { useAutosave } from "../../ui/autosave";
import { statusOf } from "../../status";
import { fieldsFor, flapMax, type SettingField } from "./fields";
import { tileName } from "./Board";
import { contentDiff, counterpart, coverMode, keyName, layoutFields, otherLayout, settingsFromTwin, tileWarnings } from "./layout";
import { PhotoForm, storableSettings, TextForm, trimTexts } from "./TileForms";
import { isPhotoType } from "@site/lib/photo-type";
import { photoMode } from "./photo";
import { SchemaForm } from "./SchemaForm";
import { useLanguagesLive } from "../../burmese";
import { currentDraft } from "../../history";
import { legacyToI18n, setTileText, tileI18n, type TileI18n, type TileText } from "@site/lib/tile-i18n";
import { ON_END, onEndOf, type OnEnd } from "@site/lib/tiles";
import { tileLabel } from "./coming";
import { Help } from "../../ui/Help";
import { merged, type FileRec, type TileRec, type WorkRec } from "../../records";
import type { SiteData } from "./TileView";

/** The hint under "When it ends" (decisions "When it ends"). */
function whenEndsHint(v: OnEnd | "tile"): string {
  const when = "After the end date, or after a Countdown hides.";
  if (v === "tile") return `${when} The tile you pick takes this place. Until you publish, a tile of another size shows the duck.`;
  if (v === "duck") return `${when} The duck takes this place. Nothing moves.`;
  if (v === "none") return `${when} The tiles after it move up to close the gap.`;
  return `${when} A blank tile in this colour holds the place. Nothing moves.`;
}

/** Headline a FeaturedPaper starts with: the work's short title, else its title cut to 48 characters. */
export function headlineFor(w: WorkRec | undefined): string {
  if (!w) return "";
  return String(w.short_title ?? "").trim() || cutWords(String(w.title ?? ""), 48);
}

const SIZES = Object.keys(SPANS) as TileSize[];
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** "2027-01-15 00:00:00.000Z" → "2027-01-15" for a date input. */
const dateOf = (iso: string | null | undefined) => (iso ? String(iso).slice(0, 10) : "");
/** Height choices in board rows: 0.5 to MAX_SPAN_ROWS in steps of 0.5. */
const HEIGHTS = Array.from({ length: MAX_SPAN_ROWS * ROW_UNITS }, (_, i) => (i + 1) / ROW_UNITS);
const rowsName = (r: number) => `${r.toLocaleString("en-US")} ${r === 1 ? "row" : "rows"}`;
const colsName = (c: number) => `${c} ${c === 1 ? "column" : "columns"}`;

/** A slot with its span (none = the size's shape). */
const slotWith = (position: number, size: TileSize, span?: TileSpan): LayoutSlot => (span ? { position, size, span } : { position, size });

/** Date input value → PocketBase date (UTC midnight), or "" for none. */
const isoOf = (d: string) => (d ? `${d} 00:00:00.000Z` : "");

export type TileFields = {
  /** size and position: a mirror of the record's slot */
  size: string;
  position: number;
  /** the record's one slot ({[layout_name]: slot}) */
  layout: Partial<TileLayouts>;
  layout_name?: LayoutName;
  settings: Record<string, unknown>;
  show_from: string;
  show_until: string;
  successor: string;
  /** text per language ({mm: {label, title, text}}; localisation S3, migration 1700000026) */
  i18n: TileI18n;
};

/** A span the board saved for this tile (a resize); `n` counts, so the same span twice still applies. */
export type ShapePatch = { which: LayoutName; span: TileSpan | undefined; n: number };

const LOOK_KEY = "htb-tile-look-open";
const lookOpen = () => { try { return localStorage.getItem(LOOK_KEY) === "1"; } catch { return false; } };

type Props = {
  tile: TileRec;
  /** the fields as they stand now, on every change (the board shows them before Save) */
  onDraft?: (fields: TileFields) => void;
  /** a resize the board saved: set that layout's span here */
  shapePatch?: ShapePatch;
  /** a resize in progress on the board: the Show list follows this span until it is saved */
  liveSpan?: { which: LayoutName; span: TileSpan };
  /** the layout the board shows: Size changes this layout's size */
  which?: LayoutName;
  tiles: TileRec[];
  /** works records (working copies), for the FeaturedPaper picker */
  works?: WorkRec[];
  /** files records (working copies), for the Photo image picker */
  files?: FileRec[];
  /** a Photo upload made a new files record */
  onUploaded?: (rec: FileRec) => void;
  /** index in board order, and how many tiles can move (Move earlier / later). */
  index: number;
  count: number;
  busy: boolean;
  /** resolves true when the tile was saved (the autosave calls it) */
  onSave: (fields: TileFields) => Promise<boolean> | void;
  /** a History restore was stored: Home makes a new form from the restored tile */
  onRestored?: () => void;
  /** shown above the form (the sticky live preview) */
  top?: ComponentChildren;
  /** desktop: the head and `top` stay at the top of the panel while the form scrolls */
  pin?: boolean;
  /** desktop: scroll the board so this tile is in view ("Show tile") */
  onShow?: () => void;
  onRemove: () => void;
  onDiscard: () => void;
  onMove: (dir: 1 | -1) => void;
  onClose: () => void;
  /** a new Draft copy of this tile */
  onDuplicate?: () => void;
  /** "Copy to Phone / Desktop": make or overwrite a separate record on the other layout */
  onCopyOther?: () => void;
  /** "Save as preset": store these settings in tile_presets under `name` */
  onSavePreset?: (name: string, settings: Record<string, unknown>) => Promise<boolean> | void;
  /** settings.data (Based in: the Clock's Automatic zone, the Working hours line); undefined while it loads */
  site?: SiteData["settings"];
  /** the profile working copy (the Contact tile's entries); undefined while it loads */
  profile?: Record<string, any>;
  /** a Text tile that does not fit on the board (Board measures it, textFit.ts): the sentence to show */
  fitNote?: string;
};

export function Inspector(p: Props) {
  const t = p.tile;
  const spec = REGISTRY[t.type];
  // the record's own layout (an older record on both layouts: the board in view)
  const which: LayoutName = layoutNameOf(t) ?? p.which ?? "desktop";
  const other = otherLayout(which);
  const [size, setSizeNow] = useState<TileSize>(() => slotOf(t, which).size);
  const setSize = (s: string) => setSizeNow(s as TileSize);
  const [span, setSpanNow] = useState<TileSpan | undefined>(() => slotOf(t, which).span);
  /** the shape this layout shows now, in board columns of the grid and board rows */
  const shape = span ?? (() => { const s = sizeSpan(size, which); return { cols: s.w, rows: s.h / ROW_UNITS }; })();
  const setSpan = (patch: Partial<TileSpan> | null) => setSpanNow(patch ? { ...shape, ...patch } : undefined);
  const works = p.works ?? [];
  const [settings, setSettings] = useState<Record<string, unknown>>(() => {
    // an older record: its settings as this layout's record has them (its phone colour on the phone)
    // the Burmese title and text of a record from before migration 1700000026 move to i18n (below)
    const s0: Record<string, unknown> = { ...(legacyToI18n({ settings: forLayout(t, which).settings ?? {} }).settings ?? {}) };
    // FeaturedPaper: an empty headline starts as the work's short title (stored on Save)
    if (t.type === "FeaturedPaper" && s0.work && !String(s0.headline ?? "").trim()) {
      const h = headlineFor(works.find((w) => w.id === s0.work));
      if (h) s0.headline = h;
    }
    return s0;
  });
  // dates stay as stored until the owner edits them (a stored time of day is kept)
  const [showFrom, setShowFrom] = useState<string>(t.show_from ?? "");
  const [showUntil, setShowUntil] = useState<string>(t.show_until ?? "");
  const [successor, setSuccessor] = useState<string>(t.successor ?? "");
  const [i18n, setI18n] = useState<TileI18n>(() => tileI18n(t));
  const setTr = (id: string, key: keyof TileText, v: string | undefined) => setI18n((x) => setTileText(x, id, key, v));
  const langs = useLanguagesLive();
  const burmese = langs ? langs.some((l) => l.id === "mm" && l.enabled) : null;
  const status = statusOf(t);
  const name = tileName(t);
  const missing = SIZES.filter((s) => !spec?.sizes.includes(s));

  const colour = TILE_COLOURS.includes(settings.colour as TileColour) ? (settings.colour as TileColour) : "";
  // a tinted Photo blends over navy unless the tile names a colour (tileColour)
  // portrait art: the tile colour is the paper, yellow by default (plan 2026-12-05-portrait-tile P4)
  const photoDefault: TileColour = photoMode(settings, t.type).instant ? "white" : photoMode(settings, t.type).portrait ? "yellow" : "navy";
  const defaultColour: TileColour = isPhotoType(t.type) ? photoDefault : categoryColour(t.type);
  // a colour set by hand is pinned: Auto colour keeps it (decisions "Auto colour"); Default clears both
  const setColour = (c: TileColour | "") =>
    setSettings((s) => {
      const next = { ...s };
      if (c) Object.assign(next, { colour: c, colour_pin: true });
      else { delete next.colour; delete next.colour_pin; }
      return next;
    });
  const pinned = settings.colour_pin === true && colour !== "";
  const unpin = () => setSettings((s) => { const { colour_pin: _p, ...rest } = s; return rest; });
  /** v3 forms: "" and undefined remove the key; alt keeps "" (decorative). */
  const setOne = (key: string, v: unknown) =>
    setSettings((s) => {
      const next = { ...s };
      if (v === undefined || (v === "" && key !== "alt")) delete next[key];
      else next[key] = v;
      return next;
    });

  const setKey = (f: SettingField, v: string) => {
    const max = flapMax(t.type, f.key);
    const val = max !== undefined ? v.slice(0, max) : v;
    setSettings((s) => {
      const next = { ...s };
      if (val === "") delete next[f.key];
      else next[f.key] = f.number && !Number.isNaN(Number(val)) ? Number(val) : val;
      return next;
    });
  };

  // cover tiles: the view sets how they count (step 3; layout.ts coverMode, as Covers.astro)
  const { big, single, countType } = coverMode({ type: t.type, settings });
  const position = () => slotOf(p.tile, which).position;
  const layoutNow = (): Partial<TileLayouts> => ({ [which]: slotWith(position(), size, span) });
  // the Show list follows the span at once, also while the board resizes the tile (liveSpan)
  const spanNow = p.liveSpan && p.liveSpan.which === which ? p.liveSpan.span : span;
  const now = merged(t, { type: countType, size, position: 0, settings, layout_name: which, layout: { [which]: slotWith(0, size, spanNow) } });
  const key = which === "desktop" ? "d" : "p";
  const bigCaps = big ? bigCoverCounts(merged(now, { settings: { ...settings, count: undefined } })) : undefined;
  const max = single ? undefined : big ? bigCaps![key] : maxCountAny(countType, { [which]: size }, { [which]: spanNow });
  const shows = () => (big ? bigCoverCounts(now)[key] : showCount(now, which));
  const count = settings.count === undefined || settings.count === "" ? "" : String(settings.count);
  const setCount = (v: string) =>
    setSettings((s) => {
      const next = { ...s };
      if (v === "") delete next.count;
      else next.count = Number(v);
      return next;
    });
  const pickWork = (id: string) =>
    setSettings((s) => {
      const next = { ...s };
      if (id) next.work = id;
      else delete next.work;
      if (id && !String(s.headline ?? "").trim()) {
        const h = headlineFor(works.find((w) => w.id === id));
        if (h) next.headline = h;
      }
      return next;
    });
  const pickable = works
    .filter((w) => !w.unpublish)
    .sort((a, b) => String(b.date ?? "").localeCompare(String(a.date ?? "")));
  const warnings = tileWarnings(merged(t, { ...layoutFields(layoutNow()), settings }), works, name);

  // Q3: every change saves by itself (ui/autosave.tsx); the local draft and the leave guard stay (ui/safety.tsx)
  type Draft = { size: TileSize; span?: TileSpan; settings: typeof settings; showFrom: string; showUntil: string; successor: string; i18n: TileI18n };
  const state: Draft = { size, span, settings, showFrom, showUntil, successor, i18n };
  const latest = useRef(p);
  latest.current = p;
  /** The fields to store for a form state (the position comes from the tile as it is now). */
  const fieldsOf = (d: Draft): TileFields => {
    const tile = latest.current.tile;
    return {
      ...layoutFields({ [which]: slotWith(slotOf(tile, which).position, d.size, d.span) }),
      // an unsafe link stays in the field (with its error), never in the record
      settings: storableSettings(tile.type, d.settings, forLayout(tile, which).settings),
      show_from: d.showFrom, show_until: d.showUntil, successor: d.successor,
      // a Text tile's other-language title and text without trailing white space, as the English ones
      i18n: tile.type === "Text" ? Object.fromEntries(Object.entries(d.i18n).map(([id, tr]) => [id, trimTexts(tr as Record<string, unknown>)])) as TileI18n : d.i18n,
    };
  };
  const fieldsNow = (): TileFields => fieldsOf(state);
  const restore = (d0: Draft) => {
    // a draft this browser kept from before migration 1700000026 (labelMm, title_my, text_my)
    const d = currentDraft(d0) as Draft;
    setSizeNow(d.size); setSpanNow(d.span); setSettings(d.settings); setShowFrom(d.showFrom); setShowUntil(d.showUntil);
    setSuccessor(d.successor); setI18n(d.i18n);
  };
  const auto = useAutosave<Draft>({
    value: state,
    ready: !!spec,
    save: async (v) => {
      const ok = !!(await latest.current.onSave(fieldsOf(v)));
      if (ok) safe.saved(v);
      return ok;
    },
    onUndo: (v) => { restore(v); soon(); },
  });
  /** A click or a pick (select, checkbox, radio, date, a text field left): save at once, after the new state renders. */
  const soon = () => { setTimeout(() => void auto.now(), 0); };
  const safe = useEditorSafety<Draft>({
    key: `tiles/${t.id}`,
    value: state,
    onRestore: (d) => { restore(d); soon(); },
    onSave: () => void auto.now(),
    autosaved: () => !!spec,
  });
  useEffect(() => { safe.loaded(state); auto.reset(state); }, []);

  // the board shows the form as it stands, before it is stored
  const sent = useRef("");
  useEffect(() => {
    const f = fieldsNow();
    const j = JSON.stringify(f);
    if (j !== sent.current) { sent.current = j; p.onDraft?.(f); }
  });

  // a resize on the board (already saved), or its Undo: this layout's span follows it
  const patched = useRef(p.shapePatch?.n ?? 0);
  useEffect(() => {
    const sp = p.shapePatch;
    if (!sp || sp.n === patched.current) return;
    patched.current = sp.n;
    if (sp.which !== which) return;
    const clean = !safe.dirty && !auto.pending();
    setSpanNow(sp.span);
    if (clean) { safe.saved({ ...state, span: sp.span }); auto.reset({ ...state, span: sp.span }); }
  }, [p.shapePatch?.n]);

  // a successor stands in this tile's place on this layout, so it is a tile of the same layout
  const others = p.tiles.filter((o) => o.id !== t.id && !o.unpublish && (layoutNameOf(o) ?? which) === which);
  // the matching tile on the other layout (same type; `pair` key, else the same place in order)
  const twin = counterpart(t, p.tiles);
  const twinDiff = twin ? contentDiff(merged(t, { settings, i18n, label_mm: "", show_from: showFrom, show_until: showUntil }), twin) : [];
  /** "Copy settings from the other layout": the counterpart's content and dates; this tile's looks (layout.ts LAYOUT_LOOKS) and shape stay. */
  const copyFromTwin = () => {
    if (!twin) return;
    const moved = legacyToI18n({ settings: { ...((twin.settings ?? {}) as Record<string, unknown>) }, label_mm: twin.label_mm, i18n: twin.i18n });
    setSettings(settingsFromTwin(settings, moved.settings ?? {}));
    setI18n(moved.i18n);
    setShowFrom(twin.show_from ?? "");
    setShowUntil(twin.show_until ?? "");
  };
  const [presetName, setPresetName] = useState("");
  const [presetBusy, setPresetBusy] = useState(false);
  const savePreset = async () => {
    const n = presetName.trim();
    if (!n || !p.onSavePreset) return;
    setPresetBusy(true);
    try { if (await p.onSavePreset(n, settings)) setPresetName(""); } finally { setPresetBusy(false); }
  };

  /** History: the version's fields over the stored tile, saved through the normal save (conflict check). */
  const onRestore = async (fields: Record<string, unknown>) => {
    // a version from before the split holds both layouts: this layout's slot and colour come from it
    // a version from before migration 1700000026 holds label_mm, title_my and text_my: they map to i18n
    const r = legacyToI18n(forLayout(merged(t, fields), which));
    if (await p.onSave({
      ...layoutFields({ [which]: { ...slotOf(r, which), position: position() } }), settings: r.settings ?? {},
      show_from: r.show_from ?? "", show_until: r.show_until ?? "", successor: r.successor ?? "", i18n: r.i18n ?? {},
    })) { safe.saved(state); auto.reset(state); p.onRestored?.(); }
  };

  const head = (
    <div class="row home-insp-head">
      <h2>{name}</h2>
      <StatusPill status={status} />
      {p.onShow && <button type="button" class="btn btn-quiet btn-inline home-show" onClick={p.onShow}>Show tile</button>}
      <button type="button" class="btn btn-quiet home-close" onClick={() => { void auto.flush(); p.onClose(); }} aria-label="Close tile settings">Close</button>
    </div>
  );
  return (
    <aside class="inspector home-inspector" role="complementary" aria-label={`Tile settings: ${name}`}
      onChangeCapture={soon} onClickCapture={(e) => { if ((e.target as Element).closest?.("button")) soon(); }}>
      {p.pin ? (
        <div class="home-insp-pin">
          {head}
          {p.top}
        </div>
      ) : head}
      {auto.indicator}
      {!p.pin && p.top}
      {safe.prompt}
      {!spec && <p class="error">Unknown tile type “{t.type}”. Remove this tile.</p>}

      {(warnings.length > 0 || p.fitNote) && (
        <div class="home-note" role="status">
          {warnings.map((w) => <p>{w}</p>)}
          {p.fitNote && <p class="home-fit">{p.fitNote}</p>}
        </div>
      )}
      {twin && twinDiff.length > 0 && (
        <div class="home-note home-pair" role="status">
          <p>Different on the {other} board: {twinDiff.map((k) => keyName(t.type, k)).join(", ")}.</p>
        </div>
      )}

      {/* Look (2026-12-06): the colour and the template's look options (registry "group": "look") in one group near the top */}
      <section class="home-lookgroup" aria-labelledby="home-lookgroup-h">
        <h3 id="home-lookgroup-h">Look</h3>
        <div class="field" role="group" aria-labelledby="home-colour-label">
          <span class="label" id="home-colour-label">Colour on {cap(which)}</span>
          <div class="row">
            <button type="button" class="btn home-colour" aria-pressed={colour === "" ? "true" : "false"} onClick={() => setColour("")}>
              Default ({isPhotoType(t.type) ? cap(photoDefault) : cap(spec?.category ?? "none")})
            </button>
            {TILE_COLOURS.map((c) => (
              <button type="button" class="btn home-colour" aria-pressed={colour === c ? "true" : "false"} onClick={() => setColour(c)}>
                {cap(c)}
              </button>
            ))}
          </div>
          <p class="hint">
            {pinned && <>Pinned. Auto colour skips this tile. <button type="button" class="btn btn-quiet home-unpin" onClick={unpin}>Unpin</button>{" "}</>}
            Default for this tile: {cap(defaultColour)}.
            {" "}Each board has its own colours.
            {isPhotoType(t.type) && (photoMode(settings, t.type).instant
              ? " The instant photo frame has this colour."
              : photoMode(settings, t.type).portrait
                ? " Portrait: the tile colour is the paper."
                : " Full bleed: this colour shows only with a tint or with no image.")}
          </p>
        </div>
        <SchemaForm site={p.site} part="look" type={t.type} settings={settings} onChange={setSettings} langs={langs} />
      </section>

      <SchemaForm site={p.site} part="view" type={t.type} settings={settings} onChange={setSettings} langs={langs} />

      {isPhotoType(t.type) && <PhotoForm type={t.type} colour={colour || defaultColour} settings={settings} set={setOne} files={p.files ?? []} onUploaded={(r) => p.onUploaded?.(r)} busy={p.busy} />}
      {t.type === "Text" && <TextForm settings={settings} set={setOne} works={works} tr={i18n.mm ?? {}} setTr={(k, v) => setTr("mm", k, v)} />}

      {t.type === "FeaturedPaper" && (
        <>
          <Field label="Work" hint="The tile links to this work.">
            {(id) => (
              <select id={id} class="input home-work" value={String(settings.work ?? "")} onChange={(e) => pickWork((e.currentTarget as HTMLSelectElement).value)}>
                <option value="">Pick a work</option>
                {pickable.map((w) => (
                  <option value={w.id}>{String(w.date ?? "").slice(0, 4)} · {cutWords(String(w.title ?? w.id), 80)}</option>
                ))}
                {settings.work && !pickable.some((w) => w.id === settings.work) && <option value={String(settings.work)}>(missing work {String(settings.work)})</option>}
              </select>
            )}
          </Field>
          <Field
            label="Headline"
            value={String(settings.headline ?? "")}
            onInput={(v) => setSettings((s) => ({ ...s, headline: v }))}
            hint="Starts as the work's short title."
          />
        </>
      )}

      {fieldsFor(t.type, settings).map((f) => {
        const max = flapMax(t.type, f.key);
        const v = settings[f.key];
        const text = v === undefined || v === null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
        if (f.bool) {
          return (
            <div class="field">
              <label class="tf-check">
                <input type="checkbox" checked={v !== false} onChange={(e) => setSettings((s0) => {
                  const next = { ...s0 };
                  if ((e.currentTarget as HTMLInputElement).checked) delete next[f.key];
                  else next[f.key] = false;
                  return next;
                })} />
                {" "}{f.label}
              </label>
              {f.hint && <p class="hint">{f.hint}</p>}
            </div>
          );
        }
        if (typeof v === "object" && v !== null) {
          return <Field label={f.label} value={text} readOnly hint="Edit in Advanced." />;
        }
        return (
          <Field
            label={f.label}
            value={text}
            onInput={(x) => setKey(f, x)}
            maxLength={max}
            type={f.number ? "number" : "text"}
            multiline={f.multiline}
            rows={f.multiline ? 3 : undefined}
            hint={max !== undefined ? `${text.length} of ${max} characters` : f.hint}
          />
        );
      })}

      <SchemaForm site={p.site} part="options" type={t.type} settings={settings} onChange={setSettings} langs={langs} profile={p.profile} size={size} />

      {max !== undefined && (
        <Field label="Items" hint={`Now shows ${shows()} on the ${which} board. The tile ${big ? "width" : "shape"} sets the maximum.`}>
          {(id) => (
            <select id={id} class="input home-show" value={count} onChange={(e) => setCount((e.currentTarget as HTMLSelectElement).value)}>
              <option value="">All that fit ({shows()})</option>
              {Array.from({ length: max }, (_, i) => i + 1).map((n) => <option value={String(n)}>{n}</option>)}
              {count !== "" && !(Number(count) >= 1 && Number(count) <= max) && <option value={count}>{count} (too many for this shape)</option>}
            </select>
          )}
        </Field>
      )}

      <Field label="Start date" type="date" value={dateOf(showFrom)} onInput={(d) => setShowFrom(isoOf(d))} hint="Empty: now." />
      <Field label="End date" type="date" value={dateOf(showUntil)} onInput={(d) => setShowUntil(isoOf(d))} hint="Empty: no end." />
      {/* "When it ends" (owner request 2026-12-04, decisions "When it ends"): a successor (record field
          `successor`), else settings.on_end: blank (the default), duck or none */}
      <Field label="When it ends" hint={whenEndsHint(successor ? "tile" : onEndOf({ settings }))}>
        {(id) => (
          <select id={id} class="input" value={successor || onEndOf({ settings })} onChange={(e) => {
            const v = (e.currentTarget as HTMLSelectElement).value;
            if ((ON_END as readonly string[]).includes(v)) { setSuccessor(""); setOne("on_end", v); } else setSuccessor(v);
          }}>
            <option value="blank">Blank tile</option>
            <option value="duck">Duck</option>
            <option value="none">Nothing (close the gap)</option>
            <optgroup label="Replace with tile">
              {others.map((o) => <option value={o.id}>{tileLabel(o)} ({slotOf(o, which).size})</option>)}
            </optgroup>
          </select>
        )}
      </Field>
      {/* Text and Photo tiles show no label (Text has its own Burmese title and text); the
          Burmese label shows only while the Burmese site is on */}
      {burmese === true && t.type !== "Text" && !isPhotoType(t.type) && (
        <Field label="Burmese label" value={i18n.mm?.label ?? ""} onInput={(v) => setTr("mm", "label", v)} hint="Empty: the English label." />
      )}

      <details class="home-look" open={lookOpen()} onToggle={(e) => {
        try { localStorage.setItem(LOOK_KEY, (e.currentTarget as HTMLDetailsElement).open ? "1" : "0"); } catch { /* storage off */ }
      }}>
        <summary>Size and place <span class="muted">on the {which} board</span></summary>
        <p class="hint">On the {which} board only.</p>
        <div class="field" role="group" aria-labelledby="home-size-label">
          <span class="label" id="home-size-label">Size on {cap(which)}</span>
          <div class="row">
            {SIZES.map((s) => {
              const ok = !!spec?.sizes.includes(s as TileSize);
              return (
                <button type="button" class="btn home-size" aria-pressed={size === s ? "true" : "false"} disabled={!ok} onClick={() => setSize(s)}>
                  {cap(s)}
                </button>
              );
            })}
          </div>
          {missing.map((s) => <p class="hint">This tile has no {s} design.</p>)}
          {t.type === "Watch" && <p class="hint">Hidden while Settings › Watches has no active watch.</p>}
          {t.type === "Ord" && <p class="hint">Hidden while Settings › Words is empty.</p>}
        </div>

        <div class="field" role="group" aria-labelledby="home-shape-label">
          <span class="label" id="home-shape-label">Shape on {cap(which)}</span>
          <div class="row home-shape">
            <label>Width{" "}
              <select class="input home-width" value={String(shape.cols)} onChange={(e) => setSpan({ cols: Number((e.currentTarget as HTMLSelectElement).value) })}>
                {Array.from({ length: GRID_COLS[which] }, (_, i) => i + 1).map((c) => <option value={String(c)}>{colsName(c)}</option>)}
              </select>
            </label>
            <label>Height{" "}
              <select class="input home-height" value={String(shape.rows)} onChange={(e) => setSpan({ rows: Number((e.currentTarget as HTMLSelectElement).value) })}>
                {HEIGHTS.map((r) => <option value={String(r)}>{rowsName(r)}</option>)}
              </select>
            </label>
            <button type="button" class="btn btn-quiet" disabled={!span} onClick={() => setSpan(null)}>Use the size's shape</button>
          </div>
          <p class="hint">
            {span ? `Own shape: ${colsName(span.cols)} × ${rowsName(span.rows)}.` : `The ${size} size's shape: ${colsName(shape.cols)} × ${rowsName(shape.rows)}.`}
            {" "}{which === "desktop" ? "The desktop board has 12 columns; a small tile is 3." : "The phone board has 2 columns."}
          </p>
        </div>

        <div class="field row" role="group" aria-label="Order on the board">
          <span class="label">Order on {cap(which)}</span>
          <button type="button" class="btn btn-quiet" disabled={p.busy || p.index <= 0} onClick={() => p.onMove(-1)}>Move earlier</button>
          <button type="button" class="btn btn-quiet" disabled={p.busy || p.index < 0 || p.index >= p.count - 1} onClick={() => p.onMove(1)}>Move later</button>
        </div>

      </details>

      <div class="field row home-actions">
        <button type="button" class="btn btn-danger" disabled={p.busy || status === "Leaving"} onClick={p.onRemove}>
          Remove
        </button>
        {(status === "Changed" || status === "Leaving") && (
          <button type="button" class="btn btn-quiet" disabled={p.busy} onClick={p.onDiscard}>Discard changes</button>
        )}
        {p.onDuplicate && <button type="button" class="btn btn-quiet" disabled={p.busy} onClick={p.onDuplicate}>Duplicate</button>}
      </div>
      <Help id="insp-discard" label="About Discard and Remove">Discard changes: back to the live version. Remove: the tile leaves the site when you publish.</Help>

      <div class="field home-other" role="group" aria-labelledby="home-other-label">
        <span class="label" id="home-other-label">{cap(other)} board</span>
        <div class="row">
          {p.onCopyOther && (
            <button type="button" class="btn btn-quiet home-copy-other" disabled={p.busy} onClick={() => { void auto.flush(); p.onCopyOther!(); }}>
              Duplicate tile to {other}
            </button>
          )}
          <button type="button" class="btn btn-quiet home-copy-from" disabled={p.busy || !twin} onClick={copyFromTwin}>
            Match {other} board
          </button>
        </div>
        <Help id="insp-copy" label="About these buttons">
          {twin
            ? `Duplicate puts this tile in place of the matching ${other} tile. Match takes that tile's content and dates, and keeps this look.`
            : `Duplicate adds this tile at the end of the ${other} board.`}
          {" "}The tiles are not linked.
        </Help>
      </div>

      {p.onSavePreset && (
        <div class="field home-preset" role="group" aria-labelledby="home-preset-label">
          <span class="label" id="home-preset-label">Save as preset</span>
          <div class="row">
            <input class="input" aria-label="Preset name" placeholder="Preset name" value={presetName} maxLength={100}
              onInput={(e) => setPresetName((e.currentTarget as HTMLInputElement).value)}
            />
            <button type="button" class="btn btn-quiet" disabled={presetBusy || !presetName.trim()} onClick={() => void savePreset()}>Save as preset</button>
          </div>
          <Help id="insp-preset" label="About presets">Saves type, settings and shape. Add it from Presets on either board.</Help>
        </div>
      )}
      <WhyButton id={t.id} />
      <History coll="tiles" rec={t} onRestore={onRestore} busy={p.busy} />
    </aside>
  );
}
