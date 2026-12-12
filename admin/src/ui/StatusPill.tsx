import { STATUS_HINT, type Status } from "../status";

const CLASS: Record<Status, string> = { New: "new", Changed: "changed", Live: "live", Leaving: "leaving" };

/** The status chip. Live shows nothing (Q4): pass `always` to show it anyway (e.g. a legend). */
export function StatusPill({ status, always = false }: { status: Status; always?: boolean }) {
  if (status === "Live" && !always) return null;
  return <span class={`pill pill-${CLASS[status]}`} title={STATUS_HINT[status]}>{status}</span>;
}
