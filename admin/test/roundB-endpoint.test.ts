// @vitest-environment node
// @pb
/**
 * Round B endpoints end to end, against their own throwaway PocketBase (never the live
 * one) with a fixture site root (HTB_PUBLISH_ROOT), as publish-endpoint.test.ts:
 *   GET  /api/station   backup log lines, releases on disk, the live release, the last publish
 *   POST /api/rollback  runs the fixture `site rollback` = the real htb.publish.rollback
 *                       against this PocketBase and the fixture releases/ folder
 *   POST /api/publish   a successful publish also stores `versions` rows
 *   POST /api/promote   runs the fixture `site promote` = the real htb.publish.promote (crossover R8)
 *   GET  /api/citations, /api/github   the mirrored openalex.json and github.json (hugo-tiles H9)
 * The real releases/ folder and the live PocketBase are never touched.
 */
import { spawn, execFileSync, type ChildProcess } from "node:child_process";
import { chmodSync, closeSync, mkdirSync, mkdtempSync, openSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import PocketBase from "pocketbase";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { waitForPublish } from "../src/screens/Publish/poll";
import { SUPERUSER, EDITOR } from "./creds";

const ROOT = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const PB_DIR = join(ROOT, "pb");
const PY = join(ROOT, "py", ".venv", "bin", "python");

const FIXTURE_SITE = `#!${PY}
# Fixture \`site\` for admin/test/roundB-endpoint.test.ts: publish and rollback.
import json, sys
sys.path.insert(0, ${JSON.stringify(join(ROOT, "py"))})  # this checkout's code (a worktree shares the venv)
from pathlib import Path
from htb.pbclient import PB
from htb.publish import promote, rollback, run

if sys.argv[1] in ("why", "weight"):  # read-only questions (pb_hooks/why.pb.js): the real CLI on this PocketBase
    if (Path(__file__).resolve().parents[3] / "slow").exists():  # the timeout test: a stuck CLI
        import time
        time.sleep(30)
    fx = json.loads((Path(__file__).resolve().parents[3] / "fixture.json").read_text())
    from htb.cli.__main__ import main as cli
    sys.exit(cli(sys.argv[1:], pb=PB(fx["url"], fx["email"], fx["password"], "_superusers")))

pid = sys.argv[sys.argv.index("--publish-id") + 1]
root = Path(__file__).resolve().parents[3]
fx = json.loads((root / "fixture.json").read_text())  # systemd-run passes no test env
pb = PB(fx["url"], fx["email"], fx["password"], "_superusers")

if sys.argv[1] == "rollback":
    target = sys.argv[sys.argv.index("--target") + 1] if "--target" in sys.argv else "beta"
    res = rollback.rollback(pb, root, sys.argv[2], publish_id=pid, target=target)
    print("ok" if res.ok else "refused", res.error)
    sys.exit(0 if res.ok else 1)

if sys.argv[1] == "promote":
    res = promote.promote(pb, root, publish_id=pid)
    print("ok" if res.ok else "refused", res.error)
    sys.exit(0 if res.ok else 1)

def builder(release, plan):
    release.mkdir(parents=True, exist_ok=True)
    (release / "index.html").write_text("<!doctype html><title>fixture</title>")
    (release / "_headers").write_text("/*\\n  Content-Security-Policy: default-src 'self'\\n")

res = run.publish(pb, root, builder=builder, checks=("headers",), cv=False, publish_id=pid)
print("ok" if res.ok else "failed", res.failed)
`;

const SYSTEMCTL = (() => { try { return execFileSync("sh", ["-c", "command -v systemctl"], { encoding: "utf8" }).trim() || "false"; } catch { return "false"; } })();
const OLD = "20260101-000000";
const MID = "20260102-000000";
const NEW = "20260103-000000";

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
let site = "";
let url = "";
let proc: ChildProcess;
let log = 0;
let admin: PocketBase;
let editorToken = "";

beforeAll(async () => {
  tmp = mkdtempSync(join(tmpdir(), "htb_admin_roundB_e2e_"));
  site = join(tmp, "site");
  mkdirSync(join(site, "py", ".venv", "bin"), { recursive: true });
  const bin = join(site, "py", ".venv", "bin", "site");
  writeFileSync(bin, FIXTURE_SITE);
  chmodSync(bin, 0o755);
  for (const r of [OLD, MID, NEW]) {
    mkdirSync(join(site, "releases", r), { recursive: true });
    writeFileSync(join(site, "releases", r, "index.html"), r);
  }
  mkdirSync(join(site, "releases", "logs"));
  symlinkSync(NEW, join(site, "releases", "current"));
  mkdirSync(join(site, "ops"));
  // systemctl for the station's schedule row; it hangs while tmp/slow-systemctl exists (the timeout test)
  mkdirSync(join(tmp, "bin"));
  writeFileSync(join(tmp, "bin", "systemctl"), `#!/bin/sh\n[ -e ${JSON.stringify(join(tmp, "slow-systemctl"))} ] && exec sleep 30\nexec ${SYSTEMCTL} "$@"\n`);
  chmodSync(join(tmp, "bin", "systemctl"), 0o755);
  writeFileSync(join(tmp, "web.env"), "HTB_NOW_URL=/now.json\nHTB_MAIN_ENABLED=1\n"); // the station's main_enabled
  writeFileSync(join(site, "ops", "backup-history.log"),
    "2026-12-02T03:17:35+07:00\thtb-a.zip\t285695117\tok\n2026-12-03T03:17:35+07:00\thtb-b.zip\t0\tfail:upload\n");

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
      env: { ...process.env, PATH: `${join(tmp, "bin")}:${process.env.PATH}`, HTB_PUBLISH_ROOT: site, HTB_WEB_ENV: join(tmp, "web.env"), HTB_MAIN_ENABLED: "", HTB_SCHEDULE_UNIT: "htb-no-such-unit.timer" },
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
  admin = new PocketBase(url);
  admin.autoCancellation(false);
  await admin.collection("_superusers").authWithPassword(SUPERUSER.email, SUPERUSER.password);
  await admin.collection("editors").create({ email: EDITOR.email, password: EDITOR.password, passwordConfirm: EDITOR.password, verified: true });
  const ed = new PocketBase(url);
  await ed.collection("editors").authWithPassword(EDITOR.email, EDITOR.password);
  editorToken = ed.authStore.token;
}, 60_000);

afterAll(async () => {
  if (proc && proc.exitCode === null) {
    proc.kill("SIGTERM");
    await new Promise((r) => { const t = setTimeout(r, 10_000); proc.once("exit", () => { clearTimeout(t); r(null); }); });
  }
  if (log) closeSync(log);
  if (tmp) rmSync(tmp, { recursive: true, force: true });
});

const call = (method: string, path: string, token?: string, body?: unknown) =>
  fetch(url + path, {
    method,
    headers: { ...(token ? { Authorization: token } : {}), ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

describe("GET /api/citations and /api/github (hugo-tiles H9)", () => {
  test("need a login; before the first mirror: empty answers", async () => {
    expect((await call("GET", "/api/citations")).status).toBe(401);
    expect((await call("GET", "/api/github")).status).toBe(401);
    expect(await (await call("GET", "/api/citations", editorToken)).json()).toEqual({ fetched_at: "", counts: {} });
    expect(await (await call("GET", "/api/github", editorToken)).json()).toEqual({});
  });

  test("counts by DOI from openalex.json per_work, plus the author id and the years; github.json as it is", async () => {
    mkdirSync(join(site, "var"), { recursive: true });
    writeFileSync(join(site, "var", "openalex.json"), JSON.stringify({ version: 1, updated_at: "2026-12-05T06:17:00Z", author_id: "A1",
      years_all: [{ year: 2025, count: 3 }], per_work: { "10.1/a": { id: "W1", doi: "10.1/A", cited_by_count: 3, by_year: {} }, W2: { id: "W2", doi: "", cited_by_count: 9, by_year: {} } } }));
    writeFileSync(join(site, "var", "github.json"), JSON.stringify({ version: 1, updated_at: "x", repos: { "a/b": { name: "b" } } }));
    expect(await (await call("GET", "/api/citations", editorToken)).json()).toEqual(
      { fetched_at: "2026-12-05T06:17:00Z", counts: { "10.1/a": 3 }, author_id: "A1", years_all: [{ year: 2025, count: 3 }] });
    expect((await (await call("GET", "/api/github", editorToken)).json()).repos).toEqual({ "a/b": { name: "b" } });
  });
});

describe("GET /api/station", () => {
  test("needs a login", async () => {
    expect((await call("GET", "/api/station")).status).toBe(401);
  });

  test("an editor gets the backup lines, the releases newest first and the live release", async () => {
    const res = await call("GET", "/api/station", editorToken);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.backup.found).toBe(true);
    expect(body.backup.lines).toHaveLength(2);
    expect(body.backup.lines[1]).toContain("fail:upload");
    expect(body.releases).toEqual([NEW, MID, OLD]);
    expect(body.current).toBe(NEW);
    expect(body.publish).toBeNull();
    expect(body.head).toBe(""); // the fixture root has no .git
  });

  test("head is the sha of git HEAD (a branch ref, then packed-refs), for the Publish screen (A7)", async () => {
    const sha = "0123456789abcdef0123456789abcdef01234567";
    const sha2 = "89abcdef0123456789abcdef0123456789abcdef";
    mkdirSync(join(site, ".git", "refs", "heads"), { recursive: true });
    writeFileSync(join(site, ".git", "HEAD"), "ref: refs/heads/main\n");
    writeFileSync(join(site, ".git", "refs", "heads", "main"), sha + "\n");
    try {
      expect((await (await call("GET", "/api/station", editorToken)).json()).head).toBe(sha);
      rmSync(join(site, ".git", "refs", "heads", "main"));
      writeFileSync(join(site, ".git", "packed-refs"), `# pack-refs with: peeled\n${sha2} refs/heads/main\n`);
      expect((await (await call("GET", "/api/station", editorToken)).json()).head).toBe(sha2);
    } finally {
      rmSync(join(site, ".git"), { recursive: true, force: true });
    }
  });
});

describe("GET /api/station health (streamline 2026-12-08, audit C T8)", () => {
  test("the mirrors, the work.json copy, place.json, the schedule and the synced sources", async () => {
    mkdirSync(join(site, "var"), { recursive: true });
    writeFileSync(join(site, "var", "now.json"), JSON.stringify({
      version: 2, updated_at: "2026-12-08T05:00:00Z",
      listening: { ok: true, fetched_at: "2026-12-08T05:00:00Z", data: {} },
      research: { ok: false, fetched_at: "2026-12-05T05:00:00Z", data: null },
    }));
    writeFileSync(join(site, "var", "openalex.json"), JSON.stringify({ version: 1, updated_at: "2026-12-08T01:00:00Z" }));
    writeFileSync(join(site, "releases", ".work.json"), "{}");
    writeFileSync(join(site, "releases", ".schedule-failed.json"), JSON.stringify({ abc123def456ghi: "2026-12-08T04:00:00Z" }));
    mkdirSync(join(site, "releases", NEW, "data"), { recursive: true });
    writeFileSync(join(site, "releases", NEW, "data", "place.json"), "{}");
    try {
      const h = (await (await call("GET", "/api/station", editorToken)).json()).health;
      expect(h.now).toEqual({ found: true, updated_at: "2026-12-08T05:00:00Z", sections: {
        listening: { ok: true, fetched_at: "2026-12-08T05:00:00Z" }, research: { ok: false, fetched_at: "2026-12-05T05:00:00Z" } } });
      expect(h.openalex).toEqual({ found: true, updated_at: "2026-12-08T01:00:00Z" });
      expect(typeof h.github.found).toBe("boolean");
      expect(h.work.written).toBeGreaterThan(Date.now() - 60_000);
      expect(h.place.release).toBe(NEW);
      expect(h.place.at).toBeGreaterThan(Date.now() - 60_000);
      expect(h.schedule.failed).toEqual(["abc123def456ghi"]);
      expect(h.schedule.last).toBe(0); // the unit does not exist
      expect(Array.isArray(h.stamps)).toBe(true);
    } finally {
      for (const f of [join(site, "var", "now.json"), join(site, "var", "openalex.json"), join(site, "releases", ".work.json"), join(site, "releases", ".schedule-failed.json"), join(site, "releases", NEW, "data")]) rmSync(f, { recursive: true, force: true });
    }
  });
});

describe("GET /api/why/{id} and /api/weight (streamline 2026-12-08, audit C Q3, Q7)", () => {
  test("why: needs a login, refuses a bad id, answers the first cause from the real CLI", async () => {
    expect((await call("GET", "/api/why/abcdefghijklmno")).status).toBe(401);
    expect((await call("GET", "/api/why/bad", editorToken)).status).toBe(400);
    const t = await admin.collection("tiles").create({ type: "Text", size: "small", position: 1, settings: {}, pending: true });
    const res = await call("GET", `/api/why/${t.id}`, editorToken);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ id: t.id, coll: "tiles" });
    expect(body.causes).toEqual([{ code: "new", text: "It is new and not published yet. Publish it on the Publish screen." }]);
    expect((await (await call("GET", "/api/why/zzzzzzzzzzzzzzz", editorToken)).json()).causes[0].code).toBe("missing");
  });

  test("weight: the main release's home page against the budgets, kept per release", async () => {
    expect((await call("GET", "/api/weight")).status).toBe(401);
    const none = { release: "", budgets: {}, home: null, posts: {}, heaviest_post: null };
    // main is on (fixture web.env) but has no release yet: an empty answer, not beta's release
    expect(await (await call("GET", "/api/weight", editorToken)).json()).toEqual(none);
    symlinkSync(NEW, join(site, "releases", "current-main"));
    try {
      const w = await (await call("GET", "/api/weight", editorToken)).json();
      expect(w.release).toBe(NEW);
      expect(w.budgets).toEqual({ home: 38, post: 24, page: 25 });
      expect(w.home.url).toBe("/");
      expect(w.home.bytes).toBeGreaterThan(0);
      expect(await (await call("GET", "/api/weight", editorToken)).json()).toEqual(w);
    } finally {
      rmSync(join(site, "releases", "current-main"), { force: true });
    }
  });

  test("weight with main off: beta's release, never current-main; a missing release folder: empty, not 500", async () => {
    const none = { release: "", budgets: {}, home: null, posts: {}, heaviest_post: null };
    writeFileSync(join(tmp, "web.env"), "HTB_MAIN_ENABLED=0\n");
    symlinkSync(NEW, join(site, "releases", "current-main"));
    symlinkSync(MID, join(site, "releases", "current-beta"));
    try {
      expect((await (await call("GET", "/api/weight", editorToken)).json()).release).toBe(MID);
      rmSync(join(site, "releases", "current-beta"));
      symlinkSync("20260109-000000", join(site, "releases", "current-beta")); // gone from disk
      const res = await call("GET", "/api/weight", editorToken);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual(none);
    } finally {
      for (const f of ["current-main", "current-beta"]) rmSync(join(site, "releases", f), { force: true });
      writeFileSync(join(tmp, "web.env"), "HTB_NOW_URL=/now.json\nHTB_MAIN_ENABLED=1\n");
    }
  });

  test("a stuck CLI or systemctl is stopped: why and weight answer 504, the station answers with an unknown schedule", async () => {
    const t = await admin.collection("tiles").create({ type: "Text", size: "small", position: 1, settings: {}, pending: true });
    writeFileSync(join(site, "slow"), "");
    writeFileSync(join(tmp, "slow-systemctl"), "");
    symlinkSync(OLD, join(site, "releases", "current-main")); // a release with no kept weight yet
    try {
      const [why, weight, station] = await Promise.all([
        call("GET", `/api/why/${t.id}`, editorToken), call("GET", "/api/weight", editorToken), call("GET", "/api/station", editorToken)]);
      expect(why.status).toBe(504);
      expect((await why.json()).message).toBe("The check took too long and was stopped. Try again later.");
      expect(weight.status).toBe(504);
      expect((await weight.json()).message).toMatch(/took too long/);
      expect(station.status).toBe(200);
      expect((await station.json()).health.schedule).toMatchObject({ active: "", last: 0, next: 0 });
    } finally {
      for (const f of [join(site, "slow"), join(tmp, "slow-systemctl"), join(site, "releases", "current-main")]) rmSync(f, { force: true });
    }
  }, 60_000);
});

describe("POST /api/rollback", () => {
  test("refuses without login, a bad name and a release not on disk", async () => {
    expect((await call("POST", "/api/rollback", undefined, { release: OLD })).status).toBe(401);
    for (const release of ["../etc", "", "20250101-000000"]) {
      expect((await call("POST", "/api/rollback", editorToken, { release })).status).toBe(400);
    }
    expect(readlinkSync(join(site, "releases", "current"))).toBe(NEW);
  });

  test("swaps releases/current, records a rollback row, changes no record", async () => {
    const rec = await admin.collection("redirects").create({ from: "/rb-keep/", to: "/", code: 301, pending: true, published: null });
    const res = await call("POST", "/api/rollback", editorToken, { release: OLD });
    expect(res.status).toBe(202);
    const { id } = await res.json();
    const out = await waitForPublish(id, 300, 60_000, admin);
    expect(out.ok, JSON.stringify(out)).toBe(true);
    expect(readlinkSync(join(site, "releases", "current"))).toBe(OLD);
    const row = await admin.collection("publishes").getOne(id);
    expect(row).toMatchObject({ kind: "rollback", release: OLD, previous: NEW, ok: true });
    const fresh = await admin.collection("redirects").getOne(rec.id);
    expect(fresh.pending).toBe(true);
    expect(fresh.updated).toBe(rec.updated);
    const st = await (await call("GET", "/api/station", editorToken)).json();
    expect(st.current).toBe(OLD);
    expect(st.publish.id).toBe(id);
  }, 90_000);

  test("the live release again: the row says why, current stays", async () => {
    const res = await call("POST", "/api/rollback", editorToken, { release: OLD });
    const { id } = await res.json();
    const out = await waitForPublish(id, 300, 60_000, admin);
    expect(out.ok).toBe(false);
    expect(out.checks.rollback[0]).toContain("already live");
    expect(readlinkSync(join(site, "releases", "current"))).toBe(OLD);
  }, 90_000);
});

describe("publish stores versions", () => {
  test("each published record gets a version row linked to its publish", async () => {
    const r = await admin.collection("redirects").create({ from: "/rb-versioned/", to: "/x/", code: 301, pending: true, published: null });
    const res = await call("POST", "/api/publish", editorToken);
    const { id } = await res.json();
    const out = await waitForPublish(id, 300, 60_000, admin);
    expect(out.ok, JSON.stringify(out)).toBe(true);
    const vs = await admin.collection("versions").getFullList({ filter: `record = "${r.id}"` });
    expect(vs).toHaveLength(1);
    expect(vs[0]).toMatchObject({ coll: "redirects", kind: "publish", publish: id });
    expect(vs[0].snapshot).toMatchObject({ from: "/rb-versioned/", to: "/x/" });
    const row = await admin.collection("publishes").getOne(id);
    expect(row.kind).toBe("publish");
    expect(row.previous).toBe(OLD);
  }, 90_000);
});

describe("two targets (crossover R8)", () => {
  test("the station names each target's release and whether main is on", async () => {
    const st = await (await call("GET", "/api/station", editorToken)).json();
    expect(st.current_beta).toBe(st.current); // the last publish put its release on beta
    expect(st.current_beta).not.toBe(OLD);
    expect(st.current_main).toBe(""); // main never had a release
    expect(st.main_enabled).toBe(true); // HTB_MAIN_ENABLED=1 in the fixture web.env
  });

  test("POST /api/promote puts beta's release on main and records a promote row", async () => {
    expect((await call("POST", "/api/promote")).status).toBe(401);
    writeFileSync(join(tmp, "web.env"), "HTB_MAIN_ENABLED=0\n"); // main off: refused, no row, no job
    const rows = (await admin.collection("publishes").getList(1, 1)).totalItems;
    expect((await call("POST", "/api/promote", editorToken)).status).toBe(409);
    expect((await admin.collection("publishes").getList(1, 1)).totalItems).toBe(rows);
    writeFileSync(join(tmp, "web.env"), "HTB_MAIN_ENABLED=1\n");
    const beta = readlinkSync(join(site, "releases", "current-beta"));
    const res = await call("POST", "/api/promote", editorToken);
    expect(res.status).toBe(202);
    const { id } = await res.json();
    const out = await waitForPublish(id, 300, 60_000, admin);
    expect(out.ok, JSON.stringify(out)).toBe(true);
    expect(readlinkSync(join(site, "releases", "current-main"))).toBe(beta);
    const row = await admin.collection("publishes").getOne(id);
    expect(row).toMatchObject({ kind: "promote", release: beta, previous: "", ok: true });
    expect(row.targets.main.state).toBe("ok");
    const again = await waitForPublish((await (await call("POST", "/api/promote", editorToken)).json()).id, 300, 60_000, admin);
    expect(again.ok).toBe(false);
    expect(again.checks.promote[0]).toContain("already serves");
  }, 90_000);

  test("POST /api/rollback with target main moves only main", async () => {
    expect((await call("POST", "/api/rollback", editorToken, { release: OLD, target: "www" })).status).toBe(400);
    const beta = readlinkSync(join(site, "releases", "current-beta"));
    const { id } = await (await call("POST", "/api/rollback", editorToken, { release: OLD, target: "main" })).json();
    const out = await waitForPublish(id, 300, 60_000, admin);
    expect(out.ok, JSON.stringify(out)).toBe(true);
    expect(readlinkSync(join(site, "releases", "current-main"))).toBe(OLD);
    expect(readlinkSync(join(site, "releases", "current-beta"))).toBe(beta);
    expect(readlinkSync(join(site, "releases", "current"))).toBe(beta);
    expect((await admin.collection("publishes").getOne(id)).targets.main).toMatchObject({ state: "ok", release: OLD });
  }, 90_000);
});

describe("the reaper (pb_hooks/jobs_lib.js)", () => {
  test("GET /api/station finishes an old running row whose job is gone; a live or new one stays", async () => {
    const old = new Date(Date.now() - 10 * 60_000).toISOString().replace("T", " ");
    const dead = await admin.collection("publishes").create({ started: old, ok: false, log: [{ time: old, text: "build" }] });
    const live = await admin.collection("publishes").create({ started: old, ok: false });
    const young = await admin.collection("publishes").create({ started: new Date().toISOString().replace("T", " "), ok: false });
    writeFileSync(join(site, "releases", ".lock"), `${process.pid} ${live.id}`); // what swap.lock writes
    try {
      expect((await call("GET", "/api/station", editorToken)).status).toBe(200);
    } finally {
      writeFileSync(join(site, "releases", ".lock"), "");
    }
    const d = await admin.collection("publishes").getOne(dead.id);
    expect(d.finished).not.toBe("");
    expect(d.ok).toBe(false);
    expect(d.log.map((l: { text: string }) => l.text)).toEqual(["build", "stopped: the publish process ended without finishing"]);
    expect(d.checks).toEqual({ build: ["stopped: the publish process ended without finishing"] });
    expect((await admin.collection("publishes").getOne(live.id)).finished).toBe("");
    expect((await admin.collection("publishes").getOne(young.id)).finished).toBe("");
    for (const r of [live, young]) await admin.collection("publishes").update(r.id, { finished: new Date().toISOString().replace("T", " ") });
  });
});
