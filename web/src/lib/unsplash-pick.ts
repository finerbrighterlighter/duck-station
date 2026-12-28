/**
 * Random Unsplash photo: the pure helpers (no Node modules), shared by the site build
 * (lib/unsplash.ts), the admin board preview and the tests. tiles-runtime.js has the same
 * shapeOf, matching and pickUrl rules for the browser.
 */
import OWNER from "./owner.json";

export const UNSPLASH_USER = OWNER.unsplash;
export const PICKS_MAX = 30;

/** One photo, as the build keeps it (any size; sized per tile by pickUrl). */
export interface UnsplashPhoto {
  /** urls.raw: the base URL that takes imgix parameters */
  raw: string;
  /** the photo's page on Unsplash */
  href: string;
  alt: string;
  /** "2023-07-14" */
  date: string;
  width: number;
  height: number;
}

/** What the page ships per photo (data-picks): base URL, alt, page, month ("Jul 2023"), orientation. */
export interface UnsplashPick { raw: string; alt: string; href: string; month: string; o: Shape; r: number }

/** Landscape, portrait or near square. */
export type Shape = "l" | "p" | "s";

/** The shape of a box or photo of `w` x `h`: wider than 1.15 = landscape, narrower than 0.87 = portrait. */
export function shapeOf(w: number, h: number): Shape {
  if (!(w > 0) || !(h > 0)) return "l";
  const r = w / h;
  return r > 1.15 ? "l" : r < 0.87 ? "p" : "s";
}

/** "2023-07-14" -> "Jul 2023" ("" for no date). */
export function monthOf(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
}

const DEFAULT_ALT = `Photo by ${OWNER.name}`;

/** API rows -> photos (at most PICKS_MAX; rows without an image URL are dropped). */
export function toPhotos(data: unknown): UnsplashPhoto[] {
  return (Array.isArray(data) ? data : [])
    .filter((p: any) => p?.urls?.raw)
    .slice(0, PICKS_MAX)
    .map((p: any) => {
      const words = String(p.alt_description || p.description || "").replace(/\s+/g, " ").trim();
      return {
        raw: String(p.urls.raw),
        href: String(p.links?.html || `https://unsplash.com/@${UNSPLASH_USER}`),
        alt: words ? words[0].toUpperCase() + words.slice(1) : DEFAULT_ALT,
        date: String(p.created_at || "").slice(0, 10),
        width: Number(p.width) || 0,
        height: Number(p.height) || 0,
      };
    });
}

/** Photos that suit a box of `shape`: the same orientation; a square box takes any photo. None: all photos. */
export function matching<T extends { o?: Shape; width?: number; height?: number }>(photos: T[], shape: Shape): T[] {
  if (shape === "s") return photos;
  const o = (p: T) => p.o ?? shapeOf(p.width ?? 0, p.height ?? 0);
  const same = photos.filter((p) => o(p) === shape);
  return same.length ? same : photos;
}

/**
 * Instant prints (owner rule 2026-12-03): the photo's orientation strictly matches the print.
 * A landscape print ("l") takes only landscape photos (width > height), a portrait print
 * ("p", also on a near-square tile) only portrait photos. A photo within 5 % of square is in
 * neither pool. Only when the pool is empty does the print take the photo whose ratio comes
 * closest (the widest for "l", the tallest for "p").
 */
export type Orient = "l" | "p";
export const SQUARE_BAND = 1.05;
/** The print a tile of box shape `shape` shows: landscape for "l", portrait for "p" and "s". */
export const printOf = (shape: Shape): Orient => (shape === "l" ? "l" : "p");
/** Width / height of a photo (1 when unknown). */
const ratioOf = (p: { width?: number; height?: number; r?: number }) =>
  p.r ?? (p.width && p.height ? p.width / p.height : 1);
/** The photos an instant print of orientation `want` may show. */
export function printPool<T extends { width?: number; height?: number; r?: number }>(photos: T[], want: Orient): T[] {
  const ok = photos.filter((p) => (want === "l" ? ratioOf(p) > SQUARE_BAND : ratioOf(p) < 1 / SQUARE_BAND));
  if (ok.length || !photos.length) return ok;
  const best = photos.reduce((a, b) => (want === "l" ? (ratioOf(b) > ratioOf(a) ? b : a) : ratioOf(b) < ratioOf(a) ? b : a));
  return [best];
}
/** The photo an instant print shows before the script runs: the first of its pool. */
export function firstForPrint(photos: UnsplashPhoto[], want: Orient): (UnsplashPhoto & { month: string }) | undefined {
  const p = printPool(photos, want)[0];
  return p ? { ...p, month: monthOf(p.date) } : undefined;
}

/** The photo the HTML shows before the script runs: the first one that suits `shape`. */
export function firstFor(photos: UnsplashPhoto[], shape: Shape): (UnsplashPhoto & { month: string }) | undefined {
  const p = matching(photos, shape)[0];
  return p ? { ...p, month: monthOf(p.date) } : undefined;
}

/** The list the page ships. */
export function toPicks(photos: UnsplashPhoto[]): UnsplashPick[] {
  return photos.map((p) => ({ raw: p.raw, alt: p.alt, href: p.href, month: monthOf(p.date), o: shapeOf(p.width, p.height), r: ratioOf(p) }));
}

