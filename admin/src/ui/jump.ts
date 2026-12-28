/**
 * Quick Jump index and matching (Admin overhaul, 2026-12-27): one search box reaches any
 * screen, Settings tab, quick action, or content item without hunting menus.
 */
import { href, hrefWithQuery } from "../route";
import { statusOf } from "../status";
import { editHref } from "../screens/Publish/ChangeRow";
import type { PageRec, PostRec, ResearcherRec, TileRec, WorkRec } from "../records";

export type JumpGroup = "Action" | "Section" | "Settings" | "Content";

export type JumpItem = {
  id: string;
  group: JumpGroup;
  title: string;
  detail: string;
  to: string;
  /** Lower-case search terms (matched alongside title and detail; never shown). */
  terms: string;
  status?: string;
};

const SETTINGS_ITEMS: JumpItem[] = [
  { id: "set/identity", group: "Settings", title: "Settings · Identity", detail: "Name, job, contact list, vCard, dated roles", to: href("settings"),
    terms: "settings identity contacts name job title affiliation email phone fax address floor room unit link vcard photo dated role" },
  { id: "set/schedule", group: "Settings", title: "Settings · Schedule", detail: "Based in, planned moves, working hours, away", to: href("settings", "schedule"),
    terms: "settings schedule profile based in city zone move working hours away holiday cv qs rankings" },
  { id: "set/site", group: "Settings", title: "Settings · Site", detail: "Search description, exhibition, redirects", to: href("settings", "site"),
    terms: "settings site search description exhibition" },
  { id: "set/redirects", group: "Settings", title: "Settings · Redirects", detail: "Old addresses that send visitors to a new address", to: href("settings", "redirects"),
    terms: "settings redirects old address move 301 302" },
  { id: "set/topics", group: "Settings", title: "Settings · Topics", detail: "Topics that Works filters show first", to: href("settings", "topics"),
    terms: "settings topics filter works subject tag" },
  { id: "set/languages", group: "Settings", title: "Settings · Languages", detail: "Burmese site switch (English only)", to: href("settings", "languages"),
    terms: "settings languages burmese english" },
  { id: "set/ducks", group: "Settings", title: "Settings · Ducks", detail: "Name tile duck and weather rules", to: href("settings", "ducks"),
    terms: "settings tiles ducks name tile holiday birthday aurora weather special rare" },
  { id: "set/ielts", group: "Settings", title: "Settings · IELTS", detail: "IELTS sittings for the IELTS tile", to: href("settings", "ielts"),
    terms: "settings tiles ielts exam score sitting" },
  { id: "set/github", group: "Settings", title: "Settings · GitHub", detail: "Repositories for the GitHub tile", to: href("settings", "github"),
    terms: "settings tiles github repositories repos code" },
];

/** Static destinations: actions, screens, and Settings sections with plain keywords. */
export function staticJumpItems(pendingCount: number): JumpItem[] {
  const publishAction: JumpItem = {
    id: "act/publish",
    group: "Action",
    title: pendingCount > 0 ? `Publish (${pendingCount.toLocaleString("en-US")})` : "Publish",
    detail: pendingCount > 0 ? "Review and publish waiting changes" : "Open changes and release history",
    to: href("publish"),
    terms: "publish deploy release ship push beta main history roll back",
  };
  const actions: JumpItem[] = [
    publishAction,
    { id: "act/new-post", group: "Action", title: "New post", detail: "Start an essay or note", to: href("posts", "new"), terms: "create write blog essay note" },
    { id: "act/new-work", group: "Action", title: "New work", detail: "Add a paper, talk or poster", to: href("works", "new"), terms: "create paper doi pubmed poster talk report" },
    { id: "act/new-tile", group: "Action", title: "New tile", detail: "Place a tile on the board", to: "#/home?add=1", terms: "add board home widget" },
    { id: "act/upload", group: "Action", title: "Upload file", detail: "Add an image or PDF in Media", to: href("media"), terms: "image pdf file media upload" },
  ];

  const screens: JumpItem[] = [
    { id: "scr/station", group: "Section", title: "Station", detail: "Changes, warnings, backups, health", to: href("station"), terms: "home dashboard overview warnings health backup" },
    { id: "scr/home", group: "Section", title: "Board", detail: "Desktop and phone home tiles", to: href("home"), terms: "home tiles desktop phone coming up auto colour" },
    { id: "scr/posts", group: "Section", title: "Posts", detail: "Essays and notes", to: href("posts"), terms: "writing blog essays notes" },
    { id: "scr/works", group: "Section", title: "Works", detail: "Papers, talks, posters, reports", to: href("works"), terms: "papers publications citations doi pubmed" },
    { id: "scr/pages", group: "Section", title: "Pages", detail: "About, Blood, Credits, documents", to: href("pages"), terms: "about blood credits timeline protected document" },
    { id: "scr/cv", group: "Section", title: "CV", detail: "Jobs, education, grants, awards", to: href("cv"), terms: "resume jobs education experience awards service" },
    { id: "scr/people", group: "Section", title: "People", detail: "Authors and institutions", to: href("people"), terms: "authors coauthors orcid institutions logos" },
    { id: "scr/media", group: "Section", title: "Media", detail: "Images and PDF files", to: href("media"), terms: "files images photos pdf documents" },
    { id: "scr/history", group: "Section", title: "Release history", detail: "Past releases and roll back", to: hrefWithQuery("publish", { view: "history" }), terms: "history roll back releases beta main" },
    { id: "scr/text", group: "Section", title: "Advanced", detail: "Edit raw YAML and Markdown", to: href("text"), terms: "yaml markdown raw source" },
  ];

  return [...actions, ...screens, ...SETTINGS_ITEMS];
}

