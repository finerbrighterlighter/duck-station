// @pb
/**
 * UX redesign 2026-12-03 (docs/plans/done/2026-12-03-admin-ux-redesign.md), lists and settings,
 * against the throwaway PocketBase:
 *   Q1  every list asks only for its fields (`fields=`, never the post body) and opens
 *       from the session cache on a revisit;
 *   Q4  a chip only when not Live; a removal that went live is hidden;
 *       lists: one search box and a "Filters (n)" disclosure with "Clear filters";
 *   Q9  settings sections as tabs, each with a one-line hint;
 *   the work PDF control links to the media library.
 */
import PocketBase, { BaseAuthStore } from "pocketbase";
import { cleanup, render, screen, within } from "@testing-library/preact";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, inject, test, vi } from "vitest";
import { createDraft } from "../src/data";
import { filterCount } from "../src/lists";
import { mediaHref } from "../src/media/PdfControl";
import { login, pb } from "../src/pb";
import { parseHash } from "../src/route";
import { CvList } from "../src/screens/CV/CvList";
import { PagesList } from "../src/screens/Pages/PagesList";
import { PeopleList } from "../src/screens/People/PeopleList";
import { PostsList } from "../src/screens/Posts/PostsList";
import SettingsScreen from "../src/screens/Settings";
import { RedirectList } from "../src/screens/Settings/Redirects";
import { WorksList } from "../src/screens/Works/WorksList";
import { EDITOR, SUPERUSER } from "./creds";

const su = new PocketBase(inject("pbUrl"), new BaseAuthStore());
let n = 0;
const uniq = (p: string) => `${p}${Date.now().toString(36)}${n++}`;
const PUB_AT = "2026-01-01 00:00:00.000Z";

beforeAll(async () => {
  await su.collection("_superusers").authWithPassword(SUPERUSER.email, SUPERUSER.password);
});
beforeEach(async () => {
  localStorage.clear();
  if (!pb.authStore.isValid) await login(EDITOR.email, EDITOR.password);
});
afterEach(() => { cleanup(); location.hash = ""; vi.restoreAllMocks(); });

/** The `fields` query of every records request the admin sent, per collection. */
function spyFields() {
  const spy = vi.spyOn(pb, "send");
  return (coll: string): string[] =>
    spy.mock.calls
      .filter(([path]) => String(path).includes(`/api/collections/${coll}/records`))
      .map(([, o]) => String((o as any)?.query?.fields ?? ""));
}

describe("lists ask only for their fields (Q1)", () => {
  test("every list request has fields=; the posts list never asks for the body", async () => {
    const fieldsOf = spyFields();
    const lists: [string, () => any, RegExp][] = [
      ["posts", () => <PostsList route={{ screen: "posts", params: [] }} />, /of \d+ posts?/],
      ["works", () => <WorksList route={{ screen: "works", params: [] }} />, /of \d+ works?/],
      ["pages", () => <PagesList route={{ screen: "pages", params: [] }} />, /of \d+ pages?/],
      ["researchers", () => <PeopleList route={{ screen: "people", params: [] }} />, /of \d+ (person|people)/],
      ["cv_entries", () => <CvList />, /^Education/],
      ["redirects", () => <RedirectList />, /Redirects/],
    ];
    for (const [coll, el, ready] of lists) {
      render(el());
      await screen.findAllByText(ready);
      const asked = fieldsOf(coll);
      expect(asked.length, coll).toBeGreaterThan(0);
      for (const f of asked) {
        expect(f, coll).not.toBe("");
        expect(f.split(","), coll).toEqual(expect.arrayContaining(["id", "pending", "unpublish", "published.id"]));
      }
      cleanup();
    }
    expect(fieldsOf("posts").some((f) => f.split(",").includes("body"))).toBe(false);
    expect(fieldsOf("posts")[0].split(",")).toEqual(expect.arrayContaining(["title", "summary", "url", "tags", "kind", "lang", "date"]));
  });

  test("chips: New for a draft, none for Live, Leaving; a live removal is hidden", async () => {
    const tag = uniq("chip");
    const live = await su.collection("works").create({ type: "journal", title: `${tag} live`, url: `/works/journal/${tag}l/`, published: { title: `${tag} live` }, published_at: PUB_AT, pending: false });
    await createDraft("works", { type: "journal", title: `${tag} draft`, url: `/works/journal/${tag}d/` });
    await su.collection("works").create({ type: "journal", title: `${tag} leaving`, url: `/works/journal/${tag}x/`, published: { title: "x" }, published_at: PUB_AT, pending: true, unpublish: true });
    await su.collection("works").create({ type: "journal", title: `${tag} gone`, url: `/works/journal/${tag}g/`, published: null, published_at: PUB_AT, pending: false, unpublish: false });
    render(<WorksList route={{ screen: "works", params: [], query: { q: tag } }} />);
    const liveRow = (await screen.findByRole("link", { name: new RegExp(`${tag} live`) })).closest("li")!;
    expect(liveRow.querySelector(".pill")).toBeNull();
    expect(within(screen.getByRole("link", { name: new RegExp(`${tag} draft`) })).getByText("New")).toBeTruthy();
    expect(within(screen.getByRole("link", { name: new RegExp(`${tag} leaving`) })).getByText("Leaving")).toBeTruthy();
    expect(screen.queryByText(new RegExp(`${tag} gone`))).toBeNull();
    expect(screen.getByText(/^3 of /)).toBeTruthy();
    expect(live.id).toBeTruthy();
  });

  test("a revisit opens from the cache at once; a save shows without a reload", async () => {
    const tag = uniq("cache");
    const d = await createDraft("posts", { title: `${tag} one`, url: `/posts/${tag}/`, kind: "essay", lang: "en" });
    const first = render(<PostsList route={{ screen: "posts", params: [], query: { q: tag } }} />);
    await screen.findByRole("link", { name: new RegExp(`${tag} one`) });
    first.unmount();
    render(<PostsList route={{ screen: "posts", params: [], query: { q: tag } }} />);
    expect(screen.queryByText("Loading…")).toBeNull(); // the first render already has the list
    expect(screen.getByRole("link", { name: new RegExp(`${tag} one`) })).toBeTruthy();
    const { save } = await import("../src/data");
    await save("posts", d.id, { title: `${tag} two` });
    expect(await screen.findByRole("link", { name: new RegExp(`${tag} two`) })).toBeTruthy();
  });
});

