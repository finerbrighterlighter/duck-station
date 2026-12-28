/**
 * Build-time data loader (Task 5).
 *
 * Every page reads site content through `loadAll()`. It returns the PUBLISHED
 * snapshot of each record only: the editable fields of a record (what the
 * owner is still working on) never reach a page, unless the record is part of
 * a running Publish (`HTB_PUBLISH_IDS`, Task 11).
 *
 * Preview (admin "Preview" tab, `site preview`): `HTB_PREVIEW_FILE` names a JSON
 * file `{coll, id, collectionId, fields}`. That one record shows the given fields
 * (the unsaved form) as if it were in a Publish; `id` null adds it as a new record
 * with the id PREVIEW_NEW_ID. Every other record still shows its snapshot.
 *
 * Sources (env `HTB_SOURCE`):
 *   pb        (default) PocketBase at `PB_URL` (default http://127.0.0.1:8090), read as guest.
 *   fixtures  JSON files in web/test/fixtures/ (or `HTB_FIXTURES_DIR`), same record shape.
 *
 * Record shape in both sources (what a PocketBase guest receives):
 *   { id, collectionId, collectionName, published: {...fields} | null, published_at, ...editable fields? }
 *
 * Output: `{ id, collectionId, collectionName, published_at, ...fields }`, with
 * date fields as ISO strings ("2026-02-01T00:00:00.000Z") or null when empty.
 */
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Affiliation, AuthorEntry } from "./people";
import type { WorkType } from "./work-types";
import { asTile, type SettingsFor, type TileType } from "./tile-types.ts";
// ".ts": plain node loads pb.ts too (py/tests/test_preview.py), and node needs the extension
import { withLanguageOn } from "../i18n/languages.ts";

// ------------------------------------------------------------------ types

export type Iso = string; // ISO 8601 UTC, e.g. "2026-02-01T00:00:00.000Z"

export interface Base {
  id: string;
  collectionId: string;
  collectionName: string;
  published_at: Iso | null;
}

export interface Fact { value: string; label: string }
export type FactKey = "period" | "subjects" | "outcome" | "analysis";
export interface Facts {
  period: Fact | null;
  subjects: Fact | null;
  outcome: Fact | null;
  analysis: Fact | null;
  show: FactKey[];
}

export interface Work extends Base {
  type: WorkType;
  slug: string;
  url: string;
  url_locked: boolean;
  title: string;
  short_title: string;
  /** The poster's label at /exhibition/, at most 18 characters; "" = short_title, else title (migration 44, lib/exhibition.ts). */
  exhibition_label?: string;
  venue: string;
  date: Iso | null;
  doi: string; // bare lower-case DOI or "" (decisions.md "Work identifiers")
  pmid: string; // PubMed ID (digits) or ""
  institution: string; // institutions record id, "" if none
  /** person = researchers `key` (e.g. "me-ceb"); affiliations = keys of that person's affiliations
   *  for this work. The old shape {id, highlight} is still read (see lib/people.ts). */
  authors: AuthorEntry[];
  abstract: string; // Markdown
  sources: { text: string; url: string }[];
  pdf_path: string; // a files.path, e.g. "/docs/x.pdf"
  conditions: string[];
  datasource: string[];
  methods: string[];
  facts: Facts | null;
  subtype?: string; // hugo_between type, e.g. "conference-poster"
  /** Retired "data steps" JSON (no editor since 2026-12-03); the admin saves it back as stored. */
  steps?: unknown;
}

export type PostKind = "essay" | "conference" | "journal_club" | "tool" | "paper" | "life";

