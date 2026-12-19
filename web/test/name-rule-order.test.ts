/**
 * One group per heading (owner 2026-12-05, "Why multiple groups"): the rule order comes from the
 * tiers (dates, birthday, aurora, rules with `first`, then the groups in GROUPS order), not from
 * the place in the stored list. storedRules normalises any stored list to that order and marks a
 * rule `first` when the stored list put it before a rule of an earlier group, so the site picks
 * the same duck as before.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { GROUPS, SEED, isOnce, packRules, packText, rulePick, storedRules, withFixed, type NameRule } from "../src/lib/name-rules";
import * as rt from "../public/js/tiles-runtime.js";

/** The seed rules before this change (frozen; the list order was the priority). */
const OLD_SEED: NameRule[] = JSON.parse(readFileSync(join(__dirname, "fixtures", "duck-rules-seed-2026-12-05.json"), "utf8"));

/** The rule order before this change (lists with `kind` and `group`): once rules, the birthday, the aurora, then the rest in list order. */
const oldOrder = (l: NameRule[]) => [...l.filter(isOnce), l.find((r) => r.kind === "birthday")!, l.find((r) => r.kind === "aurora")!,
  ...l.filter((r) => !isOnce(r) && r.kind !== "birthday" && r.kind !== "aurora")];

/** The live stored rules (settings.data.duck_rules), read-only; null when there is no database or no key. */
function liveRules(): NameRule[] | null {
  const db = process.env.HTB_LIVE_DB || join(__dirname, "..", "..", "pb", "pb_data", "data.db");
  if (!existsSync(db)) return null;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { DatabaseSync } = require("node:sqlite");
  const c = new DatabaseSync(db, { readOnly: true });
  try {
    for (const row of c.prepare("select data from settings").all() as { data: string }[]) {
      const rules = JSON.parse(row.data || "{}")?.duck_rules?.rules;
      // a list from before 2026-12-05 (no kind, no group) would need the old migration: not compared
      if (Array.isArray(rules) && rules.some((r: NameRule) => r.kind === "birthday")) return rules;
    }
  } finally { c.close(); }
  return null;
}

const days = (() => {
  const out: Date[] = [];
  for (let t = Date.UTC(2027, 0, 1, 12); t <= Date.UTC(2028, 11, 31, 12); t += 864e5) out.push(new Date(t));
  return out;
})();
const BUILT = new Date("2027-01-01T00:00:00Z");

/** Every day of 2027 and 2028, both base zones, aurora on and off: the old order and `next` pick the same (library and runtime). */
function samePicks(before: NameRule[], after: NameRule[], min = 100, runtime = true) {
  let n = 0;
  for (const zone of ["Asia/Bangkok", "Europe/Oslo"]) {
    const a = packRules({ rules: oldOrder(before), base: { zone } }, undefined, BUILT).packed!;
    const b = packRules({ rules: after, base: { zone } }, undefined, BUILT).packed!;
    // the same entries (only their order may change), so the page carries the same bytes
    expect(packText(b).length).toBe(packText(a).length);
    for (const d of days) for (const au of [false, true]) {
      const want = rulePick(a, d, 1, au);
      expect([zone, d.toISOString().slice(0, 10), au, rulePick(b, d, 1, au)]).toEqual([zone, d.toISOString().slice(0, 10), au, want]);
      if (runtime) expect(rt.nameRuleDuck(packText(b), d, 1, au)).toEqual(want);
      if (want[0]) n++;
    }
  }
  expect(n).toBeGreaterThanOrEqual(min); // the rules do match on many days
}

const tierOf = (r: NameRule) => (isOnce(r) ? "dates" : r.kind === "birthday" || r.kind === "aurora" ? r.kind : (r.first ? "first" : r.group));

