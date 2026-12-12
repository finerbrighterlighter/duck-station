/**
 * Page-weight headroom (streamline 2026-12-08, audit C Q7): the weights of the main site's release
 * against the publish budgets, from GET /api/weight (pb_hooks/why.pb.js, `site weight --json`).
 * The Board shows the home page, the post editor its post. The numbers are those of the release:
 * a change shows its weight only after you publish it. Budgets: py/htb/publish/checks.py PAGE_BUDGETS.
 */
import { useEffect, useState } from "preact/hooks";
import { pb } from "./pb";

export type Weight = {
  release: string;
  budgets: { home?: number; post?: number; page?: number };
  home: { url: string; bytes: number } | null;
  posts: Record<string, number>;
  heaviest_post: { url: string; bytes: number } | null;
};

let kept: Promise<Weight | null> | null = null;
/** One request per session (a release never changes after its publish); null when the server cannot say. */
export function loadWeight(): Promise<Weight | null> {
  kept ??= pb.send<Weight>("/api/weight", { method: "GET" }).then((w) => (w && w.release ? w : null)).catch(() => { kept = null; return null; });
  return kept;
}

export function useWeight(): Weight | null {
  const [w, setW] = useState<Weight | null>(null);
  useEffect(() => { let alive = true; void loadWeight().then((x) => alive && setW(x)); return () => { alive = false; }; }, []);
  return w;
}

const kb = (bytes: number) => (bytes / 1024).toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** "Home page: 36.8 of 38 KB at the last release (1.2 KB free)." */
export function homeLine(w: Weight | null): string {
  if (!w?.home || !w.budgets.home) return "";
  return headroom("Home page", w.home.bytes, w.budgets.home);
}

/** The post at `url` (else the heaviest post) against the post budget. */
export function postLine(w: Weight | null, url?: string): string {
  if (!w?.budgets.post) return "";
  const mine = url ? w.posts[url] : undefined;
  if (mine !== undefined) return headroom("This post", mine, w.budgets.post);
  return w.heaviest_post?.url ? headroom("Heaviest post", w.heaviest_post.bytes, w.budgets.post) : "";
}

function headroom(what: string, bytes: number, budgetKb: number): string {
  const free = budgetKb * 1024 - bytes;
  return `${what}: ${kb(bytes)} of ${budgetKb} KB at the last release (${free >= 0 ? `${kb(free)} KB free` : `${kb(-free)} KB over`}).`;
}

/** The share of the budget (0..1+), for the bar. */
export const share = (bytes: number, budgetKb: number) => bytes / (budgetKb * 1024);

/** Tests: forget the kept answer. */
export function resetWeight(): void { kept = null; }