export interface Post extends Base {
  slug: string;
  url: string; // exact, case kept, ends with "/"
  url_locked: boolean;
  title: string;
  short_title: string;
  kind: PostKind;
  date: Iso | null;
  body: string; // Markdown with directives (:::gallery, :::figure, ::youtube, :::opening)
  lang: "en" | "mm";
  translation_of: string; // posts record id of the English original, "" if none
  images: string[]; // stored file names; see fileLocation()
  /** Cover image: an original name (snapshot `image_names`) or a stored name in `images`; "" = none. */
  cover?: string;
  /** Alt text of the cover ("" = use the title for og:image:alt). */
  cover_alt?: string;
  /** Snapshot extra from the importer: original image name → stored name (posts.ts coverHref). */
  image_names?: Record<string, string>;
  /** An imported archive post: it sorts and groups as "c. 2018–2021" (posts.ts sortDate). */
  archive?: boolean;
  /** The body has Mermaid diagrams (importer flag, pb_migrations 1700000002). */
  mermaid?: boolean;
  private: boolean;
  math: boolean;
  summary: string;
  /** Duck pass: true hides the scroll duck under the desktop contents list (migration 27). */
  hide_duck?: boolean;
  /** More ducks pass: "" / "auto" (the master scroll duck) or a kit duck name (migration 28). */
  duck?: string;
  /** Optional conference/event company label shown on post pages. */
  company?: string;
}

export interface Page extends Base {
  slug: string;
  url: string;
  lang: "en" | "mm";
  title: string;
  body: string;
  data: Record<string, any>;
  images?: string[]; // stored WebP files of the page's gallery; see fileLocation()
  gallery?: GalleryPhoto[]; // the gallery in page order (Blood page; htb.importer.gallery)
}

/** One photo of a page gallery: `full` and `thumb` are stored names in Page.images. */
export interface GalleryPhoto {
  name: string; // source file name
  full: string;
  thumb: string;
  width: number;
  height: number;
  alt: string;
  date: string; // YYYY-MM-DD or ""
}

export type CvSection = "interests" | "education" | "experience" | "projects" | "skills" | "awards" | "additional";
export interface CvEntry extends Base {
  section: CvSection;
  order: number;
  fields: Record<string, any>;
}

export type TileSize = "small" | "wide" | "tall" | "large";
/** The two board layouts (round 3): phone = 2 columns, desktop = 4 columns (12 grid columns since v3). */
export type LayoutName = "phone" | "desktop";
/**
 * Free span (v3 "OsloMet pass"): `cols` grid columns (desktop 1 to 12, phone 1 to 2) and
 * `rows` board rows in steps of 0.5 (0.5 to 6). Missing: the size gives the span.
 */
export interface TileSpan { cols: number; rows: number }
/** `hidden`: the tile is not on this layout (owner decision 2026-12-03: each layout has its own set of tiles). */
export interface LayoutSlot { position: number; size: TileSize; span?: TileSpan; hidden?: boolean }
export type TileLayouts = Record<LayoutName, LayoutSlot>;
/** The fields every tile record has; `Tile` adds its type and that type's settings. */
export interface TileFields extends Base {
  /**
   * Tile templates step 1 (2026-12-04): the one layout this record belongs to. Missing (records
   * from before the split, test fixtures): the record is on every layout whose slot is not
   * `hidden`, and the site splits it per layout (tiles.forLayout).
   */
  layout_name?: LayoutName | "";
  /** Size in the record's layout (a mirror of layout[layout_name].size). */
  size: TileSize;
  /** Position in the record's layout (a mirror of layout[layout_name].position). */
  position: number;
  /** The slot in the record's layout (round 3, v3). Older records: one slot per layout. */
  layout?: Partial<Record<LayoutName, Partial<LayoutSlot>>> | null;
  /** Optional matching key for the admin's phone/desktop pair check (the id of the record it was copied from). */
  pair?: string;
  /** Text per language: {<id>: {label, title, text}} (lib/tile-i18n.ts; migration 1700000026). */
  i18n?: Record<string, { label?: string; title?: string; text?: string }> | null;
  /** Before 1700000026: the Burmese label (now i18n.mm.label). The field stays ""; no reader takes it. */
  label_mm?: string;
  show_from: Iso | null;
  show_until: Iso | null;
  successor: string; // tiles record id, "" if none
}
/** A tile of type `K`: the type and that type's settings (lib/tile-types.ts). */
export type TileOf<K extends TileType> = TileFields & { type: K; settings: SettingsFor<K> };
/** A tile of one of the types `K` (a union: `tile.type` narrows `tile.settings`). */
export type TileIn<K extends TileType> = { [P in K]: TileOf<P> }[K];
/** A tile record: one member per registry type, so `tile.type` narrows `tile.settings`. */
export type Tile = TileIn<TileType>;
/** `Pick` of each member of `Tile` (a plain Pick of the union loses the type-to-settings link). */
export type TilePick<K extends keyof Tile> = { [P in TileType]: Pick<TileOf<P>, K> }[TileType];