describe("Filters (n)", () => {
  test("the filters fold behind one button that counts them; Clear filters keeps the search", async () => {
    expect(filterCount({ q: "x", sort: "title" })).toBe(0);
    expect(filterCount({ q: "x", type: "journal", status: "New" })).toBe(2);
    location.hash = "#/works";
    render(<WorksList route={parseHash(location.hash)} />);
    await screen.findByText(/of \d+ works?/);
    expect(screen.getByRole("button", { name: /How this works/ })).toBeTruthy(); // the folded list help
    const toggle = screen.getByRole("button", { name: /^Filters \(0\)/ });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByLabelText("Type")).toBeNull();
    await userEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    const status = screen.getByLabelText("Status") as HTMLSelectElement;
    expect([...status.options].map((o) => o.value)).toEqual(["", "New", "Changed", "Live", "Leaving"]);
    await userEvent.type(screen.getByLabelText("Search"), "zz");
    await userEvent.selectOptions(screen.getByLabelText("Type"), "journal");
    await userEvent.selectOptions(status, "New");
    expect(screen.getByRole("button", { name: /^Filters \(2\)/ })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(parseHash(location.hash).query).toEqual({ q: "zz" });
    expect(screen.getByRole("button", { name: /^Filters \(0\)/ })).toBeTruthy();
  });

  test("people and pages: one search box, kept in the hash", async () => {
    const tag = uniq("pp");
    await createDraft("researchers", { name: `Person ${tag}`, key: tag });
    location.hash = "#/people";
    render(<PeopleList route={parseHash(location.hash)} />);
    await userEvent.type(await screen.findByLabelText("Search"), tag);
    expect(await screen.findByRole("link", { name: new RegExp(`Person ${tag}`) })).toBeTruthy();
    expect(screen.getByText(/^1 of /)).toBeTruthy();
    expect(parseHash(location.hash).query).toEqual({ q: tag });
    expect(screen.queryByRole("button", { name: /^Filters/ })).toBeNull();
  });
});

describe("Settings sections (4 tabs)", () => {
  test("legacy aliases resolve to the 4 tabs and open their matching section", async () => {
    const { rerender } = render(<SettingsScreen route={{ screen: "settings", params: ["github"] }} />);
    const tabs = await screen.findByRole("navigation", { name: "Settings sections" });
    expect(within(tabs).getByRole("link", { name: /^Tiles/ }).getAttribute("aria-current")).toBe("page");
    expect(within(tabs).getByRole("link", { name: /^Identity/ }).getAttribute("href")).toBe("#/settings");
    expect(within(tabs).getByRole("link", { name: /^Schedule/ }).getAttribute("href")).toBe("#/settings/schedule");
    expect(await screen.findByRole("heading", { name: "GitHub repositories" })).toBeTruthy();
    expect(screen.getByText(/Repositories that the GitHub tile and its feed show/)).toBeTruthy();
    rerender(<SettingsScreen route={{ screen: "settings", params: ["redirects"] }} />);
    const t2 = await screen.findByRole("navigation", { name: "Settings sections" });
    expect(within(t2).getByRole("link", { name: /^Site/ }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByText(/Old addresses that send visitors/)).toBeTruthy();
  });
});

describe("work PDF and the media library link each other", () => {
  test("Manage in Media searches the media library for the file", () => {
    const h = mediaHref("/docs/a b.pdf");
    expect(parseHash(h)).toMatchObject({ screen: "media", query: { q: "a b.pdf" } });
  });
});
