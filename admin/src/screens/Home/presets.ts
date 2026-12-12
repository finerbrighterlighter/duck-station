/**
 * Tile presets (tile templates step 2, 2026-12-04, decision R1-Q3): saved settings of a tile,
 * reusable on either layout. A preset is a starting point: a tile made from it is not linked
 * to it. Collection `tile_presets` (migration 1700000016): editors only, not content, never
 * published, so these writes go straight to PocketBase (no pending, no snapshot).
 *
 *   {name, type, settings, shapes: {desktop: {size, span?}, phone: {size, span?}}}
 *
 * `shapes` holds the suggested size and span per layout: the tile's own layout as it is,
 * the other layout from its counterpart there, else converted (layout.ts slotFor).
 */
import type { RecordModel } from "pocketbase";
import { pb } from "../../pb";
import { withAuth } from "../../session";
import { REGISTRY, validSpan, type LayoutName, type TileSpan } from "@site/lib/tiles";
import type { TileSize } from "@site/lib/pb";

export const PRESETS = "tile_presets";
export type Shape = { size: TileSize; span?: TileSpan };
export type Preset = { id: string; name: string; type: string; settings: Record<string, unknown>; shapes: Partial<Record<LayoutName, Shape>> };

const asPreset = (r: RecordModel): Preset => ({
  id: r.id, name: String(r.name ?? ""), type: String(r.type ?? ""), settings: (r.settings ?? {}) as Record<string, unknown>,
  shapes: (r.shapes ?? {}) as Preset["shapes"],
});

export async function listPresets(): Promise<Preset[]> {
  const recs = await withAuth(() => pb.collection(PRESETS).getFullList({ sort: "name" }));
  return recs.map(asPreset);
}

export async function createPreset(p: Omit<Preset, "id">): Promise<Preset> {
  return asPreset(await withAuth(() => pb.collection(PRESETS).create(p)));
}

export async function renamePreset(id: string, name: string): Promise<Preset> {
  return asPreset(await withAuth(() => pb.collection(PRESETS).update(id, { name })));
}

export async function deletePreset(id: string): Promise<void> {
  await withAuth(() => pb.collection(PRESETS).delete(id));
}

/** The shape a preset suggests for layout `which`: its saved shape there when the type has that size, else the type's first size. */
export function presetShape(p: Preset, which: LayoutName): Shape {
  const sizes = REGISTRY[p.type]?.sizes ?? [];
  const s = p.shapes?.[which];
  const size = s && sizes.includes(s.size) ? s.size : (sizes[0] ?? "small");
  const span = validSpan(s?.span, which);
  return span ? { size, span } : { size };
}
