/** A-F14: every duck the admin screens draw is in the sync list (web/src/lib/ducks-used.json `admin`). */
import { expect, test } from "vitest";
import used from "@site/lib/ducks-used.json";
import { ADMIN_DUCKS } from "../src/duck";

test("ADMIN_DUCKS are all synced into admin/public/ducks", () => {
  const admin = Object.values(used.admin).flat();
  for (const d of ADMIN_DUCKS) expect(admin, d).toContain(d);
});
