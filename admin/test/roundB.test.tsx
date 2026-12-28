// @pb
/**
 * Admin upgrade Round B (docs/plans/done/2026-12-03-admin-upgrade.md) against the throwaway
 * PocketBase: the Station dashboard, list search / filters / sort in the hash, Burmese
 * twins as pairs, Duplicate, the History panel (diff, restore through the normal save and
 * its conflict check) and the Publish history (rollback confirm calls the endpoint).
 * The endpoints themselves run end to end in roundB-endpoint.test.ts.
 */
import PocketBase, { BaseAuthStore } from "pocketbase";
import { cleanup, render, screen, waitFor, within } from "@testing-library/preact";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, inject, test, vi } from "vitest";
import { asker } from "../src/ui/ask";
import { createDraft, save } from "../src/data";
import { narrow } from "../src/records";
import { duplicatePost, duplicateTile, duplicateWork, copyUrl } from "../src/duplicate";
import { versionDiff, restoreFields } from "../src/history";
import { filterPosts, filterWorks, pairTwins } from "../src/lists";
import { login, pb } from "../src/pb";
import { parseHash } from "../src/route";
import PostsScreen from "../src/screens/Posts";
import { PostsList } from "../src/screens/Posts/PostsList";
import { PublishHistory, changesLost, checksSummary } from "../src/screens/Publish/History";
import { Station } from "../src/screens/Station/Station";
import { stationWarnings } from "../src/screens/Station/warnings";
import { backupWarnings } from "../src/station";
import { EDITOR, SUPERUSER } from "./creds";
import { onLayout } from "@site/lib/tiles";

const su = new PocketBase(inject("pbUrl"), new BaseAuthStore());
let n = 0;
const uniq = (p: string) => `${p}${Date.now().toString(36)}${n++}`;
const postRoute = (...params: string[]) => ({ screen: "posts" as const, params });

beforeAll(async () => {
  // jsdom's File / FormData do not reach Node's fetch as multipart (as posts.test.tsx)
  const nodeForm = (await new Response(new URLSearchParams()).formData()).constructor as typeof FormData;
  const { Blob: NodeBlob, File: NodeFile } = await import("node:buffer");
  Object.assign(globalThis, { FormData: nodeForm, Blob: NodeBlob, File: NodeFile });
  await su.collection("_superusers").authWithPassword(SUPERUSER.email, SUPERUSER.password);
});
beforeEach(async () => {
  localStorage.clear();
  if (!pb.authStore.isValid) await login(EDITOR.email, EDITOR.password);
});
afterEach(() => { cleanup(); location.hash = ""; vi.restoreAllMocks(); });

const rec = (o: Record<string, unknown>) => ({ id: uniq("r"), collectionId: "", collectionName: "", ...o }) as any;

// ------------------------------------------------------------------ Station

describe("Station dashboard", () => {
  test("shows the greeting, pending changes as links, warnings and quick actions", async () => {
    const t = uniq("station-post");
    const post = await createDraft("posts", { title: t, url: `/posts/${t}/`, kind: "essay", lang: "en" });
    const wt = uniq("Station work");
    const work = await createDraft("works", { type: "journal", title: wt, url: `/works/journal/${uniq("st")}/` });
    render(<Station />);
    expect(screen.getByRole("img", { name: "The duck is in" })).toBeTruthy();
    const link = await screen.findByRole("link", { name: new RegExp(`Post: /posts/${t}/`) });
    expect(link.getAttribute("href")).toBe(`#/posts/${post.id}`);
    const warn = await screen.findByRole("link", { name: new RegExp(`${wt}: no DOI yet`) });
    expect(screen.getByRole("link", { name: new RegExp(`${wt}: no PMID`) })).toBeTruthy();
    expect(warn.getAttribute("href")).toBe(`#/works/${work.id}`);
    // the test PocketBase has no backup log (HTB_PUBLISH_ROOT is an empty folder)
    expect(await screen.findByText(/No backup log\. Check the backup job/)).toBeTruthy();
    // Q2: quick actions are "create" tasks only
    for (const name of ["New post", "New work", "New tile", "Upload file"]) expect(screen.getByRole("link", { name })).toBeTruthy();
    expect(screen.getByRole("link", { name: /^Review and publish \(\d+\)$/ }).getAttribute("href")).toBe("#/publish");
  });

  test("warnings: a failed backup, an old backup, a failed last publish", () => {
    const now = new Date("2026-12-10T00:00:00Z");
    const failed = backupWarnings({ found: true, lines: ["2026-12-09T03:00:00+07:00\ta.zip\t100\tfail:upload"] }, now);
    expect(failed[0]).toMatch(/^The last backup failed \(step: upload\) on \d+ Dec 2026/);
    expect(failed[1]).toBe("No backup worked.");
    expect(backupWarnings({ found: true, lines: ["2026-12-01T03:00:00+07:00\ta.zip\t100\tok"] }, now)[0]).toMatch(/^No backup worked since 1 Dec 2026/);
    expect(backupWarnings({ found: true, lines: ["2026-12-09T03:00:00+07:00\ta.zip\t100\tok"] }, now)).toEqual([]);
    const w = stationWarnings({
      works: [], tiles: [], researchers: [], now,
      info: { backup: { found: true, lines: ["2026-12-09T03:00:00+07:00\ta.zip\t100\tok"] }, releases: [], current: "", publish: null },
      publish: rec({ finished: "2026-12-09 00:00:00.000Z", ok: false, checks: { layout: ["Works tile overflows at 390 px"] } }),
    });
    expect(w).toEqual([expect.objectContaining({ group: "Last release", text: expect.stringContaining("layout: Works tile overflows") })]);
  });
});

