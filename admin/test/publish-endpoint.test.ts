// @vitest-environment node
// @pb
/**
 * POST /api/publish end to end, against its own throwaway PocketBase (never the
 * live one) with a fixture site root.
 *
 * pb_hooks/publish.pb.js runs `<root>/py/.venv/bin/site publish --publish-id <id>`
 * in the background. HTB_PUBLISH_ROOT points <root> at a temp folder whose `site`
 * is a fixture: it runs the real pipeline (htb.publish.run.publish: lock, collect,
 * publishes row, checks, commit, swap) against this PocketBase, with a tiny
 * builder instead of astro and only the cheap checks (headers, burmese).
 * The real releases/ folder and the live PocketBase are never touched.
 */
import { spawn, execFileSync, type ChildProcess } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, openSync, closeSync, readFileSync, readlinkSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import PocketBase from "pocketbase";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { waitForPublish } from "../src/screens/Publish/poll";
import { SUPERUSER } from "./creds";

const ROOT = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const PB_DIR = join(ROOT, "pb");
const PY = join(ROOT, "py", ".venv", "bin", "python");

const FIXTURE_SITE = `#!${PY}
# Fixture \`site\` for the publish endpoint test (admin/test/publish-endpoint.test.ts).
import json, sys
sys.path.insert(0, ${JSON.stringify(join(ROOT, "py"))})  # this checkout's code (a worktree shares the venv)
from pathlib import Path
from htb.pbclient import PB
from htb.publish import run

assert sys.argv[1] == "publish", sys.argv
pid = sys.argv[sys.argv.index("--publish-id") + 1]
root = Path(__file__).resolve().parents[3]
fx = json.loads((root / "fixture.json").read_text())  # systemd-run passes no test env
pb = PB(fx["url"], fx["email"], fx["password"], "_superusers")
(root / "last-argv.json").write_text(json.dumps(sys.argv[1:]))  # what the hook passed

def builder(release, plan):
    release.mkdir(parents=True, exist_ok=True)  # astro creates it in production
    (release / "index.html").write_text("<!doctype html><title>fixture</title>")
    if not any("fixture-fail" in c["label"] for c in plan.changes):
        (release / "_headers").write_text("/*\\n  Content-Security-Policy: default-src 'self'\\n")

only = set(sys.argv[sys.argv.index("--only") + 1].split(",")) if "--only" in sys.argv else None
res = run.publish(pb, root, builder=builder, checks=("headers", "burmese"), cv=False, publish_id=pid, only=only)
print("ok" if res.ok else "failed", res.failed)
`;

function freePort(): Promise<number> {
  return new Promise((ok, fail) => {
    const s = createServer();
    s.unref();
    s.on("error", fail);
    s.listen(0, "127.0.0.1", () => {
      const port = (s.address() as { port: number }).port;
      s.close(() => ok(port));
    });
  });
}

let tmp = "";
let site = ""; // fixture site root
let url = "";
let proc: ChildProcess;
let log = 0;
const su = () => {
  const c = new PocketBase(url);
  c.autoCancellation(false);
  return c;
};
let admin: PocketBase;

beforeAll(async () => {
  tmp = mkdtempSync(join(tmpdir(), "htb_admin_publish_e2e_"));
  site = join(tmp, "site");
  mkdirSync(join(site, "py", ".venv", "bin"), { recursive: true });
  const bin = join(site, "py", ".venv", "bin", "site");
  writeFileSync(bin, FIXTURE_SITE);
  chmodSync(bin, 0o755);

  const common = [`--dir=${join(tmp, "pb_data")}`, `--migrationsDir=${join(PB_DIR, "pb_migrations")}`];
  execFileSync(join(PB_DIR, "pocketbase"), ["superuser", "upsert", SUPERUSER.email, SUPERUSER.password, ...common], { stdio: "ignore" });
  const port = await freePort();
  url = `http://127.0.0.1:${port}`;
  writeFileSync(join(site, "fixture.json"), JSON.stringify({ url, email: SUPERUSER.email, password: SUPERUSER.password }));
  log = openSync(join(tmp, "pocketbase.log"), "w");
  proc = spawn(
    "nice",
    ["-n", "19", join(PB_DIR, "pocketbase"), "serve", `--http=127.0.0.1:${port}`, ...common,
      `--hooksDir=${join(PB_DIR, "pb_hooks")}`, "--hooksWatch=false", "--automigrate=false"],
    {
      stdio: ["ignore", log, log],
      env: { ...process.env, HTB_PUBLISH_ROOT: site },
    },
  );
  const deadline = Date.now() + 30_000;
  for (;;) {
    if (proc.exitCode !== null) throw new Error("PocketBase exited");
    try {
      if ((await fetch(`${url}/api/health`)).ok) break;
    } catch { /* not up yet */ }
    if (Date.now() > deadline) throw new Error("PocketBase did not start");
    await new Promise((r) => setTimeout(r, 200));
  }
  admin = su();
  await admin.collection("_superusers").authWithPassword(SUPERUSER.email, SUPERUSER.password);
}, 60_000);

afterAll(async () => {
  if (proc && proc.exitCode === null) {
    proc.kill("SIGTERM");
    await new Promise((r) => { const t = setTimeout(r, 10_000); proc.once("exit", () => { clearTimeout(t); r(null); }); });
  }
  if (log) closeSync(log);
  if (tmp) rmSync(tmp, { recursive: true, force: true });
});

