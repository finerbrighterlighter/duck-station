/**
 * The five tiles ported from hugo_between (plan docs/plans/done/2026-12-05-hugo-tiles.md H13-H20):
 * Authorship, Citations by year (CiteYears), IELTS (Ielts), GitHub and Collaborators (Collab).
 *
 * Pure module: a model function per tile (the numbers) and an HTML function per tile (the markup,
 * every outside text escaped). The .astro components and the admin board look-alike (TileView.tsx)
 * both call the HTML functions, so the board draws exactly what the site builds. No browser script:
 * every chart is drawn at build time, as HTML and CSS boxes placed by percent (they scale with the
 * tile, and the text stays text). Each drawing is aria-hidden; a visually hidden sibling carries
 * the numbers (a sentence or a table).
 *
 * The tile CSS lives in components/tiles/inline/<Type>.css and goes into the page only where the
 * tile is drawn (InlineCss.astro), so a home page without these tiles carries none of it.
 */
import { t, type LangRef } from "../i18n/catalog";
import { affiliationsOf, personOf, type AuthorEntry } from "./people";
import type { GithubFeed, GithubRepo, OpenalexFeed } from "./build-feeds";
import { MONTHS_SHORT } from "./dates";

export const esc = (s: unknown) =>
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const num = (n: number) => n.toLocaleString("en-US");
const pct = (n: number, of: number) => (of > 0 ? Math.round((1000 * n) / of) / 10 : 0);
const MONTHS = MONTHS_SHORT;
/** "3 Dec 2026" (UTC) from an ISO date or time; "" when it is not a date. */
export function shortDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
/** "a, b and c" */
export function andList(items: string[], and = "and"): string {
  if (items.length < 2) return items.join("");
  return `${items.slice(0, -1).join(", ")} ${and} ${items[items.length - 1]}`;
}
/** The label line: a link (the whole tile, a.stretch) when `href` is set, else plain. */
function labelHtml(label: string, href = "", sr = "", external = false): string {
  const inner = `${esc(label)}${sr ? `<span class="sr-only">${esc(sr)}</span>` : ""}`;
  return href ? `<a class="stretch k" href="${esc(href)}"${external ? ' rel="noopener"' : ""}>${inner}</a>` : `<span class="k">${inner}</span>`;
}

type WorkLike = { authors?: AuthorEntry[]; type?: string; subtype?: string };
type PersonLike = { key: string; self?: boolean; affiliations?: unknown[] };

// ------------------------------------------------------------------ Authorship (H16)

export interface AuthorshipModel { works: number; first: number; middle: number; last: number; corr: number; showCorr: boolean }

/**
 * Where the owner (the author entry with `highlight`) stands in each work's author list. A sole
 * author is first only (Hugo rule: one name claims no last-author seniority). Corresponding is a
 * role, not a place: counted apart, and shown only when some work on the site has the flag.
 */
export function authorshipModel(works: WorkLike[]): AuthorshipModel {
  const m: AuthorshipModel = { works: 0, first: 0, middle: 0, last: 0, corr: 0, showCorr: false };
  for (const w of works) {
    const authors = w.authors ?? [];
    if (authors.some((a) => (a as any)?.corresponding)) m.showCorr = true;
    const i = authors.findIndex((a) => a?.highlight);
    if (i < 0) continue;
    m.works += 1;
    if (i === 0) m.first += 1;
    else if (i === authors.length - 1) m.last += 1;
    else m.middle += 1;
    if ((authors[i] as any).corresponding) m.corr += 1;
  }
  return m;
}

