/** Station health panel (streamline 2026-12-08, audit C T8): the rows from GET /api/station. */
import { describe, expect, test } from "vitest";
import { age, healthRows } from "../src/health";

const NOW = new Date("2026-12-08T05:00:00Z");
const ms = (iso: string) => new Date(iso).getTime();
const base = {
  backup: { found: true, lines: ["2026-12-08T03:17:31+07:00\thtb.zip\t314679339\tok"] },
  releases: ["20261207-174828"], current: "20261207-174828", current_beta: "20261207-174828", current_main: "20261207-174828",
  main_enabled: true, publish: null,
  health: {
    now: { found: true, updated_at: "2026-12-08T04:57:00Z", sections: {
      listening: { ok: true, fetched_at: "2026-12-08T04:57:00Z" }, research: { ok: true, fetched_at: "2026-12-07T14:00:00Z" } } },
    openalex: { found: true, updated_at: "2026-12-08T01:00:00Z" }, github: { found: true, updated_at: "2026-12-08T01:00:00Z" },
    work: { written: ms("2026-12-07T17:48:45Z"), line: { time: "2026-12-07 17:48:50.000Z", text: "work.json copied to oslo:Sandbox/duck_now/private/work.json" } },
    place: { release: "20261207-174828", at: ms("2026-12-07T17:48:30Z") },
    schedule: { active: "active", last: ms("2026-12-08T04:56:00Z"), next: ms("2026-12-08T05:01:00Z"), failed: [] },
    stamps: [],
  },
};
const by = (rows: ReturnType<typeof healthRows>) => Object.fromEntries(rows.map((r) => [r.name, r]));

describe("healthRows", () => {
  test("a healthy day: every row OK, in a fixed order", () => {
    const rows = healthRows(base as any, NOW);
    expect(rows.map((r) => r.name)).toEqual(["Live data", "Citations", "GitHub", "Working hours", "Place file", "Schedule", "Backups", "Synced sources", "Beta and main"]);
    expect(rows.filter((r) => r.state !== "ok")).toEqual([]);
    expect(by(rows)["Live data"].text).toBe("Updated 3 min ago. All 2 parts are fresh.");
    expect(by(rows)["Beta and main"].text).toBe("Both show release 20261207-174828.");
  });

  test("old parts, a stale collector, a failed copy, a sleeping timer, behind stamps, beta ahead of main", () => {
    const h = structuredClone(base) as any;
    h.health.now.sections.research.fetched_at = "2026-12-05T05:00:00Z";
    h.health.now.sections.listening.ok = false;
    h.health.openalex.updated_at = "2026-12-07T10:00:00Z";
    h.health.work.line.text = "work.json not copied to oslo (it keeps the last copy): CalledProcessError";
    h.health.schedule.last = ms("2026-12-08T03:00:00Z");
    h.health.schedule.failed = ["abc"];
    h.health.stamps = ["stamps: duck-mascot: behind (resync)"];
    h.current_beta = "20261208-010000";
    const r = by(healthRows(h, NOW));
    expect(r["Live data"]).toMatchObject({ state: "warn", text: "Updated 3 min ago. 2 of 2 parts are old: listening (failed), research (3 days)." });
    expect(r.Citations.state).toBe("warn");
    expect(r["Working hours"].text).toMatch(/^work\.json not copied to oslo .* Publish again to copy it\.$/);
    expect(r.Schedule).toMatchObject({ state: "warn", text: "The schedule timer last ran 2 h ago. Scheduled items wait until it runs. Is the laptop on?" });
    expect(r["Synced sources"].state).toBe("warn");
    expect(r["Beta and main"].text).toBe("Beta shows 20261208-010000, main shows 20261207-174828. Use Send to main site, or publish.");
  });

  test("no data yet: unknown, never a crash", () => {
    const rows = healthRows({ backup: { found: false, lines: [] } } as any, NOW);
    expect(by(rows)["Live data"].state).toBe("unknown");
    expect(by(rows).Schedule.state).toBe("unknown");
    expect(healthRows(null, NOW).length).toBe(9);
  });

  test("age", () => {
    expect([age(4 * 60e3), age(3 * 3600e3), age(3 * 86400e3)]).toEqual(["4 min", "3 h", "3 days"]);
  });
});
