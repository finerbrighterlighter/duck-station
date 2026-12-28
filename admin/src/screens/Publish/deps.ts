/**
 * Which pending changes must be published (or discarded) together. Same rules as
 * py/htb/publish/deps.py (its docstring has the table); both run the cases in
 * py/tests/fixtures/deps_cases.json, so they cannot drift. The server re-checks
 * every selected publish, so this copy only makes the ticking instant.
 *
 *   needs(items)            id -> ids it needs (A needs B: publish A only with B)
 *   closure(items, ids)     ids plus everything they need, sorted
 *   dependents(items, ids)  ids plus everything that needs them, sorted
 *   refusals(items, ids)    [removing id, [referrer ids left out]] for a removal still in use
 *
 * Only pending records take part; `items` may hold any records.
 */
type R = Record<string, any>;
export type DepItem = { coll: string; rec: R };

const pending = (r: R) => Boolean(r.pending || r.unpublish);
const removing = (r: R) => Boolean(r.unpublish);
const draft = (r: R) => !removing(r) && r.published == null;
const saved = (r: R) => !removing(r) && r.published != null;

function affKeys(affs: unknown): Set<string> {
  const out = new Set<string>();
  for (const a of Array.isArray(affs) ? affs : []) {
    const k = a && typeof a === "object" ? (a as R).key : a;
    if (k) out.add(String(k));
  }
  return out;
}

function tileWork(r: R): string {
  const s = r.settings;
  if (!s || typeof s !== "object" || Array.isArray(s)) return "";
  if (r.type === "FeaturedPaper" || (r.type === "Works" && s.work)) return String(s.work ?? "");
  if (r.type === "Text" && s.feed === "works") return String(s.work ?? "");
  return "";
}

/** Public path of the image a My photo tile shows ("" for other tiles). */
function tileFile(r: R): string {
  const s = r.settings;
  if (r.type !== "MyPhoto" || !s || typeof s !== "object" || Array.isArray(s) || s.source === "unsplash" || s.source === "portrait") return "";
  return String(s.src ?? "").trim();
}

/** [person key, affiliation keys, or null for the old {id} shape = every affiliation]. */
function authors(r: R): [string, string[] | null][] {
  const out: [string, string[] | null][] = [];
  for (const a of Array.isArray(r.authors) ? r.authors : []) {
    if (!a || typeof a !== "object") continue;
    const key = a.person || a.id;
    if (!key) continue;
    out.push([String(key), "person" in a ? (a.affiliations ?? []).map(String) : null]);
  }
  return out;
}

export function needs(all: DepItem[]): Map<string, string[]> {
  const items = all.filter((it) => pending(it.rec));
  const byId = new Map(items.map((it) => [it.rec.id as string, it]));
  const of = (coll: string) => items.filter((it) => it.coll === coll).map((it) => it.rec);
  const filesByPath = new Map(of("files").filter((r) => r.path).map((r) => [String(r.path).trim(), r]));
  const people = new Map(of("researchers").filter((r) => r.key).map((r) => [String(r.key), r]));
  const instByKey = new Map(of("institutions").filter((r) => r.key).map((r) => [String(r.key), r]));
  const redirects = of("redirects").filter((r) => !removing(r));

  const out = new Map<string, Set<string>>();
  const add = (a: string, b: string) => {
    if (a === b) return;
    if (!out.has(a)) out.set(a, new Set());
    out.get(a)!.add(b);
  };

  for (const { coll, rec: r } of items) {
    if (removing(r)) continue;
    const id = r.id as string;
    if (coll === "tiles") {
      const s = byId.get(r.successor || "");
      if (s && s.coll === "tiles" && draft(s.rec)) add(id, s.rec.id);
      const w = byId.get(tileWork(r));
      if (w && w.coll === "works" && (draft(w.rec) || removing(w.rec))) add(id, w.rec.id);
      const f = filesByPath.get(tileFile(r));
      if (f && !removing(f)) add(id, f.id);
    }
    if (coll === "works") {
      const f = filesByPath.get(String(r.pdf_path ?? "").trim());
      if (f && !removing(f)) add(id, f.id);
      const inst = byId.get(r.institution || "");
      if (inst && inst.coll === "institutions" && draft(inst.rec)) add(id, inst.rec.id);
      for (const [key, used] of authors(r)) {
        const p = people.get(key);
        if (!p || removing(p)) continue;
        if (draft(p)) { add(id, p.id); continue; }
        const now = affKeys(p.affiliations);
        const before = affKeys(p.published?.affiliations);
        const uses = used ?? [...now];
        if (uses.some((k) => now.has(k) && !before.has(k))) add(id, p.id);
      }
    }
    if (coll === "institutions") {
      const logo = r.data && typeof r.data === "object" ? String(r.data.logo ?? "").trim() : "";
      if (logo) {
        for (const p of [logo, `/${logo.replace(/^\/+/, "")}`]) {
          const f = filesByPath.get(p);
          if (f && !removing(f)) add(id, f.id);
        }
      }
    }
    if (coll === "pages") {
      const ikey = r.data && typeof r.data === "object" ? String(r.data.institution ?? "").trim() : "";
      const inst = instByKey.get(ikey);
      if (inst && draft(inst)) add(id, inst.id);
    }
    if (coll === "profile") {
      const d = r.data && typeof r.data === "object" ? r.data : {};
      for (const p of [d.identity?.photo, d.picks?.vcard_photo]) {
        const f = filesByPath.get(String(p ?? "").trim());
        if (f && !removing(f)) add(id, f.id);
      }
    }
    if (coll === "posts") {
      const t = byId.get(r.translation_of || "");
      if (t && t.coll === "posts" && draft(t.rec)) add(id, t.rec.id);
    }
    if ((coll === "works" || coll === "posts") && saved(r)) {
      const old = String(r.published?.url ?? "");
      if (old && old !== (r.url ?? "")) {
        for (const d of redirects) if (d.from === old) { add(id, d.id); add(d.id, id); }
      }
    }
  }
  return new Map([...out].map(([k, v]) => [k, [...v].sort()]));
}

