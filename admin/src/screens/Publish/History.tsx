/**
 * Publish history (Round B, item 4): past publishes and rollbacks, newest first, each
 * with its time, result, changes, checks summary, release and progress log.
 * "Roll back to this release" serves an older release that is still on disk (the server
 * keeps the last 10): POST /api/rollback {release} swaps releases/current and records a
 * `publishes` row {kind: "rollback"}. Records do not change: the site shows the old
 * build, the content stays as it is, and the next publish builds from the content again.
 * "code: abc1234" is the commit the publish built from (publishes.commit; builds use committed
 * code only, py/htb/buildsrc.py).
 * While a rollback runs, the dialog shows its progress bar, step and log (plan C2; the row
 * carries step, progress and log like a publish, py/htb/publish/rollback.py).
 * Two targets (crossover R8): the button rolls back beta (the main site: `site rollback <release>
 * --target main`); a row says which releases beta and the main site serve, and a promote row
 * (kind "promote", the release beta served going to main) has no changes of its own.
 */
import { useEffect, useState } from "preact/hooks";
import type { PublishChange, PublishRec } from "../../records";
import { stationInfo, type StationInfo } from "../../station";
import { Modal, toast } from "../../ui";
import { Help } from "../../ui/Help";
import { fmtDayTime } from "../../ui/date";
import { publishHistory, startRollback } from "./api";
import { checkLabel, skippedLabel } from "./labels";
import { waitForPublish } from "./poll";
import { PublishProgress } from "./Progress";

type Change = PublishChange;

const changesOf = (r: PublishRec): Change[] => r.changes ?? [];
const isRollback = (r: PublishRec) => r.kind === "rollback";
const isPromote = (r: PublishRec) => r.kind === "promote";
/** Rows that built a release (not rollbacks or promotes, which serve an existing one). */
const built = (r: PublishRec) => !isRollback(r) && !isPromote(r);

/** "6 checks passed", "Failed: Check: board", plus warnings and skipped checks ("skipped": ["burmese: Burmese site off"]).
 *  Check names show as the plain labels of labels.ts; an unknown name shows as it is. */
export function checksSummary(r: PublishRec): string {
  const c = (r.checks ?? {}) as Record<string, unknown>;
  const names = Object.keys(c).filter((k) => k !== "warnings" && k !== "skipped");
  const failed = names.filter((k) => Array.isArray(c[k]) && (c[k] as unknown[]).length);
  const warn = Array.isArray(c.warnings) ? (c.warnings as unknown[]).length : 0;
  const parts: string[] = [];
  if (failed.length) parts.push(`Failed: ${failed.map(checkLabel).join(", ")}`);
  else if (names.length) parts.push(`${names.length} ${names.length === 1 ? "check" : "checks"} passed`);
  if (warn) parts.push(`${warn} ${warn === 1 ? "warning" : "warnings"}`);
  if (Array.isArray(c.skipped)) for (const sk of c.skipped as string[]) parts.push(`skipped ${skippedLabel(sk)}`);
  return parts.join(" · ") || "No checks saved";
}

/** The published changes that leave the site when `target` is served again (newer ok publishes up to the live one). */
export function changesLost(rows: PublishRec[], target: PublishRec, current: string): Change[] {
  return rows
    .filter((r) => built(r) && r.ok && r.release && r.release > target.release && (!current || r.release <= current))
    .flatMap(changesOf);
}

export function canRollBack(r: PublishRec, info: StationInfo | null, target: "beta" | "main" = "beta"): boolean {
  if (!info || !built(r) || !r.ok || !r.release || !info.releases.includes(r.release)) return false;
  if (target === "main") return Boolean(info.main_enabled) && r.release !== info.current_main;
  return r.release !== (info.current_beta || info.current);
}

const label = (c: Change) => `${c.collection ?? ""} ${c.label ?? c.id ?? ""}`.trim();