export interface FileRec extends Base {
  path: string; // public path, exact, e.g. "/docs/2021_Clinical Prediction of Chronic Periodontitis.pdf"
  file: string; // stored file name; see fileLocation()
}

export interface Redirect extends Base { from: string; to: string; code: number }
export interface Researcher extends Base {
  key: string; // join key for Work.authors[].person
  name: string;
  short_name: string;
  url: string;
  orcid: string;
  self: boolean;
  affiliations: (Affiliation | string)[]; // [{key, text}]; plain strings in the old shape
}
export interface Institution extends Base {
  key: string;
  name: string;
  short_name: string;
  url: string;
  country: string;
  data: Record<string, any>; // logo, fit, source, rights
}
export interface BloodCentre extends Base {
  name: string;
  url: string;
  /** Place on /blood/ and /mm/blood/ (admin drag order); missing sorts last. */
  order?: number | null;
  data: Record<string, any>;
}

export interface Site {
  works: Work[]; // newest first
  posts: Post[]; // newest first, all languages, private included (pages decide where to list them)
  pages: Page[];
  cv: CvEntry[]; // by section order, then `order`
  tiles: Tile[]; // by position; unresolved (see tiles.resolve, Task 9)
  files: FileRec[];
  redirects: Redirect[];
  researchers: Researcher[];
  institutions: Institution[];
  blood: BloodCentre[]; // by `order` (missing last), then name
  profile: Record<string, any>; // the profile singleton's `data`
  settings: Record<string, any>; // the settings singleton's `data`
}

export interface LoadOptions {
  source?: "pb" | "fixtures";
  pbUrl?: string;
  fixturesDir?: string;
  /** Record ids whose editable fields replace their snapshot (Publish only). */
  publishIds?: string[];
  editor?: { email: string; password: string };
  /** One record to show with unsaved fields (preview builds only). */
  preview?: PreviewOverride | null;
}

/** The record a preview build shows with the form fields (HTB_PREVIEW_FILE). */
export interface PreviewOverride {
  coll: string;
  /** record id, or null for a record that is not stored yet */
  id: string | null;
  /** the collection id (file URLs of a new record need it) */
  collectionId?: string;
  fields: Record<string, any>;
}

/** The id a new (not stored) record gets in a preview build. */
export const PREVIEW_NEW_ID = "previewnew00000";

// ------------------------------------------------------------------ constants

export const COLLECTIONS = [
  "works", "posts", "pages", "cv_entries", "tiles", "files", "redirects",
  "blood_centres", "institutions", "researchers", "profile", "settings",
] as const;
type Coll = (typeof COLLECTIONS)[number];

const META = new Set(["id", "collectionId", "collectionName"]);
const NOT_EDITABLE = new Set([...META, "created", "updated", "expand", "pending", "published", "published_at", "unpublish", "publish_at"]);
const DATE_FIELDS = ["date", "show_from", "show_until", "published_at"];
const CV_ORDER: CvSection[] = ["interests", "education", "experience", "projects", "skills", "awards", "additional"];
const PER_PAGE = 500;
const FILE_BASE = Symbol.for("htb.fileBase");
const FILE_TOKEN = Symbol.for("htb.fileToken");

function findWebRoot(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [resolve(here, "../.."), process.cwd(), join(process.cwd(), "web")];
  return candidates.find((d) => existsSync(join(d, "test", "fixtures", "posts.json"))) ?? candidates[0];
}

