/** Publish API: start a run (every saved change, or a selection) and read the latest run. */
import { narrow, type PublishRec } from "../../records";
import { pb } from "../../pb";

/**
 * POST /api/publish → id of the new `publishes` row. With `ids`, only those
 * pending records (the server adds what they need and refuses a half pair).
 * With `betaOnly`, the release goes to beta.htunteza.com only (`site publish --beta-only`).
 */
export async function startPublish(ids?: string[], betaOnly = false): Promise<string> {
  const body = { ...(ids ? { ids } : {}), ...(betaOnly ? { beta_only: true } : {}) };
  const res = await pb.send<{ id: string }>("/api/publish", Object.keys(body).length ? { method: "POST", body } : { method: "POST" });
  return res.id;
}

/**
 * POST /api/promote → id of the new `publishes` row {kind: "promote"}: the release beta
 * serves goes to the main site, no rebuild (pb_hooks/station.pb.js, `site promote`).
 */
export async function startPromote(): Promise<string> {
  const res = await pb.send<{ id: string }>("/api/promote", { method: "POST" });
  return res.id;
}

/** The newest `publishes` row, or null before the first publish. */
export async function lastPublish(): Promise<PublishRec | null> {
  const res = await pb.collection("publishes").getList(1, 1, { sort: "-created" });
  return res.items[0] ? narrow("publishes", res.items[0]) : null;
}

/**
 * POST /api/rollback {release, target?} → id of the new `publishes` row {kind: "rollback"}.
 * The server swaps releases/current (beta) or main (when target === "main") to that older
 * release (pb_hooks/station.pb.js, `site rollback`); records are not changed.
 */
export async function startRollback(release: string, target?: "beta" | "main"): Promise<string> {
  const body = target === "main" ? { release, target } : { release };
  const res = await pb.send<{ id: string }>("/api/rollback", { method: "POST", body });
  return res.id;
}

/** Past publishes and rollbacks, newest first. */
export async function publishHistory(limit = 30): Promise<PublishRec[]> {
  const res = await pb.collection("publishes").getList(1, limit, { sort: "-created" });
  return res.items.map((r) => narrow("publishes", r));
}
