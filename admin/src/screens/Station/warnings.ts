/** Station warnings (pure; tested on its own). A separate module so the dashboard's first
 *  chunk does not carry the board and tile code (Station.tsx loads it with import()). */
import { href } from "../../route";
import type { PublishRec, ResearcherRec, TileRec, WorkRec } from "../../records";
import { backupWarningItems, type StationInfo } from "../../station";
import { warnKey } from "../../dismiss";
import { tileName } from "../Home/Board";
import { badTiles, holes, tileWarningItems } from "../Home/layout";
import { publishWarningItems } from "../Publish/warnings";
import { failureHelp } from "../Publish/failures";
import { consistencyWarnings } from "./consistency";
import { idBadges } from "../Works/WorksList";

/** `key`: the stable dismiss key, source:record:kind (dismiss.ts). */
export type Warn = { key: string; text: string; href?: string; group: string };

/** idBadges label → issue kind (the key part). */
export const BADGE_KIND: Record<string, string> = { "no DOI yet": "no-doi", "no PMID": "no-pmid", "check DOI": "bad-doi", "check PMID": "bad-pmid" };
const WORK_KINDS = new Set(Object.values(BADGE_KIND));
const TILE_KINDS = new Set(["bad-size", "off-layout", "show-too-high", "big-covers", "no-unsplash", "no-image", "no-alt", "feature-gone",
  "no-work", "work-missing", "work-removed", "work-unpublished", "long-headline"]);

/**
 * Which dismissed keys the loaded data can judge (dismiss.ts staleKeys): DOI and PubMed ID
 * keys of a work in the list, tile keys of a tile in the list, and the board gaps. Keys of
 * other sources (affiliations of a work that is not pending now, backups, publishes) are
 * never dropped; they only hide their own warning.
 */
export function stationCovers(input: { works?: WorkRec[]; tiles?: TileRec[] }): (key: string) => boolean {
  const works = new Set((input.works ?? []).filter((w) => !w.unpublish).map((w) => w.id));
  const tiles = new Set((input.tiles ?? []).filter((t) => !t.unpublish).map((t) => t.id));
  return (key) => {
    const [source, id, kind, ...rest] = key.split(":");
    if (rest.length) return false;
    if (source === "works") return !!input.works && works.has(id) && WORK_KINDS.has(kind);
    if (source === "tiles") return !!input.tiles && tiles.has(id) && TILE_KINDS.has(kind);
    if (source === "home") return !!input.tiles && key === "home:board:gaps";
    return false;
  };
}

/** Every dashboard warning from the loaded data (pure; tested on its own). */
export function stationWarnings(input: {
  works?: WorkRec[]; tiles?: TileRec[]; researchers?: ResearcherRec[]; info?: StationInfo | null; publish?: PublishRec | null; now?: Date;
  /** the settings and profile data (working copies): the consistency check (consistency.ts) */
  settings?: Record<string, unknown> | null; profile?: Record<string, unknown> | null;
}): Warn[] {
  const now = input.now ?? new Date();
  const out: Warn[] = [];
  const works = (input.works ?? []).filter((w) => !w.unpublish);
  for (const w of works) {
    // one warning per issue, so each can be dismissed on its own
    for (const b of idBadges(w)) {
      out.push({ group: "Works", key: warnKey("works", w.id, BADGE_KIND[b] ?? b), text: `${w.short_title || w.title || w.url}: ${b}`, href: href("works", w.id) });
    }
  }
  if (input.tiles) {
    const t = input.tiles;
    const h2 = holes(t, 2, now, input.works).length;
    const h4 = holes(t, 4, now, input.works).length;
    if (h2 || h4) out.push({ group: "Board", key: "home:board:gaps", text: `Gaps: ${h2.toLocaleString("en-US")} on the phone board, ${h4.toLocaleString("en-US")} on the desktop board.`, href: href("home") });
    for (const b of badTiles(t)) out.push({ group: "Board", key: warnKey("tiles", b.id, "bad-size"), text: `${tileName(b)}: size “${b.size}” does not exist for this type.`, href: href("home", "tile", b.id) });
    for (const x of t) {
      for (const w of tileWarningItems(x, input.works ?? [], tileName(x))) {
        out.push({ group: "Board", key: warnKey("tiles", x.id, w.kind), text: w.text, href: href("home", "tile", x.id) });
      }
    }
  }
  if (input.tiles) out.push(...consistencyWarnings({ tiles: input.tiles, settings: input.settings, profile: input.profile, now }));
  for (const w of publishWarningItems({ works: (input.works ?? []).filter((x) => x.pending), researchers: input.researchers })) {
    if (!w.text.startsWith("Home board")) out.push({ group: "Before you publish", key: w.key, text: w.text, href: href("publish") });
  }
  const p = input.publish;
  if (p && p.finished && !p.ok) {
    const failed = Object.entries((p.checks ?? {}) as Record<string, string[]>)
      .filter(([k, v]) => k !== "warnings" && Array.isArray(v) && v.length)
      .map(([k, v]) => `${k}: ${v[0]}`);
    const first = Object.entries((p.checks ?? {}) as Record<string, string[]>).find(([k, v]) => k !== "warnings" && k !== "skipped" && Array.isArray(v) && v.length);
    const help = first ? failureHelp(first[0], first[1]) : null;
    out.push({ group: "Last release", key: warnKey("publishes", p.id, "failed"), text: `${p.kind === "rollback" ? "Roll back" : "Publish"} failed${failed.length ? ` (${failed[0]})` : ""}. The site did not change.${help ? ` ${help.todo} Who fixes it: ${help.who}.` : ""}`, href: href("publish") });
  }
  if (input.info !== undefined) {
    for (const b of backupWarningItems(input.info?.backup, now)) out.push({ group: "Backups", key: b.key, text: b.text });
  }
  return out;
}

