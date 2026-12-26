/**
 * Wait for a publish run. POST /api/publish (pb_hooks/publish.pb.js) returns the id
 * of a `publishes` row; `site publish` fills in `finished`, `ok` and `checks`
 * (py/htb/publish/run.py), and `step`, `progress` and `log` while it runs
 * (py/htb/publish/progress.py). `onRow` sees every row read, the last one included.
 *
 * Plan C9 (2026-12-05): the row comes by PocketBase realtime (a subscription to that one
 * record), so a step shows as soon as the server writes it. The row is read once first, and
 * a subscription that does not answer within SUBSCRIBE_WAIT ms (a reconnecting event stream)
 * is not waited for: the reads go on every `every` ms, and a late subscription is closed. A slow read every
 * SAFETY_EVERY ms stays as a safety net (a dropped event stream). Without realtime (no
 * EventSource, or the subscription fails) it reads the row every `every` ms, as before.
 * Network errors while reading are retried until the timeout.
 */
import type PocketBase from "pocketbase";
import { pb } from "../../pb";
import { narrow, type PublishRec, type TargetResult } from "../../records";

export type { TargetResult } from "../../records";
export type PublishOutcome = { ok: boolean; checks: Record<string, string[]>; targets?: Record<string, TargetResult> };
type Row = PublishRec;

export const SAFETY_EVERY = 10000;
export const SUBSCRIBE_WAIT = 3000;

const outcome = (row: Row): PublishOutcome => ({
  ok: !!row.ok, checks: row.checks ?? {},
  ...(row.targets && typeof row.targets === "object" ? { targets: row.targets } : {}),
});

export async function waitForPublish(
  id: string,
  every = 2000,
  timeout = 600000,
  client: PocketBase = pb,
  onRow?: (row: Row) => void,
): Promise<PublishOutcome> {
  const deadline = Date.now() + timeout;
  let pushed: Row | null = null;
  let wake: (() => void) | null = null;
  let unsub: (() => Promise<void>) | null = null;
  let done = false;
  if (typeof EventSource !== "undefined") {
    try {
      const sub = client.collection("publishes").subscribe(id, (e) => {
        if (!e.record || done) return;
        pushed = narrow("publishes", e.record);
        onRow?.(pushed);
        wake?.();
      });
      const late = Symbol("late");
      const got = await Promise.race([sub, new Promise<typeof late>((r) => setTimeout(() => r(late), SUBSCRIBE_WAIT))]);
      if (got === late) sub.then((u) => u().catch(() => {}), () => {}); // close it when it comes
      else unsub = got;
    } catch {
      unsub = null; // no realtime: read the row every `every` ms
    }
  }
  // read through closures: TypeScript would narrow `pushed` to null inside the loop
  const take = (): Row | null => { const r = pushed; pushed = null; return r; };
  const waiting = (): boolean => pushed !== null;
  const pause = (ms: number) => new Promise<void>((done) => {
    const t = setTimeout(done, ms);
    wake = () => { clearTimeout(t); done(); };
  });
  try {
    for (;;) {
      const fresh = take();
      if (fresh) {
        if (fresh.finished) return outcome(fresh);
      } else {
        try {
          const row = narrow("publishes", await client.collection("publishes").getOne(id));
          onRow?.(row);
          if (row.finished) return outcome(row);
        } catch {
          /* not reachable for a moment: try again */
        }
      }
      if (Date.now() + every > deadline) {
        throw new Error(`Publish is still running after ${Math.round(timeout / 60000) || 1} minutes. Reload the page later.`);
      }
      const wait = unsub ? Math.max(every, SAFETY_EVERY) : every;
      if (!waiting()) await pause(Math.min(wait, Math.max(0, deadline - Date.now() - every)));
    }
  } finally {
    done = true;
    wake = null;
    if (unsub) await unsub().catch(() => {});
  }
}