/** An imgix-sized URL: cropped to w x h pixels (whole numbers, at least 1). */
export function pickUrl(raw: string, w: number, h: number): string {
  const u = new URL(raw);
  u.searchParams.set("w", String(Math.max(1, Math.round(w))));
  u.searchParams.set("h", String(Math.max(1, Math.round(h))));
  u.searchParams.set("fit", "crop");
  u.searchParams.set("crop", "entropy");
  u.searchParams.set("auto", "format");
  u.searchParams.set("q", "75");
  return u.toString();
}

/*
 * Unsplash tile links (2026-12-05, plan 2026-12-05-portrait-tile P8). The owner pastes a photo
 * page (source "": `photo_url`) or a profile (source "unsplash": `user_url`, empty = the owner).
 * Same rules as py/htb/unsplash.py photo_id and user_name.
 */
const UNSPLASH_HOSTS = new Set(["unsplash.com", "www.unsplash.com"]);
const ID_RE = /^[A-Za-z0-9_-]{11}$/;
function unsplashParts(url: unknown): string[] | undefined {
  let u: URL;
  try { u = new URL(String(url ?? "").trim()); } catch { return undefined; }
  if ((u.protocol !== "https:" && u.protocol !== "http:") || !UNSPLASH_HOSTS.has(u.hostname.toLowerCase())) return undefined;
  return u.pathname.split("/").filter(Boolean);
}
/** The photo id of an Unsplash photo page (/photos/<id>, /photos/<slug>-<id>, /<lang>/<word>/<slug>-<id>). */
export function unsplashPhotoId(url: unknown): string | undefined {
  const p = unsplashParts(url);
  if (!p) return undefined;
  const seg = p[0] === "photos" && p.length === 2 ? p[1] : p.length === 3 && /^[a-z]{2}(-[A-Za-z]{2})?$/.test(p[0]) ? p[2] : "";
  if (ID_RE.test(seg)) return seg;
  if (seg.length > 12 && seg[seg.length - 12] === "-" && ID_RE.test(seg.slice(-11))) return seg.slice(-11);
  return undefined;
}
/** The user name of an Unsplash profile link (https://unsplash.com/@user). */
export function unsplashUser(url: unknown): string | undefined {
  const p = unsplashParts(url);
  return p && p.length === 1 && /^@[A-Za-z0-9_]{1,60}$/.test(p[0]) ? p[0].slice(1) : undefined;
}
/** The pasted link's problem for its source, for the admin ("" = fine; an empty user link is the owner). */
export function unsplashLinkError(source: string, url: unknown): string {
  const v = String(url ?? "").trim();
  if (source === "unsplash") {
    if (!v || unsplashUser(v)) return "";
    return unsplashPhotoId(v) ? "This is a photo link. Paste a profile link such as https://unsplash.com/@name." : "Paste an Unsplash profile link such as https://unsplash.com/@name, or leave it empty for your own photos.";
  }
  if (unsplashPhotoId(v)) return "";
  if (!v) return "Paste the link of an Unsplash photo, such as https://unsplash.com/photos/…";
  return unsplashUser(v) ? "This is a profile link. Paste the link of one photo, such as https://unsplash.com/photos/…" : "Paste the link of an Unsplash photo, such as https://unsplash.com/photos/…";
}

/** Unsplash asks for these on every link back to it (API guidelines: attribution). */
export const UNSPLASH_UTM = "utm_source=htunteza&utm_medium=referral";
const withUtm = (href: string) => `${href}${href.includes("?") ? "&" : "?"}${UNSPLASH_UTM}`;
export interface UnsplashUserRef { username: string; name: string; profile: string }
/**
 * The credit line a photo needs: none for the owner's own photos (the tile keeps "Photo: Htun Teza,
 * Unsplash"); for anyone else "Photo by <name> on Unsplash", with links to the profile and to Unsplash.
 */
export function unsplashCredit(user: UnsplashUserRef | undefined): { name: string; profile: string; unsplash: string } | undefined {
  if (!user || !/^[A-Za-z0-9_]{1,60}$/.test(user.username ?? "") || user.username.toLowerCase() === UNSPLASH_USER) return undefined;
  // only an https unsplash.com profile reaches the href; anything else: the profile path from the name
  const profile = unsplashParts(user.profile)?.[0] === `@${user.username}` && String(user.profile).startsWith("https://") ? user.profile : `https://unsplash.com/@${user.username}`;
  return { name: user.name || user.username, profile: withUtm(profile), unsplash: withUtm("https://unsplash.com/") };
}

/** now.json photos -> UnsplashPhoto (rows without an image URL are dropped): the site build (lib/unsplash.ts) and the admin board (from GET /api/now). */
export function nowPhotos(items: unknown): UnsplashPhoto[] {
  return (Array.isArray(items) ? items : [])
    .filter((p: any) => p && typeof p.raw === "string" && p.raw)
    .slice(0, PICKS_MAX)
    .map((p: any) => ({
      raw: p.raw, href: String(p.href || `https://unsplash.com/@${UNSPLASH_USER}`), alt: String(p.alt || `Photo by ${OWNER.name}`),
      date: String(p.date || ""), width: Number(p.width) || 0, height: Number(p.height) || 0,
    }));
}