async function post(path: string, token?: string, body?: unknown): Promise<Response> {
  const headers: Record<string, string> = token ? { Authorization: token } : {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  return fetch(url + path, { method: "POST", headers, body: body === undefined ? undefined : JSON.stringify(body) });
}

describe("POST /api/publish (throwaway PocketBase, fixture site)", () => {
  test("refuses without login and creates no publishes row", async () => {
    const res = await post("/api/publish");
    expect(res.status).toBe(401);
    expect((await admin.collection("publishes").getList(1, 1)).totalItems).toBe(0);
  });

  test("returns an id; the row finishes ok; the change is published and current swapped", async () => {
    const r = await admin.collection("redirects").create({ from: "/fixture-ok/", to: "/", code: 301, pending: true, published: null });
    const res = await post("/api/publish", admin.authStore.token);
    expect(res.status).toBe(202);
    const { id } = (await res.json()) as { id: string };
    expect(id).toMatch(/^\w{15}$/);

    const out = await waitForPublish(id, 300, 60_000, admin);
    expect(out.ok, JSON.stringify(out)).toBe(true);
    expect(out.checks).toEqual({ headers: [], burmese: [] });

    const row = await admin.collection("publishes").getOne(id);
    expect(row.release).toMatch(/^\d{8}-\d{6}/);
    expect(row.changes).toEqual([expect.objectContaining({ collection: "redirects", id: r.id, action: "new" })]);
    const fresh = await admin.collection("redirects").getOne(r.id);
    expect(fresh.pending).toBe(false);
    expect(fresh.published).toMatchObject({ from: "/fixture-ok/", to: "/" });
    expect(readlinkSync(join(site, "releases", "current"))).toContain(row.release);
    expect(existsSync(join(site, "releases", "logs", `publish-${id}.log`))).toBe(true);
  }, 90_000);

  test("a failed check: ok=false, the check is named, the change stays pending, current unchanged", async () => {
    const before = readlinkSync(join(site, "releases", "current"));
    const r = await admin.collection("redirects").create({ from: "/fixture-fail/", to: "/", code: 301, pending: true, published: null });
    const res = await post("/api/publish", admin.authStore.token);
    expect(res.status).toBe(202);
    const { id } = (await res.json()) as { id: string };

    const out = await waitForPublish(id, 300, 60_000, admin);
    expect(out.ok).toBe(false);
    expect(out.checks.headers?.length).toBeGreaterThan(0);

    const fresh = await admin.collection("redirects").getOne(r.id);
    expect(fresh.pending).toBe(true);
    expect(fresh.published).toBeNull();
    expect(readlinkSync(join(site, "releases", "current"))).toBe(before);
  }, 90_000);

  test("{ids}: a FeaturedPaper tile and its Draft work are published together; other changes stay pending", async () => {
    const work = await admin.collection("works").create({
      type: "journal", slug: "fixture-paper", url: "/works/journal/fixture-paper/", title: "Fixture paper",
      render: true, pending: true, published: null,
    });
    const tile = await admin.collection("tiles").create({
      type: "FeaturedPaper", size: "wide", position: 10, settings: { work: work.id }, pending: true, published: null,
    });
    const other = await admin.collection("tiles").create({ type: "Duck", size: "small", position: 20, pending: true, published: null });

    const res = await post("/api/publish", admin.authStore.token, { ids: [tile.id] });
    expect(res.status).toBe(202);
    const { id } = (await res.json()) as { id: string };
    const out = await waitForPublish(id, 300, 60_000, admin);
    expect(out.ok, JSON.stringify(out)).toBe(true);

    const row = await admin.collection("publishes").getOne(id);
    expect((row.changes as { id: string }[]).map((c) => c.id).sort()).toEqual([tile.id, work.id].sort());
    for (const [coll, r] of [["tiles", tile], ["works", work]] as const) {
      const fresh = await admin.collection(coll).getOne(r.id);
      expect(fresh.pending).toBe(false);
      expect(fresh.published).not.toBeNull();
    }
    expect((await admin.collection("tiles").getOne(other.id)).pending).toBe(true);
    // the failing redirect from the test above was not part of this publish
    const left = await admin.collection("redirects").getFullList({ filter: 'from = "/fixture-fail/"' });
    expect(left[0].pending).toBe(true);
  }, 90_000);

  test("{beta_only: true} runs site publish --beta-only (crossover C2); a non-boolean is refused", async () => {
    expect((await post("/api/publish", admin.authStore.token, { beta_only: "yes" })).status).toBe(400);
    const res = await post("/api/publish", admin.authStore.token, { beta_only: true });
    expect(res.status).toBe(202);
    const { id } = await res.json();
    await waitForPublish(id, 300, 60_000, admin);
    const argv = JSON.parse(readFileSync(join(site, "last-argv.json"), "utf-8"));
    expect(argv).toEqual(["publish", "--publish-id", id, "--beta-only"]);
  }, 90_000);

  test("{ids} that are not record ids are refused before anything starts", async () => {
    const before = (await admin.collection("publishes").getList(1, 1)).totalItems;
    for (const body of [{ ids: [] }, { ids: ["../../etc"] }, { ids: "abc" }]) {
      const res = await post("/api/publish", admin.authStore.token, body);
      expect(res.status).toBe(400);
    }
    expect((await admin.collection("publishes").getList(1, 1)).totalItems).toBe(before);
  });
});
