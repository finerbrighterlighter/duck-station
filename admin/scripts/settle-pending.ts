/**
 * One-time cleanup (2026-12-05): records that wait in the Publish queue but equal their live
 * snapshot (src/live.ts `sameAsLive`) stop waiting (`pending: false`). Since that day the admin's
 * save does this by itself; the script settles the records saved before, and changes that the
 * CLI (py/htb/cli) changed back. Records marked for removal, new records and records with a
 * "Publish at" time never settle.
 *
 *   node admin/scripts/settle-pending.ts                 list what would settle (writes nothing)
 *   node admin/scripts/settle-pending.ts --apply         settle them
 *   ... --env FILE                                       PB_URL, PB_EDITOR_EMAIL, PB_EDITOR_PASSWORD
 *                                                        (default ~/.config/duck_station/editor.env)
 *
 * Node runs this file as is (type stripping, Node 23.6 or later): run it from the repository root.
 */
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import PocketBase from "pocketbase";
import { sameAsLive, settleRecord } from "../src/live.ts";
import type { Rec } from "../src/status.ts";

/** Same list as src/data.ts CONTENT (data.ts imports the browser client, so it is not imported here). */
const CONTENT = [
  "works", "posts", "pages", "cv_entries", "tiles", "files", "redirects",
  "blood_centres", "institutions", "researchers", "profile", "settings",
];

export type Settled = { coll: string; id: string };

/**
 * Every pending record (not marked for removal) that equals its snapshot, per collection.
 * With `apply`, each one is read again just before the write and settles only if it still equals.
 */
export async function settle(pb: PocketBase, apply: boolean): Promise<Settled[]> {
  const out: Settled[] = [];
  for (const coll of CONTENT) {
    const recs = await pb.collection(coll).getFullList<Rec>({ filter: "pending = true && unpublish = false" });
    for (const r of recs) {
      if (!sameAsLive(r)) continue;
      if (apply) {
        const now = await pb.collection(coll).getOne<Rec>(r.id);
        if (!now.pending || !sameAsLive(now)) continue;
        if ((await settleRecord(pb.collection(coll) as any, r.id)).pending) continue; // saved again in between
      }
      out.push({ coll, id: r.id });
    }
  }
  return out;
}

function readEnv(path: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const m = /^\s*(?:export\s+)?([A-Z_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  return env;
}

async function main(argv: string[]): Promise<void> {
  const apply = argv.includes("--apply");
  const i = argv.indexOf("--env");
  const env = readEnv(i >= 0 ? argv[i + 1] : join(homedir(), ".config", "duck_station", "editor.env"));
  const missing = ["PB_URL", "PB_EDITOR_EMAIL", "PB_EDITOR_PASSWORD"].filter((k) => !env[k]);
  if (missing.length) throw new Error(`missing in the env file: ${missing.join(", ")}`);
  const pb = new PocketBase(env.PB_URL);
  await pb.collection("editors").authWithPassword(env.PB_EDITOR_EMAIL, env.PB_EDITOR_PASSWORD);
  const done = await settle(pb, apply);
  for (const s of done) console.log(`${apply ? "settled" : "would settle"} ${s.coll} ${s.id}`);
  console.log(`${done.length} record(s) ${apply ? "settled" : "would settle (dry run; add --apply)"} at ${env.PB_URL}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((e) => { console.error(e?.message ?? e); process.exit(1); });
}
