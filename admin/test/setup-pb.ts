/**
 * Vitest global setup: a throwaway PocketBase for the whole test run, like
 * py/tests/conftest.py. Same binary, a temp --dir, the repo migrations and
 * hooks, a free port, one superuser and one editor. It never touches the live
 * instance on :8090.
 *
 * Tests read the URL with `inject("pbUrl")` (test/setup-env.ts copies it to
 * process.env.PB_URL, which src/pb.ts reads outside the browser).
 *
 *   import { SUPERUSER, EDITOR } from "./creds";
 */
import { spawn, execFileSync, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync, openSync, closeSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const PB_DIR = join(ROOT, "pb");
const PB_BIN = join(PB_DIR, "pocketbase");

import { SUPERUSER, EDITOR } from "./creds";

export { SUPERUSER, EDITOR };

declare module "vitest" {
  export interface ProvidedContext {
    pbUrl: string;
    pbData: string;
  }
}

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

async function waitHealthy(url: string, proc: ChildProcess, timeout = 30_000): Promise<void> {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) throw new Error(`test PocketBase exited with code ${proc.exitCode}`);
    try {
      if ((await fetch(`${url}/api/health`)).status === 200) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("test PocketBase did not become healthy");
}

export default async function setup({ provide }: { provide: (k: "pbUrl" | "pbData", v: string) => void }) {
  const tmp = mkdtempSync(join(tmpdir(), "htb_admin_pb_test_"));
  const common = [`--dir=${join(tmp, "pb_data")}`, `--migrationsDir=${join(PB_DIR, "pb_migrations")}`];
  execFileSync(PB_BIN, ["superuser", "upsert", SUPERUSER.email, SUPERUSER.password, ...common], { stdio: "ignore" });

  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  const log = openSync(join(tmp, "pocketbase.log"), "w");
  // Not under `nice -n 19`: the tests wait on this server, so a niced server only made them
  // slower and flaky when the machine was busy (plan B3). The test runner sets the priority.
  const proc = spawn(
    PB_BIN,
    [
      "serve", `--http=127.0.0.1:${port}`, ...common,
      `--hooksDir=${join(PB_DIR, "pb_hooks")}`, "--hooksWatch=false",
      "--automigrate=false", // never write migration files
    ],
    // HTB_PUBLISH_ROOT: an empty temp root, so POST /api/publish here fails with
    // "The site CLI is missing" and can never publish the live site (pb_hooks/publish.pb.js).
    { stdio: ["ignore", log, log], env: { ...process.env, HTB_PUBLISH_ROOT: join(tmp, "no_publish_root") } },
  );

  const stop = async () => {
    if (proc.exitCode === null) {
      proc.kill("SIGTERM");
      await new Promise((r) => {
        const t = setTimeout(() => { proc.kill("SIGKILL"); r(null); }, 10_000);
        proc.once("exit", () => { clearTimeout(t); r(null); });
      });
    }
    closeSync(log);
    rmSync(tmp, { recursive: true, force: true });
  };

  try {
    await waitHealthy(url, proc);
    const auth = await fetch(`${url}/api/collections/_superusers/auth-with-password`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identity: SUPERUSER.email, password: SUPERUSER.password }),
    });
    const { token } = (await auth.json()) as { token: string };
    const res = await fetch(`${url}/api/collections/editors/records`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: token },
      body: JSON.stringify({ email: EDITOR.email, password: EDITOR.password, passwordConfirm: EDITOR.password, verified: true }),
    });
    if (!res.ok) throw new Error(`could not create the test editor: ${res.status} ${await res.text()}`);
  } catch (err) {
    await stop();
    throw err;
  }

  provide("pbUrl", url);
  provide("pbData", join(tmp, "pb_data")); // sso-endpoint.test.ts writes sso.json here
  process.env.PB_URL = url;
  return stop;
}
