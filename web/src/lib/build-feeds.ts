/**
 * Build-only feeds (plan docs/plans/done/2026-12-05-hugo-tiles.md H1, H5, H8): two public files that the
 * feeds collectors on oslo write next to now.json (https://now.htunteza.com/openalex.json and
 * /github.json, every 6 h). fib mirrors them into var/ (ops/now_mirror.sh, every 5 minutes); the
 * build reads only the mirror, never the network, so the mirror is also the offline fallback.
 *
 *   HTB_OPENALEX_FILE  default <project>/var/openalex.json
 *   HTB_GITHUB_FILE    default <project>/var/github.json
 *
 * A missing or broken file reads as null; the tiles then show their "no data" text.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

export interface YearCount { year: number; count: number }
/** One citing work, as the work page lists it (collector: newest 5 by publication date). */
export interface CitingWork { date: string; title: string; url: string; venue: string; authors: string }
export interface WorkCites {
  id: string; doi: string; cited_by_count: number; by_year: Record<string, number>;
  /** 2026-12-18: the newest citing works and the count of all citing works found */
  citing?: CitingWork[]; citing_count?: number;
}
export interface OpenalexFeed {
  version: number;
  updated_at: string;
  /** OpenAlex author id (A...) */
  author_id?: string;
  citations?: number;
  works?: number;
  h_index?: number;
  i10_index?: number;
  /** citations binned by the citing work's year, first own year to the latest citing year (Glance's rule) */
  years_all?: YearCount[];
  /** per own work: key = bare lower-case DOI, else the OpenAlex id */
  per_work?: Record<string, WorkCites>;
  /** 2026-12-18: OpenAlex search of the works that cite any own work (the Cited by tile's default link) */
  citing_url?: string;
}
export interface GithubRepo {
  name: string; owner: string; description: string; language: string; stars: number;
  pushed_at: string; created_at: string; url: string; fork: boolean; archived: boolean;
}
export interface GithubFeed {
  version: number;
  updated_at: string;
  accounts: string[];
  repos: Record<string, GithubRepo>;
  latest: { pushed?: string; created?: string };
  activity: { weeks: { week: string; pushes: number }[] };
}

const varFile = (name: string) => join(process.cwd(), "..", "var", name);
export const openalexFile = () => (process.env.HTB_OPENALEX_FILE ?? "").trim() || varFile("openalex.json");
export const githubFile = () => (process.env.HTB_GITHUB_FILE ?? "").trim() || varFile("github.json");

function readJson(path: string): any {
  try {
    const d = JSON.parse(readFileSync(path, "utf-8"));
    return d && typeof d === "object" && !Array.isArray(d) && d.version === 1 && d.updated_at ? d : null;
  } catch {
    return null;
  }
}

export function readOpenalex(path = openalexFile()): OpenalexFeed | null {
  const d = readJson(path);
  return d && typeof d.per_work === "object" && d.per_work ? d : null;
}

export function readGithub(path = githubFile()): GithubFeed | null {
  const d = readJson(path);
  return d && typeof d.repos === "object" && d.repos && Array.isArray(d.activity?.weeks) ? d : null;
}

/** True when the file's updated_at is older than `days` at `now` (the build warns: the collector failed). */
export function staleFeed(feed: { updated_at: string } | null, now = new Date(), days = 2): boolean {
  if (!feed) return false;
  const t = Date.parse(feed.updated_at);
  return Number.isFinite(t) && now.getTime() - t > days * 86_400_000;
}
