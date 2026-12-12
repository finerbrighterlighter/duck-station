/**
 * Tile text per language (localisation plan L9, R6; migration 1700000026_tile_i18n.js).
 *
 *   tiles.i18n = { <language id>: { label?, title?, text? } }   no entry for English
 *     label  the tile's label on that language's home (any tile type)
 *     title  a Text tile's title (empty: the English title shows)
 *     text   a Text tile's text (empty: no text on that language's home)
 *
 * Before 2026-12-04 Burmese lived in three places: the record field `label_mm` and the
 * settings keys `title_my` and `text_my`. The migration moved them (editable fields and the
 * published snapshot); 1700000045 added i18n.mm to the old `versions` snapshots and left the old
 * keys there. The readers take `i18n` only; `legacyToI18n` drops the old keys from a version on
 * an admin History restore (and maps a browser draft older than the migration).
 *
 * Pure module (no imports): the site, the admin (@site/lib/tile-i18n) and the tests share it.
 */

export interface TileText { label?: string; title?: string; text?: string }
export type TileI18n = Record<string, TileText>;

const KEYS = ["label", "title", "text"] as const;
const str = (v: unknown): string => (typeof v === "string" ? v : v == null ? "" : String(v));

type TileLike = { i18n?: unknown; settings?: Record<string, any> | null };

/** The record's i18n map, cleaned (string values only). */
export function tileI18n(tile: TileLike | null | undefined): TileI18n {
  const out: TileI18n = {};
  const raw = tile?.i18n;
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
      if (!v || typeof v !== "object") continue;
      const t: TileText = {};
      for (const k of KEYS) if ((v as any)[k] !== undefined) t[k] = str((v as any)[k]);
      out[id] = t;
    }
  }
  return out;
}

function legacyMm(tile: (TileLike & { label_mm?: unknown }) | null | undefined): TileText | null {
  const s = tile?.settings ?? {};
  const t: TileText = {};
  if (str(tile?.label_mm).trim()) t.label = str(tile?.label_mm);
  if (s.title_my !== undefined && str(s.title_my) !== "") t.title = str(s.title_my);
  if (s.text_my !== undefined && str(s.text_my) !== "") t.text = str(s.text_my);
  return Object.keys(t).length ? t : null;
}

/** One language's texts ({} when none). */
export function tileText(tile: TileLike | null | undefined, id: string): TileText {
  return tileI18n(tile)[id] ?? {};
}

/** The i18n map with one language's field set ("" or undefined removes it; an empty entry goes). */
export function setTileText(i18n: TileI18n, id: string, key: keyof TileText, value: string | undefined): TileI18n {
  const next: TileI18n = { ...i18n };
  const entry: TileText = { ...(next[id] ?? {}) };
  if (value === undefined || value === "") delete entry[key];
  else entry[key] = value;
  if (Object.keys(entry).length) next[id] = entry;
  else delete next[id];
  return next;
}

/**
 * The migration's rule, also for a version snapshot from before it (admin History restore):
 * label_mm, settings.title_my and settings.text_my move into i18n.mm (an existing i18n.mm wins);
 * the old keys go. Returns new objects; the input stays as it is.
 */
export function legacyToI18n<T extends Record<string, any>>(fields: T): T & { i18n: TileI18n } {
  const out: Record<string, any> = { ...fields };
  const i18n = tileI18n(fields);
  if (!i18n.mm) {
    const legacy = legacyMm(fields);
    if (legacy) i18n.mm = legacy;
  }
  if (out.settings && typeof out.settings === "object") {
    const s = { ...out.settings };
    delete s.title_my;
    delete s.text_my;
    out.settings = s;
  }
  if ("label_mm" in out) out.label_mm = "";
  out.i18n = i18n;
  return out as T & { i18n: TileI18n };
}
