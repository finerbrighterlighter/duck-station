// @vitest-environment node
// @pb
/**
 * pb_hooks/static.pb.js against the throwaway PocketBase of test/setup-pb.ts. That
 * PocketBase serves the repo's pb/pb_public (read only), as the live one does.
 *   GET /                      302 to /admin/
 *   /admin/ and /api/*         gzip when the client accepts it
 *   /admin/assets/<file>       a year of immutable cache; /admin/ no-cache
 *   /api/realtime              not compressed (the event stream must flow)
 */
import { readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, inject, test } from "vitest";

const url = () => inject("pbUrl");
const ROOT = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const GZ = { "Accept-Encoding": "gzip" };

function anAsset(): string | null {
  try {
    return readdirSync(join(ROOT, "pb", "pb_public", "admin", "assets")).find((f) => /\.(js|css)$/.test(f)) ?? null;
  } catch {
    return null;
  }
}

describe("static.pb.js", () => {
  test("GET / redirects to the admin", async () => {
    const r = await fetch(`${url()}/`, { redirect: "manual" });
    expect(r.status).toBe(302);
    expect(r.headers.get("location")).toBe("/admin/");
  });

  test("API JSON is gzipped; the event stream is not", async () => {
    const r = await fetch(`${url()}/api/health`, { headers: GZ });
    expect(r.headers.get("content-encoding")).toBe("gzip");
    expect((await r.json()).code).toBe(200);
    const ctl = new AbortController();
    const sse = await fetch(`${url()}/api/realtime`, { headers: GZ, signal: ctl.signal });
    expect(sse.headers.get("content-type")).toContain("text/event-stream");
    expect(sse.headers.get("content-encoding")).toBeNull();
    const reader = sse.body!.getReader();
    const first = new TextDecoder().decode((await reader.read()).value);
    expect(first).toContain("PB_CONNECT");
    ctl.abort();
  });

  test("/_/ and other routes are unchanged", async () => {
    expect((await fetch(`${url()}/_/`, { redirect: "manual" })).status).toBe(200);
    expect((await fetch(`${url()}/publish`, { redirect: "manual" })).status).toBe(404);
  });

  const asset = anAsset();
  test.skipIf(!asset)("admin: index no-cache, hashed assets immutable and gzipped", async () => {
    const index = await fetch(`${url()}/admin/`, { headers: GZ });
    expect(index.status).toBe(200);
    expect(index.headers.get("cache-control")).toBe("no-cache");
    expect(index.headers.get("content-encoding")).toBe("gzip");
    const a = await fetch(`${url()}/admin/assets/${asset}`, { headers: GZ });
    expect(a.status).toBe(200);
    expect(a.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(a.headers.get("content-encoding")).toBe("gzip");
    const missing = await fetch(`${url()}/admin/assets/no-such-file-123.js`);
    expect(missing.headers.get("cache-control") ?? "").not.toContain("immutable");
  });
});
