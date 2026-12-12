/**
 * The quack counter Worker (ops/quack/worker.js). The tests call handle() with a fake env: a
 * fake Durable Object namespace and a fake rate limiter. They also run the QuackCounter class
 * on a fake ctx.storage.sql. Nothing touches Cloudflare, so this is a fast unit test.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
// @ts-ignore plain JS module (a Cloudflare Worker), no types
import { QuackCounter, corsHeaders as corsHeadersJs, handle } from "../../ops/quack/worker.js";

/** worker.js builds the headers object key by key; TS infers only `Vary` from its first line. */
const corsHeaders = corsHeadersJs as (origin: string) => Record<string, string>;

const SRC = readFileSync(resolve(__dirname, "..", "..", "ops", "quack", "worker.js"), "utf-8");
const SITE = "https://htunteza.com";
const URL_ = "https://htunteza.com/quack";

/** A fake env. `allow` is the rate limiter answer; `keys` records the keys it got. */
function fakeEnv(allow = true) {
  const state = { count: 0, keys: [] as string[], names: [] as string[] };
  const env = {
    COUNTER: {
      idFromName: (name: string) => (state.names.push(name), `id:${name}`),
      get: () => ({
        fetch: async (_url: string, init: { method: string }) => {
          if (init.method === "POST") state.count += 1;
          return Response.json({ count: state.count });
        },
      }),
    },
    QUACK_LIMIT: {
      limit: async ({ key }: { key: string }) => (state.keys.push(key), { success: allow }),
    },
  };
  return { env, state };
}

function req(method: string, headers: Record<string, string> = {}, url = URL_) {
  return new Request(url, { method, headers });
}

describe("quack worker handle()", () => {
  it("answers a preflight from an allowed origin with 204 and CORS headers", async () => {
    const { env } = fakeEnv();
    const res = await handle(req("OPTIONS", { Origin: "https://beta.htunteza.com" }), env);
    expect(res.status).toBe(204);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("https://beta.htunteza.com");
    expect(res.headers.get("Access-Control-Allow-Methods")).toBe("GET, POST, OPTIONS");
    expect(res.headers.get("Access-Control-Max-Age")).toBe("86400");
    expect(res.headers.get("Access-Control-Allow-Credentials")).toBeNull();
    expect(res.headers.get("Vary")).toBe("Origin");
  });

  it("adds 1 on POST from the site and hashes the IP for the limiter key", async () => {
    const { env, state } = fakeEnv();
    const res = await handle(req("POST", { Origin: SITE, "CF-Connecting-IP": "203.0.113.9" }), env);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ count: 512 }); // 1 real quack + START 511
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(SITE);
    expect(res.headers.get("Content-Type")).toBe("application/json");
    expect(state.names).toEqual(["global"]);
    expect(state.keys).toHaveLength(1);
    expect(state.keys[0]).toMatch(/^[0-9a-f]{64}$/);
    expect(state.keys[0]).not.toContain("203.0.113.9");
    await handle(req("POST", { Origin: SITE, "CF-Connecting-IP": "203.0.113.9" }), env);
    expect(state.count).toBe(2);
  });

  it("refuses POST from another origin or no origin with 403 and no increment", async () => {
    const { env, state } = fakeEnv();
    const heads: Record<string, string>[] = [{ Origin: "https://evil.example" }, {}];
    for (const h of heads) {
      const res = await handle(req("POST", h), env);
      expect(res.status).toBe(403);
      expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
    }
    expect(state.count).toBe(0);
    expect(state.keys).toEqual([]);
  });

  it("answers 429 with count null and CORS headers over the limit, no increment", async () => {
    const { env, state } = fakeEnv(false);
    const res = await handle(req("POST", { Origin: SITE, "CF-Connecting-IP": "203.0.113.9" }), env);
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ count: null });
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(SITE);
    expect(state.count).toBe(0);
  });

  it("returns the count on GET; another origin gets no CORS header", async () => {
    const { env, state } = fakeEnv();
    state.count = 41;
    const ok = await handle(req("GET", { Origin: SITE }), env);
    expect(await ok.json()).toEqual({ count: 552 }); // 41 stored + START 511
    expect(ok.headers.get("Access-Control-Allow-Origin")).toBe(SITE);
    const other = await handle(req("GET", { Origin: "https://evil.example" }), env);
    expect(other.status).toBe(200);
    expect(other.headers.get("Access-Control-Allow-Origin")).toBeNull();
    expect(state.keys).toEqual([]);
  });

  it("answers 405 for other methods and 404 for other paths", async () => {
    const { env, state } = fakeEnv();
    const put = await handle(req("PUT", { Origin: SITE }), env);
    expect(put.status).toBe(405);
    expect(put.headers.get("Allow")).toBe("GET, POST, OPTIONS");
    const missing = await handle(req("POST", { Origin: SITE }, URL_ + "count"), env);
    expect(missing.status).toBe(404);
    expect(state.count).toBe(0);
  });

  it("sends Cache-Control: no-store on every response", async () => {
    const cases: [string, Record<string, string>, string, boolean][] = [
      ["GET", { Origin: SITE }, URL_, true],
      ["POST", { Origin: SITE }, URL_, true],
      ["POST", { Origin: SITE }, URL_, false],
      ["POST", {}, URL_, true],
      ["OPTIONS", { Origin: SITE }, URL_, true],
      ["DELETE", {}, URL_, true],
      ["GET", {}, URL_ + "x", true],
    ];
    for (const [m, h, u, allow] of cases) {
      const res = await handle(req(m, h, u), fakeEnv(allow).env);
      expect(res.headers.get("Cache-Control"), `${m} ${u}`).toBe("no-store");
    }
  });

  it("gives CORS headers only to the two site origins", () => {
    expect(corsHeaders("https://htunteza.com")["Access-Control-Allow-Origin"]).toBe("https://htunteza.com");
    expect(corsHeaders("http://htunteza.com")["Access-Control-Allow-Origin"]).toBeUndefined();
    expect(corsHeaders("")).toEqual({ Vary: "Origin" });
  });

  it("has no console call in the source", () => {
    expect(SRC).not.toMatch(/console\./);
  });
});

