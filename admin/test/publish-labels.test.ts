/**
 * The admin's plain step and check names (src/screens/Publish/labels.ts) stay in step with
 * LABELS in py/htb/publish/progress.py, the names the publish log uses. Where the admin glossary
 * (docs/admin-glossary.md) has its own word, ADMIN_WORDING lists it.
 */
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { CHECK_LABEL, checkLabel } from "../src/screens/Publish/labels";

const PY = join(resolve(dirname(fileURLToPath(import.meta.url)), "../.."), "py/htb/publish/progress.py");

/** Python LABELS key -> the admin's glossary word, with the reason. */
const ADMIN_WORDING: Record<string, string> = {
  layout: "Check: board", // glossary: "board", never "layout"
  promote: "Send to main site", // glossary: "Send to main site", never "promote"
};

function pythonLabels(): Record<string, string> {
  const block = /^LABELS = \{([\s\S]*?)^\}/m.exec(readFileSync(PY, "utf8"));
  if (!block) throw new Error("no LABELS = {...} in progress.py");
  return Object.fromEntries([...block[1].matchAll(/"(\w+)":\s*"([^"]*)"/g)].map((m) => [m[1], m[2]]));
}

describe("publish step labels", () => {
  test("the admin map has the same names and words as progress.py LABELS", () => {
    const py = pythonLabels();
    expect(Object.keys(py).length).toBeGreaterThan(10);
    expect(Object.keys(CHECK_LABEL).sort()).toEqual(Object.keys(py).sort());
    for (const k of Object.keys(py)) expect([k, CHECK_LABEL[k]]).toEqual([k, ADMIN_WORDING[k] ?? py[k]]);
    for (const k of Object.keys(ADMIN_WORDING)) expect(py[k]).not.toBe(ADMIN_WORDING[k]); // a stale exception fails
  });

  test("an unknown name shows as it is", () => {
    expect(checkLabel("layout")).toBe("Check: board");
    expect(checkLabel("newcheck")).toBe("newcheck");
    expect(checkLabel("toString")).toBe("toString");
  });
});
