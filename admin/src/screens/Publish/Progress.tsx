/**
 * Live progress of one publish run (owner, 2026-12-03): a bar with the percent, the
 * step name, the time so far, and the log in a <details>. The `publishes` row carries
 * `step`, `progress` (0-100, 100 only on success) and `log` [{time, text}]; see
 * py/htb/publish/progress.py. A failed run keeps the bar at the failed step, in red.
 */
import { useEffect, useState } from "preact/hooks";
import type { PublishRec } from "../../records";

/** Plain names for the step keys in py/htb/publish/progress.py. */
export const STEP_NAME: Record<string, string> = {
  collect: "Collecting the changes",
  cv: "Making the CV PDFs",
  build: "Making the site",
  urls: "Checking old addresses",
  layout: "Checking the board",
  pdfs: "Checking the PDFs",
  burmese: "Checking Burmese line breaks",
  a11y: "Checking accessibility",
  headers: "Checking security headers",
  weight: "Checking the page weight",
  deploy: "Uploading to the beta site",
  deploy_main: "Uploading to the main site",
  commit: "Saving the published state",
  swap: "Switching to the new release",
  done: "All steps done",
  lock: "Publish was already running",
  only: "Checking the selected changes",
  rollback: "Rolling back",
  promote: "Sending to the main site",
};

export type ProgressState = "running" | "ok" | "failed";
type LogLine = { time?: string; text?: string };

/** PocketBase date ("2026-12-03 10:00:00.000Z") → ms, or 0. */
function ms(d: unknown): number {
  const t = d ? new Date(String(d).replace(" ", "T")).getTime() : NaN;
  return Number.isNaN(t) ? 0 : t;
}

/** 42 s, 1 min 05 s */
export function duration(msec: number): string {
  const s = Math.max(0, Math.round(msec / 1000));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s`;
}

function clock(d: unknown): string {
  const t = ms(d);
  return t ? new Date(t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "";
}

export function PublishProgress({ row, state, since, what = "Publish" }: { row: PublishRec | null; state: ProgressState; since: number; what?: string }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (state !== "running") return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [state]);

  const raw = state === "ok" ? 100 : Number(row?.progress) || 0;
  const pct = Math.max(0, Math.min(state === "ok" ? 100 : 99, Math.round(raw)));
  const step = String(row?.step || "");
  const name = STEP_NAME[step] ?? (step || "Starting");
  const label = state === "failed" ? `Failed at: ${name}` : state === "ok" ? STEP_NAME.done : name;
  const start = ms(row?.started) || since;
  const end = state === "running" ? now : ms(row?.finished) || now;
  const took = duration(end - start);
  const time = state === "running" ? `${took} so far` : state === "ok" ? `Took ${took}` : `Stopped after ${took}`;
  const log = (Array.isArray(row?.log) ? row.log : []) as LogLine[];

  return (
    <div class={`pub-progress is-${state}`}>
      <p class="pub-head">
        <b class="pub-step">{label}</b>
        <span class="pub-pct">{pct}%</span>
        {/* the ticking time stays out of the live region's announcements */}
        <span class="pub-time" aria-hidden={state === "running" ? "true" : undefined}>{time}</span>
      </p>
      <div class="pub-bar" role="progressbar" aria-label={`${what} progress`}
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-valuetext={`${pct}%: ${label}`}>
        <span class="pub-fill" style={{ width: `${pct}%` }} />
      </div>
      {log.length > 0 && (
        <details class="pub-log">
          <summary>Log ({log.length} {log.length === 1 ? "line" : "lines"})</summary>
          <ol>
            {log.map((l, i) => (
              <li key={i}><time>{clock(l.time)}</time> {l.text}</li>
            ))}
          </ol>
        </details>
      )}
    </div>
  );
}
