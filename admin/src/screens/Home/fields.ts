/**
 * Plain settings fields per tile type, from the `settings:` notes in
 * web/src/components/tiles/*.astro. Split-flap limits come from registry.json
 * (`flapMax`), read through REGISTRY.
 *
 * Tile templates step 3 (2026-12-04): the template's views and options (registry `schema`,
 * lib/tile-options.ts schemaOf) have a generated form (SchemaForm.tsx), so their keys are never
 * plain fields here. Dead keys (Listening `user` and `source`, the covers' `user`) stay in older
 * records, ignored: the form never shows them, and nothing deletes them.
 */
import { isPhotoType } from "@site/lib/photo-type";
import { REGISTRY } from "@site/lib/tiles";
import { ZONE_KEYS, schemaOf } from "@site/lib/tile-options";

export type SettingField = { key: string; label: string; number?: boolean; hint?: string; /** a checkbox, on unless the value is false */ bool?: boolean;
  /** a text box of 3 rows (owner 2026-12-12: Name line and role line); the site shows a new line as a space */ multiline?: boolean };

const STATUS: SettingField = { key: "status", label: "Status line" };
// "count" (Show) has its own control for list tiles (registry maxCount); FeaturedPaper has a work picker and a headline field.
const COVERS: SettingField[] = [
  { key: "profile", label: "Profile link", hint: "Shown when the covers cannot load." },
];

export const SETTINGS: Record<string, SettingField[]> = {
  Name: [
    { key: "name", label: "Name" }, { key: "line", label: "Line", multiline: true },
    { key: "show_line", label: "Show line", bool: true, hint: "Off: the site hides the line. The text stays here." },
    { key: "role", label: "Role line", multiline: true, hint: "{Job title} and {Affiliation} show your Contacts values on each date. Empty: no role line." },
    { key: "show_role", label: "Show role line", bool: true, hint: "Off: the site hides the role line. The text stays here." },
    { key: "hint", label: "Hidden duck hint" },
    { key: "show_hint", label: "Show the duck hint", bool: true, hint: "Off: no hint line. The duck stays hidden." },
  ],
  Works: [],
  FeaturedPaper: [],
  Posts: [],
  NextStop: [{ key: "place", label: "Place" }, { key: "when", label: "When" }, STATUS],
  // step 3: zone, time zone and city are generated options (SchemaForm)
  Clock: [],
  Listening: [{ key: "fallback", label: "Fallback link" }],
  WorkingOn: [{ key: "text", label: "Text" }, { key: "detail", label: "Detail" }, STATUS, { key: "href", label: "Link (optional)" }],
  Watching: COVERS,
  Reading: COVERS,
  Photos: COVERS,
  Duck: [{ key: "line", label: "Line" }],
  // v3: the Photo types and Text have their own forms (TileForms.tsx)
  MyPhoto: [],
  Unsplash: [],
  Text: [],
};

/** Keys the site sets itself, or that have their own control (Colour, "When it ends": on_end); never shown as plain fields. colour_pin: Auto colour pin. */
const INTERNAL = new Set(["filler", "blank", "colour", "colour_pin", "on_end"]);

/** Keys no template reads any more (step 3); older records keep them, the form hides them.
 *  2026-12-04 (decisions "Red dot"): Next stop, Featured paper and Photos have no red dot, so no `live_dot`. */
const DEAD: Record<string, string[]> = {
  Listening: ["user", "source"], Watching: ["user"], Reading: ["user"], Photos: ["user", "live_dot"],
  NextStop: ["live_dot"], FeaturedPaper: ["live_dot"],
};

/** Photo tile settings (v3; split 2026-12-05): the Photo form edits them. caption_href: older records only (no longer shown). */
export const PHOTO_KEYS = ["source", "style", "src", "alt", "tint", "tint_strength", "caption", "caption_href", "focus", "photo_url", "user_url", "ink"];
/** Text tile settings (v3): the Text form edits them. */
export const TEXT_KEYS = ["title", "text", "href", "title_href", "text_href", "link_on", "feed", "work", "headline", "more"];

/**
 * Keys with their own control per type: Show (list tiles), the work picker and headline
 * (FeaturedPaper), the generated options (schema), and the dead keys (never shown).
 */
function ownControls(type: string): string[] {
  // 2026-12-04: the older "other" time zone keys (timezone, timezone1..3) read through migrateZones
  const keys: string[] = [...schemaOf(type).map((o) => o.key), ...(DEAD[type] ?? []), ...(ZONE_KEYS[type] ?? []).map((k) => k[1]).filter(Boolean)];
  if (REGISTRY[type]?.maxCount) keys.push("count");
  if (type === "FeaturedPaper") keys.push("work", "headline");
  if (isPhotoType(type)) keys.push(...PHOTO_KEYS);
  if (type === "Text") keys.push(...TEXT_KEYS);
  return keys;
}

/** The fields of `type`, plus any other keys already in `settings` (shown as plain text). */
export function fieldsFor(type: string, settings: Record<string, unknown>): SettingField[] {
  const own = new Set(ownControls(type));
  const known = (SETTINGS[type] ?? []).filter((f) => !own.has(f.key));
  const keys = new Set([...known.map((f) => f.key), ...ownControls(type)]);
  const extra = Object.keys(settings ?? {})
    .filter((k) => !keys.has(k) && !INTERNAL.has(k))
    .map((k) => ({ key: k, label: k, number: typeof settings[k] === "number" }));
  return [...known, ...extra];
}

/** Split-flap character limit of `type.key`, if any. */
export function flapMax(type: string, key: string): number | undefined {
  return REGISTRY[type]?.flapMax?.[key];
}

/**
 * Types that can be on a board more than once (tile templates R2-Q3, 2026-12-04): every type
 * but Name, which is once per layout.
 */
export const ONCE = new Set(["Name"]);
export const MULTI = new Set(Object.keys(REGISTRY).filter((type) => !ONCE.has(type)));

/** Settings a new tile of `type` starts with (v3: a Text tile starts with a title to replace; a Photo starts empty). */
export function newSettings(type: string): Record<string, unknown> {
  if (type === "Text") return { title: "New text", link_on: "tile" };
  if (type === "MyPhoto") return { focus: "50% 50%" };
  if (type === "Unsplash") return { source: "unsplash" };
  return {};
}