function walk(graph: Map<string, string[]>, start: Iterable<string>): string[] {
  const seen = new Set(start);
  const todo = [...seen];
  while (todo.length) {
    for (const next of graph.get(todo.pop()!) ?? []) {
      if (!seen.has(next)) { seen.add(next); todo.push(next); }
    }
  }
  return [...seen].sort();
}

/** Reverse of `needs`: id -> ids that need it. */
export function neededBy(items: DepItem[]): Map<string, string[]> {
  const back = new Map<string, string[]>();
  for (const [a, bs] of needs(items)) for (const b of bs) back.set(b, [...(back.get(b) ?? []), a]);
  return back;
}

export function closure(items: DepItem[], ids: Iterable<string>): string[] {
  return walk(needs(items), ids);
}

export function dependents(items: DepItem[], ids: Iterable<string>): string[] {
  return walk(neededBy(items), ids);
}

export function refusals(all: DepItem[], ids: Iterable<string>): [string, string[]][] {
  const items = all.filter((it) => pending(it.rec));
  const chosen = new Set(ids);
  const out: [string, string[]][] = [];
  for (const it of items) {
    const b = it.rec;
    if (!chosen.has(b.id) || !removing(b)) continue;
    const missing: string[] = [];
    for (const other of items) {
      const a = other.rec;
      if (chosen.has(a.id) || removing(a)) continue;
      const refs = new Set<string>();
      if (other.coll === "tiles") {
        refs.add(a.successor || "");
        const s = a.settings;
        if (s && typeof s === "object" && s.work) refs.add(String(s.work));
      }
      if (other.coll === "posts") refs.add(a.translation_of || "");
      if (other.coll === "works") refs.add(a.institution || "");
      let hit = refs.has(b.id);
      if (other.coll === "works" && it.coll === "researchers" && b.key) {
        hit = hit || authors(a).some(([k]) => k === b.key);
      }
      if (other.coll === "pages" && it.coll === "institutions" && b.key) {
        const ikey = a.data && typeof a.data === "object" ? String(a.data.institution || "").trim() : "";
        hit = hit || ikey === b.key;
      }
      if (it.coll === "files" && b.path) {
        const fpath = String(b.path || "").trim();
        if (other.coll === "works") hit = hit || String(a.pdf_path || "").trim() === fpath;
        else if (other.coll === "tiles") {
          const src = a.settings && typeof a.settings === "object" ? String(a.settings.src || "").trim() : "";
          hit = hit || src === fpath;
        } else if (other.coll === "institutions") {
          const logo = a.data && typeof a.data === "object" ? String(a.data.logo || "").trim() : "";
          hit = hit || logo === fpath || `/${logo.replace(/^\/+/, "")}` === fpath;
        } else if (other.coll === "profile") {
          const d = a.data && typeof a.data === "object" ? a.data : {};
          const ph = d.identity && typeof d.identity === "object" ? String(d.identity.photo || "").trim() : "";
          const vp = d.picks && typeof d.picks === "object" ? String(d.picks.vcard_photo || "").trim() : "";
          hit = hit || ph === fpath || vp === fpath;
        }
      }
      if (hit) missing.push(a.id);
    }
    if (missing.length) out.push([b.id, missing.sort()]);
  }
  return out.sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0));
}
