/**
 * Station (Round B, item 1): the first screen (#/). One look tells the owner what waits.
 *
 *   header         split-flap "THE DUCK IS IN" and the pending count
 *   Quick actions  "create" tasks only (Q2 redesign): New post, New work, New tile, Upload a file
 *   To publish     the saved changes (links into their editors), from GET /api/pending
 *   Scheduled      posts and works with "Publish at" (the server timer publishes them)
 *   Warnings       (each with Dismiss; dismissed ones under "Dismissed (n)", ui/Dismissable.tsx)
 *                  works without a DOI or PubMed ID, board holes, tile
 *                  warnings (screens/Home/layout.ts), publish warnings (Publish/warnings.ts),
 *                  the last publish's failed checks, failed or old backups, and the
 *                  consistency check (consistency.ts: typed contacts, successor sizes, the
 *                  Next stop end vs the Based in move, phone/desktop pairs)
 *   Last publish   result, time, changes, release (from GET /api/station, else the
 *                  `publishes` collection)
 *   Health         one row per loop that feeds the site, with its age and state (health.ts;
 *                  streamline 2026-12-08, audit C T8)
 * Every part loads on its own: one that fails shows its own error, the rest still show.
 */
import { useEffect, useState } from "preact/hooks";
import { listCached, pendingInfo, type PendingItem, type Scheduled } from "../../data";
import type { PublishRec, ResearcherRec, TileRec, WorkRec } from "../../records";
import { visible } from "../../status";
import { href, hrefWithQuery } from "../../route";
import { megabytes, parseBackup, stationInfo, type StationInfo } from "../../station";
import { healthRows } from "../../health";
import { StatusPill, LoadError } from "../../ui";
import { fmtDayTime } from "../../ui/date";
import { lastPublish } from "../Publish/api";
import { editHref, title } from "../Publish/ChangeRow";
import type { Warn } from "./warnings";
import { Duck } from "../../duck";
import { DismissButton, DismissedList, useDismissed } from "../../ui/Dismissable";
import { dropStale, staleKeys } from "../../dismiss";
import "./station.css";
import { Help } from "../../ui/Help";

export const GREETING = "THE DUCK IS IN";
/** Only what the warnings read (Q1: no full works list on the dashboard). */
export const WORK_FIELDS = "id,title,short_title,url,type,doi,pmid,authors,date,published";
const PENDING_SHOWN = 8;

function Flap({ text }: { text: string }) {
  return (
    <span class="st-flap" role="img" aria-label={text.charAt(0) + text.slice(1).toLowerCase()}>
      {[...text].map((ch, i) => (
        <span class={ch === " " ? "c sp" : "c"} style={`--i:${i}`} aria-hidden="true">{ch === " " ? " " : ch}</span>
      ))}
    </span>
  );
}

function resultOf(p: PublishRec): string {
  if (!p.finished) return "running";
  return p.ok ? "OK" : "failed";
}