// ------------------------------------------------------------------ lists

describe("lists: search, filter, sort", () => {
  const posts = [
    rec({ title: "Dengue in Bangkok", body: "Aedes and rain", kind: "essay", lang: "en", date: "2024-03-01 00:00:00.000Z", updated: "2026-01-01", published: {}, pending: false }),
    rec({ title: "Bayes at the bedside", body: "priors", kind: "journal_club", lang: "en", date: "2025-03-01 00:00:00.000Z", updated: "2026-02-01", published: null }),
    rec({ title: "မြန်မာ", body: "rain", kind: "essay", lang: "mm", date: "2023-03-01 00:00:00.000Z", updated: "2025-01-01", published: {}, pending: true }),
  ];
  test("posts: every word must match; kind, language, year, status; sort", () => {
    expect(filterPosts(posts, { q: "rain" }).map((p) => p.title)).toEqual(["Dengue in Bangkok", "မြန်မာ"]);
    expect(filterPosts(posts, { q: "rain aedes" }).map((p) => p.title)).toEqual(["Dengue in Bangkok"]);
    expect(filterPosts(posts, { kind: "essay", lang: "mm" }).map((p) => p.title)).toEqual(["မြန်မာ"]);
    expect(filterPosts(posts, { year: "2025" }).map((p) => p.title)).toEqual(["Bayes at the bedside"]);
    expect(filterPosts(posts, { status: "Changed" }).map((p) => p.title)).toEqual(["မြန်မာ"]);
    expect(filterPosts(posts, { status: "New" }).map((p) => p.title)).toEqual(["Bayes at the bedside"]);
    expect(filterPosts(posts, {}).map((p) => p.title)).toEqual(["Bayes at the bedside", "Dengue in Bangkok", "မြန်မာ"]);
    expect(filterPosts(posts, { sort: "title" }).map((p) => p.title)[0]).toBe("Bayes at the bedside");
    expect(filterPosts(posts, { sort: "updated" }).map((p) => p.title)).toEqual(["Bayes at the bedside", "Dengue in Bangkok", "မြန်မာ"]);
  });

  test("works: abstract, venue and tags searched; type; has DOI / PMID", () => {
    const works = [
      rec({ type: "journal", title: "A", abstract: "cohort of dementia", venue: "BMJ Open", doi: "10.1/x", pmid: "", conditions: ["Stroke"], date: "2025-01-01" }),
      rec({ type: "conference", title: "B", abstract: "", venue: "ISPOR", doi: "", pmid: "123", date: "2024-01-01" }),
    ];
    expect(filterWorks(works, { q: "dementia" }).map((w) => w.title)).toEqual(["A"]);
    expect(filterWorks(works, { q: "ispor" }).map((w) => w.title)).toEqual(["B"]);
    expect(filterWorks(works, { q: "stroke" }).map((w) => w.title)).toEqual(["A"]);
    expect(filterWorks(works, { doi: "no" }).map((w) => w.title)).toEqual(["B"]);
    expect(filterWorks(works, { pmid: "yes", type: "conference" }).map((w) => w.title)).toEqual(["B"]);
    expect(filterWorks(works, { pmid: "yes", type: "journal" })).toEqual([]);
  });

  test("the filters go into the hash and come back after a reload", async () => {
    const tag = uniq("hashq");
    await createDraft("posts", { title: `Findme ${tag}`, url: `/posts/${tag}/`, kind: "tool", lang: "en", body: "x" });
    await createDraft("posts", { title: `Other ${uniq("o")}`, url: `/posts/${uniq("o")}/`, kind: "essay", lang: "en" });
    location.hash = "#/posts";
    const { unmount } = render(<PostsList route={parseHash(location.hash)} />);
    await screen.findByText(/of \d+ posts/);
    await userEvent.type(screen.getByLabelText("Search"), tag);
    expect(screen.queryByLabelText("Type")).toBeNull(); // the filters are folded
    await userEvent.click(screen.getByRole("button", { name: /^Filters \(0\)/ }));
    await userEvent.selectOptions(screen.getByLabelText("Type"), "tool");
    expect(screen.getByRole("button", { name: /^Filters \(1\)/ })).toBeTruthy();
    await userEvent.selectOptions(screen.getByLabelText("Sort"), "title");
    expect(parseHash(location.hash).query).toEqual({ q: tag, kind: "tool", sort: "title" });
    expect(screen.getAllByRole("link", { name: /Findme/ })).toHaveLength(1);
    expect(screen.getByText(/^1 of /)).toBeTruthy();
    unmount();

    // a reload: the route comes from the hash
    render(<PostsList route={parseHash(location.hash)} />);
    await screen.findByRole("link", { name: new RegExp(`Findme ${tag}`) });
    expect((screen.getByLabelText("Search") as HTMLInputElement).value).toBe(tag);
    expect((screen.getByLabelText("Type") as HTMLSelectElement).value).toBe("tool");
    expect(screen.getByText(/^1 of /)).toBeTruthy();
    // filters in use: the disclosure opens by itself after the reload
    await userEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(parseHash(location.hash).query).toEqual({ q: tag, sort: "title" });
  });
});

