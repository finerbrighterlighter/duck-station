/**
 * The Unsplash tile links the publish looked up (py/htb/unsplash.py writes the cache before the
 * build; the build holds no key). Build side only.
 *
 *   HTB_UNSPLASH_CACHE  the cache file (default <cwd>/.cache/unsplash-resolve.json)
 *
 * A link that is not in the cache (no key, a failed lookup, a preview before the first publish)
 * gives no photo: the tile shows its empty frame, and the build prints a warning.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { unsplashPhotoId, unsplashUser, type UnsplashPhoto, type UnsplashUserRef } from "./unsplash-pick";

type Cached = UnsplashPhoto & { user?: UnsplashUserRef };
interface Cache { photos: Record<string, Cached>; users: Record<string, UnsplashUserRef & { photos: UnsplashPhoto[] }> }

function cache(): Cache {
  const path = process.env.HTB_UNSPLASH_CACHE ?? join(process.cwd(), ".cache", "unsplash-resolve.json");
  try {
    const c = existsSync(path) ? JSON.parse(readFileSync(path, "utf-8")) : {};
    return { photos: c.photos ?? {}, users: c.users ?? {} };
  } catch {
    return { photos: {}, users: {} };
  }
}

/** https on that host, else "" (the cache values reach href and src). */
const https = (v: unknown, hosts: string[]) => {
  try { const u = new URL(String(v)); return u.protocol === "https:" && hosts.includes(u.hostname) ? u.toString() : ""; } catch { return ""; }
};
const row = (p: any): UnsplashPhoto | undefined => {
  const raw = https(p?.raw, ["images.unsplash.com"]);
  const href = https(p?.href, ["unsplash.com", "www.unsplash.com"]);
  return raw && href ? { raw, href, alt: String(p.alt || ""), date: String(p.date || ""), width: Number(p.width) || 0, height: Number(p.height) || 0 } : undefined;
};
const warned = new Set<string>();
const warn = (what: string) => {
  if (warned.has(what)) return;
  warned.add(what);
  console.warn(`[unsplash] ${what} is not in the lookup cache; the tile shows no photo until a publish looks it up (py/htb/unsplash.py)`);
};

/** The photo a pasted photo link names, with its photographer. */
export function resolvedPhoto(url: unknown): { photo: UnsplashPhoto; user?: UnsplashUserRef } | undefined {
  const id = unsplashPhotoId(url);
  if (!id) return undefined;
  const p = cache().photos[id];
  const photo = p && row(p);
  if (!photo) { warn(`photo ${id}`); return undefined; }
  return { photo, user: p.user };
}

/** The photos of a pasted profile link (not the owner: lib/unsplash.ts reads those from now.json). */
export function resolvedUser(name: string): { photos: UnsplashPhoto[]; user: UnsplashUserRef } | undefined {
  const u = cache().users[name];
  if (!u || !Array.isArray(u.photos) || !u.photos.length) { warn(`user ${name}`); return undefined; }
  const photos = u.photos.map(row).filter((p): p is UnsplashPhoto => !!p);
  if (!photos.length) { warn(`user ${name}`); return undefined; }
  return { photos, user: { username: u.username || name, name: u.name || name, profile: u.profile } };
}

export { unsplashUser };