export function authorshipHtml(m: AuthorshipModel, o: { label: string; href?: string; size: string; lang?: LangRef }): string {
  const lang = o.lang ?? "en";
  const rows: [string, number][] = [[t(lang, "au.first"), m.first], [t(lang, "au.middle"), m.middle], [t(lang, "au.last"), m.last]];
  if (m.showCorr) rows.push([t(lang, "au.corr"), m.corr]);
  const big = o.size === "large";
  const sr = t(lang, "au.sr", { n: m.works, list: rows.map(([l, n]) => `${l.toLowerCase()} ${n}`).join(", ") });
  if (!m.works) return `${labelHtml(o.label, o.href)}<span class="au-none">${esc(t(lang, "au.none"))}</span>`;
  const bars = rows.map(([l, n]) =>
    `<span class="au-r"><span class="au-l">${esc(l)}</span><span class="au-b"><i style="width:${pct(n, m.works)}%"></i></span><span class="au-n">${n}${big ? `<small> ${pct(n, m.works).toFixed(0)}%</small>` : ""}</span></span>`).join("");
  return `${labelHtml(o.label, o.href, `. ${sr}`)}<span class="au" aria-hidden="true">${bars}</span>` +
    `<span class="status au-sub" aria-hidden="true">${esc(t(lang, m.works === 1 ? "au.of_one" : "au.of_other", { n: m.works }))}</span>`;
}

// ------------------------------------------------------------------ Citations by year (H17)

export interface CiteYearsModel { years: { year: number; count: number; now: boolean }[]; total: number; peak: number }

/** The newest `span` years of openalex.json `years_all` (citing-year bins; "all" = every year). */
export function citeYearsModel(feed: Pick<OpenalexFeed, "years_all"> | null | undefined, span: string | number, nowYear: number): CiteYearsModel {
  const all = (feed?.years_all ?? []).filter((y) => Number.isFinite(y?.year)).map((y) => ({ year: Number(y.year), count: Math.max(0, Number(y.count) || 0) }));
  all.sort((a, b) => a.year - b.year);
  // a year after this one (a citing work dated ahead) joins this year's column
  const merged: { year: number; count: number }[] = [];
  for (const y of all) {
    const year = Math.min(y.year, nowYear);
    const last = merged[merged.length - 1];
    if (last && last.year === year) last.count += y.count;
    else merged.push({ year, count: y.count });
  }
  const n = span === "all" ? merged.length : Math.max(1, Number(span) || 8);
  const years = merged.slice(-n).map((y) => ({ ...y, now: y.year === nowYear }));
  return { years, total: years.reduce((s, y) => s + y.count, 0), peak: Math.max(1, ...years.map((y) => y.count)) };
}

export function citeYearsHtml(m: CiteYearsModel, o: { label: string; href?: string; external?: boolean; dest?: string; lang?: LangRef }): string {
  const lang = o.lang ?? "en";
  if (!m.years.length || !m.total) return `${labelHtml(o.label, o.href, o.dest ? `. ${t(lang, "cited.open", { dest: o.dest })}` : "", o.external)}<span class="cy-none">${esc(t(lang, "cited.none"))}</span>`;
  const cols = m.years.map((y) =>
    `<li class="${y.now ? "now" : ""}${y.count ? "" : " zero"}" style="--h:${Math.round((100 * y.count) / m.peak)}"><span class="cy-p"><span class="cy-n">${num(y.count)}</span><i></i></span><span class="cy-y">${y.year}</span></li>`).join("");
  const nowY = m.years.find((y) => y.now);
  const table = `<table class="sr-only"><caption>${esc(t(lang, "cy.caption"))}</caption><tr><th scope="col">${esc(t(lang, "cy.year"))}</th><th scope="col">${esc(t(lang, "cy.citations"))}</th></tr>` +
    m.years.map((y) => `<tr><td>${y.year}${y.now ? ` (${esc(t(lang, "cy.so_far"))})` : ""}</td><td>${y.count}</td></tr>`).join("") + "</table>";
  return `${labelHtml(o.label, o.href, o.dest ? `. ${t(lang, "cited.open", { dest: o.dest })}` : "", o.external)}<ol class="cy" aria-hidden="true">${cols}</ol>` +
    (nowY ? `<span class="status cy-sub" aria-hidden="true">${esc(t(lang, "cy.sub", { year: nowY.year }))}</span>` : "") + table;
}

