// @pb
/**
 * Tile presets against the throwaway PocketBase (migration 1700000016_tile_presets.js): editors
 * create, list, rename and delete presets through presets.ts; guests see nothing and cannot write.
 * A preset is not content: no pending, no published snapshot.
 */
import PocketBase, { BaseAuthStore } from "pocketbase";
import { beforeEach, expect, inject, test } from "vitest";
import { login, pb } from "../src/pb";
import { createPreset, deletePreset, listPresets, presetShape, renamePreset } from "../src/screens/Home/presets";
import { EDITOR } from "./creds";

beforeEach(async () => {
  if (!pb.authStore.isValid) await login(EDITOR.email, EDITOR.password);
});

test("editors keep presets; guests cannot read or write them", async () => {
  const made = await createPreset({
    name: `Trondheim clock ${Date.now().toString(36)}`, type: "Clock", settings: { city: "TRONDHEIM", timezone: "Europe/Oslo" },
    shapes: { desktop: { size: "small", span: { cols: 4, rows: 1 } }, phone: { size: "small" } },
  });
  expect(made).toMatchObject({ type: "Clock", settings: { city: "TRONDHEIM" } });
  const raw = await pb.collection("tile_presets").getOne(made.id);
  expect(raw).not.toHaveProperty("pending");
  expect(raw).not.toHaveProperty("published");
  expect((await listPresets()).some((p) => p.id === made.id)).toBe(true);
  expect(presetShape(made, "desktop")).toEqual({ size: "small", span: { cols: 4, rows: 1 } });
  expect(presetShape(made, "phone")).toEqual({ size: "small" });

  const guest = new PocketBase(inject("pbUrl"), new BaseAuthStore());
  expect((await guest.collection("tile_presets").getList(1, 50)).items).toEqual([]);
  await expect(guest.collection("tile_presets").getOne(made.id)).rejects.toThrow();
  await expect(guest.collection("tile_presets").create({ name: "x", type: "Clock" })).rejects.toThrow();
  await expect(guest.collection("tile_presets").delete(made.id)).rejects.toThrow();

  expect((await renamePreset(made.id, "Home clock")).name).toBe("Home clock");
  await deletePreset(made.id);
  expect((await listPresets()).some((p) => p.id === made.id)).toBe(false);
});
