/**
 * Publish screen (UX redesign Q7): every change that is not live yet, each TICKED, with Discard.
 *   Publish N changes     one button that names the count. All ticked: POST /api/publish
 *                         (every change); some unticked: POST /api/publish {ids}.
 *   Discard ticked (N)    discards the ticked changes one by one, after a confirmation
 * The owner unticks what should wait. Unticking a change also unticks what needs it
 * (deps.ts, "Unticked: it needs …"); ticking a change ticks what it needs ("Needed by …").
 * New changes that arrive while the screen is open come in ticked.
 * Edits never change the site; only this screen and the schedule timer do. A failed check publishes nothing.
 * Warnings (warnings.ts, and checks["warnings"] of a run) never block a publish.
 * While a run goes, Progress.tsx shows its bar, step, time and log (the row comes by realtime,
 * poll.ts). The bar sits above the change list, so it shows without scrolling (plan C2).
 * Before a retry that changes nothing since the last failed publish (same commit, same record
 * stamps; retry.ts, plan A7) a note says so; the button still works.
 * Two targets (crossover plan C2, R8): a publish goes to beta.htunteza.com, then to htunteza.com
 * only when beta worked. "Beta only" keeps the main site on its release (`--beta-only`);
 * "Promote beta to main" (after a confirm) puts the release beta serves on the main site, no
 * rebuild (POST /api/promote). It shows only while HTB_MAIN_ENABLED is on (GET /api/station
 * main_enabled) and is enabled when main serves another release than beta. A publish whose main
 * upload failed is "published to beta only" (publishes.targets.main.state "failed").
 */
import { useEffect, useState } from "preact/hooks";
import { changed, discard, list as listRecs, listCached, pendingInfo, type PendingItem, type Scheduled } from "../../data";
import type { PostRec, PublishRec } from "../../records";
import { toast, LoadError } from "../../ui";
import { uploadsRunning } from "../../ui/safety";
import { fmtDayTime } from "../../ui/date";
import { lastPublish, startPromote, startPublish } from "./api";
import { ChangeRow, title } from "./ChangeRow";
import { closure, dependents, needs, neededBy, refusals } from "./deps";
import { waitForPublish, type PublishOutcome } from "./poll";
import { PublishProgress } from "./Progress";
import { PublishHistory } from "./History";
import { setQuery } from "../../route";
import { publishWarningItems } from "./warnings";
import type { Keyed } from "../../dismiss";
import { DismissButton, DismissedList, useDismissed } from "../../ui/Dismissable";
import { Duck } from "../../duck";
import { stationInfo, type StationInfo } from "../../station";
import { firstFailure, sameAsLastFailure } from "./retry";
import "./publish.css";
import { Help } from "../../ui/Help";
import { failureHelp, warningHelp, type OwnerHelp } from "./failures";
import { goesOut, outputsOf } from "./outputs";

/** What goes out (outputs.ts): the outputs of the ticked changes, and per change. The lists draw only when open. */
function WhatGoesOut({ items }: { items: PendingItem[] }) {
  const [open, setOpen] = useState(false);
  const all = goesOut(items);
  return (
    <details class="pub-out" onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}>
      <summary>What goes out ({all.length.toLocaleString("en-US")})</summary>
      {open && (
        <>
          <ul class="pub-out-list" aria-label="What goes out">
            {all.map((o) => <li key={o.what}>{o.what} <span class="muted">({o.when})</span></li>)}
          </ul>
          <p class="hint">Per change:</p>
          <ul class="pub-out-each">
            {items.map((it) => (
              <li key={`${it.coll}/${it.rec.id}`}><b>{title(it)}</b>: {outputsOf(it.coll, it.rec).map((o) => o.when === "at publish" ? o.what : `${o.what} (${o.when})`).join("; ")}</li>
            ))}
          </ul>
        </>
      )}
    </details>
  );
}