/** Default fixtures dir: web/test/fixtures (override with HTB_FIXTURES_DIR). */
export const FIXTURES_DIR = process.env.HTB_FIXTURES_DIR ?? join(findWebRoot(), "test", "fixtures");

// ------------------------------------------------------------------ helpers

/** PocketBase date ("2026-02-01 00:00:00.000Z") or ISO -> ISO; "" / null -> null. */
export function isoDate(v: unknown): Iso | null {
  if (v === null || v === undefined || v === "") return null;
  const d = new Date(String(v).replace(" ", "T"));
  if (Number.isNaN(d.getTime())) throw new Error(`bad date: ${String(v)}`);
  return d.toISOString();
}

/** Thousands commas for 4+ digit integers (Global Constraints). Leaves other text alone. */
export function commas(n: number | string): string {
  return String(n).replace(/\b\d{4,}\b/g, (d) => Number(d).toLocaleString("en-US"));
}

function editable(raw: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(raw)) if (!NOT_EDITABLE.has(k)) out[k] = v;
  return out;
}

/**
 * Pick the fields a page may see. Guests: the snapshot. Records in a running
 * Publish: the editable fields, or nothing when the record is being unpublished.
 * Snapshot-only extras (keys that are not record fields, e.g. a post's
 * `image_names` from the importer) stay underneath the editable fields, so a
 * re-published record keeps them; an editable field always wins.
 */
export function pick(raw: Record<string, any>, publishIds: Set<string>): Record<string, any> | null {
  const snap = raw.published && typeof raw.published === "object" ? raw.published : null;
  if (publishIds.has(raw.id)) {
    if (raw.unpublish) return null;
    const extras: Record<string, any> = {};
    if (snap) for (const [k, v] of Object.entries(snap)) if (!(k in raw)) extras[k] = v;
    return { ...extras, ...editable(raw) };
  }
  return snap;
}

function shape(raw: Record<string, any>, fields: Record<string, any>, fileBase: string, fileToken = ""): Record<string, any> {
  const rec: Record<string, any> = {
    id: raw.id,
    collectionId: raw.collectionId,
    collectionName: raw.collectionName,
    ...fields,
    published_at: raw.published_at ?? null,
  };
  for (const f of DATE_FIELDS) if (f in rec) rec[f] = isoDate(rec[f]);
  Object.defineProperty(rec, FILE_BASE, { value: fileBase, enumerable: false });
  if (fileToken) Object.defineProperty(rec, FILE_TOKEN, { value: fileToken, enumerable: false });
  return rec;
}

/**
 * Where a record's stored file lives: an http(s) URL (PocketBase) or an
 * absolute path (fixtures). Callers fetch the first and copy the second.
 */
export function fileLocation(rec: Base, filename: string): string {
  const base: string | undefined = (rec as any)[FILE_BASE];
  if (!base) throw new Error("fileLocation: record did not come from loadAll()");
  if (base.startsWith("http")) {
    const tok: string | undefined = (rec as any)[FILE_TOKEN];
    const q = tok ? `?token=${encodeURIComponent(tok)}` : "";
    return `${base}/api/files/${rec.collectionId}/${rec.id}/${encodeURIComponent(filename)}${q}`;
  }
  return join(base, rec.collectionId, rec.id, filename);
}

