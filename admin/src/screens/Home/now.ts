/**
 * Live tile data for the board: now.json through GET /api/now (pb_hooks/now.pb.js), the same
 * file the site's tiles read (Listening, Watching, Reading, Top artist). {} on any error: the tiles then
 * show what the site shows without data (the quiet line, the profile link).
 */
import { pb } from "../../pb";
import { listCached } from "../../data";
import type { PageRec, ResearcherRec } from "../../records";
import type { GithubFeed, OpenalexFeed } from "@site/lib/build-feeds";
import type { AuroraSection } from "@site/lib/tiles-a";

export type CoverItem = { href?: string; image?: string; alt?: string; title?: string; meta?: string; source?: string; at?: string };
type Artist = { name?: string; count?: number; href?: string; image?: string };
export type NowData = {
  /** now_playing, fetched_at and `at` (the last play): the red dot (lib/live-dot.ts) */
  listening?: { fetched_at?: string | null; data?: { track?: string; artist?: string; now_playing?: boolean; at?: string } };
  watching?: { data?: { items?: CoverItem[] } };
  reading?: { data?: { items?: CoverItem[] } };
  /** 2026-12-04: Top artist (audiobooks are Reading items since 2026-12-04) */
  top_artists?: { data?: { source?: string; href?: string; week?: Artist[]; month?: Artist[]; year?: Artist[] } | null };
  /** the owner's Unsplash photos: random Photo previews (lib/unsplash-pick nowPhotos) */
  photos?: { fetched_at?: string | null; data?: { items?: unknown[] } | null };
} & TilesBNow;

/** Tiles B (2026-12-05, plan docs/plans/done/2026-12-05-tiles-b.md): sections from the oslo feeds files and
 *  Unsplash statistics; web/src/lib/feed-tiles.ts reads them (ok and fresh only). */
type Sec = { ok?: boolean; fetched_at?: string | null; data?: Record<string, unknown> | null };
export type TilesBNow = { climate?: Sec; air?: Sec; fx?: Sec; f1?: Sec; mlb?: Sec; research?: Sec; bots?: Sec; photo_reach?: Sec; aurora?: AuroraSection };

export async function loadNow(): Promise<NowData> {
  try {
    const r = await pb.send<NowData>("/api/now", { method: "GET" });
    return r && typeof r === "object" ? r : {};
  } catch {
    return {};
  }
}

/**
 * Build feeds for the board (plan 2026-12-05-hugo-tiles H9): the citation years and author id of
 * openalex.json (GET /api/citations) and github.json (GET /api/github), the mirrored copies the build
 * reads (var/), and the researchers records (Collaborators). Empty values on any error.
 */
export type Feeds = {
  openalex?: { years_all?: { year: number; count: number }[]; author_id?: string };
  github?: GithubFeed | null;
  researchers?: ResearcherRec[];
  /** tiles A (2026-12-05): the /blood/ and /about/ records (Blood donations, Three places) */
  pages?: PageRec[];
  /** Contact tile (2026-12-07): the profile's data (identity, contacts, picks), the working copy */
  profile?: Record<string, unknown>;
};

/** A github.json of version 1 (the build's shape, lib/build-feeds.ts). */
const isGithubFeed = (g: Partial<GithubFeed>): g is GithubFeed => g.version === 1;

export async function loadFeeds(): Promise<Feeds> {
  const get = async <T extends object>(path: string): Promise<Partial<T>> => {
    try { const r = await pb.send<Partial<T> | null>(path, { method: "GET" }); return r && typeof r === "object" ? r : {}; } catch { return {}; }
  };
  const [c, g, people, pages, profile] = await Promise.all([get<OpenalexFeed>("/api/citations"), get<GithubFeed>("/api/github"),
    listCached("researchers", { fields: "key,self,affiliations" }).catch((): ResearcherRec[] => []),
    listCached("pages", { filter: 'url = "/blood/" || url = "/about/"', fields: "url,body,data" }).catch((): PageRec[] => []),
    listCached("profile", { sort: "created", fields: "id,data" }).catch(() => [])]);
  return { openalex: { years_all: Array.isArray(c.years_all) ? c.years_all : [], author_id: String(c.author_id ?? "") },
    github: isGithubFeed(g) ? g : null, researchers: people ?? [], pages: pages ?? [], profile: profile?.[0]?.data ?? {} };
}

/**
 * The citation counts the build uses (GET /api/citations, pb_hooks/now.pb.js: var/openalex.json,
 * since 2026-12-05), by DOI, for the Cited by tile. {} on any error or before the first mirror.
 */
export async function loadCitations(): Promise<Record<string, number>> {
  try {
    const r = await pb.send<{ counts?: Record<string, number> }>("/api/citations", { method: "GET" });
    return r && typeof r.counts === "object" && r.counts ? r.counts : {};
  } catch {
    return {};
  }
}
