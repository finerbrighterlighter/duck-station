/**
 * Dated roles (decisions.md "Dated roles", 2026-12-18; OPEN #15): the profile holds changes that start on a
 * date, as Based in holds dated moves. On 2027-01-19 the owner moves from Mahidol (Bangkok) to NTNU
 * (Trondheim); the job title, the affiliation and the picked contacts change on that day, with no edit then.
 *
 *   profile.data.dated  [{ id, from: "YYYY-MM-DD", note?, identity?: {partial identity}, picks?: {partial picks} }]
 *
 * profileAt(profile, settings, at) is the one resolver: the profile data that the site shows at instant `at`.
 * Every reader of identity, contacts and picks gets this result, never the saved data:
 *   - the site: lib/pb.ts loadSite (site.profile: Name tile role, Contact tile, About, JSON-LD, the document page)
 *   - the admin board preview (TileView.tsx, on the board's date) and the Contact tile choices (contactChoices)
 *   - the CV PDFs, the CV Markdown and the vCard: py/htb/dated.py profile_at, the Python twin
 * Shared cases: py/tests/fixtures/dated_profile_cases.json (web/test/dated-profile.test.ts, py/tests/test_dated_profile.py).
 *
 * Rules:
 *   - The date is the date in the zone where the owner is based at `at` (lib/based-in.ts basedIn, the
 *     Based in rule): an entry starts at midnight there. The build clock is HTB_NOW (py/htb/publish/run.py
 *     publish_clock); a test or a preview sets HTB_NOW to see another day.
 *   - The entries whose `from` is on or before that date apply in date order (the same date: list order).
 *   - identity: each key of the entry replaces that key ("job_title", "affiliation", ...).
 *   - picks: per output (cv_full, cv_short, about, tile, vcard, vcard_photo, vcard_photo_crop). An object
 *     output (cv_full, cv_short, about, tile) takes the entry's keys over the saved ones, so
 *     {tile: {email: "em3"}} changes only the tile's email; a list or a text (vcard, links) replaces.
 *   - contacts: no dated form. A new contact (an NTNU email) is a normal entry of `contacts`; no saved pick
 *     names it, so no output shows it before its date.
 *   - An entry with a problem (datedProblems: no id, a second id, a bad date, an unknown identity key or
 *     output) is left out. A pick that names an entry not in the list is skipped by the readers (missingPicks).
 *   - No entry applies: the same object comes back, so the build output is byte for byte as before.
 */
import { IDENTITY_KEYS, tilePickOf } from "./contacts";
import { basedIn, dayIn } from "./based-in";

export const PICK_KEYS = ["cv_full", "cv_short", "about", "tile", "vcard", "vcard_photo", "vcard_photo_crop"] as const;
export type PickKey = (typeof PICK_KEYS)[number];
export interface DatedEntry { id: string; from: string; note?: string; identity?: Record<string, string>; picks?: Partial<Record<PickKey, unknown>> }

type Data = Record<string, any> | null | undefined;
/** The start of the one problem that does not leave the entry out. */
export const MISSING = "Not in the contact list: ";
const YMD = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const obj = (v: unknown): v is Record<string, any> => !!v && typeof v === "object" && !Array.isArray(v);

/** The saved entries as they are (a list, else none). */
const rawOf = (profile: Data): any[] => (Array.isArray(profile?.dated) ? profile!.dated : []);

/** What is wrong with each saved entry, by its place in the list: {index: [text]}; {} when all are fine. */
export function datedProblems(profile: Data): Record<number, string[]> {
  const out: Record<number, string[]> = {};
  const seen = new Set<string>();
  const have = new Set((Array.isArray(profile?.contacts) ? profile!.contacts : []).map((c: any) => String(c?.id ?? "")));
  rawOf(profile).forEach((e, i) => {
    const p: string[] = [];
    if (!obj(e)) { out[i] = ["The change is not an object."]; return; }
    const id = typeof e.id === "string" ? e.id.trim() : "";
    if (!id) p.push("The change has no ID.");
    else if (seen.has(id)) p.push(`A second change has the ID “${id}”.`);
    seen.add(id);
    if (!YMD.test(String(e.from ?? ""))) p.push("Write the start date as YYYY-MM-DD.");
    if (e.identity !== undefined && !obj(e.identity)) p.push("identity is not an object.");
    for (const [k, v] of Object.entries(obj(e.identity) ? e.identity : {})) {
      if (!(IDENTITY_KEYS as string[]).includes(k)) p.push(`identity.${k} is not a profile field.`);
      else if (typeof v !== "string") p.push(`identity.${k} is not a text.`);
    }
    if (e.picks !== undefined && !obj(e.picks)) p.push("picks is not an object.");
    for (const k of Object.keys(obj(e.picks) ? e.picks : {})) if (!(PICK_KEYS as readonly string[]).includes(k)) p.push(`picks.${k} is not an output.`);
    if (p.length) out[i] = p;
    // a pick of a contact that is not in the list: a warning, the entry stays (the readers skip the id)
    const missing = pickIds(obj(e.picks) ? e.picks : {}).filter((x) => !have.has(x));
    if (missing.length) (out[i] ??= []).push(`${MISSING}${missing.join(", ")}.`);
  });
  return out;
}

