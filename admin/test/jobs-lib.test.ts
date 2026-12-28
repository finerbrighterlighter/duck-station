// @vitest-environment node
/**
 * Publish jobs (pb/pb_hooks/jobs_lib.js): the systemd-run command and the reaper rule, in node.
 * The hooks run the same file in PocketBase (publish-endpoint.test.ts, roundB-endpoint.test.ts).
 */
import { createRequire } from "node:module";
import { describe, expect, test } from "vitest";

const lib = createRequire(import.meta.url)("../../pb/pb_hooks/jobs_lib.js");

describe("jobArgv", () => {
  test("a publish runs site as its own unit in agents.slice, niced, logging to releases/logs", () => {
    expect(lib.jobArgv("/r", "publish", "abc", ["publish", "--publish-id", "abc", "--only", "x,y"])).toEqual([
      "systemd-run", "--user", "--quiet", "--collect", "--unit=htb-publish-abc", "--slice=agents.slice",
      "--nice=19", "--property=IOSchedulingClass=idle", "--working-directory=/r",
      "--property=StandardOutput=truncate:/r/releases/logs/publish-abc.log",
      "--property=StandardError=append:/r/releases/logs/publish-abc.log",
      "/r/py/.venv/bin/site", "publish", "--publish-id", "abc", "--only", "x,y",
    ]);
  });

  test("a rollback uses the same unit name pattern and its own log", () => {
    const argv = lib.jobArgv("/r", "rollback", "def", ["rollback", "20261203-073120", "--publish-id", "def"]);
    expect(argv).toContain("--unit=htb-publish-def");
    expect(argv).toContain("--property=StandardOutput=truncate:/r/releases/logs/rollback-def.log");
    expect(argv.slice(-4)).toEqual(["rollback", "20261203-073120", "--publish-id", "def"]);
  });
});

describe("deadRows", () => {
  const NOW = 1_800_000_000_000;
  const old = NOW - lib.SAFE_AGE_MS - 1;
  const alive = (pid: string) => pid === "42";

  test("an old row is dead unless the live lock holder names it", () => {
    const rows = [{ id: "a", started: old }, { id: "b", started: old }];
    expect(lib.deadRows(rows, "42 a", alive, NOW)).toEqual(["b"]);
    expect(lib.deadRows(rows, "", alive, NOW)).toEqual(["a", "b"]);
  });

  test("a dead lock holder protects nothing", () => {
    expect(lib.deadRows([{ id: "a", started: old }], "7 a\n", alive, NOW)).toEqual(["a"]);
  });

  test("a row younger than the safe age is never dead (its job may not hold the lock yet)", () => {
    expect(lib.deadRows([{ id: "a", started: NOW - 1000 }], "", alive, NOW)).toEqual([]);
  });
});
