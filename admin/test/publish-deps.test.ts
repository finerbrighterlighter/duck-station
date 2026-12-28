// @vitest-environment node
// @pb
/**
 * Select publish rules: admin/src/screens/Publish/deps.ts against the shared cases
 * in py/tests/fixtures/deps_cases.json (py/tests/test_deps.py runs the same file
 * against py/htb/publish/deps.py), so the two copies cannot drift.
 */
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { closure, dependents, refusals, type DepItem } from "../src/screens/Publish/deps";

type Case = {
  name: string;
  records: DepItem[];
  closure?: { ids: string[]; expect: string[] };
  dependents?: { ids: string[]; expect: string[] };
  refusals?: { ids: string[]; expect: [string, string[]][] };
};

const { cases } = JSON.parse(
  readFileSync(new URL("../../py/tests/fixtures/deps_cases.json", import.meta.url), "utf-8"),
) as { cases: Case[] };

describe("deps.ts runs the shared cases", () => {
  test("the fixture has cases", () => expect(cases.length).toBeGreaterThan(10));
  for (const c of cases) {
    test(c.name, () => {
      if (c.closure) expect(closure(c.records, c.closure.ids)).toEqual(c.closure.expect);
      if (c.dependents) expect(dependents(c.records, c.dependents.ids)).toEqual(c.dependents.expect);
      if (c.refusals) expect(refusals(c.records, c.refusals.ids)).toEqual(c.refusals.expect);
    });
  }
});
