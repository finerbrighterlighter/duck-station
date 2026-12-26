// @pb
/**
 * Work types (A-F9): web/src/lib/work-types.ts is the one list the site and the admin read.
 * This test holds it to the `works.type` select of a PocketBase that ran the repo migrations.
 */
import PocketBase from "pocketbase";
import { beforeAll, describe, expect, inject, test } from "vitest";
import { SUPERUSER } from "./creds";
import { FEED_LABEL, FEED_PLURAL, TYPE_LABEL, TYPE_SHORT, WORK_TYPE_ORDER, WORK_TYPES } from "@site/lib/work-types";

const su = new PocketBase(inject("pbUrl"));
beforeAll(async () => {
  await su.collection("_superusers").authWithPassword(SUPERUSER.email, SUPERUSER.password);
});

describe("work types", () => {
  test("WORK_TYPES is the PocketBase works.type select, in order", async () => {
    const works = await su.collections.getOne("works");
    const field = (works.fields as { name: string; values?: string[] }[]).find((f) => f.name === "type");
    expect(field?.values).toEqual([...WORK_TYPES]);
  });
  test("every list and label covers each type once", () => {
    const ids = [...WORK_TYPES].sort();
    expect([...WORK_TYPE_ORDER].sort()).toEqual(ids);
    for (const m of [TYPE_LABEL, TYPE_SHORT, FEED_LABEL]) expect(Object.keys(m).sort()).toEqual(ids);
    expect(Object.keys(FEED_PLURAL).sort()).toEqual(ids.filter((t) => t !== "conference"));
  });
});