/** The contact ids that a partial picks value names (emails, phones, addresses, links, the vCard list). */
export function pickIds(picks: Record<string, unknown>): string[] {
  const ids: string[] = [];
  for (const [k, v] of Object.entries(picks)) {
    if (k === "vcard" && Array.isArray(v)) ids.push(...v.map(String));
    else if (["cv_full", "cv_short", "about", "tile"].includes(k) && obj(v)) {
      for (const part of ["email", "phone", "address"]) if (typeof v[part] === "string" && v[part]) ids.push(v[part]);
      if (Array.isArray(v.links)) ids.push(...v.links.map(String));
    }
  }
  return [...new Set(ids.filter(Boolean))];
}

/** A problem that leaves the entry out (a missing contact does not). */
const fatal = (p: string[] | undefined) => !!p?.some((x) => !x.startsWith(MISSING));

/** The entries that apply on some date: no fatal problem, in date order (the same date: list order). */
export function datedOf(profile: Data): DatedEntry[] {
  const e = datedProblems(profile);
  return rawOf(profile)
    .map((x, i) => ({ x, i }))
    .filter(({ i }) => !fatal(e[i]))
    .map(({ x }) => ({ ...x, id: String(x.id).trim() }) as DatedEntry)
    .sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
}

/** The date "YYYY-MM-DD" that the dated entries use at instant `at`: the date where the owner is based then. */
export const datedDay = (settings: Data, at: Date): string => dayIn(at, basedIn(settings, at).zone);

/** The ids of the entries that apply at instant `at`, in the order they apply. */
export function activeDated(profile: Data, settings: Data, at: Date): string[] {
  const day = datedDay(settings, at);
  return datedOf(profile).filter((e) => e.from <= day).map((e) => e.id);
}

/** The profile data with the entries `ids` applied in date order (the resolver's second half; the tests call it). */
export function applyDated(profile: Data, ids: string[]): Record<string, any> {
  const base = (profile ?? {}) as Record<string, any>;
  const want = new Set(ids);
  const entries = datedOf(base).filter((e) => want.has(e.id));
  if (!entries.length) return base;
  let identity: Record<string, any> = { ...(obj(base.identity) ? base.identity : {}) };
  let picks: Record<string, any> = { ...(obj(base.picks) ? base.picks : {}) };
  for (const e of entries) {
    if (obj(e.identity)) identity = { ...identity, ...e.identity };
    for (const [k, v] of Object.entries(obj(e.picks) ? e.picks : {})) {
      const old = k === "tile" && Array.isArray(picks.tile) ? tilePickOf(picks.tile, base) : picks[k];
      picks[k] = obj(old) && obj(v) && k !== "vcard_photo_crop" ? { ...old, ...v } : v;
    }
  }
  return { ...base, identity, picks };
}

/** The profile data that the site shows at instant `at` (settings: the settings data, for Based in). */
export const profileAt = (profile: Data, settings: Data, at: Date): Record<string, any> =>
  applyDated(profile, activeDated(profile, settings, at));

/** The build clock: HTB_NOW when set (the publish sets it; tests and previews too), else now. */
export function buildClock(): Date {
  const env = typeof process !== "undefined" ? process.env.HTB_NOW : undefined;
  return env ? new Date(env) : new Date();
}

/**
 * The profile a site page shows: profileAt on the loaded site (lib/pb.ts loadAll keeps the saved data, so
 * plain node can still load pb.ts). Every web reader of identity, contacts and picks calls this, never
 * `site.profile` (web/test/dated-profile.test.ts checks the sources). `at`: the build clock.
 */
export const shownProfile = (site: { profile?: Data; settings?: Data }, at: Date = buildClock()): Record<string, any> =>
  profileAt(site.profile, site.settings, at);
