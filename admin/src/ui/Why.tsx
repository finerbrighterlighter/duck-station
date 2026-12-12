/**
 * "Why not on the site?" (streamline 2026-12-08, audit C Q3): one button in each editor (post, work,
 * tile, CV entry, page and the other record forms). It asks GET /api/why/<id> (pb_hooks/why.pb.js,
 * `site why <id> --json`) and shows the first cause: changes not published, a date, a language that
 * is off, beta only, old live data, the working hours copy, or "it is in the release".
 * Read-only: it changes nothing.
 */
import { useState } from "preact/hooks";
import { pb } from "../pb";

export type WhyAnswer = { id: string; coll: string; label: string; causes: { code: string; text: string }[] };

export async function askWhy(id: string): Promise<WhyAnswer> {
  return pb.send<WhyAnswer>(`/api/why/${encodeURIComponent(id)}`, { method: "GET" });
}

export function WhyButton({ id }: { id: string | null | undefined }) {
  const [said, setSaid] = useState("");
  const [busy, setBusy] = useState(false);
  if (!id || !/^[a-z0-9]{15}$/.test(id)) return null; // a new item on the board has no saved ID yet
  const ask = async () => {
    setBusy(true);
    setSaid("Checking…");
    try {
      const a = await askWhy(id);
      setSaid(a.causes[0]?.text ?? "No answer.");
    } catch (e) {
      setSaid(`Could not check: ${(e as Error)?.message ?? e}`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class="why">
      <button type="button" class="btn btn-quiet" onClick={() => void ask()} disabled={busy}>Why not on the site?</button>
      {said && <p class="why-said hint" role="status">{said}</p>}
    </div>
  );
}