// ------------------------------------------------------------------ IELTS (H18)

export const SKILLS = ["listening", "reading", "writing", "speaking", "overall"] as const;
export type Sitting = { date: string; retake?: string } & Partial<Record<(typeof SKILLS)[number], number | string>>;
export interface IeltsRow {
  skill: string; q1: number; med: number; q3: number; lo: number; hi: number;
  points: { v: number; date: string; last: boolean; retake: boolean; stack: number; of: number }[];
}

/** The median of sorted numbers (Hugo stat-median.html). */
export function median(sorted: number[]): number {
  const n = sorted.length;
  if (!n) return 0;
  return n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
}

/**
 * Five-number summary per skill, Tukey's hinges (the medians of the lower and upper halves; one
 * sitting collapses the box to its median) and whiskers at the furthest points within 1.5 IQR,
 * as hugo_between ielts-plot.html. A One Skill Retake measures one skill: it counts for that skill
 * and for Overall (which is recomputed), never for the carried-over skills.
 */
export function ieltsModel(sittings: Sitting[] | null | undefined): IeltsRow[] {
  const ok = (sittings ?? []).filter((s) => s && /^\d{4}-\d{2}-\d{2}/.test(String(s.date ?? ""))).slice()
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  if (!ok.length) return [];
  return SKILLS.map((skill) => {
    const pts = ok.filter((s) => !s.retake || s.retake === skill || skill === "overall")
      .filter((s) => s[skill] !== "" && s[skill] !== null && s[skill] !== undefined)
      .map((s) => ({ v: Number(s[skill]), date: String(s.date), retake: Boolean(s.retake) }))
      .filter((p) => Number.isFinite(p.v));
    const sorted = pts.map((p) => p.v).sort((a, b) => a - b);
    const med = median(sorted);
    const half = Math.floor(sorted.length / 2);
    const q1 = sorted.length >= 2 ? median(sorted.slice(0, half)) : med;
    const q3 = sorted.length >= 2 ? median(sorted.slice(sorted.length - half)) : med;
    const iqr = q3 - q1;
    let lo = med, hi = med;
    for (const v of sorted) if (v >= q1 - 1.5 * iqr && v <= q3 + 1.5 * iqr) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    const seen = new Map<number, number>();
    const stackOf = pts.map((p) => { const k = seen.get(p.v) ?? 0; seen.set(p.v, k + 1); return k; });
    const points = pts.map((p, i) => ({ ...p, last: i === pts.length - 1, stack: stackOf[i], of: seen.get(p.v)! }));
    return { skill, q1, med, q3, lo, hi, points };
  }).filter((r) => r.points.length);
}

const x9 = (v: number) => `${Math.round((v / 9) * 1000) / 10}%`;

