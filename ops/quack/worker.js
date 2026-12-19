// Worker `htunteza-quack`: one shared quack counter for the duck on htunteza.com.
// Served on the site's own hosts by a route: GET /quack returns the count; POST /quack adds 1
// and returns the new count. The route takes precedence over the site Worker's custom domain
// for that one path (developers.cloudflare.com/workers/configuration/routing/routes/).
// One Durable Object (QuackCounter, name "global") keeps the count in SQLite.
// The Worker never stores or logs the client IP. It hashes the IP with a secret salt and gives
// the hash to the rate limiter as the key.

// Owner 2026-12-05: start at 511, for the visitors who came before the quack button.
// The Durable Object stores only real quacks; the answer adds this offset.
export const START = 511;

const ALLOWED = new Set(["https://htunteza.com", "https://beta.htunteza.com"]);

// The salt: the Worker secret QUACK_SALT (one value for every isolate, so the limit holds per
// location), else a random value for this isolate only. Neither is stored with a key.
// Made on first use: Workers forbid random values in global scope (error 10021).
let LOCAL_SALT = "";
const localSalt = () => LOCAL_SALT || (LOCAL_SALT = crypto.randomUUID());

/** CORS headers for `origin`. An origin that is not allowed gets only `Vary: Origin`. */
export function corsHeaders(origin) {
  const h = { Vary: "Origin" };
  if (ALLOWED.has(origin)) {
    h["Access-Control-Allow-Origin"] = origin;
    h["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS";
    h["Access-Control-Allow-Headers"] = "Content-Type";
    h["Access-Control-Max-Age"] = "86400";
  }
  return h;
}

/** A JSON response that is never cached and never indexed. */
function json(body, status, origin) {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    // X-Robots-Tag: /quack is an API on the site's host; search engines must not list it (owner).
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow", ...corsHeaders(origin) },
  });
}

/** Hex SHA-256 of `text`. */
export async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The request handler. The tests call it with a fake `env`. */
export async function handle(request, env) {
  const origin = request.headers.get("Origin") || "";
  if (new URL(request.url).pathname !== "/quack") return json({ error: "not found" }, 404, origin);

  const method = request.method;
  if (method === "OPTIONS") return json(null, 204, origin);
  if (method !== "GET" && method !== "POST") {
    const res = json({ error: "method not allowed" }, 405, origin);
    res.headers.set("Allow", "GET, POST, OPTIONS");
    return res;
  }

  if (method === "POST") {
    // Only the two site origins can add a quack.
    if (!ALLOWED.has(origin)) return json({ error: "forbidden" }, 403, origin);
    const key = await sha256Hex((request.headers.get("CF-Connecting-IP") || "") + (env.QUACK_SALT || localSalt()));
    const { success } = await env.QUACK_LIMIT.limit({ key });
    if (!success) return json({ count: null }, 429, origin);
  }

  const stub = env.COUNTER.get(env.COUNTER.idFromName("global"));
  const res = await stub.fetch("https://quack.internal/", { method });
  const { count } = await res.json();
  return json({ count: count + START }, 200, origin);
}

export default { fetch: handle };

/**
 * The Durable Object that holds the count. The table has one row (id 1).
 * One UPDATE adds 1 and returns the new value, so each increment is exact.
 */
export class QuackCounter {
  constructor(ctx, env) {
    this.sql = ctx.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS quack (id INTEGER PRIMARY KEY CHECK (id = 1), n INTEGER NOT NULL)");
    this.sql.exec("INSERT OR IGNORE INTO quack (id, n) VALUES (1, 0)");
  }

  async fetch(request) {
    const row =
      request.method === "POST"
        ? this.sql.exec("UPDATE quack SET n = n + 1 WHERE id = 1 RETURNING n").one()
        : this.sql.exec("SELECT n FROM quack WHERE id = 1").one();
    return Response.json({ count: row.n });
  }
}
