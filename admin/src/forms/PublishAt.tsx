/**
 * "Publish at" for posts and works (UX redesign Q8). The owner picks a day and a time in
 * Bangkok time; the record stores the moment in UTC in `publish_at`. A server timer
 * (ops/htb-schedule.timer, every 5 minutes) runs `site publish --only` for each record
 * whose time has come, then clears the field.
 *
 * `publish_at` is bookkeeping, not content (data.ts NOT_EDITABLE): this control writes it
 * with its own update (through withAuth), never through data.ts save. Only a record with
 * a saved change (New, Changed, Leaving) can be scheduled: a Live record has nothing to publish.
 */
import { useState } from "preact/hooks";
import { putCached } from "../cache";
import { changed } from "../data";
import { sameAsLive, settleRecord } from "../live";
import { pb } from "../pb";
import { withAuth } from "../session";
import { statusOf, type Rec } from "../status";
import { narrow, type Records } from "../records";
import { toast } from "../ui";
import { noteOwnSave } from "../ui/Conflict";
import { bangkokParts, bangkokToUtc, fmtBangkok, fmtDay } from "../ui/date";
import { errText } from "./json";
import { Help } from "../ui/Help";

/**
 * Write `publish_at` (UTC, or "" to clear) and return the stored record. A clear that leaves
 * the record equal to live takes it off the Publish queue (live.ts, as data.ts save does).
 */
export async function setPublishAt<C extends "posts" | "works">(coll: C, id: string, publish_at: string): Promise<Records[C]> {
  let r = narrow(coll, await withAuth(() => pb.collection(coll).update(id, { publish_at })));
  if (r.pending && sameAsLive(r)) {
    // the clear is stored either way: a failed second request only leaves the record pending
    try { r = narrow(coll, await withAuth(() => settleRecord(pb.collection(coll), id))); } catch { /* stays pending */ }
  }
  noteOwnSave(coll, r);
  putCached(coll, r);
  changed(coll);
  return r;
}

/** True when the UTC moment is still to come. */
const future = (utc: string) => new Date(utc.replace(" ", "T")).getTime() > Date.now();

export function PublishAt<C extends "posts" | "works">(p: {
  coll: C;
  rec: Rec | null;
  /** the stored record after a change (the editor keeps it) */
  onRec: (r: Records[C]) => void;
  /** save what waits first (the autosave flush) */
  beforeSet?: () => Promise<unknown>;
}) {
  const tomorrow = bangkokParts(Date.now() + 86_400_000).day;
  const [day, setDay] = useState(tomorrow);
  const [time, setTime] = useState("09:00");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const what = p.coll === "posts" ? "post" : "work";
  const rec = p.rec;
  if (!rec) return (
    <div class="publish-at field">
      <h2 class="rf-side-h">Publish at</h2>
      <p class="hint">Fill the required fields to schedule.</p>
    </div>
  );
  const status = statusOf(rec);
  const at: string = rec.publish_at || "";

  const run = async (value: string) => {
    setBusy(true);
    setErr("");
    try {
      await p.beforeSet?.();
      const r = await setPublishAt(p.coll, rec.id, value);
      p.onRec(r);
      toast(value ? `Scheduled for ${fmtBangkok(value)} (Bangkok).` : "Schedule cleared.");
    } catch (e) {
      setErr(`Could not schedule: ${errText(e)}`);
    } finally {
      setBusy(false);
    }
  };
  const schedule = () => {
    const utc = bangkokToUtc(day, time);
    if (!utc) { setErr("Select a day and a time."); return; }
    if (!future(utc)) { setErr("Select a time in the future."); return; }
    void run(utc);
  };

  return (
    <div class="publish-at field" role="group" aria-labelledby="pa-h">
      <h2 class="rf-side-h" id="pa-h">Publish at</h2>
      {at ? (
        <>
          <p class="pa-on" role="status"><strong>Scheduled for {fmtBangkok(at)} (Bangkok).</strong></p>
          {status === "Live" && <p class="hint">No changes to publish.</p>}
          <button type="button" class="btn btn-quiet" disabled={busy} onClick={() => void run("")}>Clear</button>
        </>
      ) : status === "Live" ? (
        <p class="hint">Live, with no changes. Change it to schedule.</p>
      ) : (
        <>
          <Help id="publish-at">Only this {what} publishes at that time. The server checks every 5 minutes. Publish other changes on the Publish screen.</Help>
          <div class="pa-row">
            <div class="field">
              <label class="label" for="pa-day">Day</label>
              <span class="date-row">
                <input id="pa-day" class="input" type="date" value={day} onInput={(e) => setDay((e.currentTarget as HTMLInputElement).value)} />
                <span class="date-shown" aria-hidden="true">{fmtDay(day) || "No date"}</span>
              </span>
            </div>
            <div class="field">
              <label class="label" for="pa-time">Time (Bangkok)</label>
              <input id="pa-time" class="input" type="time" value={time} onInput={(e) => setTime((e.currentTarget as HTMLInputElement).value)} />
            </div>
          </div>
          <button type="button" class="btn btn-navy" disabled={busy} onClick={schedule}>Schedule</button>
        </>
      )}
      {err && <p class="error" role="alert">{err}</p>}
    </div>
  );
}
