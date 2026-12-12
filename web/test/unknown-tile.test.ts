/**
 * A stored tile whose type the registry lacks stops the build at the data load (lib/tile-types.ts
 * asTile), with a message that names the record and the type; the admin Publish screen turns it
 * into owner help (admin/src/screens/Publish/failures.ts). The admin board keeps such a record.
 */
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { FIXTURES_DIR, loadAll } from "../src/lib/pb";

const tmp = mkdtempSync(join(tmpdir(), "htb-unknown-tile-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

describe("unknown tile type", () => {
  it("stops the data load with the record id and the type", async () => {
    const fx = join(tmp, "fixtures");
    cpSync(FIXTURES_DIR, fx, { recursive: true, filter: (src) => !src.startsWith(join(FIXTURES_DIR, "files")) });
    const tiles = JSON.parse(readFileSync(join(fx, "tiles.json"), "utf-8"));
    const bad = structuredClone(tiles[0]);
    bad.id = "bogus0000000001";
    bad.published.type = "Bogus";
    writeFileSync(join(fx, "tiles.json"), JSON.stringify([...tiles, bad]));
    await expect(loadAll({ source: "fixtures", fixturesDir: fx })).rejects.toThrow('tiles record bogus0000000001: unknown tile type "Bogus"');
    await expect(loadAll({ source: "fixtures", fixturesDir: FIXTURES_DIR })).resolves.toBeTruthy();
  });
});
