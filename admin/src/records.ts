/**
 * Record types of the admin, one per collection, narrowed once at the PocketBase fetch edge.
 *
 *   Rec             any stored record: its id, collection and the publish bookkeeping
 *   Records         collection name → its record type (WorkRec, TileRec, ...)
 *   narrow(coll, r) a record as PocketBase sends it → Records[coll]
 *
 * The site's data types (web/src/lib/pb.ts) are the truth for the editable fields; a record
 * adds the bookkeeping and keeps its last published copy in `published`. data.ts `list`,
 * `getRecord`, `save` and the other writes call `narrow`, so the screens get typed records.
 * No other code casts a record.
 */
import type { RecordModel } from "pocketbase";
import type { Base, BloodCentre, CvEntry, FileRec as SiteFile, Institution, Page, Post, Redirect, Researcher, Tile, Work } from "@site/lib/pb";
import { isTileType } from "@site/lib/tile-types";

/** The publish fields every content record has (py/htb/publish/run.py writes them). */
export type Bookkeeping = {
  pending?: boolean;
  published_at?: string | null;
  unpublish?: boolean;
  /** "Publish at" (posts and works; the scheduled publish) */
  publish_at?: string;
  created?: string;
  updated?: string;
};

/** Any stored record. Code that reads fields by name assigns it to `Record<string, unknown>`. */
export type Rec = {
  id: string;
  collectionId: string;
  collectionName: string;
  /** the live copy of the editable fields; null before the first publish */
  published?: Record<string, unknown> | null;
} & Bookkeeping;

/** A stored record of site type `T`: its fields, the bookkeeping, and its live copy. */
export type Stored<T> = T & Bookkeeping & { published?: Partial<T> | null };

export type WorkRec = Stored<Work>;
export type PostRec = Stored<Post>;
export type PageRec = Stored<Page>;
export type CvRec = Stored<CvEntry>;
/** A tile record: `t.type` narrows `t.settings` (Tile is a union over the registry types). */
export type TileRec = Stored<Tile>;
export type FileRec = Stored<SiteFile>;
export type RedirectRec = Stored<Redirect>;
export type BloodCentreRec = Stored<BloodCentre>;
export type InstitutionRec = Stored<Institution>;
export type ResearcherRec = Stored<Researcher>;
/** The profile and settings singletons: one record each, the content in `data`. */
export type SingletonRec = Stored<Base & { data: Record<string, unknown> | null }>;

/** One changed record of a publish (publishes.changes). */
export type PublishChange = { id?: string; updated?: string; collection?: string; label?: string; action?: string };
/** One target's result (publishes.targets, crossover R8; py/htb/publish/run.py). */
export type TargetResult = { state: "ok" | "failed" | "skipped"; release?: string; previous?: string; note?: string };

/** A `publishes` row (pb_migrations 1700000000, 06, 10, 18, 31; py/htb/publish/progress.py). */
export type PublishRec = Rec & {
  /** "publish" (or "" before 1700000031), "rollback" or "promote" */
  kind: string;
  started: string;
  finished: string;
  ok: boolean;
  release: string;
  /** the release served before a rollback or promote */
  previous: string;
  commit: string;
  step: string;
  progress: number;
  changes: PublishChange[] | null;
  /** check name → failure lines; also "warnings" and "skipped" */
  checks: Record<string, string[]> | null;
  log: { time?: string; text?: string }[] | null;
  targets: Record<string, TargetResult> | null;
};

/** Content collections and their record types (py/htb/publish/run.py CONTENT), and `publishes`. */
export type Records = {
  works: WorkRec;
  posts: PostRec;
  pages: PageRec;
  cv_entries: CvRec;
  tiles: TileRec;
  files: FileRec;
  redirects: RedirectRec;
  blood_centres: BloodCentreRec;
  institutions: InstitutionRec;
  researchers: ResearcherRec;
  profile: SingletonRec;
  settings: SingletonRec;
  publishes: PublishRec;
};
export type CollName = keyof Records;

/**
 * The one assertion: PocketBase sends the fields its schema has (pb/pb_migrations), and the
 * site types describe that schema. A `fields` list sends fewer: the caller reads only those.
 */
function stored<T extends Rec>(r: RecordModel): T {
  const out: unknown = r;
  return out as T;
}

/**
 * A tile record. Unlike the build (asTile stops it), the admin keeps a record whose type the
 * registry lacks: Home lists it as "Unknown type" above the board, so the owner can open and remove it.
 * Such a record carries its stored type string at run time; layout.ts badTiles keeps it off the board.
 */
function tile(r: RecordModel): TileRec {
  if (!isTileType(r.type)) console.warn(`Tile ${r.id}: unknown tile type ${JSON.stringify(r.type)} (Home lists it as "Unknown type")`);
  const t: unknown = r;
  return t as TileRec;
}

const NARROW: { [C in CollName]: (r: RecordModel) => Records[C] } = {
  works: stored, posts: stored, pages: stored, cv_entries: stored, tiles: tile, files: stored,
  redirects: stored, blood_centres: stored, institutions: stored, researchers: stored,
  profile: stored, settings: stored, publishes: stored,
};

/** A record of `coll` as PocketBase sends it, as that collection's record type. */
export function narrow<C extends CollName>(coll: C, r: RecordModel): Records[C] {
  return NARROW[coll](r);
}

/**
 * A record's fields by name, for code that reads any field (the diff, labels, field forms).
 * No cast: `Rec` lists only known fields, so it is a `Record<string, unknown>`.
 */
export function fieldsOf<T extends Rec>(r: T): Record<string, unknown> {
  return r;
}

/**
 * `rec` with an edit's fields on top: the copy a screen shows before the server answers (the
 * board's early copies, a draft in the inspector). The other assertion: an edit sets fields of
 * the record's own collection, so the result is still a record of type `T`.
 */
export function merged<T extends Rec>(rec: T, fields: object): T {
  const out: unknown = { ...rec, ...fields };
  return out as T;
}

/** A tile's settings by key, for code that reads any setting by name (forms, warnings, old keys). */
export const settingsOf = (t: { settings?: Record<string, unknown> | null }): Record<string, unknown> => t.settings ?? {};

/** True for a collection name the admin has a record type for. */
export const isColl = (x: string): x is CollName => Object.hasOwn(NARROW, x);