describe("Burmese twins as pairs", () => {
  test("pairTwins: the twin shares its original's row, wherever it matched", () => {
    const en = rec({ title: "Causality", lang: "en", date: "2020-01-01" });
    const mm = rec({ title: "အကြောင်း", lang: "mm", translation_of: en.id, date: "2020-01-02" });
    const alone = rec({ title: "Lonely mm", lang: "mm", translation_of: "", date: "2019-01-01" });
    expect(pairTwins([mm, en, alone])).toEqual([{ main: en, twins: [mm] }, { main: alone, twins: [] }]);
    expect(pairTwins([mm], [en, mm])).toEqual([{ main: en, twins: [mm] }]); // only the twin matched
  });

  test("the list shows an English post and its Burmese version on one row", async () => {
    const tag = uniq("twin");
    const en = await createDraft("posts", { title: `Twin EN ${tag}`, url: `/posts/${tag}/`, kind: "essay", lang: "en" });
    await createDraft("posts", { title: `Twin MM ${tag}`, url: `/mm/posts/${tag}/`, kind: "essay", lang: "mm", translation_of: en.id });
    render(<PostsList route={{ screen: "posts", params: [], query: { q: tag } }} />);
    const main = await screen.findByRole("link", { name: new RegExp(`Twin EN ${tag}`) });
    const row = main.closest("li")!;
    expect(within(row).getByRole("link", { name: new RegExp(`Burmese version.*Twin MM ${tag}`) })).toBeTruthy();
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
  });
});

// ------------------------------------------------------------------ Duplicate