export function ieltsHtml(rows: IeltsRow[], o: { label: string; lang?: LangRef }): string {
  const lang = o.lang ?? "en";
  if (!rows.length) return `${labelHtml(o.label)}<span class="ie-none">${esc(t(lang, "ie.none"))}</span>`;
  const name = (s: string) => t(lang, `ie.${s}` as any);
  const body = rows.map((r) => {
    const dots = r.points.map((p) => `<b class="${p.retake ? "rt" : p.last ? "ls" : ""}" style="left:${x9(p.v)};--o:${p.stack - (p.of - 1) / 2}"></b>`).join("");
    return `<span class="ie-r"><span class="ie-l">${esc(name(r.skill))}</span><span class="ie-t">` +
      (r.hi > r.lo ? `<i class="ie-w" style="left:${x9(r.lo)};width:${x9(r.hi - r.lo)}"></i>` : "") +
      (r.q3 > r.q1 ? `<i class="ie-x" style="left:${x9(r.q1)};width:${x9(r.q3 - r.q1)}"></i>` : "") +
      `<i class="ie-m" style="left:${x9(r.med)}"></i>${dots}</span></span>`;
  }).join("");
  const axis = `<span class="ie-r ie-a"><span class="ie-l"></span><span class="ie-t">${[0, 3, 6, 9].map((b) => `<span style="left:${x9(b)}">${b}</span>`).join("")}</span></span>`;
  const table = `<table class="sr-only"><caption>${esc(t(lang, "ie.caption"))}</caption><tr><th scope="col">${esc(t(lang, "ie.skill"))}</th><th scope="col">${esc(t(lang, "ie.median"))}</th><th scope="col">${esc(t(lang, "ie.range"))}</th><th scope="col">${esc(t(lang, "ie.latest"))}</th></tr>` +
    rows.map((r) => { const last = r.points[r.points.length - 1]; return `<tr><th scope="row">${esc(name(r.skill))}</th><td>${r.med}</td><td>${Math.min(...r.points.map((p) => p.v))}–${Math.max(...r.points.map((p) => p.v))}</td><td>${last ? `${last.v} (${shortDate(last.date)})` : ""}</td></tr>`; }).join("") + "</table>";
  return `${labelHtml(o.label)}<span class="ie" aria-hidden="true">${body}${axis}</span>${table}`;
}

// ------------------------------------------------------------------ GitHub (H19)

export type GithubGroup = { label?: string; owner?: string; repos?: { label?: string; name?: string }[] };
export interface GhCard { key: string; name: string; url: string; description: string; meta: string; known: boolean }

const ghUrl = (key: string) => `https://github.com/${key.split("/").map(encodeURIComponent).join("/")}`;
const REPO_KEY = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/;

/** The repos of settings.data.github_repository.groups, in order, as "owner/name" with their labels. */
export function groupRepos(groups: GithubGroup[] | null | undefined): { key: string; label: string; group: string }[] {
  const out: { key: string; label: string; group: string }[] = [];
  for (const g of groups ?? []) for (const r of g?.repos ?? []) {
    const key = `${g.owner ?? ""}/${r?.name ?? ""}`;
    if (REPO_KEY.test(key) && !out.some((x) => x.key.toLowerCase() === key.toLowerCase())) out.push({ key, label: String(r.label || r.name), group: String(g.label ?? "") });
  }
  return out;
}

/**
 * The public list file /data/github-list.json: every Settings repo as "owner/name", in order.
 * The feeds collector on oslo (github_cache.py) reads it and fetches only these repos for owners
 * outside its own accounts (owner decision 2026-12-05: third-party repos only when listed).
 */
export function githubList(groups: GithubGroup[] | null | undefined): { repos: string[] } {
  return { repos: groupRepos(groups).map((r) => r.key) };
}

function findRepo(feed: GithubFeed | null | undefined, key: string): GithubRepo | undefined {
  if (!feed) return undefined;
  return feed.repos[key] ?? Object.entries(feed.repos).find(([k]) => k.toLowerCase() === key.toLowerCase())?.[1];
}

/** One repo as a card: name, description, "Python · 2 stars · pushed 3 Dec 2026". Unknown repo: label and link only. */
export function ghCard(feed: GithubFeed | null | undefined, key: string, label = "", by: "pushed" | "created" = "pushed", lang: LangRef = "en"): GhCard {
  const r = findRepo(feed, key);
  if (!r) return { key, name: label || key.split("/")[1] || key, url: ghUrl(key), description: "", meta: "", known: false };
  const when = shortDate(by === "created" ? r.created_at : r.pushed_at);
  const meta = [r.language, t(lang, r.stars === 1 ? "gh.star_one" : "gh.star_other", { n: r.stars }), when && t(lang, by === "created" ? "gh.created" : "gh.pushed", { date: when })].filter(Boolean).join(" · ");
  return { key, name: label || r.name, url: r.url || ghUrl(key), description: r.description, meta, known: true };
}

