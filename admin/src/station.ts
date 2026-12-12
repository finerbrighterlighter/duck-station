/**
 * Station data (Round B, item 1) that the browser cannot read itself:
 * GET /api/station (pb_hooks/station.pb.js) → backup log lines, releases on disk,
 * the live release, the newest publish row, the git HEAD sha.
 *
 * ops/backup-history.log lines: "<ISO time>\t<file name>\t<bytes>\t<ok | fail:STEP>".
 */
import { pb } from "./pb";
import type { PublishRec } from "./records";
import { fmtDayTime } from "./ui/date";
import type { Health } from "./health";

export type StationInfo = {
  backup: { found: boolean; lines: string[] };
  releases: string[];
  current: string;
  /** the release each target serves (releases/current-beta, -main; crossover R8); "" when none */
  current_beta?: string;
  current_main?: string;
  /** HTB_MAIN_ENABLED is on: the main site gets publishes and "Promote beta to main" works */
  main_enabled?: boolean;
  publish: PublishRec | null;
  /** full sha of the project's git HEAD, the commit a publish builds from ("" when unknown) */
  head?: string;
  /** the loops' state for the health panel (health.ts) */
  health?: Health;
};

export async function stationInfo(): Promise<StationInfo> {
  return pb.send<StationInfo>("/api/station", { method: "GET" });
}

export type BackupRun = { at: string; name: string; bytes: number; result: string; ok: boolean };

export function parseBackup(lines: string[]): BackupRun[] {
  return lines
    .map((l) => l.split("\t"))
    .filter((p) => p.length >= 4 && !Number.isNaN(new Date(p[0]).getTime()))
    .map(([at, name, bytes, result]) => ({ at, name, bytes: Number(bytes) || 0, result: result.trim(), ok: result.trim() === "ok" }));
}

const DAY = 24 * 60 * 60 * 1000;

/** Warnings about backups: the log is missing, the last run failed, or no good run for 2 days. */
/** Backup warnings with a key each (backup:<run>:<kind>; a new failed run has a new key). */
export function backupWarningItems(info: StationInfo["backup"] | undefined, now = new Date()): { key: string; text: string }[] {
  if (!info) return [{ key: "backup:server:unknown", text: "Backup status unknown: no answer from the server." }];
  if (!info.found) return [{ key: "backup:log:missing", text: "No backup log. Check the backup job on the server." }];
  const runs = parseBackup(info.lines);
  if (!runs.length) return [{ key: "backup:log:empty", text: "The backup log is empty. Check the backup job." }];
  const out: { key: string; text: string }[] = [];
  const last = runs[runs.length - 1];
  const when = (r: BackupRun) => fmtDayTime(r.at);
  const id = (r: BackupRun) => String(r.at).replace(/:/g, "_");
  if (!last.ok) out.push({ key: `backup:${id(last)}:failed`, text: `The last backup failed (${last.result.replace(/^fail:/, "step: ")}) on ${when(last)}.` });
  const good = [...runs].reverse().find((r) => r.ok);
  if (!good) out.push({ key: "backup:log:none-worked", text: "No backup worked." });
  else if (now.getTime() - new Date(good.at).getTime() > 2 * DAY) out.push({ key: `backup:${id(good)}:old`, text: `No backup worked since ${when(good)}.` });
  return out;
}
export function backupWarnings(info: StationInfo["backup"] | undefined, now = new Date()): string[] {
  return backupWarningItems(info, now).map((x) => x.text);
}

/** "293 MB" */
export function megabytes(bytes: number): string {
  return `${Math.round(bytes / 1e6).toLocaleString("en-US")} MB`;
}
