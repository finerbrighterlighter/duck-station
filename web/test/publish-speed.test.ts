/**
 * Publish speed (owner-efficiency plan part A, 2026-12-05):
 *   - ops/offline.js: the browser checks load only from the local server (A4) and run their
 *     pages a few at a time (pool, A1);
 *   - reproducible output (A8): two builds of the same input at the same clock (HTB_NOW; a
 *     publish passes 00:00 UTC of the day, py/htb/publish/run.py build_clock) give the same
 *     bytes, index.html included. The CV PDFs: py/tests/test_cvpdf.py.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join, relative, resolve } from "node:path";

const WEB = resolve(__dirname, "..");
const req = createRequire(import.meta.url);
const { allowed, pool } = req(join(WEB, "..", "ops", "offline.js"));

describe("ops/offline.js", () => {
  it("allows the local server's origin, data: and blob:, nothing else", () => {
    const o = "http://127.0.0.1:41234";
    expect(allowed(`${o}/`, o)).toBe(true);
    expect(allowed(`${o}/now.json?x=1`, o)).toBe(true);
    expect(allowed("data:image/png;base64,AAAA", o)).toBe(true);
    expect(allowed("blob:http://127.0.0.1:41234/abc", o)).toBe(true);
    expect(allowed("https://images.unsplash.com/photo-1?w=200", o)).toBe(false);
    expect(allowed("http://127.0.0.1:9999/", o)).toBe(false); // another port is another origin
    expect(allowed("not a url", o)).toBe(false);
  });

  it("pool runs at most `jobs` tasks at once and keeps the task order", async () => {
    let running = 0;
    let most = 0;
    const tasks = [30, 5, 20, 1, 10, 2].map((ms, i) => async () => {
      running++;
      most = Math.max(most, running);
      await new Promise((r) => setTimeout(r, ms));
      running--;
      return i;
    });
    expect(await pool(tasks, 3)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(most).toBe(3);
  });
});

describe("the same input builds the same bytes (A8)", () => {
  const scratch = join(WEB, "node_modules", ".cache");
  let a = "";
  let b = "";
  const build = (out: string) =>
    execFileSync(process.execPath, [join(WEB, "node_modules/astro/bin/astro.mjs"), "build", "--outDir", out], {
      cwd: WEB,
      env: { ...process.env, HTB_SOURCE: "fixtures", HTB_NOW: "2026-12-05T00:00:00Z", ASTRO_TELEMETRY_DISABLED: "1" },
      stdio: "pipe",
    });
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? files(join(dir, n)) : [join(dir, n)]));

  beforeAll(() => {
    mkdirSync(scratch, { recursive: true });
    a = mkdtempSync(join(scratch, "htb-repro-a-"));
    b = mkdtempSync(join(scratch, "htb-repro-b-"));
    build(a);
    build(b);
  }, 300_000);
  afterAll(() => {
    for (const d of [a, b]) if (d) rmSync(d, { recursive: true, force: true });
  });

  it("index.html and every other file are identical", () => {
    expect(readFileSync(join(a, "index.html"), "utf-8")).toBe(readFileSync(join(b, "index.html"), "utf-8"));
    const names = files(a).map((f) => relative(a, f)).sort();
    expect(files(b).map((f) => relative(b, f)).sort()).toEqual(names);
    const differ = names.filter((n) => !readFileSync(join(a, n)).equals(readFileSync(join(b, n))));
    expect(differ).toEqual([]);
  });
});