export interface GithubModel {
  show: "featured" | "list" | "latest" | "activity";
  cards: GhCard[];
  weeks: { week: string; pushes: number }[];
  total: number;
  /** Settings repos the feed does not know (the build warns) */
  unknown: string[];
  profile: string;
}

export function githubModel(feed: GithubFeed | null | undefined, groups: GithubGroup[] | null | undefined,
  o: { show: string; repo?: string; latestBy?: string; count: number; lang?: LangRef }): GithubModel {
  const lang = o.lang ?? "en";
  const listed = groupRepos(groups);
  const unknown = feed ? listed.filter((r) => !findRepo(feed, r.key)).map((r) => r.key) : [];
  const show = (["featured", "list", "latest", "activity"].includes(o.show) ? o.show : "featured") as GithubModel["show"];
  const by = o.latestBy === "created" ? "created" : "pushed";
  let cards: GhCard[] = [];
  if (show === "featured") {
    const key = REPO_KEY.test(String(o.repo ?? "").trim()) ? String(o.repo).trim() : listed[0]?.key;
    const label = listed.find((r) => r.key.toLowerCase() === String(key).toLowerCase())?.label ?? "";
    if (key) cards = [ghCard(feed, key, key === String(o.repo ?? "").trim() ? "" : label, "pushed", lang)];
  } else if (show === "list") {
    cards = listed.slice(0, Math.max(1, o.count)).map((r) => ghCard(feed, r.key, r.label, "pushed", lang));
  } else if (show === "latest") {
    const key = feed?.latest?.[by];
    if (key) cards = [ghCard(feed, key, "", by, lang)];
  }
  const weeks = feed?.activity?.weeks ?? [];
  const first = feed?.accounts?.[0] ?? listed[0]?.key.split("/")[0] ?? "";
  return { show, cards, weeks, total: weeks.reduce((s, w) => s + (Number(w.pushes) || 0), 0), unknown, profile: first ? `https://github.com/${encodeURIComponent(first)}` : "https://github.com/" };
}

export function githubHtml(m: GithubModel, o: { label: string; size: string; lang?: LangRef }): string {
  const lang = o.lang ?? "en";
  if (m.show === "activity") {
    if (!m.weeks.length) return `${labelHtml(o.label, m.profile, "", true)}<span class="gh-none">${esc(t(lang, "gh.none"))}</span>`;
    const peak = Math.max(1, ...m.weeks.map((w) => w.pushes));
    const bars = m.weeks.map((w) => `<li style="--h:${Math.round((100 * w.pushes) / peak)}"${w.pushes ? "" : ' class="zero"'}></li>`).join("");
    const sum = t(lang, m.total === 1 ? "gh.pushes_one" : "gh.pushes_other", { n: m.total, w: m.weeks.length });
    return `${labelHtml(o.label, m.profile, `. ${sum}`, true)}<ol class="gh-w" aria-hidden="true">${bars}</ol><span class="status gh-m" aria-hidden="true">${esc(sum)}</span>`;
  }
  if (!m.cards.length) return `${labelHtml(o.label, m.profile, "", true)}<span class="gh-none">${esc(t(lang, "gh.none"))}</span>`;
  if (m.show === "list") {
    const items = m.cards.map((c) => `<li><a href="${esc(c.url)}" rel="noopener"><span class="gh-n">${esc(c.name)}</span>${c.meta ? `<span class="gh-m">${esc(c.meta.replace(/ · (pushed|created) .*$/, ""))}</span>` : ""}</a></li>`).join("");
    return `${labelHtml(o.label)}<ul class="entries gh-l">${items}</ul>`;
  }
  const c = m.cards[0];
  const desc = c.description && o.size !== "small" ? `<span class="gh-d">${esc(c.description)}</span>` : "";
  return `<span class="k">${esc(o.label)}</span><a class="stretch gh-name" href="${esc(c.url)}" rel="noopener">${esc(c.name)}</a>${desc}` +
    (c.meta ? `<span class="status gh-m">${esc(c.meta)}</span>` : "");
}