export function Station() {
  const [items, setItems] = useState<PendingItem[] | null>(null);
  const [scheduled, setScheduled] = useState<Scheduled[]>([]);
  const [pendingErr, setPendingErr] = useState("");
  const [info, setInfo] = useState<StationInfo | null | undefined>(undefined); // undefined: loading; null: endpoint failed
  const [last, setLast] = useState<PublishRec | null>(null);
  const [data, setData] = useState<{ works: WorkRec[]; tiles: TileRec[]; researchers: ResearcherRec[]; settings?: Record<string, unknown> | null; profile?: Record<string, unknown> | null } | null>(null);
  const [dataErr, setDataErr] = useState("");
  const [round, setRound] = useState(0); // "Try again" loads once more

  useEffect(() => {
    let alive = true;
    setPendingErr("");
    setDataErr("");
    pendingInfo().then((x) => { if (alive) { setItems(x.items); setScheduled(x.scheduled); } }).catch((e) => alive && setPendingErr(String(e?.message ?? e)));
    stationInfo()
      .then((x) => { if (alive) { setInfo(x); setLast(x.publish); } })
      .catch(() => {
        if (!alive) return;
        setInfo(null);
        lastPublish().then((p) => alive && setLast(p)).catch(() => {});
      });
    // the consistency check reads the settings and profile data; a failed read leaves only that check out
    const single = (coll: "settings" | "profile") => listCached(coll, { sort: "created", fields: "id,data" }).then((rs) => rs?.[0]?.data ?? null).catch(() => null);
    Promise.all([
      listCached("works", { sort: "-date", fields: WORK_FIELDS }),
      listCached("tiles", { sort: "position" }),
      listCached("researchers", { fields: "id,key,name,affiliations" }),
      single("settings"),
      single("profile"),
    ])
      .then(([works, tiles, researchers, settings, profile]) => alive && setData({ works: visible(works), tiles: visible(tiles), researchers: visible(researchers), settings, profile }))
      .catch((e) => alive && setDataErr(String(e?.message ?? e)));
    return () => { alive = false; };
  }, [round]);

  const n = items?.length ?? 0;
  // the warning rules pull in the board and tile code: a separate chunk, loaded after the first paint
  const [warnMod, setWarnMod] = useState<typeof import("./warnings") | null>(null);
  useEffect(() => { void import("./warnings").then(setWarnMod); }, []);
  const warns: Warn[] = data && warnMod ? warnMod.stationWarnings({ ...data, info: info === undefined ? undefined : info, publish: last }) : [];
  const dis = useDismissed();
  const { shown, hidden } = dis.split(warns);
  const hiddenOnce = hidden.filter((w, i) => hidden.findIndex((x) => x.key === w.key) === i);
  const ready = !!(data && warnMod && dis.ready);
  const groups = ready ? [...new Set(shown.map((w) => w.group))] : [];
  // a dismissed issue that is gone (a PMID was added): forget it, so it shows if it comes back
  const stale = ready ? staleKeys(dis.list, warns, warnMod!.stationCovers(data!)) : [];
  useEffect(() => { if (stale.length) void dropStale(stale); }, [stale.join("|")]);
  const backups = info?.backup ? parseBackup(info.backup.lines) : [];
  const lastBackup = backups[backups.length - 1];
  const changes = Array.isArray(last?.changes) ? last!.changes.length : 0;

  return (
    <section class="screen station" data-screen="station">
      <header class="st-head">
        <h1 class="sr">Station</h1>
        <div class="st-flap-row"><Duck v="blueprint-white" size={56} class="st-duck" /><Flap text={GREETING} /></div>
        <p class="st-sub">
          {items === null ? "Counting changes…" : n === 0 ? "No changes. Everything is live." : `${n.toLocaleString("en-US")} ${n === 1 ? "change is" : "changes are"} not live yet.`}
        </p>
      </header>

      <Help id="station-intro" class="st-how">
        Edits save automatically. Publish makes them live. Start new items here, or use the menu to edit an item.
      </Help>

      {n > 0 && (
        <section class="st-card st-pending-lead" aria-labelledby="st-pending-h">
          <div class="st-card-head">
            <h2 id="st-pending-h">Changes <span class="st-count">{n.toLocaleString("en-US")}</span></h2>
            <a class="btn btn-main" href={href("publish")}>Review and publish ({n.toLocaleString("en-US")})</a>
          </div>
          {pendingErr && <LoadError what="the changes" error={pendingErr} onRetry={() => setRound((x) => x + 1)} />}
          <ul class="list st-list">
            {items!.slice(0, PENDING_SHOWN).map((it) => (
              <li key={`${it.coll}/${it.rec.id}`}>
                <a href={editHref(it.coll, it.rec.id)}><span class="st-item">{title(it)}</span><StatusPill status={it.status} /></a>
              </li>
            ))}
          </ul>
          {n > PENDING_SHOWN && <p class="muted">And {(n - PENDING_SHOWN).toLocaleString("en-US")} more.</p>}
        </section>
      )}

      <nav class="st-actions" aria-label="New">
        <a class={`btn${n === 0 ? " btn-main" : ""}`} href={href("posts", "new")}>New post</a>
        <a class="btn" href={href("works", "new")}>New work</a>
        <a class="btn btn-quiet" href="#/home?add=1">New tile</a>
        <a class="btn btn-quiet" href={href("media")}>Upload file</a>
      </nav>

      <div class="st-grid">
        {n === 0 && (
          <section class="st-card" aria-labelledby="st-pending-h">
            <h2 id="st-pending-h">Changes <span class="st-count">{items === null ? "…" : "0"}</span></h2>
            {pendingErr && <LoadError what="the changes" error={pendingErr} onRetry={() => setRound((x) => x + 1)} />}
            {items !== null && <p class="muted">No changes.</p>}
          </section>
        )}

        {scheduled.length > 0 && (
          <section class="st-card" aria-labelledby="st-sched-h">
            <h2 id="st-sched-h">Scheduled <span class="st-count">{scheduled.length.toLocaleString("en-US")}</span></h2>
            <p class="hint">Bangkok time. Open an item to change the time.</p>
            <ul class="list st-list">
              {[...scheduled].sort((a, b) => a.publish_at.localeCompare(b.publish_at)).map((x) => (
                <li key={`${x.coll}/${x.id}`}>
                  <a href={editHref(x.coll, x.id)}><span class="st-item">{x.label}</span><span class="muted">{fmtDayTime(x.publish_at)}</span></a>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section class="st-card" aria-labelledby="st-warn-h">
          <h2 id="st-warn-h">Warnings <span class="st-count">{ready ? shown.length.toLocaleString("en-US") : "…"}</span></h2>
          {dataErr && <LoadError what="the warnings" error={dataErr} onRetry={() => setRound((x) => x + 1)} />}
          {ready && shown.length === 0 && <p class="muted">No warnings. The duck is disappointed.</p>}
          {groups.map((g) => (
            <div class="st-warn-group" key={g}>
              <h3>{g}</h3>
              <ul class="st-warns">
                {shown.filter((w) => w.group === g).map((w) => (
                  <li key={`${g}/${w.key}`}>
                    <span class="st-warn-text">{w.href ? <a href={w.href}>{w.text}</a> : w.text}</span>
                    <DismissButton text={w.text} onClick={() => void dis.dismiss(w)} />
                  </li>
                ))}
              </ul>
              {g === "Works" && (
                <p class="hint">
                  Filter: <a href={hrefWithQuery("works", { doi: "no" })}>no DOI</a> · <a href={hrefWithQuery("works", { pmid: "no" })}>no PubMed ID</a>
                </p>
              )}
            </div>
          ))}
          {ready && <DismissedList items={hiddenOnce} onShow={(w) => void dis.restore(w.key)} />}
        </section>

        <section class="st-card" aria-labelledby="st-last-h">
          <h2 id="st-last-h">Last release</h2>
          {!last && info !== undefined && <p class="muted">No releases yet.</p>}
          {last && (
            <dl class="st-facts">
              <dt>Result</dt>
              <dd><span class={`st-result st-result-${resultOf(last)}`}>{last.kind === "rollback" ? "Roll back, " : ""}{resultOf(last)}</span></dd>
              <dt>When</dt><dd>{fmtDayTime(last.finished || last.started || last.created)}</dd>
              {last.kind !== "rollback" && <><dt>Changes</dt><dd>{changes.toLocaleString("en-US")}</dd></>}
              {last.release && <><dt>Release</dt><dd><code>{last.release}</code>{info?.current === last.release ? " (live)" : ""}</dd></>}
            </dl>
          )}
          {info?.current && last?.release !== info.current && <p class="hint">Live release: <code>{info.current}</code>.</p>}
          <p><a class="back" href={hrefWithQuery("publish", { view: "history" })}>Release history →</a></p>
        </section>

        <section class="st-card" aria-labelledby="st-backup-h">
          <h2 id="st-backup-h">Backups</h2>
          {info === undefined && <p class="muted">Loading…</p>}
          {info === null && <p class="muted">Backup status unknown. Reload the page.</p>}
          {lastBackup && (
            <dl class="st-facts">
              <dt>Last run</dt>
              <dd><span class={`st-result st-result-${lastBackup.ok ? "OK" : "failed"}`}>{lastBackup.ok ? "OK" : lastBackup.result}</span></dd>
              <dt>When</dt><dd>{fmtDayTime(lastBackup.at)}</dd>
              <dt>Size</dt><dd>{megabytes(lastBackup.bytes)}</dd>
            </dl>
          )}
          {info && !lastBackup && <p class="muted">No backups yet.</p>}
        </section>
        <section class="st-card st-health" aria-labelledby="st-health-h">
          <h2 id="st-health-h">Health</h2>
          {info === undefined && <p class="muted">Loading…</p>}
          {info === null && <p class="muted">Health unknown. Reload the page.</p>}
          {info && (
            <ul class="st-health-list">
              {healthRows(info).map((r) => (
                <li key={r.name} class={`st-h st-h-${r.state}`}>
                  <span class="st-h-state">{r.state === "ok" ? "OK" : r.state === "warn" ? "Check" : "Unknown"}</span>
                  <b class="st-h-name">{r.name}</b>
                  <span class="st-h-text">{r.text}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </section>
  );
}