export function PublishHistory() {
  const [rows, setRows] = useState<PublishRec[] | null>(null);
  const [info, setInfo] = useState<StationInfo | null>(null);
  const [error, setError] = useState("");
  const [logOf, setLogOf] = useState<PublishRec | null>(null);
  const [ask, setAsk] = useState<{ row: PublishRec; target: "beta" | "main" } | null>(null);
  const [busy, setBusy] = useState(false);
  const [live, setLive] = useState<{ row: PublishRec | null; since: number }>({ row: null, since: 0 });

  const load = async () => {
    try {
      const [h, i] = await Promise.all([publishHistory(), stationInfo().catch(() => null)]);
      setRows(h);
      setInfo(i);
      setError("");
    } catch (e) {
      setError(`Could not load the releases: ${(e as Error)?.message ?? e}`);
    }
  };
  useEffect(() => { void load(); }, []);

  const rollBack = async (r: PublishRec, target: "beta" | "main") => {
    setBusy(true);
    setLive({ row: null, since: Date.now() });
    try {
      const id = await startRollback(r.release, target);
      const out = await waitForPublish(id, 1000, 120000, undefined, (row) => setLive((l) => ({ ...l, row })));
      if (out.ok) toast(`Rolled back ${target === "main" ? "the main site" : "the beta site"} to release ${r.release}.`);
      else toast(`Could not roll back: ${(out.checks.rollback ?? ["unknown reason"])[0]}`, "error");
    } catch (e) {
      toast(`Could not roll back: ${(e as any)?.response?.message || (e as Error)?.message || e}`, "error");
    } finally {
      setAsk(null);
      setBusy(false);
      await load();
    }
  };

  const current = info?.current ?? "";
  const liveOn = (release: string) => [release === (info?.current_beta || current) ? "the beta site" : "",
    release === info?.current_main ? "the main site" : ""].filter(Boolean).join(" and ");
  const askCurrent = ask ? (ask.target === "main" ? (info?.current_main ?? "") : (info?.current_beta || current)) : current;
  const lost = ask && rows ? changesLost(rows, ask.row, askCurrent) : [];

  return (
    <section class="ph" aria-labelledby="ph-h">
      <h2 id="ph-h">History</h2>
      <Help id="publish-history">
        The server keeps the last 10 releases. Roll back shows an older release. Your content does not change.
      </Help>
      {error && <p class="error" role="alert">{error}</p>}
      {rows === null && !error && <p class="muted">Loading…</p>}
      {rows !== null && rows.length === 0 && <p class="muted">No releases yet.</p>}
      {rows !== null && rows.length > 0 && (
        <ol class="ph-list">
          {rows.map((r) => {
            const changes = changesOf(r);
            const result = !r.finished ? "running" : r.ok ? "OK" : "failed";
            const onDisk = info?.releases.includes(r.release);
            return (
              <li key={r.id} class="ph-item">
                <div class="ph-top">
                  <strong>{fmtDayTime(r.started || r.created)}</strong>
                  <span class={`st-result st-result-${result}`}>{isRollback(r) ? `Roll back: ${result}` : isPromote(r) ? `Send to main site: ${result}` : result}</span>
                  {r.release && (
                    <span class="muted">
                      Release <code>{r.release}</code>
                      {liveOn(r.release) ? ` · live on ${liveOn(r.release)}` : info && r.ok ? (onDisk ? " · kept" : " · deleted") : ""}
                    </span>
                  )}
                  {r.commit && <span class="muted" title={`Made from code ${r.commit}`}>code: <code>{String(r.commit).slice(0, 7)}</code></span>}
                </div>
                {isPromote(r) ? (
                  <p class="muted">{r.ok ? <>Sent from the beta site{r.previous ? <> (was <code>{r.previous}</code>)</> : null}.</> : "The main site did not change."}</p>
                ) : isRollback(r) ? (
                  <p class="muted">{r.previous ? <>Rolled back from <code>{r.previous}</code>.</> : "Rolled back."}</p>
                ) : (
                  <>
                    <p class="muted">{changes.length.toLocaleString("en-US")} {changes.length === 1 ? "change" : "changes"} · {checksSummary(r)}</p>
                    {changes.length > 0 && (
                      <details class="ph-changes">
                        <summary>Changes</summary>
                        <ul>{changes.map((c) => <li key={c.id}>{label(c)}{c.action ? ` (${c.action})` : ""}</li>)}</ul>
                      </details>
                    )}
                  </>
                )}
                <div class="row">
                  <button type="button" class="btn btn-quiet" onClick={() => setLogOf(r)}>Progress log</button>
                  {(canRollBack(r, info, "beta") || canRollBack(r, info, "main")) && (
                    <button type="button" class="btn btn-quiet" disabled={busy}
                      onClick={() => setAsk({ row: r, target: canRollBack(r, info, "beta") ? "beta" : "main" })}>
                      Roll back to this release
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {logOf && (
        <Modal title={`Progress log, ${fmtDayTime(logOf.started || logOf.created)}`} onCancel={() => setLogOf(null)} wide>
          {Array.isArray(logOf.log) && logOf.log.length > 0 ? (
            <pre class="ph-log">{(logOf.log as { time?: string; text?: string }[]).map((l) => `${l.time ? `${fmtDayTime(l.time)}  ` : ""}${l.text ?? ""}`).join("\n")}</pre>
          ) : (
            <p class="muted">No log saved.</p>
          )}
          <div class="row"><button type="button" class="btn btn-navy" onClick={() => setLogOf(null)}>Close</button></div>
        </Modal>
      )}

      {ask && (
        <Modal title="Roll back the site?" onCancel={() => !busy && setAsk(null)} wide>
          {info?.main_enabled && (
            <div class="field">
              <label class="label" for="rb-target">Target site</label>
              <select id="rb-target" class="input" value={ask.target} disabled={busy}
                onChange={(e) => setAsk({ ...ask, target: (e.currentTarget as HTMLSelectElement).value as "beta" | "main" })}>
                {canRollBack(ask.row, info, "beta") && <option value="beta">Beta site</option>}
                {canRollBack(ask.row, info, "main") && <option value="main">Main site</option>}
              </select>
            </div>
          )}
          <p>
            {ask.target === "main" ? "The main site" : info?.main_enabled ? "The beta site" : "The site"} will show release <code>{ask.row.release}</code> (published {fmtDayTime(ask.row.finished || ask.row.started)})
            {askCurrent ? <> instead of <code>{askCurrent}</code></> : null}.
          </p>
          {lost.length > 0 ? (
            <>
              <p>These published changes leave the site:</p>
              <ul class="ph-lost" aria-label="Changes that leave the site">{lost.map((c) => <li key={`${c.id}-${c.label}`}>{label(c)}</li>)}</ul>
            </>
          ) : (
            <p>No content changes.</p>
          )}
          <p><strong>Your content does not change. Publish to return.</strong></p>
          {busy && (
            <div class="ph-progress" role="status" aria-live="polite">
              <PublishProgress row={live.row} state="running" since={live.since} what="Roll back" />
            </div>
          )}
          <div class="row">
            <button type="button" class="btn btn-quiet" disabled={busy} onClick={() => setAsk(null)}>Cancel</button>
            <button type="button" class="btn btn-danger" disabled={busy} onClick={() => void rollBack(ask.row, ask.target)}>
              {busy ? "Rolling back…" : "Yes, roll back"}
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}
