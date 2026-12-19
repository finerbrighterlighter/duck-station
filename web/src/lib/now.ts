/**
 * now.json (roadmap Q5 / Q13): the live tile data that a server job writes (py/htb/now.py,
 * timers htb-now-listening and htb-now-hourly). The browser reads only this file; no API key
 * is in the build or the page.
 *
 *   HTB_NOW_URL   where the tiles fetch it from (default "/now.json", same origin on the beta;
 *                 oslo: https://now.htunteza.com/now.json). One setting: the board root carries
 *                 it as data-now, and tiles-runtime.js reads that.
 *   HTB_NOW_FILE  the file the build reads for no-script first values
 *                 (default <project>/var/now.json, the build runs in web/)
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

export const NOW_URL_DEFAULT = "/now.json";

export function nowUrl(): string {
  return (process.env.HTB_NOW_URL ?? "").trim() || NOW_URL_DEFAULT;
}

export function nowFile(): string {
  return (process.env.HTB_NOW_FILE ?? "").trim() || join(process.cwd(), "..", "var", "now.json");
}

export interface NowSection<T> { ok: boolean; fetched_at: string | null; tried_at?: string; data: T | null }
export interface NowDoc {
  version?: number;
  updated_at?: string;
  listening?: NowSection<{ track: string; artist: string; now_playing: boolean; href?: string }>;
  watching?: NowSection<{ items: any[] }>;
  reading?: NowSection<{ items: any[] }>;
  photos?: NowSection<{ items: any[] }>;
}

/** The file's content; {} when it is missing or broken (the tiles keep their fallbacks). */
export function readNow(path = nowFile()): NowDoc {
  try {
    const d = JSON.parse(readFileSync(path, "utf-8"));
    return d && typeof d === "object" && !Array.isArray(d) ? d : {};
  } catch {
    return {};
  }
}