/** A fake ctx.storage.sql: one table `quack` with rows by id. */
function fakeSql() {
  const rows = new Map<number, number>();
  const cursor = (list: { n: number }[]) => ({ one: () => list[0], toArray: () => list });
  return {
    exec(query: string) {
      if (query.startsWith("CREATE TABLE")) return cursor([]);
      if (query.startsWith("INSERT OR IGNORE")) {
        if (!rows.has(1)) rows.set(1, 0);
        return cursor([]);
      }
      if (query.startsWith("UPDATE")) {
        rows.set(1, rows.get(1)! + 1);
        return cursor([{ n: rows.get(1)! }]);
      }
      if (query.startsWith("SELECT")) return cursor([{ n: rows.get(1)! }]);
      throw new Error(`unexpected SQL: ${query}`);
    },
  };
}

describe("QuackCounter Durable Object", () => {
  it("starts at 0, adds 1 per POST, and keeps the count for a new instance", async () => {
    const sql = fakeSql();
    const counter = new QuackCounter({ storage: { sql } }, {});
    const get = async (c: typeof counter) => (await c.fetch(new Request(URL_))).json();
    const post = async (c: typeof counter) => (await c.fetch(new Request(URL_, { method: "POST" }))).json();
    expect(await get(counter)).toEqual({ count: 0 });
    expect(await post(counter)).toEqual({ count: 1 });
    expect(await post(counter)).toEqual({ count: 2 });
    // A restart runs the constructor again; INSERT OR IGNORE keeps the stored row.
    expect(await get(new QuackCounter({ storage: { sql } }, {}))).toEqual({ count: 2 });
  });
});

describe("quack worker indexing", () => {
  it("every answer says noindex, so /quack never shows in search", async () => {
    const { env } = fakeEnv();
    for (const r of [await handle(req("GET"), env), await handle(req("POST", { Origin: SITE }), env),
      await handle(req("POST"), env), await handle(req("GET", {}, URL_ + "x"), env)]) {
      expect(r.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
    }
  });
});

describe("quack worker global scope", () => {
  it("makes no random value at load time (Cloudflare error 10021)", () => {
    // top-level bindings that run code now; a function (=>) runs later, inside the handler
    const top = SRC.split("\n").filter((l) => /^(const|let|var) /.test(l) && !l.includes("=>"));
    for (const l of top) expect(l, l).not.toMatch(/^(const|let|var) \w+ = .*(crypto\.|Math\.random|fetch\(|setTimeout\()/);
  });
});