/** What a failure means, what to do and who fixes it (failures.ts), folded until needed. */
function OwnerNote({ help }: { help: OwnerHelp | null }) {
  if (!help) return null;
  return (
    <details class="pub-note-more">
      <summary>How to fix</summary>
      <dl class="pub-help">
        <dt>What it means</dt><dd>{help.means}</dd>
        <dt>What to do</dt><dd>{help.todo}</dd>
        <dt>Who fixes it</dt><dd>{help.who}</dd>
      </dl>
    </details>
  );
}

/** The warnings of a run, folded so non-blocking warnings never bury the outcome. */
function RunWarnings({ list }: { list: string[] }) {
  const first = list.findIndex((w) => warningHelp(w));
  return (
    <details class="pub-warn-fold">
      <summary>Warnings ({list.length.toLocaleString("en-US")})</summary>
      <ul class="run-warnings" aria-label="Check warnings">
        {list.map((w, i) => <li key={w}>Warning: {w}{i === first && <OwnerNote help={warningHelp(w)} />}</li>)}
      </ul>
    </details>
  );
}

/** Plain names for the checks in py/htb/publish/checks.py and run.py. */
const CHECK_NAME: Record<string, string> = {
  urls: "Old addresses still work",
  layout: "Board has no gaps",
  pdfs: "PDF found for every work",
  burmese: "Burmese line breaks",
  a11y: "Accessibility",
  headers: "Security headers",
  weight: "Page weight within budget",
  build: "Making the site",
  commit: "Saving the published state",
  lock: "Publish already running",
  only: "Selected changes",
  deploy: "Upload to the beta site",
  promote: "Send to main site",
};

type Phase =
  | { kind: "idle" }
  | { kind: "running" }
  | { kind: "done"; out: PublishOutcome; what: "publish" | "promote" }
  | { kind: "error"; message: string };

/** "3 Dec 2026, 14:05" (ui/date.ts, one date style everywhere). */
const when = (d: string | undefined): string => fmtDayTime(d);

function lastText(r: PublishRec): string {
  const result = !r.finished ? "running" : r.ok ? "OK" : "failed";
  return `Last release: ${when(r.started || r.created)}, ${result}`;
}

function errText(e: unknown): string {
  const any = e as { response?: { message?: string }; message?: string };
  return any?.response?.message || any?.message || String(e);
}

const keyOf = (it: PendingItem) => `${it.coll}/${it.rec.id}`;

/**
 * Walk `graph` from `start`; for each id reached (not in `start`), the id it was
 * reached from. Used to name the change behind an automatic tick.
 */
function reachedFrom(graph: Map<string, string[]>, start: string[]): Map<string, string> {
  const from = new Map<string, string>();
  const seen = new Set(start);
  const todo = [...start];
  while (todo.length) {
    const at = todo.shift()!;
    for (const next of graph.get(at) ?? []) {
      if (seen.has(next)) continue;
      seen.add(next);
      from.set(next, at);
      todo.push(next);
    }
  }
  return from;
}

const RECENT = 30 * 60 * 1000; // a row this new without `finished` is a publish still running