describe("Duplicate", () => {
  test("copyUrl finds the next free address", () => {
    expect(copyUrl("/posts/a/", new Set())).toBe("/posts/a-copy/");
    expect(copyUrl("/posts/a/", new Set(["/posts/a-copy/"]))).toBe("/posts/a-copy-2/");
    expect(copyUrl("/works/journal/2026_x/", new Set(), "_")).toBe("/works/journal/2026_x_copy/");
  });

  test("a post: Draft, '(copy)', a new address, images copied and the body pointed at them", async () => {
    const tag = uniq("dup");
    const p = await createDraft("posts", { title: "Original", url: `/posts/${tag}/`, kind: "essay", lang: "en", body: "" });
    const withImg = await save("posts", p.id, {}, { "images+": new File([new Uint8Array([137, 80, 78, 71])], "pic.png", { type: "image/png" }) });
    const stored = withImg.images[0];
    await save("posts", p.id, { body: `Hello ![pic](${stored}) end` });
    const fresh = await pb.collection("posts").getOne(p.id);

    const copy = await duplicatePost(narrow("posts", fresh));
    expect(copy.id).not.toBe(p.id);
    expect(copy).toMatchObject({ title: "Original (copy)", url: `/posts/${tag}-copy/`, slug: `${tag}-copy`, pending: true, published: null });
    expect(copy.images).toHaveLength(1);
    expect(copy.images[0]).not.toBe(stored);
    expect(copy.body).toBe(`Hello ![pic](${copy.images[0]}) end`);
    expect((await duplicatePost(narrow("posts", fresh))).url).toBe(`/posts/${tag}-copy-2/`);
    expect((await pb.collection("posts").getOne(p.id)).title).toBe("Original"); // the original is untouched
  });

  test("a work: no DOI, PubMed ID or PDF; a tile: last on its own layout", async () => {
    const tag = uniq("dupw");
    const w = await createDraft("works", { type: "journal", title: "Paper", url: `/works/journal/${tag}/`, doi: "10.1234/abc", pmid: "42", pdf_path: "/docs/p.pdf", venue: "BMJ" });
    const wc = await duplicateWork(w);
    expect(wc).toMatchObject({ title: "Paper (copy)", url: `/works/journal/${tag}_copy/`, doi: "", pmid: "", pdf_path: "", venue: "BMJ", published: null });

    // tile templates: a record of one layout; the copy stays on that layout, last there, same shape
    const t = await createDraft("tiles", {
      type: "Duck", size: "wide", position: 7, layout_name: "phone", layout: { phone: { position: 7, size: "wide", span: { cols: 2, rows: 1.5 } } },
      settings: { line: "quack" }, pair: "somedesk",
    });
    const tiles = await pb.collection("tiles").getFullList();
    const lastPhone = Math.max(...tiles.filter((x: any) => !x.unpublish && onLayout(x, "phone")).map((x: any) => Number(x.layout?.phone?.position ?? x.position) || 0));
    const tc = await duplicateTile(t, tiles as any);
    expect(tc).toMatchObject({ type: "Duck", settings: { line: "quack" }, successor: "", published: null, pending: true, layout_name: "phone", size: "wide" });
    expect(tc.layout).toEqual({ phone: { position: lastPhone + 10, size: "wide", span: { cols: 2, rows: 1.5 } } });
    expect(tc.position).toBe(lastPhone + 10);
    expect(tc.pair).toBe(""); // a duplicate is not a counterpart of anything
  });

  test("the post editor's Duplicate opens the copy", async () => {
    const tag = uniq("dupui");
    const p = await createDraft("posts", { title: "To copy", url: `/posts/${tag}/`, kind: "essay", lang: "en", body: "b" });
    render(<PostsScreen route={postRoute(p.id)} />);
    await userEvent.click(await screen.findByRole("button", { name: "Duplicate" }));
    await waitFor(() => expect(location.hash).toMatch(/^#\/posts\/\w{15}$/));
    const id = location.hash.split("/").pop()!;
    expect(id).not.toBe(p.id);
    expect((await pb.collection("posts").getOne(id)).title).toBe("To copy (copy)");
  });
});

// ------------------------------------------------------------------ History

async function publishedWithVersion() {
  const url = `/posts/${uniq("hist")}/`;
  const v1 = { title: "Version one", url, kind: "essay", lang: "en", body: "first body", date: "2026-05-06 00:00:00.000Z" };
  const now = { ...v1, title: "Now title", body: "second body" };
  const p = await su.collection("posts").create({ ...now, url_locked: true, published: now, published_at: "2026-06-01 00:00:00.000Z", pending: false });
  await su.collection("versions").create({ coll: "posts", record: p.id, label: url, snapshot: { ...v1, image_names: { "a.png": "a_x.png" } }, published_at: "2026-05-06 00:00:00.000Z", kind: "initial" });
  await su.collection("versions").create({ coll: "posts", record: p.id, label: url, snapshot: now, published_at: "2026-06-01 00:00:00.000Z", kind: "publish" });
  return p;
}

describe("History panel", () => {
  test("versionDiff: only differing editable fields; snapshot extras ignored; long text summarised", () => {
    const cur = rec({ title: "B", body: "x", images: ["a.png"], pending: true, url: "/p/" });
    expect(versionDiff("posts", { title: "A", body: "x", images: ["z.png"], image_names: {}, url: "/p/" }, cur))
      .toEqual([{ key: "title", then: "A", now: "B" }]);
    const long = versionDiff("posts", { body: `${"a".repeat(200)}\nsame` }, rec({ body: `${"b".repeat(200)}\nsame` }));
    expect(long[0]).toMatchObject({ key: "body", long: true });
    expect(long[0].then).toMatch(/^1 line only here: “a+…”$/);
    expect(restoreFields("posts", { title: "A", url: "/p/" }, cur)).toEqual({ title: "A" });
  });

  test("lists versions, shows the diff, and Restore saves the old fields as a pending change", async () => {
    const p = await publishedWithVersion();
    vi.spyOn(asker, "ask").mockResolvedValue(true);
    render(<PostsScreen route={postRoute(p.id)} />);
    await userEvent.click(await screen.findByRole("button", { name: "History" }));
    const items = await screen.findAllByRole("listitem");
    const versions = items.filter((li) => li.classList.contains("history-item"));
    expect(versions).toHaveLength(2);
    expect(within(versions[0]).getByText(/same as now/)).toBeTruthy();
    expect(within(versions[1]).getByText(/Live before history began · 2 fields differ from now/)).toBeTruthy();
    await userEvent.click(within(versions[1]).getByRole("button", { name: "Show differences" }));
    const table = within(versions[1]).getByRole("table");
    expect(within(table).getByRole("row", { name: /title Version one Now title/ })).toBeTruthy();
    expect(within(table).getByRole("row", { name: /body first body second body/ })).toBeTruthy();

    await userEvent.click(within(versions[1]).getByRole("button", { name: "Restore this version" }));
    await waitFor(async () => {
      const got = await su.collection("posts").getOne(p.id);
      expect(got).toMatchObject({ title: "Version one", body: "first body", pending: true });
      expect(got.published.title).toBe("Now title"); // the live site is unchanged until Publish
    });
    await waitFor(() => expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe("Version one"));
  });

  test("Restore respects the conflict check", async () => {
    const p = await publishedWithVersion();
    vi.spyOn(asker, "ask").mockResolvedValue(true);
    render(<PostsScreen route={postRoute(p.id)} />);
    await userEvent.click(await screen.findByRole("button", { name: "History" }));
    await screen.findAllByRole("button", { name: "Restore this version" });
    await new Promise((r) => setTimeout(r, 1100)); // `updated` has second precision on some setups
    await su.collection("posts").update(p.id, { title: "Other tab", pending: true });
    await userEvent.click(screen.getByRole("button", { name: "Restore this version" }));
    const dialog = await screen.findByRole("dialog", { name: "Saved somewhere else" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect((await su.collection("posts").getOne(p.id)).title).toBe("Other tab");
  });
});

// ------------------------------------------------------------------ Publish history

describe("Publish history", () => {
  const OLD = "20990101-000000";
  const NEW = "20990102-000000";

  test("summaries and the changes a rollback takes off the site", () => {
    expect(checksSummary(rec({ checks: { urls: [], layout: [], warnings: ["a"] } }))).toBe("2 checks passed · 1 warning");
    // plain labels (py/htb/publish/progress.py LABELS); an unknown name shows as it is
    expect(checksSummary(rec({ checks: { urls: [], layout: ["bad"] } }))).toBe("Failed: Check: board");
    expect(checksSummary(rec({ checks: { urls: ["x"], newcheck: ["y"] } }))).toBe("Failed: Check: old addresses, newcheck");
    expect(checksSummary(rec({ checks: { urls: [], skipped: ["burmese: Burmese site off", "odd entry"] } })))
      .toBe("1 check passed · skipped Check: Burmese line breaks (Burmese site off) · skipped odd entry");
    const rows = [
      rec({ release: NEW, ok: true, changes: [{ collection: "works", label: "/works/x/" }] }),
      rec({ release: OLD, ok: true, changes: [{ collection: "posts", label: "/posts/a/" }] }),
    ];
    expect(changesLost(rows, rows[1], NEW)).toEqual([{ collection: "works", label: "/works/x/" }]);
  });

  test("Roll back asks first, lists what leaves the site, then calls POST /api/rollback", async () => {
    const at = "2099-01-01 00:00:00.000Z";
    await su.collection("publishes").create({ started: at, finished: at, ok: true, kind: "publish", release: OLD, commit: "abc1234def5678", checks: { urls: [] }, changes: [{ collection: "posts", id: "a", label: "/posts/a/", action: "edit" }] });
    await su.collection("publishes").create({ started: at, finished: at, ok: true, kind: "publish", release: NEW, checks: { urls: [] }, changes: [{ collection: "works", id: "b", label: "/works/gone/", action: "new" }] });
    const done = await su.collection("publishes").create({ started: at, finished: at, ok: true, kind: "rollback", release: OLD, previous: NEW, changes: [] });
    const orig = pb.send.bind(pb);
    const calls: { path: string; body?: unknown }[] = [];
    vi.spyOn(pb, "send").mockImplementation(async (path: string, o: any) => {
      if (path === "/api/station") return { backup: { found: false, lines: [] }, releases: [NEW, OLD], current: NEW, publish: null } as any;
      if (path === "/api/rollback") { calls.push({ path, body: o?.body }); return { id: done.id } as any; }
      return orig(path, o);
    });

    render(<PublishHistory />);
    const buttons = await screen.findAllByRole("button", { name: "Roll back to this release" });
    expect(buttons).toHaveLength(1); // only OLD: NEW is live, the rollback row has no button
    expect(screen.getByText("abc1234").closest("span")?.textContent).toBe("code: abc1234"); // the commit it built from
    await userEvent.click(buttons[0]);
    const dialog = await screen.findByRole("dialog", { name: "Roll back the site?" });
    expect(within(dialog).getByText(OLD)).toBeTruthy();
    expect(within(dialog).getByRole("list", { name: "Changes that leave the site" }).textContent).toContain("works /works/gone/");
    expect(within(dialog).getByText("Your content does not change. Publish to return.")).toBeTruthy();
    expect(calls).toEqual([]); // nothing before the confirm
    await userEvent.click(within(dialog).getByRole("button", { name: "Yes, roll back" }));
    await waitFor(() => expect(calls).toEqual([{ path: "/api/rollback", body: { release: OLD } }]));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  test("Roll back offers main site target when main_enabled is true", async () => {
    const at = "2099-01-02 00:00:00.000Z";
    await su.collection("publishes").create({ started: at, finished: at, ok: true, kind: "publish", release: OLD, commit: "abc1234def5678", checks: { urls: [] }, changes: [] });
    const done = await su.collection("publishes").create({ started: at, finished: at, ok: true, kind: "rollback", release: OLD, previous: NEW, changes: [] });
    const orig = pb.send.bind(pb);
    const calls: { path: string; body?: unknown }[] = [];
    vi.spyOn(pb, "send").mockImplementation(async (path: string, o: any) => {
      if (path === "/api/station") {
        return { backup: { found: false, lines: [] }, releases: [NEW, OLD], current: NEW, current_beta: NEW, current_main: NEW, main_enabled: true, publish: null } as any;
      }
      if (path === "/api/rollback") { calls.push({ path, body: o?.body }); return { id: done.id } as any; }
      return orig(path, o);
    });

    render(<PublishHistory />);
    const buttons = await screen.findAllByRole("button", { name: "Roll back to this release" });
    await userEvent.click(buttons[0]);
    const dialog = await screen.findByRole("dialog", { name: "Roll back the site?" });
    await userEvent.selectOptions(within(dialog).getByLabelText("Target site"), "main");
    await userEvent.click(within(dialog).getByRole("button", { name: "Yes, roll back" }));
    await waitFor(() => expect(calls).toEqual([{ path: "/api/rollback", body: { release: OLD, target: "main" } }]));
  });
});
