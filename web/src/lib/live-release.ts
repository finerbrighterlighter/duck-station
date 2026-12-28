/**
 * Bytes of a stored file (files.file, posts.images, pages.images), with the live
 * release as the fallback.
 *
 * The admin media library can replace or delete a file in a record before Publish.
 * PocketBase then deletes the old stored bytes, while the published snapshot still
 * names them. A rebuild of that snapshot would fail with a 404. `site publish` sets
 * HTB_LIVE_RELEASE to the resolved releases/current (py/htb/publish/run.py
 * astro_build); when PocketBase answers 404 (or a fixture blob is missing), the
 * build copies the file from `$HTB_LIVE_RELEASE/<public path>` instead. Without
 * that copy the build fails as before.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, normalize } from "node:path";

/** The file at `publicPath` (e.g. "/docs/a b.pdf") in the live release, or null. */
export function liveReleaseBytes(publicPath: string, liveDir = process.env.HTB_LIVE_RELEASE): Buffer | null {
  if (!liveDir) return null;
  const rel = normalize(publicPath).replace(/^\/+/, "");
  if (!rel || rel.startsWith("..")) return null;
  const p = join(liveDir, rel);
  if (!existsSync(p) || !statSync(p).isFile()) return null;
  return readFileSync(p);
}

export interface StoredBytes { bytes: Buffer; fromLive: boolean }

/**
 * Read a stored file: `loc` is what pb.fileLocation() returned (URL or fixture path),
 * `publicPath` is where the site serves it. Throws when neither source has it.
 */
export async function storedBytes(loc: string, publicPath: string, liveDir = process.env.HTB_LIVE_RELEASE): Promise<StoredBytes> {
  let why: string;
  if (loc.startsWith("http")) {
    const res = await fetch(loc);
    if (res.ok) return { bytes: Buffer.from(await res.arrayBuffer()), fromLive: false };
    if (res.status !== 404) throw new Error(`${publicPath}: ${res.status} from ${loc}`);
    why = `404 from ${loc}`;
  } else {
    if (existsSync(loc)) return { bytes: readFileSync(loc), fromLive: false };
    why = `missing ${loc}`;
  }
  const live = liveReleaseBytes(publicPath, liveDir);
  if (live) return { bytes: live, fromLive: true };
  throw new Error(`${publicPath}: ${why}, and no copy in the live release${liveDir ? ` (${liveDir})` : " (HTB_LIVE_RELEASE not set)"}`);
}