// ------------------------------------------------------------------ Collaborators (H20)

/** Country names as the affiliation texts end, written out (Hugo collab-summary.html `expand`). */
const EXPAND: Record<string, string> = { UK: "the United Kingdom", USA: "the United States", US: "the United States", UAE: "the United Arab Emirates" };
export function countryOf(text: string): string {
  const last = String(text ?? "").split(",").pop()!.trim();
  return EXPAND[last] ?? last;
}

const ORG_WORDS = ["University", "Hospital", "Academy", "Institute", "College", "Unit"];
/** The organisation in an affiliation text: the first part that names one (Hugo's keywords: University,
 *  Hospital, Academy, Institute, College, Unit), else "" (the text names no institution, as in Hugo). */
export function orgOf(text: string): string {
  const parts = String(text ?? "").split(",").map((p) => p.trim()).filter(Boolean);
  return parts.find((p) => ORG_WORDS.some((w) => p.includes(w))) ?? "";
}

export interface CollabModel { people: number; institutions: number; countries: number; top: string[] }

/**
 * Co-authors (each researcher once, not the owner), the institutions they are named with on the
 * works (distinct organisation names of the chosen affiliation texts, Hugo's rule), and their countries (the last part of the affiliation text), ranked by
 * how many co-authors are there (a person counts once per country), as hugo_between.
 */
export function collabModel(works: WorkLike[], researchers: PersonLike[]): CollabModel {
  const byKey = new Map(researchers.map((r) => [r.key, r]));
  const people = new Set<string>();
  const insts = new Set<string>();
  const perCountry = new Map<string, Set<string>>();
  for (const w of works) for (const a of w.authors ?? []) {
    const key = personOf(a);
    const r = byKey.get(key);
    if (!key || a.highlight || r?.self) continue;
    people.add(key);
    const affs = affiliationsOf(r as any);
    const chosen = "person" in a && a.person !== undefined ? (a.affiliations ?? []).map(String) : affs.map((x) => x.key);
    for (const k of chosen) {
      const aff = affs.find((x) => x.key === k);
      if (!aff) continue;
      const c = countryOf(aff.text);
      const org = orgOf(aff.text);
      if (org) insts.add(org.toLowerCase());
      if (c) (perCountry.get(c) ?? perCountry.set(c, new Set()).get(c)!).add(key);
    }
  }
  const ranked = [...perCountry.entries()].sort((a, b) => b[1].size - a[1].size || a[0].localeCompare(b[0])).map(([c]) => c);
  return { people: people.size, institutions: insts.size, countries: perCountry.size, top: ranked.slice(0, 3) };
}

export function collabHtml(m: CollabModel, o: { label: string; href?: string; size: string; lang?: LangRef }): string {
  const lang = o.lang ?? "en";
  const stats: [number, string][] = [
    [m.people, t(lang, m.people === 1 ? "co.people_one" : "co.people_other")],
    [m.institutions, t(lang, m.institutions === 1 ? "co.inst_one" : "co.inst_other")],
    [m.countries, t(lang, m.countries === 1 ? "co.country_one" : "co.country_other")],
  ];
  const top = m.top.length ? t(lang, "co.top", { list: andList(m.top, t(lang, "co.and")) }) : "";
  const sr = `${stats.map(([n, l]) => `${n} ${l}`).join(", ")}${top ? `. ${top}` : ""}`;
  return `${labelHtml(o.label, o.href, `. ${sr}`)}<span class="co" aria-hidden="true">${stats.map(([n, l]) => `<span class="co-s"><span class="co-n">${num(n)}</span><span class="co-l">${esc(l)}</span></span>`).join("")}</span>` +
    (top && o.size !== "small" ? `<span class="status co-top" aria-hidden="true">${esc(top)}</span>` : "");
}