export function Publish({ view: view0 = "changes" }: { view?: "changes" | "history" } = {}) {
  const [view, setViewState] = useState(view0);
  const setView = (v: "changes" | "history") => { setViewState(v); setQuery("publish", v === "history" ? { view: v } : {}); };
  const [items, setItems] = useState<PendingItem[] | null>(null);
  const [loadErr, setLoadErr] = useState("");
  const [last, setLast] = useState<PublishRec | null>(null);
  const [head, setHead] = useState("");
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [warnings, setWarnings] = useState<Keyed[]>([]);
  const dis = useDismissed();
  // Q7: every change starts ticked; the owner unticks what waits
  const [unticked, setUnticked] = useState<Set<string>>(new Set());
  const [scheduled, setScheduled] = useState<Scheduled[]>([]);
  const [notes, setNotes] = useState<Map<string, string>>(new Map());
  const [ask, setAsk] = useState<"publish" | "discard" | "promote" | null>(null);
  const [betaOnly, setBetaOnly] = useState(false);
  const [station, setStation] = useState<StationInfo | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [live, setLive] = useState<{ row: PublishRec | null; since: number }>({ row: null, since: 0 });

  const reload = async () => {
    try {
      const [info, l, st] = await Promise.all([pendingInfo(true), lastPublish().catch(() => null),
        stationInfo().catch(() => null)]);
      const list = info.items;
      setItems(list);
      setScheduled(info.scheduled);
      // keep only unticks of changes that still exist
      setUnticked((old) => new Set([...old].filter((k) => list.some((it) => keyOf(it) === k))));
      setNotes((old) => new Map([...old].filter(([k]) => list.some((it) => keyOf(it) === k))));
      setLast(l);
      setHead(st?.head ?? "");
      setStation(st);
      setLoadErr("");
      void loadWarnings();
      return l;
    } catch (e) {
      setLoadErr(errText(e));
      return null;
    }
  };

  /** Best effort: a warning that cannot be computed is left out. */
  const loadWarnings = async () => {
    try {
      const [works, researchers, posts] = await Promise.all([
        listCached("works", { sort: "-date", fields: "id,title,short_title,url,type,doi,pmid,authors,date,published" }),
        listCached("researchers", { fields: "id,key,name,affiliations" }),
        listRecs("posts", { filter: 'pending = true && body ~ "](pending-"', fields: "id,title,url,body" }).catch((): PostRec[] => []),
      ]);
      setWarnings(publishWarningItems({ works: works.filter((w) => w.pending), researchers, posts, uploading: uploadsRunning.n }));
    } catch {
      setWarnings([]);
    }
  };

  const follow = async (id: string, what: "publish" | "promote" = "publish") => {
    setPhase({ kind: "running" });
    setLive((r) => ({ row: null, since: r.since || Date.now() }));
    try {
      const out = await waitForPublish(id, undefined, undefined, undefined,
        (row) => setLive((r) => ({ ...r, row })));
      setPhase({ kind: "done", out, what });
    } catch (e) {
      setPhase({ kind: "error", message: errText(e) });
    }
    // the publish ran on the server: drop the pending cache so the badge and lists refresh
    changed();
    await reload();
  };

  useEffect(() => {
    reload().then((l) => {
      // a publish started earlier (another tab, a reload) is still running: follow it
      const started = l && new Date(String(l.created).replace(" ", "T")).getTime();
      if (l && !l.finished && started && Date.now() - started < RECENT) follow(l.id);
    });
  }, []);

  const run = async (ids?: string[]) => {
    setAsk(null);
    setPhase({ kind: "running" });
    setLive({ row: null, since: Date.now() });
    let id: string;
    try {
      id = await startPublish(ids, betaOnly);
    } catch (e) {
      setPhase({ kind: "error", message: `Could not publish: ${errText(e)}` });
      return;
    }
    await follow(id);
  };

  const promote = async () => {
    setAsk(null);
    setPhase({ kind: "running" });
    setLive({ row: null, since: Date.now() });
    let id: string;
    try {
      id = await startPromote();
    } catch (e) {
      setPhase({ kind: "error", message: `Could not send to main site: ${errText(e)}` });
      return;
    }
    await follow(id, "promote");
  };

  const onDiscard = async (item: PendingItem) => {
    try {
      await discard(item.coll, item.rec.id);
      toast(`Discarded ${title(item)}.`);
    } catch (e) {
      toast(`Could not discard: ${errText(e)}`, "error");
    }
    await reload();
  };

  /** Discard every selected change, one by one; report how many worked. */
  const discardPicked = async () => {
    const chosen = (items ?? []).filter((it) => picked.has(keyOf(it)));
    setBulkBusy(true);
    let ok = 0;
    const failedOnes: string[] = [];
    for (const it of chosen) {
      try { await discard(it.coll, it.rec.id); ok++; } catch { failedOnes.push(title(it)); }
    }
    setBulkBusy(false);
    setAsk(null);
    setUnticked(new Set());
    setNotes(new Map());
    toast(failedOnes.length
      ? `Discarded ${ok}. Could not discard: ${failedOnes.join(", ")}.`
      : `Discarded ${ok} ${ok === 1 ? "change" : "changes"}.`, failedOnes.length ? "error" : undefined);
    await reload();
  };

  const n = items?.length ?? 0;
  const list = items ?? [];
  const picked = new Set(list.map(keyOf).filter((k) => !unticked.has(k)));
  const nPicked = picked.size;
  const allPicked = n > 0 && nPicked === n;
  const byId = new Map(list.map((it) => [it.rec.id as string, it]));
  const pickedItems = list.filter((it) => picked.has(keyOf(it)));
  const pickedIds = pickedItems.map((it) => it.rec.id as string);
  const nameOf = (id: string) => { const it = byId.get(id); return it ? title(it) : id; };
  const refused = refusals(list, pickedIds);
  const sameFailure = phase.kind !== "running" && sameAsLastFailure(last, head, pickedItems);

  const setPicked = (next: Set<string>) => setUnticked(new Set(list.map(keyOf).filter((k) => !next.has(k))));
  const toggleAll = (on: boolean) => {
    setPicked(on ? new Set(list.map(keyOf)) : new Set());
    setNotes(new Map());
    setAsk(null);
  };

  /** Tick: also tick what it needs. Untick: also untick what needs it. */
  const pick = (it: PendingItem, on: boolean) => {
    const id = it.rec.id as string;
    const next = new Set(picked);
    const nextNotes = new Map(notes);
    nextNotes.delete(keyOf(it));
    if (on) {
      next.add(keyOf(it));
      const from = reachedFrom(needs(list), [id]);
      for (const other of closure(list, [id])) {
        const o = byId.get(other);
        if (!o || other === id || next.has(keyOf(o))) continue;
        next.add(keyOf(o));
        nextNotes.set(keyOf(o), `Needed by ${nameOf(from.get(other) ?? id)}`);
      }
    } else {
      next.delete(keyOf(it));
      for (const other of dependents(list, [id])) {
        const o = byId.get(other);
        if (!o || other === id || !next.has(keyOf(o))) continue;
        next.delete(keyOf(o));
        nextNotes.set(keyOf(o), `Unticked: it needs ${title(it)}`);
      }
    }
    setPicked(next);
    setNotes(nextNotes);
    setAsk(null);
  };

  /** Before asking: select what the chosen action also has to take along. */
  const prepare = (action: "publish" | "discard") => {
    const next = new Set(picked);
    const nextNotes = new Map(notes);
    const extra = action === "publish" ? closure(list, pickedIds) : dependents(list, pickedIds);
    const from = reachedFrom(action === "publish" ? needs(list) : neededBy(list), pickedIds);
    for (const other of extra) {
      const o = byId.get(other);
      if (!o || next.has(keyOf(o))) continue;
      next.add(keyOf(o));
      const why = nameOf(from.get(other) ?? "");
      nextNotes.set(keyOf(o), action === "publish" ? `Needed by ${why}` : `Breaks without ${why}`);
    }
    setPicked(next);
    setNotes(nextNotes);
    setAsk(action);
  };
  /** The one Publish button: all ticked publishes everything; otherwise only the ticked ones (plus what they need). */
  const publishTicked = () => {
    if (allPicked) return run();
    const ids = [...new Set([...pickedIds, ...closure(list, pickedIds)])];
    return run(ids);
  };
  const running = phase.kind === "running";
  const mainOn = !!station?.main_enabled;
  const betaRel = station?.current_beta || station?.current || "";
  const mainRel = station?.current_main || "";
  const canPromote = mainOn && !!betaRel && betaRel !== mainRel && !running && !bulkBusy;
  const done = phase.kind === "done" ? phase : null;
  const mainResult = done?.what === "publish" ? done.out.targets?.main : undefined;
  const partial = !!done && done.out.ok && mainResult?.state === "failed";
  const failed = phase.kind === "done" && !phase.out.ok
    ? Object.entries(phase.out.checks).filter(([name, msgs]) => name !== "warnings" && name !== "skipped" && Array.isArray(msgs) && msgs.length > 0)
    : [];
  const runWarnings = phase.kind === "done" && Array.isArray(phase.out.checks.warnings) ? phase.out.checks.warnings : [];
  const runSkipped: string[] = phase.kind === "done" && Array.isArray(phase.out.checks.skipped) ? phase.out.checks.skipped : [];

  return (
    <section class="screen publish" data-screen="publish" aria-busy={items === null || running}>
      <h1>Publish</h1>
      {last && <p class="muted">{lastText(last)}</p>}
      <div class="seg pub-view" role="group" aria-label="View">
        <button type="button" aria-pressed={view === "changes"} onClick={() => setView("changes")}>Changes{n ? ` (${n.toLocaleString("en-US")})` : ""}</button>
        <button type="button" aria-pressed={view === "history"} onClick={() => setView("history")}>History</button>
      </div>
      {view === "history" ? <PublishHistory /> : <>
      {loadErr && <LoadError what="the changes" error={loadErr} onRetry={() => void reload()} />}

      <div role="status" aria-live="polite">
        {running && (
          <div class="result pub-running">
            <Duck v="blueprint/duck" size={56} class="pub-duck" />
            <PublishProgress row={live.row} state="running" since={live.since} />
          </div>
        )}
        {done && done.what === "promote" && (
          <div class={done.out.ok ? "result" : "result result-fail"}>
            {done.out.ok
              ? <h2><Duck v="party-hat" size={40} />Sent to main site.</h2>
              : <h2><Duck v="sad" size={40} />Could not send to main site</h2>}
            {live.row && <PublishProgress row={live.row} state={done.out.ok ? "ok" : "failed"} since={live.since} what="Send to main site" />}
            {!done.out.ok && <p>{(done.out.checks.promote ?? ["No reason saved."])[0]}</p>}
            {!done.out.ok && <p>The main site did not change.</p>}
          </div>
        )}
        {partial && (
          <div class="result result-fail pub-partial" role="alert">
            <h2><Duck v="sad" size={40} />Published to the beta site only</h2>
            <p>The main site upload failed: {mainResult?.note}. The main site still shows release <code>{mainResult?.previous || "none"}</code>.</p>
            <p>Select <b>Send to main site</b> to try again.</p>
            {live.row && <PublishProgress row={live.row} state="ok" since={live.since} />}
          </div>
        )}
        {done && done.what === "publish" && done.out.ok && !partial && (
          <div class="result">
            <h2><Duck v="party-hat" size={40} />{mainResult?.state === "ok"
              ? "Published to the beta site and the main site."
              : "Published to the beta site."}</h2>
            {mainResult?.state === "skipped" && <p class="muted">The main site did not change: {mainResult.note}.</p>}
            {live.row && <PublishProgress row={live.row} state="ok" since={live.since} />}
            {runWarnings.length > 0 && <RunWarnings list={runWarnings} />}
            {runSkipped.length > 0 && (
              <ul class="run-skipped muted" aria-label="Skipped checks">{runSkipped.map((w) => <li key={w}>Skipped: {w}</li>)}</ul>
            )}
          </div>
        )}
        {done && done.what === "publish" && !done.out.ok && (
          <div class="result result-fail">
            <h2><Duck v="sad" size={40} />Publish failed</h2>
            {live.row && <PublishProgress row={live.row} state="failed" since={live.since} />}
            {failed.length > 0 ? (
              <ul>
                {failed.map(([name, msgs]) => (
                  <li key={name}>
                    <b>{CHECK_NAME[name] ?? name}</b>: {msgs.join("; ")}
                    <OwnerNote help={failureHelp(name, msgs)} />
                  </li>
                ))}
              </ul>
            ) : (
              <p>No check result. History shows the progress log.</p>
            )}
            {runWarnings.length > 0 && <RunWarnings list={runWarnings} />}
            <p>Nothing was published. The beta site did not change.</p>
            {mainOn && <p>The main site did not change.</p>}
          </div>
        )}
        {phase.kind === "error" && <div class="result result-fail"><p>{phase.message}</p></div>}
      </div>

      {items === null && !loadErr && <p class="muted">Loading changes…</p>}
      {items !== null && (
        <>
          <p class="count">{n === 0 ? "No changes." : `${n.toLocaleString("en-US")} ${n === 1 ? "change" : "changes"} not live yet`}</p>
          <Help id="publish-how" class="pub-how">
            {n === 0
              ? "Changes show here until you publish them."
              : "Every change starts ticked; untick a change to keep it for later. Publish takes about 15 seconds. If a check fails, the site does not change."}
          </Help>
          {n > 0 && sameFailure && (
            <p class="pub-same" role="note">
              Nothing changed since Publish failed last time. It will probably fail
              again{firstFailure(last, CHECK_NAME) ? <>: <b>{firstFailure(last, CHECK_NAME)}</b></> : null}.
            </p>
          )}
          {n > 0 && (
            <div class="pub-go row">
              <button type="button" class="btn btn-main pub-main" disabled={nPicked === 0 || running || bulkBusy || refused.length > 0}
                onClick={() => void publishTicked()}>
                {running ? "Publishing…" : `Publish ${nPicked.toLocaleString("en-US")} ${nPicked === 1 ? "change" : "changes"}`}
              </button>
              <span class="muted">{allPicked ? `All ${n.toLocaleString("en-US")} ticked.` : `${(n - nPicked).toLocaleString("en-US")} unticked: kept for later.`}</span>
            </div>
          )}
          {refused.length > 0 && (
            <div class="refused" role="alert">
              {refused.map(([b, refs]) => (
                <p key={b}>
                  Cannot publish: {refs.map(nameOf).join(", ")} {refs.length === 1 ? "uses" : "use"} {nameOf(b)}, which is leaving.
                  Tick {refs.map(nameOf).join(", ")} too, or untick {nameOf(b)}.
                </p>
              ))}
            </div>
          )}
          {(ask === "publish" || ask === "discard") && (
            <div class="ask" role="group" aria-label={ask === "publish" ? "Publish ticked changes?" : "Discard ticked changes?"}>
              <p><b>{ask === "publish" ? `Publish these ${nPicked}?` : `Discard these ${nPicked}? You cannot undo this.`}</b></p>
              <ul aria-label={ask === "publish" ? "Changes to publish" : "Changes to discard"}>
                {pickedItems.map((it) => (
                  <li key={keyOf(it)}>{title(it)}{notes.get(keyOf(it)) ? <small class="muted"> ({notes.get(keyOf(it))})</small> : null}</li>
                ))}
              </ul>
              {ask === "publish" ? (
                <p class="muted">Takes about 15 seconds. If a check fails, the site does not change.</p>
              ) : (
                <p class="muted">New items are deleted. Changed items go back to the live version.</p>
              )}
              <div class="row chg-ask">
                <button type="button" class="btn btn-quiet" disabled={bulkBusy} onClick={() => setAsk(null)}>Cancel</button>
                {ask === "publish" ? (
                  <button type="button" class="btn btn-main" disabled={running || refused.length > 0}
                    onClick={() => run(pickedIds)}>
                    {`Yes, publish ${nPicked}`}
                  </button>
                ) : (
                  <button type="button" class="btn btn-danger" disabled={bulkBusy} onClick={discardPicked}>
                    {bulkBusy ? "Discarding…" : `Yes, discard ${nPicked}`}
                  </button>
                )}
              </div>
            </div>
          )}
          {n > 0 && (
            <ul class="list pub-list" aria-label="Changes that are not live yet">
              {items.map((it) => (
                <ChangeRow key={keyOf(it)} item={it} busy={running || bulkBusy} onDiscard={onDiscard}
                  selected={picked.has(keyOf(it))} onSelect={(on) => pick(it, on)} note={notes.get(keyOf(it))} />
              ))}
            </ul>
          )}
          {n > 0 && (
            <div class="pub-tools">
              <div class="bulk row" role="group" aria-label="Ticked changes">
                <button type="button" class="btn btn-quiet" disabled={running || bulkBusy} onClick={() => toggleAll(!allPicked)}>
                  {allPicked ? "Untick all" : "Tick all"}
                </button>
                <button type="button" class="btn btn-quiet pub-discard-all" disabled={nPicked === 0 || running || bulkBusy}
                  onClick={() => prepare("discard")}>
                  Discard ({nPicked.toLocaleString("en-US")})
                </button>
              </div>
              <label class="pub-beta-only">
                <input type="checkbox" checked={betaOnly} disabled={running} onChange={(e) => setBetaOnly((e.target as HTMLInputElement).checked)} />
                {" "}Beta site only{mainOn ? "" : " (main site is off)"}
              </label>
              {nPicked > 0 && <WhatGoesOut items={pickedItems} />}
            </div>
          )}
        </>
      )}

      {mainOn && (
        <section class="pub-promote" aria-labelledby="pub-promote-h">
          <h2 id="pub-promote-h">Main site</h2>
          <p class="muted">
            Beta site: release <code>{betaRel || "none"}</code>. Main site: release <code>{mainRel || "none"}</code>.
            {betaRel && betaRel === mainRel ? " Same release." : ""}
          </p>
          {ask === "promote" ? (
            <div class="ask" role="group" aria-label="Send to main site?">
              <p><b>Send release {betaRel} to the main site?</b></p>
              <p class="muted">Visitors see it at once. You can roll back in History.</p>
              <div class="row chg-ask">
                <button type="button" class="btn btn-main" disabled={!canPromote} onClick={() => void promote()}>Send</button>
                <button type="button" class="btn btn-quiet" onClick={() => setAsk(null)}>Cancel</button>
              </div>
            </div>
          ) : (
            <button type="button" class="btn btn-navy" disabled={!canPromote} onClick={() => setAsk("promote")}>Send to main site</button>
          )}
        </section>
      )}

      {dis.ready && warnings.length > 0 && (() => {
        const { shown, hidden } = dis.split(warnings);
        return (
          <section class="warnings" aria-labelledby="publish-warnings-h">
            <h2 id="publish-warnings-h">Warnings{shown.length ? ` (${shown.length.toLocaleString("en-US")})` : ""}</h2>
            {shown.length > 0 ? <p class="muted">These do not stop Publish.</p> : <p class="muted">All warnings dismissed.</p>}
            {shown.length > 0 && (
              <ul class="pub-warns">{shown.map((w) => (
                <li key={w.key}><span>{w.text}</span><DismissButton text={w.text} onClick={() => void dis.dismiss(w)} /></li>
              ))}</ul>
            )}
            <DismissedList items={hidden} onShow={(w) => void dis.restore(w.key)} />
          </section>
        );
      })()}

      {scheduled.length > 0 && (
        <section class="pub-sched" aria-labelledby="pub-sched-h">
          <h2 id="pub-sched-h">Scheduled</h2>
          <p class="muted">These publish at their time (Bangkok time). Tick one above to publish it now.</p>
          <ul>{scheduled.map((x) => <li key={x.id}>{x.label}: {when(x.publish_at)}</li>)}</ul>
        </section>
      )}

      </>}
    </section>
  );
}