describe("rule order: one group per heading (owner 2026-12-05)", () => {
  it("the seed: songkran and santa win over their country order; the list is in tier order", () => {
    expect(SEED.rules.filter((r) => r.first).map((r) => r.duck)).toEqual(["songkran", "santa"]);
    expect(withFixed(SEED.rules)).toEqual(SEED.rules);
    const groups = Object.keys(GROUPS).filter((g) => !["dates", "birthday", "aurora"].includes(g));
    const order: (string | undefined)[] = ["dates", "birthday", "aurora", "first", ...groups];
    const seen = withFixed(SEED.rules).map((r) => order.indexOf(tierOf(r)));
    expect(seen.every((t) => t >= 0)).toBe(true);
    expect([...seen].sort((x, y) => x - y)).toEqual(seen);
  });

  it("the seed picks the same duck and label as before, every day of 2027 and 2028", () => {
    samePicks(OLD_SEED, SEED.rules);
    // the old seed, stored, reads to the same picks (storedRules marks songkran and santa `first`)
    const read = storedRules({ duck_rules: { rules: OLD_SEED } }).rules;
    expect(read.filter((r) => r.first).map((r) => r.duck)).toEqual(["songkran", "santa"]);
    samePicks(OLD_SEED, read);
  });

  const live = liveRules();
  it.skipIf(!live)("the live stored rules pick the same duck and label as before, every day of 2027 and 2028", () => {
    samePicks(live!, storedRules({ duck_rules: { rules: live } }).rules);
  });

  it("withFixed sorts by tier, keeps the list order within a tier, and leaves flags as they are", () => {
    const r = (duck: string, group: NameRule["group"], first?: boolean): NameRule => ({ from: "01-01", until: "01-01", duck, group, ...(first ? { first } : {}) });
    const list = [r("g1", "global"), r("n1", "no"), r("e1", "event"), r("x", undefined), r("m1", "mm"), r("t1", "th", true), r("g2", "global", true), r("m2", "mm", true), r("n2", "no")];
    const got = withFixed(list).slice(2).map((x) => x.duck);
    // flagged rules first (in list order), then the groups in GROUPS order; no group: Your events
    expect(got).toEqual(["t1", "g2", "m2", "m1", "n1", "n2", "g1", "e1", "x"]);
    expect(withFixed(list).filter((x) => x.first).length).toBe(3);
  });

  it("storedRules marks a rule `first` only when the stored list put it before a rule of an earlier group", () => {
    const r = (duck: string, group: NameRule["group"]): NameRule => ({ from: "01-01", until: "01-01", duck, group });
    const got = storedRules({ duck_rules: { rules: [r("t1", "th"), r("m1", "mm"), r("m2", "mm"), r("n1", "no"), r("t2", "th"), r("g1", "global")] } }).rules.slice(2);
    expect(got.map((x) => [x.duck, !!x.first])).toEqual([["t1", true], ["m1", false], ["m2", false], ["n1", false], ["t2", false], ["g1", false]]);
    // reading the normalised list again changes nothing (an unticked rule stays unticked)
    const again = storedRules({ duck_rules: { rules: got } }).rules.slice(2);
    expect(again).toEqual(got);
    const unticked = got.map((x) => ({ ...x, first: undefined }));
    expect(storedRules({ duck_rules: { rules: withFixed(unticked) } }).rules.some((x) => x.first)).toBe(false);
  });

  it("a rule moves above an earlier rule only when they share no day (review: thingyan, a Thai 04-14 rule, 17 May)", () => {
    const r = (duck: string, group: NameRule["group"], from: string, until = from): NameRule => ({ from, until, duck, group });
    const list = [OLD_SEED[0], OLD_SEED[1], r("thingyan", "mm", "04-13", "04-16"), r("wink", "th", "04-14"), r("syttende-mai", "no", "05-17")];
    const got = storedRules({ duck_rules: { rules: list } }).rules;
    expect(got.slice(2).map((x) => [x.duck, !!x.first])).toEqual([["thingyan", false], ["syttende-mai", false], ["wink", false]]);
    samePicks(list, got, 0);
    // a hand-set `first` after an earlier rule with a shared day pulls that rule up too
    const hand = [r("nisse", "no", "12-20", "12-26"), { ...r("santa", "global", "12-24"), first: true }];
    expect(storedRules({ duck_rules: { rules: hand } }).rules.slice(2).map((x) => [x.duck, !!x.first])).toEqual([["nisse", true], ["santa", true]]);
  });

  it("random stored orders and groups pick the same duck and label as before (40 lists, every day of 2027 and 2028)", () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    const groups = ["mm", "no", "th", "global", "event", undefined] as const;
    const pool = OLD_SEED.filter((x) => !x.kind || x.kind === "holiday");
    for (let t = 0; t < 40; t++) {
      const list = pool.filter(() => rnd() < 0.6).map((x) => ({ ...x, group: rnd() < 0.3 ? groups[Math.floor(rnd() * groups.length)] : x.group }))
        .map((x) => [rnd(), x] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
      const all = [OLD_SEED[0], OLD_SEED[1], ...list];
      samePicks(all, storedRules({ duck_rules: { rules: all } }).rules, 0, false); // the runtime agrees with rulePick (tests above)
    }
  }, 60_000);

  it("an edited list from before 2026-12-05 keeps its priority (its rules win over the seed holidays added after them)", () => {
    const old = [{ from: "12-20", until: "12-31", duck: "santa", note: "Christmas" }, { from: "04-13", until: "04-13", duck: "thingyan", note: "T" }];
    const got = storedRules({ duck_rules: { rules: old } }).rules;
    const p = packRules({ rules: got }, undefined, BUILT).packed!;
    expect(rulePick(p, new Date("2027-12-22T05:00:00Z"), 1)[0]).toBe("santa"); // not nisse
    expect(rulePick(p, new Date("2027-04-13T05:00:00Z"), 1)[0]).toBe("thingyan"); // not songkran
  });
});