export type JumpContent = {
  posts?: PostRec[];
  works?: WorkRec[];
  pages?: PageRec[];
  tiles?: TileRec[];
  people?: ResearcherRec[];
};

const tileTitle = (t: TileRec): string => {
  const s = (t.settings ?? {}) as Record<string, unknown>;
  const label = typeof s.label === "string" && s.label.trim() ? s.label.trim() : "";
  return label ? `${label} (${t.type})` : t.type;
};

/** Convert cached content lists into JumpItem entries. */
export function contentJumpItems(c: JumpContent): JumpItem[] {
  const out: JumpItem[] = [];
  for (const r of c.posts ?? []) {
    const st = statusOf(r);
    out.push({
      id: `posts/${r.id}`,
      group: "Content",
      title: r.title || r.url || r.id,
      detail: `Post · ${r.url || ""}`,
      to: editHref("posts", r.id),
      terms: `post ${r.short_title ?? ""} ${r.url ?? ""} ${r.lang ?? ""}`.toLowerCase(),
      status: st === "Live" ? undefined : st,
    });
  }
  for (const r of c.works ?? []) {
    const st = statusOf(r);
    out.push({
      id: `works/${r.id}`,
      group: "Content",
      title: r.short_title || r.title || r.id,
      detail: `Work · ${r.type || "work"}${r.doi ? ` · ${r.doi}` : ""}`,
      to: editHref("works", r.id),
      terms: `work ${r.title ?? ""} ${r.short_title ?? ""} ${r.doi ?? ""} ${r.type ?? ""}`.toLowerCase(),
      status: st === "Live" ? undefined : st,
    });
  }
  for (const r of c.pages ?? []) {
    const st = statusOf(r);
    out.push({
      id: `pages/${r.id}`,
      group: "Content",
      title: r.title || r.url || r.id,
      detail: `Page · ${r.url || ""}`,
      to: editHref("pages", r.id),
      terms: `page ${r.url ?? ""}`.toLowerCase(),
      status: st === "Live" ? undefined : st,
    });
  }
  for (const r of c.tiles ?? []) {
    const st = statusOf(r);
    const board = r.layout_name === "phone" ? "phone board" : "desktop board";
    out.push({
      id: `tiles/${r.id}`,
      group: "Content",
      title: tileTitle(r),
      detail: `Tile · ${board}`,
      to: editHref("tiles", r.id),
      terms: `tile ${r.type} ${board}`.toLowerCase(),
      status: st === "Live" ? undefined : st,
    });
  }
  for (const r of c.people ?? []) {
    const st = statusOf(r);
    out.push({
      id: `researchers/${r.id}`,
      group: "Content",
      title: r.name || r.key || r.id,
      detail: `Person · ${r.key || ""}`,
      to: editHref("researchers", r.id),
      terms: `person author ${r.key ?? ""}`.toLowerCase(),
      status: st === "Live" ? undefined : st,
    });
  }
  return out;
}

const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Filter and rank JumpItems: all words must match in any order; title matches rank first. */
export function matchJump(items: JumpItem[], query: string, limit = 16): JumpItem[] {
  const q = norm(query).trim();
  if (!q) {
    // Empty query: show actions + main sections + changed content first (most useful landing set).
    const changed = items.filter((it) => it.group === "Content" && it.status);
    const base = items.filter((it) => it.group === "Action" || it.group === "Section");
    return [...base.slice(0, 5), ...changed.slice(0, 4), ...base.slice(5)].slice(0, limit);
  }
  const tokens = q.split(/\s+/).filter(Boolean);
  const scored: { item: JumpItem; score: number }[] = [];
  for (const item of items) {
    const titleN = norm(item.title);
    const detailN = norm(item.detail);
    const hay = `${titleN} ${detailN} ${norm(item.terms)}`;
    if (!tokens.every((t) => hay.includes(t))) continue;
    let score = 0;
    if (titleN === q) score += 100;
    else if (titleN.startsWith(q)) score += 60;
    else if (tokens.every((t) => titleN.includes(t))) score += 40;
    if (item.group === "Action") score += 12;
    else if (item.group === "Settings") score += 10;
    else if (item.group === "Section") score += 8;
    else if (item.status) score += 6;
    scored.push({ item, score });
  }
  scored.sort((a, b) => b.score - a.score || a.item.title.localeCompare(b.item.title));
  return scored.slice(0, limit).map((s) => s.item);
}
