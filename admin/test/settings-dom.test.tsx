// @pb
/**
 * Settings DOM snapshot (streamline plan 2026-12-08, Phase 0): each Settings tab as the admin draws it
 * against the throwaway test PocketBase, with the profile and settings records set to the fixture
 * board's data (ops/fixture_board.py: web/test/fixtures with Based in, watches, words and the work
 * contacts). The HTML goes to test/snapshots/settings-<tab>.html; a refactor must leave it unchanged.
 *
 * Other test files share this PocketBase (one file at a time): the singletons are set here first,
 * and the parts that hold other files' records (the record ids, the Redirects list) are masked.
 */
import PocketBase, { BaseAuthStore } from "pocketbase";
import { cleanup, render, waitFor } from "@testing-library/preact";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, inject, test, vi } from "vitest";
import { login, pb } from "../src/pb";
import { invalidate } from "../src/data";
import SettingsScreen from "../src/screens/Settings";
import { SECTIONS } from "../src/screens/Settings/SettingsTabs";
import { EDITOR, SUPERUSER } from "./creds";

const ROOT = resolve(__dirname, "../..");
const su = new PocketBase(inject("pbUrl"), new BaseAuthStore());
const out = mkdtempSync(join(tmpdir(), "htb_settings_dom_"));
execFileSync("python3", [join(ROOT, "ops/fixture_board.py"), join(out, "fx")], { stdio: "ignore" });
const fixture = (f: string) => JSON.parse(readFileSync(join(out, "fx", f), "utf-8"))[0].published.data;
const ids: string[] = [];

async function singleton(coll: "profile" | "settings", data: Record<string, unknown>) {
  const [r] = (await su.collection(coll).getList(1, 1, { sort: "created" })).items;
  const fields = { data, published: { data }, published_at: "2026-01-01 00:00:00.000Z", pending: false };
  const rec = r ? await su.collection(coll).update(r.id, fields) : await su.collection(coll).create(fields);
  ids.push(rec.id);
}

beforeAll(async () => {
  await su.collection("_superusers").authWithPassword(SUPERUSER.email, SUPERUSER.password);
  await singleton("profile", fixture("profile.json"));
  await singleton("settings", fixture("settings.json"));
  if (!pb.authStore.isValid) await login(EDITOR.email, EDITOR.password);
  invalidate?.();
  // one date for every run (Based in, Away and the work week read today); timers stay real
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-08T05:00:00Z") });
});
afterEach(cleanup);
afterAll(() => { vi.useRealTimers(); rmSync(out, { recursive: true, force: true }); });

/**
 * The tab's HTML with the parts that do not belong to the tab's own code masked: this run's record
 * ids, times, the generated ids (P0-<n>: their order follows which part mounts first), the lists
 * made from other files' records (the Redirects list, the topic suggestions from the works) and the
 * time zone list (it comes from the Node version's ICU data).
 */
function normalised(root: Element, tab: string): string {
  const el = root.cloneNode(true) as Element;
  const mask = (sel: string, what: string) => el.querySelectorAll(sel).forEach((x) => { x.innerHTML = `<!-- ${what} -->`; });
  if (tab === "site") {
    mask(".kl", "the shared test records");
    el.querySelectorAll(".rd-search").forEach((x) => x.remove()); // search box shows above 5 shared redirects
  }
  el.querySelectorAll(".ka-sugg").forEach((x) => x.remove()); // suggestions from the shared works: there or not
  mask("datalist[id$='tz-list']", "the time zones of this Node");
  let html = el.innerHTML;
  for (const id of ids) html = html.split(id).join("<record-id>");
  return html
    .replace(/\bP0-\d+/g, "P0-~")
    .replace(/\b\d{1,2}:\d{2}\b/g, "<hh:mm>")
    .replace(/></g, ">\n<");
}

describe("Settings DOM snapshot", () => {
  for (const s of SECTIONS) {
    test(`Settings › ${s.label}`, async () => {
      const { container } = render(<SettingsScreen route={{ screen: "settings", params: [s.key] } as any} />);
      await waitFor(() => {
        const page = container.querySelector('[data-screen="settings"]');
        expect(page && !/Loading…/.test(page.textContent ?? "")).toBe(true);
      }, { timeout: 8000 });
      await new Promise((r) => setTimeout(r, 300)); // the lazy parts (the phone library, the Media list)
      await expect(normalised(container, s.key) + "\n").toMatchFileSnapshot(`./snapshots/settings-${s.key}.html`);
    });
  }
});