function readEditorEnv(): { email: string; password: string } {
  if (process.env.PB_EDITOR_EMAIL && process.env.PB_EDITOR_PASSWORD) {
    return { email: process.env.PB_EDITOR_EMAIL, password: process.env.PB_EDITOR_PASSWORD };
  }
  const p = join(homedir(), ".config", "duck_station", "editor.env");
  const env: Record<string, string> = {};
  for (const line of readFileSync(p, "utf-8").split("\n")) {
    const m = line.match(/^\s*(?:export\s+)?([A-Z_]+)\s*=\s*(.*)\s*$/);
    if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  if (!env.PB_EDITOR_EMAIL || !env.PB_EDITOR_PASSWORD) throw new Error(`${p}: PB_EDITOR_EMAIL/PASSWORD missing`);
  return { email: env.PB_EDITOR_EMAIL, password: env.PB_EDITOR_PASSWORD };
}

/**
 * Put the preview record into the raw lists: it replaces the stored record of the
 * same id (or is added when new). Its fields are the form fields over the stored
 * record's fields (fields the form does not send, e.g. the `images` files, stay as
 * stored); the snapshot stays underneath (pick() keeps snapshot-only extras).
 * Returns the record id, which the caller treats like a publish id. Unknown
 * collections throw.
 */
export function applyPreview(raw: Record<string, Record<string, any>[]>, p: PreviewOverride): string {
  if (!(COLLECTIONS as readonly string[]).includes(p.coll)) throw new Error(`preview: unknown collection ${p.coll}`);
  if (!p.fields || typeof p.fields !== "object" || Array.isArray(p.fields)) throw new Error("preview: fields must be an object");
  const list = raw[p.coll] ?? (raw[p.coll] = []);
  const id = p.id || PREVIEW_NEW_ID;
  const i = list.findIndex((r) => r.id === id);
  const old = i >= 0 ? list[i] : null;
  const rec = {
    id,
    collectionId: old?.collectionId ?? p.collectionId ?? list[0]?.collectionId ?? "",
    collectionName: p.coll,
    published: old?.published ?? null,
    published_at: old?.published_at ?? null,
    unpublish: false,
    ...(old ? editable(old) : {}),
    ...editable(p.fields),
  };
  if (i >= 0) list[i] = rec;
  else list.push(rec);
  return id;
}

function readPreviewEnv(): PreviewOverride | null {
  const p = process.env.HTB_PREVIEW_FILE;
  return p ? (JSON.parse(readFileSync(p, "utf-8")) as PreviewOverride) : null;
}

// ------------------------------------------------------------------ sources

async function pbJson(url: string, init?: RequestInit): Promise<any> {
  const res = await fetch(url, init);
  if (!res.ok) throw new Error(`PocketBase ${res.status} for ${url}: ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

async function pbList(pbUrl: string, coll: Coll, token: string | null): Promise<Record<string, any>[]> {
  const out: Record<string, any>[] = [];
  const headers: Record<string, string> = token ? { Authorization: token } : {};
  for (let page = 1; ; page++) {
    const url = `${pbUrl}/api/collections/${coll}/records?page=${page}&perPage=${PER_PAGE}&skipTotal=1`;
    const body = await pbJson(url, { headers });
    const items: Record<string, any>[] = body.items ?? [];
    out.push(...items);
    if (items.length < PER_PAGE) return out;
  }
}

async function pbToken(pbUrl: string, editor: { email: string; password: string }): Promise<string> {
  const body = await pbJson(`${pbUrl}/api/collections/editors/auth-with-password`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identity: editor.email, password: editor.password }),
  });
  return body.token;
}

async function pbFileToken(pbUrl: string, token: string): Promise<string> {
  try {
    const body = await pbJson(`${pbUrl}/api/files/token`, {
      method: "POST",
      headers: { Authorization: token },
    });
    return String(body?.token ?? "");
  } catch {
    return "";
  }
}

function fixtureList(dir: string, coll: Coll): Record<string, any>[] {
  const p = join(dir, `${coll}.json`);
  return existsSync(p) ? JSON.parse(readFileSync(p, "utf-8")) : [];
}

/** Blood centres: `order` ascending (a missing or non-numeric order goes last), then name. */
export function byOrderThenName(a: BloodCentre, b: BloodCentre): number {
  const o = (c: BloodCentre) => (typeof c.order === "number" && Number.isFinite(c.order) ? c.order : Infinity);
  const d = o(a) - o(b);
  if (d !== 0 && !Number.isNaN(d)) return d;
  return (a.name ?? "").localeCompare(b.name ?? "");
}

// ------------------------------------------------------------------ loadAll

const cache = new Map<string, Promise<Site>>();

/** Forget memoised results (tests). */
export function clearCache(): void {
  cache.clear();
}

function resolveOptions(opts: LoadOptions) {
  const source = opts.source ?? ((process.env.HTB_SOURCE as LoadOptions["source"]) || "pb");
  if (source !== "pb" && source !== "fixtures") throw new Error(`HTB_SOURCE must be pb or fixtures, got ${source}`);
  const publishIds = opts.publishIds
    ?? (process.env.HTB_PUBLISH_IDS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return {
    source,
    pbUrl: (opts.pbUrl ?? process.env.PB_URL ?? "http://127.0.0.1:8090").replace(/\/$/, ""),
    fixturesDir: opts.fixturesDir ?? FIXTURES_DIR,
    publishIds,
    editor: opts.editor,
    preview: opts.preview !== undefined ? opts.preview : readPreviewEnv(),
  };
}

/** Load the whole site. Memoised per option set: pages may call it freely. */
export function loadAll(opts: LoadOptions = {}): Promise<Site> {
  const o = resolveOptions(opts);
  const key = JSON.stringify({ ...o, editor: undefined });
  let p = cache.get(key);
  if (!p) {
    p = load(o);
    p.catch(() => cache.delete(key));
    cache.set(key, p);
  }
  return p;
}

async function load(o: ReturnType<typeof resolveOptions>): Promise<Site> {
  const ids = new Set(o.publishIds);
  let raw: Record<Coll, Record<string, any>[]>;
  let fileBase: string;
  let fileToken = "";
  if (o.source === "fixtures") {
    fileBase = join(o.fixturesDir, "files");
    raw = Object.fromEntries(COLLECTIONS.map((c) => [c, fixtureList(o.fixturesDir, c)])) as typeof raw;
  } else {
    fileBase = o.pbUrl;
    // Always authenticate as editor (migration 47 removed GUEST_READ and enabled protected files).
    const token = await pbToken(o.pbUrl, o.editor ?? readEditorEnv());
    fileToken = await pbFileToken(o.pbUrl, token);
    const lists = await Promise.all(COLLECTIONS.map((c) => pbList(o.pbUrl, c, token)));
    raw = Object.fromEntries(COLLECTIONS.map((c, i) => [c, lists[i]])) as typeof raw;
  }

  // the preview record shows its form fields over its stored fields (htb.preview passes its id
  // as a publish id, so the editor token above reads it even when it was never published)
  const shown = new Set(ids);
  // a preview of a record in a language that is off builds that language too (localisation
  // R5; before, the build deleted /mm/ and with it the page being previewed)
  let previewLang: string | null = null;
  if (o.preview) {
    const id = applyPreview(raw, o.preview);
    shown.add(id);
    previewLang = (raw[o.preview.coll as Coll] ?? []).find((r) => r.id === id)?.lang ?? null;
  }

  const take = <T>(coll: Coll): T[] =>
    raw[coll].flatMap((r) => {
      const fields = pick(r, shown);
      return fields ? [shape(r, fields, fileBase, fileToken) as T] : [];
    });
  const newestFirst = (a: { date: Iso | null }, b: { date: Iso | null }) =>
    (b.date ?? "").localeCompare(a.date ?? "");
  const single = (coll: Coll) => (take<{ data?: Record<string, any> }>(coll)[0]?.data ?? {});

  return {
    works: take<Work>("works").sort(newestFirst),
    posts: take<Post>("posts").sort(newestFirst),
    pages: take<Page>("pages"),
    cv: take<CvEntry>("cv_entries").sort(
      (a, b) => CV_ORDER.indexOf(a.section) - CV_ORDER.indexOf(b.section) || a.order - b.order,
    ),
    tiles: take<{ id: string; [key: string]: unknown }>("tiles").map(asTile).sort((a, b) => a.position - b.position),
    files: take<FileRec>("files"),
    redirects: take<Redirect>("redirects"),
    researchers: take<Researcher>("researchers"),
    institutions: take<Institution>("institutions"),
    blood: take<BloodCentre>("blood_centres").sort(byOrderThenName),
    profile: single("profile"),
    settings: withLanguageOn(single("settings"), previewLang),
  };
}
