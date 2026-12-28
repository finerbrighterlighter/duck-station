// @pb
/**
 * v3 Photo tile upload against the throwaway PocketBase: the WebP pipeline makes a new
 * Draft files record (pending, never published) at /docs/home/<name>.webp, and the media
 * library lists the Photo tile that uses it.
 */
import PocketBase, { BaseAuthStore } from "pocketbase";
import { beforeAll, beforeEach, expect, inject, test } from "vitest";
import { createDraft, list } from "../src/data";
import { login, pb } from "../src/pb";
import type { ImageDeps } from "../src/media/image";
import { loadLibrary } from "../src/media/library";
import { uploadTilePhoto } from "../src/screens/Home/photo";
import { EDITOR, SUPERUSER } from "./creds";

const su = new PocketBase(inject("pbUrl"), new BaseAuthStore());
const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 40, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20, ...new TextEncoder().encode("tile".padEnd(24, "."))]);
const drawn: { width: number; height: number; quality: number }[] = [];
const deps: ImageDeps = {
  decode: async () => ({ width: 4000, height: 3000, source: {} as CanvasImageSource }),
  encode: async (_s, size, quality) => { drawn.push({ ...size, quality }); return new Blob([webp], { type: "image/webp" }); },
};

beforeAll(async () => {
  // jsdom's File / FormData do not reach Node's fetch as multipart (as test/roundD.test.tsx)
  const nodeForm = (await new Response(new URLSearchParams()).formData()).constructor as typeof FormData;
  const { Blob: NodeBlob, File: NodeFile } = await import("node:buffer");
  Object.assign(globalThis, { FormData: nodeForm, Blob: NodeBlob, File: NodeFile });
  await su.collection("_superusers").authWithPassword(SUPERUSER.email, SUPERUSER.password);
});
beforeEach(async () => {
  if (!pb.authStore.isValid) await login(EDITOR.email, EDITOR.password);
});

test("uploadTilePhoto: a pending Draft files record at /docs/home/, WebP at most 2000 px; Used by lists the tile", async () => {
  const name = `selfie ${Date.now().toString(36)}.JPG`;
  const rec = await uploadTilePhoto(new File([new Uint8Array(500)], name, { type: "image/jpeg" }), await list("files"), { deps });
  const stem = name.replace(/\.JPG$/, "").replace(/ /g, "_");
  expect(rec.path).toBe(`/docs/home/${stem}.webp`);
  expect(drawn.at(-1)).toEqual({ width: 2000, height: 1500, quality: 0.82 });
  const got = await su.collection("files").getOne(rec.id);
  expect(got).toMatchObject({ path: rec.path, pending: true, published: null, unpublish: false });
  expect(String(got.file)).toMatch(/\.webp$/);

  // the same name again gets the next free path
  const again = await uploadTilePhoto(new File([new Uint8Array(500)], name, { type: "image/jpeg" }), await list("files"), { deps });
  expect(again.path).toBe(`/docs/home/${stem}_2.webp`);

  const tile = await createDraft("tiles", { type: "MyPhoto", size: "small", position: 990, settings: { src: rec.path, alt: "" } });
  const { items } = await loadLibrary();
  const item = items.find((i) => i.path === rec.path)!;
  expect(item.status).toBe("New");
  expect(item.owner).toBe("tile");
  expect(item.usedBy).toEqual([expect.objectContaining({ coll: "tiles", id: tile.id, where: "Photo tile image" })]);

  // leave the shared test PocketBase as it was (other files count tiles and pending changes)
  await su.collection("tiles").delete(tile.id);
  await su.collection("files").delete(rec.id);
  await su.collection("files").delete(again.id);
});
