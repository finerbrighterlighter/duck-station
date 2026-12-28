// @pb
/**
 * Admin upgrade Round C (docs/plans/done/2026-12-03-admin-upgrade.md): forms for everything,
 * against the throwaway PocketBase. Each form: load the stored shape, edit, save as a
 * pending change through the data layer, reorder, validation. Plus: merge people
 * (author references rewritten, affiliation keys mapped), redirect checks, the add-tile
 * menu lists every registry type, post settings (summary, cover, Mermaid), navigation.
 */
import PocketBase, { BaseAuthStore } from "pocketbase";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/preact";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, inject, test, vi } from "vitest";
import { REGISTRY } from "@site/lib/tiles";
import { createDraft, invalidate } from "../src/data";
import { narrow } from "../src/records";
import { login, pb } from "../src/pb";
import { parseHash } from "../src/route";
import { NAV } from "../src/ui/Nav";
import { editHref } from "../src/screens/Publish/ChangeRow";
import CvScreen from "../src/screens/CV";
import { bulletsIn, bulletsOut, FIELDS, fieldsOf, formOf, newOrders, validateCv, when } from "../src/screens/CV/cv";
import PagesScreen from "../src/screens/Pages";
import { pageGroups } from "../src/screens/Pages/pages";
import PeopleScreen from "../src/screens/People";
import { applyMerge, defaultKeyMap, orcidProblem, planMerge } from "../src/screens/People/people";
import SettingsScreen from "../src/screens/Settings";
import { knownAddresses, redirectErrors, redirectWarnings } from "../src/screens/Settings/redirects";
import { ieltsProblems, otherPaths, PROFILE, tagSuggestions } from "../src/screens/Settings/settings";
import { withGate, withSearchDescription } from "../src/screens/Settings/SettingsForm";
import { Library } from "../src/screens/Home/Library";
import { coverChoices, postDuckProblem } from "../src/screens/Posts/PostEditor";
import PostsScreen from "../src/screens/Posts";
import { timing } from "../src/forms/editor";
import { Toast } from "../src/ui/Toast";
import { burmeseLive } from "../src/burmese";
import { EDITOR, SUPERUSER } from "./creds";

// jsdom has no layout; CodeMirror (the Markdown body) measures text ranges
const rect = { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() {} };
(Range.prototype as any).getClientRects ??= () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] });
(Range.prototype as any).getBoundingClientRect ??= () => rect;

const su = new PocketBase(inject("pbUrl"), new BaseAuthStore());
let n = 0;
const uniq = (p: string) => `${p}${Date.now().toString(36)}${n++}`;
/** A valid ORCID iD (ISO 7064 11,2 check digit) of this run only. researchers.orcid is unique, and
 *  other files (a DOI fill in works.test.tsx) save real ORCIDs to the same test PocketBase. */
const RUN = String(Date.now() % 1e7).padStart(7, "0");
function uniqOrcid(): string {
  const base = `0009${RUN}${String(n++ % 10000).padStart(4, "0")}`; // 15 digits
  let total = 0;
  for (const d of base) total = (total + Number(d)) * 2;
  const r = (12 - (total % 11)) % 11;
  const all = base + (r === 10 ? "X" : String(r));
  return all.match(/.{4}/g)!.join("-");
}
const route = (screen: any, ...params: string[]) => ({ screen, params });
const PUB_AT = "2026-01-01 00:00:00.000Z";

/** A published record, as the importer leaves it. */
async function published(coll: string, f: Record<string, unknown>) {
  return su.collection(coll).create({ ...f, published: f, published_at: PUB_AT, pending: false });
}
/**
 * Q3 (UX redesign): the forms have no Save button; every edit saves by itself. Ctrl/Cmd+S
 * still saves what waits at once and shows the field errors, as the old Save did, so the
 * tests "click" this stand-in, which presses Ctrl+S.
 */
const saveBtn = () => {
  const b = document.createElement("button");
  b.type = "button";
  b.addEventListener("click", () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "s", ctrlKey: true, cancelable: true, bubbles: true })));
  return b as HTMLButtonElement;
};

beforeAll(async () => {
  await su.collection("_superusers").authWithPassword(SUPERUSER.email, SUPERUSER.password);
  timing.typingMs = 30; // the app waits 800 ms after typing
});
beforeEach(async () => {
  localStorage.clear();
  invalidate(); // tests make records with the superuser client, outside the list cache

  if (!pb.authStore.isValid) await login(EDITOR.email, EDITOR.password);
});
afterEach(() => { cleanup(); location.hash = ""; vi.restoreAllMocks(); });

// ------------------------------------------------------------------ navigation

describe("navigation", () => {
  test("Pages, CV, People, Settings in the menu; Text is Advanced, last", () => {
    const labels = NAV.map((x) => x.label);
    for (const l of ["Pages", "CV", "People", "Settings"]) expect(labels).toContain(l);
    expect(labels.at(-1)).toBe("Advanced");
    expect(labels.some((l) => l.startsWith("Text"))).toBe(false);
    expect(parseHash("#/people/institution/abc")).toEqual({ screen: "people", params: ["institution", "abc"] });
    expect(parseHash("#/cv/new?section=awards")).toEqual({ screen: "cv", params: ["new"], query: { section: "awards" } });
  });

  test("a saved change opens its form", () => {
    expect(editHref("cv_entries", "x")).toBe("#/cv/x");
    expect(editHref("pages", "x")).toBe("#/pages/x");
    expect(editHref("researchers", "x")).toBe("#/people/x");
    expect(editHref("institutions", "x")).toBe("#/people/institution/x");
    expect(editHref("blood_centres", "x")).toBe("#/pages/centre/x");
    expect(editHref("redirects", "x")).toBe("#/settings/redirect/x");
    expect(editHref("profile", "x")).toBe("#/settings/profile");
    expect(editHref("settings", "x")).toBe("#/settings");
  });
});

// ------------------------------------------------------------------ CV

const EXPERIENCE = {
  role: "Graduate Research Assistant",
  institution: "Mahidol University",
  time: "2021 - Present",
  bullets: [
    "Plain bullet",
    { text: "Build cohorts", links: [{ label: "CEB", url: "https://example.org/ceb" }] },
  ],
  custom_key: "kept",
};

describe("CV logic", () => {
  test("experience: the place field is labelled as the department (same data key)", () => {
    const f = FIELDS.experience.find((x) => x.key === "place")!;
    expect(f.label).toBe("Department or unit");
    expect(f.hint).toMatch(/Department of Clinical Epidemiology and Biostatistics/);
  });
  test("bullets round trip: plain text stays text, links stay objects", () => {
    const b = bulletsIn(EXPERIENCE.bullets);
    expect(b[0]).toEqual({ text: "Plain bullet", links: [] });
    expect(bulletsOut(b)).toEqual(EXPERIENCE.bullets);
    const f = formOf({ section: "experience", order: 2, fields: EXPERIENCE } as any);
    const out = fieldsOf(f, { fields: EXPERIENCE } as any) as any;
    expect(out).toEqual({ section: "experience", order: 2, fields: EXPERIENCE });
  });

  test("empty optional fields keep a stored null; validation names the field", () => {
    const stored = { title: "P", role: "R", tagline: "T", link: null };
    const f = formOf({ section: "projects", order: 0, fields: stored } as any);
    expect((fieldsOf(f, { fields: stored } as any) as any).fields).toEqual(stored);
    expect(validateCv({ section: "projects", order: 0, values: { title: "", link: "nope" } })).toMatchObject({
      title: expect.stringMatching(/project/), link: expect.stringMatching(/full link/),
    });
    expect(validateCv({ section: "awards", order: 0, values: { title: "A", year: "19" } }).year).toMatch(/year/);
    expect(when("2021 - Present")).toBe("2021 to now");
    expect(newOrders([{ id: "a", order: 1 }, { id: "b", order: 0 }] as any)).toEqual({ a: 0, b: 1 });
  });
});

describe("CV forms", () => {
  test("experience entry: loads the stored shape, edits, adds a link, saves as pending, preview", async () => {
    const r = await published("cv_entries", { section: "experience", order: 0, fields: EXPERIENCE });
    render(<CvScreen route={route("cv", r.id)} />);
    const role = await screen.findByLabelText("Role") as HTMLInputElement;
    expect(role.value).toBe(EXPERIENCE.role);
    expect((screen.getByLabelText("Bullet 2, link 1 address") as HTMLInputElement).value).toBe("https://example.org/ceb");
    const preview = screen.getByRole("region", { name: "Preview as on the CV" });
    expect(within(preview).getByText("2021 to now")).toBeTruthy();

    fireEvent.input(role, { target: { value: "Research Fellow" } });
    expect(within(preview).getByText(/Research Fellow, Mahidol University/)).toBeTruthy();
    // a link on the plain bullet, then a bad address: Save refuses
    const actions = screen.getAllByRole("button", { name: "Add link" });
    await userEvent.click(actions[0]);
    fireEvent.input(screen.getByLabelText("Bullet 1, link 1 text"), { target: { value: "Paper" } });
    fireEvent.input(screen.getByLabelText("Bullet 1, link 1 address"), { target: { value: "not a link" } });
    await userEvent.click(saveBtn());
    expect(await screen.findByText(/Use a full link/)).toBeTruthy();
    // Q3: the role saved by itself before; the bad link holds the save
    await new Promise((res) => setTimeout(res, 100));
    expect((await su.collection("cv_entries").getOne(r.id)).fields.bullets[0]).toEqual(EXPERIENCE.bullets[0]);

    fireEvent.input(screen.getByLabelText("Bullet 1, link 1 address"), { target: { value: "https://doi.org/10.1/x" } });
    await userEvent.click(saveBtn());
    await waitFor(async () => expect((await su.collection("cv_entries").getOne(r.id)).pending).toBe(true));
    const after = await su.collection("cv_entries").getOne(r.id);
    expect(after.fields.role).toBe("Research Fellow");
    expect(after.fields.custom_key).toBe("kept");
    expect(after.fields.bullets[0]).toEqual({ text: "Plain bullet", links: [{ label: "Paper", url: "https://doi.org/10.1/x" }] });
    expect(after.fields.bullets[1]).toEqual(EXPERIENCE.bullets[1]);
    expect(after.published.fields.role).toBe(EXPERIENCE.role); // the live snapshot is unchanged
    expect(screen.getByRole("link", { name: "Edit in Advanced" }).getAttribute("href")).toBe(`#/text/cv_entries/${r.id}`);
    expect(screen.getByRole("button", { name: "History" })).toBeTruthy();
  });

  test("bullets reorder inside an entry", async () => {
    const r = await published("cv_entries", { section: "additional", order: 0, fields: { title: "T", institution: "I", bullets: ["one", "two"] } });
    render(<CvScreen route={route("cv", r.id)} />);
    await userEvent.click(await screen.findByRole("button", { name: "Move bullet 2 earlier" }));
    await userEvent.click(saveBtn());
    await waitFor(async () => expect((await su.collection("cv_entries").getOne(r.id)).fields.bullets).toEqual(["two", "one"]));
  });

  test("new award: fields of its section, order after the last entry, saved as a draft", async () => {
    await published("cv_entries", { section: "awards", order: 40, fields: { title: "Old", year: 2019 } });
    location.hash = "#/cv/new?section=awards";
    render(<CvScreen route={parseHash(location.hash)} />);
    fireEvent.input(await screen.findByLabelText("Award"), { target: { value: uniq("Prize ") } });
    fireEvent.input(screen.getByLabelText("Year"), { target: { value: "2024" } });
    expect(screen.queryByLabelText("Role")).toBeNull();
    await waitFor(() => expect(saveBtn().disabled).toBe(false));
    await userEvent.click(saveBtn());
    await waitFor(() => expect(location.hash).toMatch(/^#\/cv\/[a-z0-9]{15}$/));
    const made = await su.collection("cv_entries").getOne(location.hash.split("/").at(-1)!);
    expect(made).toMatchObject({ section: "awards", pending: true, published: null });
    expect(made.fields.year).toBe(2024);
    expect(made.order).toBeGreaterThanOrEqual(41);
  });

  test("new award saved before the section's order answer: Save waits, the order is after the last entry", async () => {
    const last = await su.collection("cv_entries").getFullList({ filter: `section = "awards"`, fields: "order" });
    const want = Math.max(40, ...last.map((r) => Number(r.order) || 0)) + 1;
    await published("cv_entries", { section: "awards", order: want - 1, fields: { title: "Old", year: 2019 } });
    // hold the section's list request until the Save went out (a slow phone network)
    const real = globalThis.fetch;
    let release!: () => void;
    let seen = false;
    const held = new Promise<void>((r) => (release = r));
    const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input: any, init?: any) => {
      if ((init?.method ?? "GET") === "GET" && /cv_entries\/records\?.*section/.test(decodeURIComponent(String(input)))) { seen = true; await held; }
      return real(input, init);
    });
    try {
      location.hash = "#/cv/new?section=awards";
      render(<CvScreen route={parseHash(location.hash)} />);
      fireEvent.input(await screen.findByLabelText("Award"), { target: { value: uniq("Quick ") } });
      fireEvent.input(screen.getByLabelText("Year"), { target: { value: "2025" } });
      await waitFor(() => expect(saveBtn().disabled).toBe(false));
      await waitFor(() => expect(seen).toBe(true)); // the list request is out and held
      await userEvent.click(saveBtn());
      release();
      await waitFor(() => expect(location.hash).toMatch(/^#\/cv\/[a-z0-9]{15}$/));
    } finally {
      release();
      spy.mockRestore();
    }
    const made = await su.collection("cv_entries").getOne(location.hash.split("/").at(-1)!);
    expect(made.order).toBe(want);
  });

  test("list: grouped by section, reorder; the order autosaves as pending orders; Undo restores", async () => {
    const tag = uniq("int");
    const a = await published("cv_entries", { section: "interests", order: 900, fields: { text: `${tag} A` } });
    const b = await published("cv_entries", { section: "interests", order: 901, fields: { text: `${tag} B` } });
    render(<CvScreen route={route("cv")} />);
    const list = await screen.findByRole("list", { name: "Research interests entries" });
    await within(list).findByText(`${tag} B`);
    for (const s of ["Education", "Experience", "Projects", "Skills", "Awards", "Additional experience"]) {
      expect(screen.getByRole("heading", { name: new RegExp(`^${s}`) })).toBeTruthy();
    }
    await userEvent.click(screen.getByRole("button", { name: `Move “${tag} B” earlier` }));
    // no Save order button: the order saves by itself after the autosave wait (audit C Q8)
    expect(screen.queryByRole("button", { name: "Save order" })).toBeNull();
    await waitFor(async () => {
      const [ra, rb] = await Promise.all([su.collection("cv_entries").getOne(a.id), su.collection("cv_entries").getOne(b.id)]);
      expect(rb.order).toBeLessThan(ra.order);
      expect(ra.pending && rb.pending).toBe(true);
    }, { timeout: 5000 });
    await screen.findByText(/^Order saved \(\d+ entries\)\.$/);
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(async () => {
      const [ra, rb] = await Promise.all([su.collection("cv_entries").getOne(a.id), su.collection("cv_entries").getOne(b.id)]);
      expect([ra.order, rb.order]).toEqual([900, 901]);
    }, { timeout: 5000 });
    expect(await screen.findByText("Order restored.")).toBeTruthy();
  });

  test("list: a failed order save tries once, then waits for the next move or Try again (no retry loop)", async () => {
    const tag = uniq("int");
    const a = await published("cv_entries", { section: "interests", order: 950, fields: { text: `${tag} A` } });
    await published("cv_entries", { section: "interests", order: 951, fields: { text: `${tag} B` } });
    const c = await published("cv_entries", { section: "interests", order: 952, fields: { text: `${tag} C` } });
    render(<><CvScreen route={route("cv")} /><Toast /></>);
    const list = await screen.findByRole("list", { name: "Research interests entries" });
    await within(list).findByText(`${tag} C`);
    const update = vi.spyOn(pb.collection("cv_entries"), "update").mockRejectedValue(new Error("server down"));
    await userEvent.click(screen.getByRole("button", { name: `Move “${tag} C” earlier` }));
    await screen.findByText(/^Could not save the order: /);
    await new Promise((r) => setTimeout(r, timing.typingMs * 10)); // many autosave waits pass
    expect(update).toHaveBeenCalledTimes(1);
    expect(screen.getByText("The order is not saved.")).toBeTruthy();
    // a new move is a new change: one more try
    await userEvent.click(screen.getByRole("button", { name: `Move “${tag} C” earlier` }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
    await new Promise((r) => setTimeout(r, timing.typingMs * 10));
    expect(update).toHaveBeenCalledTimes(2);
    // Try again in the toast: one more try, then the order saves
    update.mockRestore();
    await userEvent.click(await screen.findByRole("button", { name: "Try again" }));
    await screen.findByText(/^Order saved \(\d+ entries\)\.$/);
    const [ra, rc] = await Promise.all([su.collection("cv_entries").getOne(a.id), su.collection("cv_entries").getOne(c.id)]);
    expect(rc.order).toBeLessThan(ra.order);
  });

  test("conflict check: another save in between asks first", async () => {
    const r = await published("cv_entries", { section: "interests", order: 0, fields: { text: "Mine" } });
    render(<CvScreen route={route("cv", r.id)} />);
    const box = await screen.findByLabelText("Interest");
    await su.collection("cv_entries").update(r.id, { fields: { text: "Theirs" }, pending: true });
    fireEvent.input(box, { target: { value: "Mine edited" } });
    await userEvent.click(saveBtn());
    const dialog = await screen.findByRole("dialog", { name: "Saved somewhere else" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Use theirs" }));
    await waitFor(() => expect((screen.getByLabelText("Interest") as HTMLInputElement).value).toBe("Theirs"));
  });
});

// ------------------------------------------------------------------ Pages

const PHOTO = (i: number) => ({ name: `p${i}.jpg`, full: `f${i}.webp`, thumb: `t${i}.webp`, width: 10, height: 10, alt: `Alt ${i}`, date: "2022-12-12" });

describe("Pages", () => {
  test("groups pages with their Burmese twins", () => {
    const recs = [
      { id: "1", url: "/about/", lang: "en", data: {} }, { id: "2", url: "/mm/about/", lang: "mm", data: {} },
      { id: "3", url: "/general/x/", lang: "en", data: { layout: "protected-document" } },
    ] as any;
    const g = pageGroups(recs);
    expect(g.main.map((r) => [r.rec.id, r.twin?.id])).toEqual([["1", "2"]]);
    expect(g.documents.map((r) => r.rec.id)).toEqual(["3"]);
  });

  test("a Burmese page says it is not on the site while the Burmese site is off", async () => {
    await singleton("settings", {});
    const slug = uniq("mmpg");
    const r = await published("pages", { slug, url: `/mm/${slug}/`, lang: "mm", title: "မြန်မာ", body: "", data: {} });
    render(<PagesScreen route={route("pages", r.id)} />);
    expect(await screen.findByText(/Not on the site while the Burmese site is off\./)).toBeTruthy();
  });

  test("page form: title, description, body; other data keys stay", async () => {
    const url = `/${uniq("pg")}/`;
    const r = await published("pages", { slug: url.slice(1, -1), url, lang: "en", title: "About", body: "Hello", data: { description: "Old", cascade: [1] } });
    render(<PagesScreen route={route("pages", r.id)} />);
    fireEvent.input(await screen.findByLabelText("Title"), { target: { value: "About me" } });
    fireEvent.input(screen.getByLabelText("Description"), { target: { value: "New description" } });
    expect(screen.getByRole("button", { name: "Preview" })).toBeTruthy(); // the Markdown body has Write / Preview
    expect(screen.getByRole("heading", { name: "Other data" })).toBeTruthy();
    expect(screen.getByText("Edit in Advanced.")).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Preview" })).toBeTruthy(); // desktop: the real-page preview tab
    await userEvent.click(saveBtn());
    await waitFor(async () => {
      const after = await su.collection("pages").getOne(r.id);
      expect(after).toMatchObject({ title: "About me", pending: true, body: "Hello", data: { description: "New description", cascade: [1] } });
    });
  });

  test("Blood page: centres listed, gallery alt text and order saved, photos read-only", async () => {
    const existing = await su.collection("pages").getList(1, 1, { filter: 'url = "/blood/"' });
    const blood = existing.items[0] ?? await published("pages", {
      slug: "blood", url: "/blood/", lang: "en", title: "Blood", body: "",
      data: { layout: "blood", blood: { title: "Centres", intro: null } }, gallery: [PHOTO(1), PHOTO(2), PHOTO(3)],
    });
    const centre = await published("blood_centres", { name: uniq("Centre "), url: "https://example.org/", data: { note: "in Thai", mm: { name: "x" } } });
    render(<PagesScreen route={route("pages", "blood")} />);
    expect(await screen.findByRole("heading", { name: /Gallery \(3 photos\)/ })).toBeTruthy();
    expect(await screen.findByRole("link", { name: new RegExp(centre.name) })).toBeTruthy();
    fireEvent.input(screen.getByLabelText(/Photo 1 alt text/), { target: { value: "First photo, new alt" } });
    await userEvent.click(screen.getByRole("button", { name: "Move photo 3 earlier" }));
    expect(screen.getAllByText(/File missing/).length).toBe(3); // no stored files in this test: marked, not editable
    await userEvent.click(saveBtn());
    await waitFor(async () => {
      const after = await su.collection("pages").getOne(blood.id);
      expect(after.gallery.map((g: any) => g.full)).toEqual(["f1.webp", "f3.webp", "f2.webp"]);
      expect(after.gallery[0].alt).toBe("First photo, new alt");
      expect(after.pending).toBe(true);
    });
  });

  test("blood centre form keeps the Burmese fields and checks links", async () => {
    const c = await published("blood_centres", { name: "Rama", url: "https://example.org/", data: { phone: "1", mm: { name: "ရာမ", phone: "၁" } } });
    render(<PagesScreen route={route("pages", "centre", c.id)} />);
    fireEvent.input(await screen.findByLabelText("Telephone"), { target: { value: "0 2201 1219" } });
    fireEvent.input(screen.getByLabelText("Map link"), { target: { value: "maps" } });
    await userEvent.click(saveBtn());
    expect(await screen.findByText("Use a full link (https://…).")).toBeTruthy();
    fireEvent.input(screen.getByLabelText("Map link"), { target: { value: "https://maps.example/x" } });
    await userEvent.click(saveBtn());
    await waitFor(async () => {
      const after = await su.collection("blood_centres").getOne(c.id);
      expect(after.data).toMatchObject({ phone: "0 2201 1219", geo: "https://maps.example/x", mm: { name: "ရာမ", phone: "၁" } });
      expect(after.pending).toBe(true);
    });
  });
});

// ------------------------------------------------------------------ Profile and Settings

async function singleton(coll: "profile" | "settings", data: Record<string, unknown>) {
  const [r] = (await su.collection(coll).getList(1, 1, { sort: "created" })).items;
  if (r) return su.collection(coll).update(r.id, { data, published: { data }, pending: false });
  return published(coll, { data });
}

describe("Profile", () => {
  test("typed fields save into profile.data; the other keys stay", async () => {
    const data = {
      cv: { show_qs_rankings: false },
      old: { education: { info: [1] } },
      identity: { name: "Htun" }, contacts: [], picks: {},
    };
    const r = await singleton("profile", data);
    expect(otherPaths(data, PROFILE)).toEqual(["old", "identity", "contacts", "picks"]);
    render(<SettingsScreen route={route("settings", "profile")} />);
    // the CV city is Based in and the Burmese name is the /mm/ page title (2026-12-08)
    expect(PROFILE.map((x) => x.label)).toEqual(["QS rankings on CV"]);
    await userEvent.click(await screen.findByLabelText("QS rankings on CV"));
    await userEvent.click(saveBtn());
    await waitFor(async () => {
      const after = await su.collection("profile").getOne(r.id);
      expect(after.pending).toBe(true);
      expect(after.data.cv.show_qs_rankings).toBe(true);
      expect(after.data.old).toEqual({ education: { info: [1] } });
      expect(after.data.identity).toEqual({ name: "Htun" });
    });
    // the contact data is the Contacts tab's: not listed as other data
    expect(screen.queryByText("identity")).toBeNull();
  });
});

describe("Contacts (2026-12-07)", () => {
  const DATA = {
    homepage: { career_profile: { title: "Career" } },
    identity: { name: "Htun Teza", job_title: "RA" },
    contacts: [
      { id: "em1", kind: "email", label: "Work", value: "htun.tez@mahidol.ac.th" },
      { id: "em2", kind: "email", label: "Personal", value: "me@example.com" },
      { id: "ln1", kind: "link", label: "ORCID", value: "0000-0002-1076-9513" },
    ],
    picks: { cv_full: { email: "em2", phone: "", links: ["ln1"] }, cv_short: { email: "em2", phone: "", links: [] },
      about: { email: "em1", phone: "", links: ["ln1"] }, vcard: ["em1"], tile: [] },
  };

  test("identity, a value edit, an added entry and a pick save; the other keys stay", async () => {
    const r = await singleton("profile", DATA);
    render(<SettingsScreen route={route("settings", "contacts")} />);
    fireEvent.input(await screen.findByLabelText("Job title"), { target: { value: "PhD candidate" } });
    // one data-entry system (2026-12-07): select a row to edit it
    const row = document.querySelector('[data-row="em2"]') as HTMLElement;
    await userEvent.click(within(row).getByRole("button", { name: /^Personal email/ }));
    fireEvent.input(within(row).getByLabelText("Email"), { target: { value: "teza@ntnu.no" } });
    await userEvent.click(screen.getByRole("button", { name: "+ Phone" }));
    const rows = document.querySelectorAll(".kl-row");
    const added = rows[DATA.contacts.length] as HTMLElement;
    fireEvent.input(await within(added).findByLabelText(/^Number/), { target: { value: "+47 22 12 34 56" } });
    await waitFor(() => expect(added.querySelector(".kf-ok")?.textContent).toMatch(/\+47 22 12 34 56 · Norway/), { timeout: 5000 });
    await userEvent.click(screen.getByRole("button", { name: /^Full CV/ }));
    const full = document.querySelector('[data-pick="cv_full"]') as HTMLElement;
    const phone = within(full).getByLabelText("Phone") as HTMLSelectElement;
    const opt = [...phone.options].find((o) => o.textContent?.includes("+47"))!;
    fireEvent.change(phone, { target: { value: opt.value } });
    // Settings autosaves like every screen (owner, 2026-12-07): no Save click
    await waitFor(async () => {
      const after = await su.collection("profile").getOne(r.id);
      expect(after.pending).toBe(true);
      expect(after.data.identity.job_title).toBe("PhD candidate");
      expect(after.data.contacts.find((c: any) => c.id === "em2").value).toBe("teza@ntnu.no");
      expect(after.data.picks.cv_full.email).toBe("em2"); // the pick keeps the id
      const ph = after.data.contacts.find((c: any) => c.kind === "phone");
      expect(ph.id).toMatch(/^[a-z0-9]{6}$/);
      expect(ph).toMatchObject({ value: "+4722123456", display: "+47 22 12 34 56", label: "Work" });
      expect(after.data.picks.cv_full.phone).toBe(ph.id);
      expect(after.data.homepage).toEqual(DATA.homepage);
    });
  });

  test("a removed entry that a surface picks shows a warning; Remove missing picks clears it", async () => {
    await singleton("profile", DATA);
    render(<SettingsScreen route={route("settings", "contacts")} />);
    await userEvent.click(await screen.findByRole("button", { name: "More for ORCID link (contact 3)" }));
    await userEvent.click(screen.getByRole("button", { name: "Remove" }));
    await userEvent.click(screen.getAllByRole("button", { name: "Remove" }).at(-1)!); // the confirm
    const warn = await waitFor(() => document.querySelector("[data-contact-warnings]") as HTMLElement);
    expect(warn.textContent).toContain("Full CV, links: the picked entry is not in the list.");
    expect(warn.textContent).toContain("About page, links");
    await userEvent.click(within(warn).getByRole("button", { name: "Remove missing picks" }));
    await waitFor(() => expect(document.querySelector("[data-contact-warnings]")).toBeNull());
  });
});

describe("Based in (Profile, 2026-12-05)", () => {
  test("the starting value shows until Save this; then based_in is a pending change; an edit saves; the profile record is not touched", async () => {
    const r = await singleton("settings", { work_filters: { conditions: ["CKD"] } });
    await singleton("profile", { identity: { name: "Htun" } });
    render(<SettingsScreen route={route("settings", "profile")} />);
    const box = (await screen.findByRole("heading", { name: "Based in" })).closest('[data-section="based-in"]') as HTMLElement;
    expect((within(box).getByLabelText("Time zone") as HTMLInputElement).value).toBe("Asia/Bangkok");
    expect((within(box).getByLabelText("To time zone") as HTMLInputElement).value).toBe("Europe/Oslo");
    expect((within(box).getByLabelText("City") as HTMLInputElement).value).toBe("Trondheim");
    expect(box.querySelector("[data-based-line]")!.textContent).toBe("Now: Bangkok (Asia/Bangkok).");
    expect(within(box).getByText(/Default: Trondheim/)).toBeTruthy();
    await userEvent.click(within(box).getByRole("button", { name: "Save this" }));
    await waitFor(async () => {
      const after = await su.collection("settings").getOne(r.id);
      expect(after.pending).toBe(true);
      expect(after.data.based_in).toEqual({ zone: "Asia/Bangkok", city: "Bangkok", lat: 13.775, lon: 100.524,
        moves: [{ from: "2027-01-19", zone: "Europe/Oslo", city: "Trondheim", lat: 63.421, lon: 10.391 }] });
      expect(after.data.work_filters).toEqual({ conditions: ["CKD"] });
    }, { timeout: 5000 });
    await waitFor(() => expect(within(box).queryByRole("button", { name: "Save this" })).toBeNull());
    fireEvent.input(within(box).getByLabelText("City name"), { target: { value: "Salaya" } });
    await waitFor(async () => {
      expect((await su.collection("settings").getOne(r.id)).data.based_in.city).toBe("Salaya");
    }, { timeout: 5000 });
  });
});

describe("Two forms on one item (2026-12-07)", () => {
  test("Based in and Working hours autosave the settings item without losing each other's change", async () => {
    const r = await singleton("settings", { work_filters: { conditions: ["CKD"] }, based_in: { zone: "Asia/Bangkok", city: "Bangkok" } });
    render(<SettingsScreen route={route("settings", "profile")} />);
    const based = (await screen.findByRole("heading", { name: "Based in" })).closest('[data-section="based-in"]') as HTMLElement;
    const work = (await screen.findByRole("heading", { name: "Working hours" })).closest('[data-section="work-settings"]') as HTMLElement;
    fireEvent.input(within(based).getByLabelText("City name"), { target: { value: "Salaya" } });
    fireEvent.input(within(work).getByLabelText("At work"), { target: { value: "Busy" } });
    await waitFor(async () => {
      const after = await su.collection("settings").getOne(r.id);
      expect(after.data.based_in.city).toBe("Salaya");
      expect(after.data.work.texts.work).toBe("Busy");
      expect(after.data.work_filters).toEqual({ conditions: ["CKD"] });
    }, { timeout: 5000 });
    fireEvent.input(within(based).getByLabelText("City name"), { target: { value: "Nonthaburi" } });
    await waitFor(async () => expect((await su.collection("settings").getOne(r.id)).data.based_in.city).toBe("Nonthaburi"), { timeout: 5000 });
    expect((await su.collection("settings").getOne(r.id)).data.work.texts.work).toBe("Busy");
    expect(screen.queryByText("Saved somewhere else")).toBeNull(); // no conflict dialog for our own saves
    await waitFor(() => expect(document.querySelector("[data-save-bar]")!.textContent).toMatch(/on the site after Publish/));
  });

  test("Contacts and Profile autosave the profile item without losing each other's change", async () => {
    const r = await singleton("profile", { cv: { show_qs_rankings: false }, identity: { name: "Htun" }, contacts: [], picks: {} });
    render(<><SettingsScreen route={route("settings", "contacts")} /><SettingsScreen route={route("settings", "profile")} /></>);
    fireEvent.input(await screen.findByLabelText("Job title"), { target: { value: "PhD candidate" } });
    await userEvent.click(await screen.findByLabelText("QS rankings on CV"));
    await waitFor(async () => {
      const after = await su.collection("profile").getOne(r.id);
      expect(after.data.identity.job_title).toBe("PhD candidate");
      expect(after.data.cv.show_qs_rankings).toBe(true);
    }, { timeout: 5000 });
    fireEvent.input(screen.getByLabelText("Job title"), { target: { value: "Researcher" } });
    await waitFor(async () => expect((await su.collection("profile").getOne(r.id)).data.identity.job_title).toBe("Researcher"), { timeout: 5000 });
    expect((await su.collection("profile").getOne(r.id)).data.cv.show_qs_rankings).toBe(true);
    expect(screen.queryByText("Saved somewhere else")).toBeNull();
  });
});

describe("Settings", () => {
  test("topic groups: reorder, add from suggestions; IELTS checked; unknown keys read-only", async () => {
    const data = {
      work_filters: { conditions: ["Hypertension", "CKD"], datasource: [], methods: ["Cox"] },
      ielts: { sittings: [{ date: "2019-01-19", listening: 8.5, reading: 9, writing: 6.5, speaking: 6, overall: 7.5 }] },
      themes: [{ id: "duck", label: "Duck", light: { primary: "#9c5010" } }],
      mystery: { a: 1 },
    };
    const r = await singleton("settings", data);
    const tag = uniq("Dementia");
    await createDraft("works", { type: "journal", title: uniq("W"), url: `/works/journal/${uniq("w")}/`, conditions: [tag] });
    const { rerender } = render(<SettingsScreen route={route("settings", "topics")} />);
    // 4-tab settings IA (2026-12-27): Identity, Schedule, Site, Tiles; legacy "topics" routes to Site with Topics open
    const tabs = await screen.findByRole("navigation", { name: "Settings sections" });
    expect(within(tabs).getAllByRole("link").map((a) => a.textContent)).toEqual(["Identity", "Schedule", "Site", "Tiles"]);
    expect(within(tabs).getByRole("link", { name: "Site" }).getAttribute("aria-current")).toBe("page");
    expect(await screen.findByText(/The Works filters show these first/)).toBeTruthy();
    // Alt+↑ moves a row (the drag handle's keyboard way)
    fireEvent.keyDown(await screen.findByLabelText(/^CKD\. Alt and arrow keys/), { key: "ArrowUp", altKey: true });
    const sugg = await screen.findByRole("group", { name: "Suggestions for Conditions" });
    await userEvent.click(within(sugg).getByRole("button", { name: `+ ${tag}` }));
    expect(screen.getByText("Other settings (read-only)")).toBeTruthy();
    expect(screen.getByText("Mystery")).toBeTruthy();
    expect(screen.queryByLabelText("Writing")).toBeNull(); // IELTS is its own tab
    // the IELTS tab shares the form: the topic edits stay
    rerender(<SettingsScreen route={route("settings", "ielts")} />);
    await userEvent.click(await screen.findByRole("button", { name: /^Sitting 1 · 19 Jan 2019\. Open/ }));
    const sitting = await screen.findByRole("group", { name: "Sitting 1 · 19 Jan 2019" }); // day-month-year
    expect(within(sitting).getByLabelText("Test day").getAttribute("aria-required")).toBe("true");
    expect(within(sitting).getByText("Test day").classList.contains("req")).toBe(true);
    // a band out of range blocks the save (the form saves by itself once it is valid)
    fireEvent.input(screen.getByLabelText("Writing"), { target: { value: "9.3" } });
    expect(await screen.findByText(/Writing: A band is 0 to 9 in steps of 0.5/)).toBeTruthy();
    fireEvent.input(screen.getByLabelText("Writing"), { target: { value: "7" } });
    await waitFor(async () => {
      const after = await su.collection("settings").getOne(r.id);
      expect(after.pending).toBe(true);
      expect(after.data.work_filters.conditions).toEqual(["CKD", "Hypertension", tag]);
      expect(after.data.ielts.sittings[0].writing).toBe(7);
      expect(after.data.mystery).toEqual({ a: 1 });
      expect(after.data.themes[0].light.primary).toBe("#9c5010");
    }, { timeout: 5000 });
  });

  test("Languages: Show the Burmese site (off when missing) saves burmese_enabled as a pending change", async () => {
    const r = await singleton("settings", { work_filters: { conditions: ["CKD"] } });
    expect(burmeseLive(await su.collection("settings").getOne(r.id))).toBe(false);
    render(<SettingsScreen route={route("settings", "languages")} />);
    const box = await screen.findByRole("checkbox", { name: "Show Burmese site" }) as HTMLInputElement;
    expect(box.checked).toBe(false);
    expect(screen.getByText(/Off: the site has no Burmese pages/)).toBeTruthy();
    await userEvent.click(box);
    await waitFor(async () => {
      const after = await su.collection("settings").getOne(r.id);
      expect(after.pending).toBe(true);
      expect(after.data.burmese_enabled).toBe(true);
      expect(after.data.work_filters.conditions).toEqual(["CKD"]);
      expect(burmeseLive(narrow("settings", after))).toBe(false); // live only after the publish
    }, { timeout: 5000 });
    expect(screen.queryByText("Other settings (read-only)")).toBeNull();
    expect(burmeseLive({ published: { data: { burmese_enabled: true } } } as any)).toBe(true);
  });

  test("Languages: Show the exhibition to first visits (on when missing) saves exhibition_gate false, on removes the key", async () => {
    const r = await singleton("settings", { work_filters: { conditions: ["CKD"] } });
    render(<SettingsScreen route={route("settings", "languages")} />);
    const box = await screen.findByRole("checkbox", { name: "Show the exhibition to first visits" }) as HTMLInputElement;
    expect(box.checked).toBe(true);
    expect(screen.getByText("Off: every visit opens the home page. The exhibition page stays.")).toBeTruthy();
    await userEvent.click(box);
    await waitFor(async () => {
      const after = await su.collection("settings").getOne(r.id);
      expect(after.pending).toBe(true);
      expect(after.data.exhibition_gate).toBe(false);
      expect(after.data.work_filters.conditions).toEqual(["CKD"]);
    }, { timeout: 5000 });
    await userEvent.click(box);
    await waitFor(async () => {
      const after = await su.collection("settings").getOne(r.id);
      expect("exhibition_gate" in after.data).toBe(false);
    }, { timeout: 5000 });
    expect(screen.queryByText("Other settings (read-only)")).toBeNull();
    expect(withGate({ a: 1, exhibition_gate: false }, true)).toEqual({ a: 1 });
    expect(withGate({ a: 1 }, false)).toEqual({ a: 1, exhibition_gate: false });
  });

  test("Languages › Search: Search description saves search_description with a live count; empty removes the key", async () => {
    const r = await singleton("settings", { work_filters: { conditions: ["CKD"] } });
    render(<SettingsScreen route={route("settings", "languages")} />);
    const box = await screen.findByRole("textbox", { name: "Search description" }) as HTMLTextAreaElement;
    expect(box.value).toBe("");
    expect(box.maxLength).toBe(160);
    expect(screen.getByText("0 of 160 characters. Empty: the Name tile line.")).toBeTruthy();
    await userEvent.type(box, "Studies clinical data.");
    expect(screen.getByText("22 of 160 characters. Empty: the Name tile line.")).toBeTruthy();
    await waitFor(async () => {
      const after = await su.collection("settings").getOne(r.id);
      expect(after.pending).toBe(true);
      expect(after.data.search_description).toBe("Studies clinical data.");
      expect(after.data.work_filters.conditions).toEqual(["CKD"]);
    }, { timeout: 5000 });
    await userEvent.clear(box);
    await waitFor(async () => {
      const after = await su.collection("settings").getOne(r.id);
      expect("search_description" in after.data).toBe(false);
    }, { timeout: 5000 });
    expect(screen.queryByText("Other settings (read-only)")).toBeNull();
    expect(withSearchDescription({ a: 1, search_description: "x" }, "  ")).toEqual({ a: 1 });
    expect(withSearchDescription({ a: 1 }, "y")).toEqual({ a: 1, search_description: "y" });
  });

  test("Ducks (holidays, 2026-12-05): the seed rules show until a change saves them; a bad day blocks the save; a date wins over all; the rare duck", async () => {
    const r = await singleton("settings", { work_filters: { conditions: ["CKD"] } });
    render(<SettingsScreen route={route("settings", "ducks")} />);
    // folded: the groups, then one line per rule; Edit opens it
    await userEvent.click(await screen.findByRole("button", { name: /^Myanmar / }));
    await userEvent.click(screen.getByRole("button", { name: /^Birthday / }));
    await userEvent.click(await screen.findByRole("button", { name: "Edit rule 5 · Thingyan, the Myanmar water festival" }));
    await userEvent.click(screen.getByRole("button", { name: "Edit rule 1 · Birthday duck. Another lap around the sun." }));
    const thingyan = await screen.findByRole("group", { name: "Rule 5 · Thingyan, the Myanmar water festival" });
    expect(screen.getByRole("group", { name: "Rule 1 · Birthday duck. Another lap around the sun." })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Remove rule 1" })).toBeNull(); // the fixed rows stay
    expect(screen.getByRole("button", { name: "Remove rule 5" })).toBeTruthy();
    expect(screen.getByText("Default rules, not saved yet.")).toBeTruthy();
    expect(document.querySelector("[data-today]")!.textContent).toMatch(/^Today, /);
    expect((within(thingyan).getByLabelText("From") as HTMLInputElement).value).toBe("04-13");
    expect(within(thingyan).getByText("thingyan")).toBeTruthy();
    // a bad day: an error, nothing saved
    fireEvent.input(within(thingyan).getByLabelText("Until"), { target: { value: "04-32" } });
    expect(await screen.findByText("Write both days as MM-DD (for example 12-20).")).toBeTruthy();
    fireEvent.input(within(thingyan).getByLabelText("Until"), { target: { value: "04-15" } });
    // a dated event: on top, above the birthday, with its own duck
    await userEvent.click(screen.getByRole("button", { name: "Add date" }));
    const added = screen.getByRole("group", { name: "Rule 1" });
    expect(screen.getByRole("heading", { name: /^Your dates \(win over all\) / })).toBeTruthy();
    fireEvent.input(within(added).getByLabelText("From"), { target: { value: "2027-03-01" } });
    fireEvent.input(within(added).getByLabelText("Until"), { target: { value: "2027-03-03" } });
    fireEvent.input(within(added).getByLabelText("Label"), { target: { value: "Paper accepted" } });
    await userEvent.click(within(added).getByRole("button", { name: /Choose|Duck/ }));
    const panel = within(added).getByRole("group", { name: "Pick a duck" });
    expect(panel.querySelector('[data-duck="auto"]')).toBeNull(); // a rule always names a duck
    fireEvent.click(panel.querySelector<HTMLButtonElement>('[data-duck="published"]')!);
    await userEvent.click(screen.getByRole("checkbox", { name: "Show rare duck" }));
    fireEvent.input(screen.getByLabelText("One visit in"), { target: { value: "50" } });
    await waitFor(async () => {
      const after = await su.collection("settings").getOne(r.id);
      expect(after.pending).toBe(true);
      const rules = after.data.duck_rules.rules;
      expect(rules[0]).toEqual({ date_from: "2027-03-01", date_until: "2027-03-03", duck: "published", label: "Paper accepted", group: "dates" });
      expect(rules[1]).toMatchObject({ kind: "birthday" });
      expect(rules[2]).toMatchObject({ kind: "aurora" });
      expect(rules[3]).toMatchObject({ duck: "songkran", group: "th", first: true });
      expect(rules[4]).toMatchObject({ duck: "santa", group: "global", first: true });
      expect(rules[5]).toMatchObject({ from: "04-13", until: "04-15", duck: "thingyan", group: "mm" });
      expect(after.data.duck_rules.rare).toEqual({ duck: "sceptic", one_in: 50 });
      expect(after.data.work_filters.conditions).toEqual(["CKD"]);
    }, { timeout: 5000 });
    expect(screen.queryByText("Default rules, not saved yet.")).toBeNull();
  });

  test("helpers", () => {
    expect(tagSuggestions([{ conditions: ["a", "b"] }, { conditions: ["b"] }, { conditions: ["c"], unpublish: true }] as any, "conditions")).toEqual(["b", "a"]);
    expect(ieltsProblems([{ date: "", listening: 8, reading: "", writing: 6, speaking: 6, overall: 7 }] as any)).toMatchObject({
      "ielts.0.date": expect.any(String), "ielts.0.reading": expect.any(String),
    });
  });

  test("4-tab layout (2026-12-27): default Identity, Schedule summary + folded texts, Site redirects search + inline add", async () => {
    await singleton("settings", { work_filters: { conditions: ["CKD"] }, based_in: { zone: "Asia/Bangkok", city: "Bangkok" } });
    // Default #/settings opens Identity
    const { rerender, container } = render(<SettingsScreen route={route("settings")} />);
    const tabs = await screen.findByRole("navigation", { name: "Settings sections" });
    expect(within(tabs).getByRole("link", { name: "Identity" }).getAttribute("aria-current")).toBe("page");
    // Schedule shows live summary banner and folds Custom status texts
    rerender(<SettingsScreen route={route("settings", "schedule")} />);
    const summary = await waitFor(() => {
      const el = container.querySelector("[data-schedule-summary]");
      expect(el).toBeTruthy();
      return el!;
    });
    expect(summary.textContent).toContain("Now: Bangkok");
    const customTexts = (await screen.findByText("Custom status texts")).closest("details");
    expect(customTexts?.open).toBe(false);
    // Site redirects: inline search (above 5 items) and inline + Add redirect form
    const fromA = `/${uniq("alpha")}/`;
    const fromB = `/${uniq("beta")}/`;
    await createDraft("redirects", { from: fromA, to: "https://example.org/a", code: 301 });
    await createDraft("redirects", { from: fromB, to: "https://example.org/b", code: 301 });
    for (let i = 0; i < 4; i++) await createDraft("redirects", { from: `/${uniq(`pad${i}`)}/`, to: "https://example.org/p", code: 301 });
    rerender(<SettingsScreen route={route("settings", "site")} />);
    expect(await screen.findByText(fromA)).toBeTruthy();
    const search = screen.getByLabelText("Search redirects") as HTMLInputElement;
    fireEvent.input(search, { target: { value: fromA } });
    expect(screen.getByText(fromA)).toBeTruthy();
    expect(screen.queryByText(fromB)).toBeNull();
    fireEvent.input(search, { target: { value: "" } });
    await userEvent.click(screen.getByRole("button", { name: "+ Add redirect" }));
    const fromNew = `/${uniq("inline")}/`;
    fireEvent.input(screen.getByLabelText("Old address"), { target: { value: fromNew } });
    fireEvent.input(screen.getByLabelText("New address"), { target: { value: "https://example.org/inline" } });
    await userEvent.click(screen.getByRole("button", { name: "Add redirect" }));
    await waitFor(async () => {
      const [r] = (await su.collection("redirects").getList(1, 1, { filter: su.filter("from = {:f}", { f: fromNew }) })).items;
      expect(r).toMatchObject({ to: "https://example.org/inline", code: 301, pending: true });
    });
  });
});

// ------------------------------------------------------------------ Redirects

describe("Redirects", () => {
  const known = knownAddresses(
    [{ url: "/about/", published: { url: "/about/" } }, { url: "/gone/", unpublish: true, published: { url: "/gone/" } }] as any,
    [{ url: "/posts/new-name/", published: null }] as any,
    [{ path: "/docs/a.pdf" }] as any,
  );

  test("`to` must exist on the site or be a full link; `from` is a site path", () => {
    expect(redirectErrors({ from: "/old/", to: "/posts/new-name/", code: 301 }, known)).toEqual({});
    expect(redirectErrors({ from: "/old/", to: "/docs/a.pdf", code: 302 }, known)).toEqual({});
    expect(redirectErrors({ from: "/old/", to: "https://example.org/x", code: 301 }, known)).toEqual({});
    expect(redirectErrors({ from: "/old/", to: "/nowhere/", code: 301 }, known).to).toMatch(/No page or file/);
    expect(redirectErrors({ from: "/old/", to: "/gone/", code: 301 }, known).to).toMatch(/No page or file/);
    expect(redirectErrors({ from: "old", to: "https://", code: 301 }, known)).toMatchObject({ from: expect.any(String), to: expect.any(String) });
    expect(redirectErrors({ from: "/a/", to: "/a/", code: 301 }, { all: new Set(["/a/"]), live: new Set() }).to).toMatch(/same/);
    expect(redirectErrors({ from: "/x/", to: "/about/", code: 307 }, known).code).toBeTruthy();
    expect(redirectErrors({ from: "/dup/", to: "/about/", code: 301 }, known, [{ from: "/dup/" }] as any).from).toMatch(/Another redirect/);
  });

  test("warns when `from` is a live page", () => {
    expect(redirectWarnings({ from: "/about/" }, known)[0]).toMatch(/live page/);
    expect(redirectWarnings({ from: "/old/" }, known)).toEqual([]);
  });

  test("form: refuses an unknown target, saves a valid one as a draft", async () => {
    location.hash = "#/settings/redirect/new";
    render(<SettingsScreen route={route("settings", "redirect", "new")} />);
    const from = `/${uniq("old")}/`;
    fireEvent.input(await screen.findByLabelText("Old address"), { target: { value: from } });
    fireEvent.input(screen.getByLabelText("New address"), { target: { value: "/no/such/page/" } });
    await userEvent.click(saveBtn());
    expect(await screen.findByText(/No page or file on the site has this address/)).toBeTruthy();
    fireEvent.input(screen.getByLabelText("New address"), { target: { value: "https://example.org/new" } });
    await userEvent.click(saveBtn());
    await waitFor(async () => {
      const [r] = (await su.collection("redirects").getList(1, 1, { filter: su.filter("from = {:f}", { f: from }) })).items;
      expect(r).toMatchObject({ to: "https://example.org/new", code: 301, pending: true, published: null });
    });
  });
});

// ------------------------------------------------------------------ People

describe("People", () => {
  test("ORCID check digit", () => {
    expect(orcidProblem("")).toBe("");
    expect(orcidProblem("0000-0002-1825-0097")).toBe("");
    expect(orcidProblem(uniqOrcid())).toBe(""); // the test helper makes valid iDs
    expect(orcidProblem("https://orcid.org/0000-0001-9991-386X")).toBe("");
    expect(orcidProblem("0000-0002-1825-0098")).toMatch(/check digit/);
    expect(orcidProblem("1234")).toMatch(/0000-0002-1825-0097/);
  });

  test("merge plan: references rewritten, affiliation keys mapped, a double author becomes one row", () => {
    const source = { id: "s", key: "dup", name: "J Attia", orcid: "", affiliations: [{ key: "ncl", text: "University of Newcastle, Australia" }, { key: "hmri", text: "Hunter Medical Research Institute" }] } as any;
    const target = { id: "t", key: "attia", name: "John Attia", orcid: "0000-0001-9800-1308", affiliations: [{ key: "newcastle", text: "University of Newcastle, Australia" }] } as any;
    const works = [
      { id: "w1", title: "One", authors: [{ person: "me", affiliations: ["rama"], highlight: true }, { person: "dup", affiliations: ["ncl", "hmri"], highlight: false }] },
      { id: "w2", title: "Two", authors: [{ person: "attia", affiliations: ["newcastle"], highlight: false }, { person: "dup", affiliations: ["hmri"], highlight: false }] },
      { id: "w3", title: "Three", authors: [{ person: "other", affiliations: [] }] },
      { id: "w4", title: "Old shape", authors: [{ id: "dup", highlight: false }] },
    ] as any;
    const map = defaultKeyMap(source, target);
    expect(map).toEqual({ ncl: "newcastle", hmri: "" });
    const plan = planMerge(source, target, works, map);
    expect(plan.keyMap).toEqual({ ncl: "newcastle", hmri: "hmri" });
    expect(plan.affiliations.map((a) => a.key)).toEqual(["newcastle", "hmri"]);
    expect(plan.works.map((w) => w.id)).toEqual(["w1", "w2", "w4"]);
    expect(plan.works[0].authors[1]).toEqual({ person: "attia", affiliations: ["newcastle", "hmri"], highlight: false });
    expect(plan.works[1].authors).toEqual([{ person: "attia", affiliations: ["newcastle", "hmri"], highlight: false }]);
    expect(plan.works[2].authors).toEqual([{ person: "attia", affiliations: ["newcastle", "hmri"], highlight: false }]);
    expect(plan.orcid).toBe("0000-0001-9800-1308");
  });

  test("person form: affiliations add, reorder, ORCID checked, Open link, Used in N works", async () => {
    const key = uniq("p").toLowerCase();
    const p = await published("researchers", { key, name: "Ada Example", short_name: "Example", orcid: "", self: false, affiliations: [{ key: "a1", text: "Org One" }] });
    await createDraft("works", { type: "journal", title: uniq("PW"), url: `/works/journal/${uniq("pw")}/`, authors: [{ person: key, affiliations: ["a1"], highlight: false }] });
    render(<PeopleScreen route={route("people", p.id)} />);
    expect(await screen.findByText("Used in 1 work")).toBeTruthy();
    expect((screen.getByLabelText("ID") as HTMLInputElement).readOnly).toBe(true);
    // a1 is ticked in a work: its key stays and it cannot be removed
    expect((screen.getByRole("button", { name: "Remove affiliation 1" }) as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: "Add affiliation" }));
    fireEvent.input(screen.getByLabelText("Affiliation 2"), { target: { value: "Department of Things, Faculty of Medicine, Vajira Hospital" } });
    expect((screen.getByLabelText("Affiliation 2 ID") as HTMLInputElement).value).toBe("vajira");
    await userEvent.click(screen.getByRole("button", { name: "Move affiliation 2 earlier" }));
    fireEvent.input(screen.getByLabelText("ORCID iD"), { target: { value: "0000-0002-1825-0098" } });
    await userEvent.click(saveBtn());
    expect(await screen.findByText(/wrong check digit/)).toBeTruthy();
    const orcid = uniqOrcid();
    fireEvent.input(screen.getByLabelText("ORCID iD"), { target: { value: `https://orcid.org/${orcid}` } });
    expect(screen.getByRole("link", { name: "Open the ORCID page" }).getAttribute("href")).toBe(`https://orcid.org/${orcid}`);
    await userEvent.click(saveBtn());
    await waitFor(async () => {
      const after = await su.collection("researchers").getOne(p.id);
      expect(after.pending).toBe(true);
      expect(after.orcid).toBe(orcid);
      expect(after.affiliations).toEqual([{ key: "vajira", text: "Department of Things, Faculty of Medicine, Vajira Hospital" }, { key: "a1", text: "Org One" }]);
    });
  });

  test("Merge into…: dialog lists the works; confirm saves works, target and removal as pending", async () => {
    const sk = uniq("dup").toLowerCase();
    const tk = uniq("tgt").toLowerCase();
    const source = await published("researchers", { key: sk, name: `Jon ${sk}`, affiliations: [{ key: "ncl", text: "University of Newcastle, Australia" }, { key: "hmri", text: "Hunter Medical Research Institute" }] });
    const target = await published("researchers", { key: tk, name: `John ${tk}`, orcid: uniqOrcid(), affiliations: [{ key: "newcastle", text: "University of Newcastle, Australia" }] });
    const wt = uniq("Merged work ");
    const w = await published("works", { type: "journal", title: wt, url: `/works/journal/${uniq("mw")}/`, authors: [{ person: sk, affiliations: ["ncl", "hmri"], highlight: false }] });
    render(<PeopleScreen route={route("people", source.id)} />);
    await userEvent.click(await screen.findByRole("button", { name: "Merge into…" }));
    const dialog = await screen.findByRole("dialog", { name: /Merge Jon/ });
    await userEvent.type(within(dialog).getByLabelText("Merge into"), tk);
    await userEvent.click(await within(dialog).findByRole("button", { name: new RegExp(`John ${tk}`) }));
    expect(within(dialog).getByRole("link", { name: wt })).toBeTruthy();
    expect((within(dialog).getByLabelText("Map ncl") as HTMLSelectElement).value).toBe("newcastle");
    expect((within(dialog).getByLabelText("Map hmri") as HTMLSelectElement).value).toBe("");
    await userEvent.click(within(dialog).getByRole("button", { name: `Merge into John ${tk}` }));
    await waitFor(() => expect(location.hash).toBe(`#/people/${target.id}`));
    const [ws, ts, ss] = await Promise.all([
      su.collection("works").getOne(w.id), su.collection("researchers").getOne(target.id), su.collection("researchers").getOne(source.id),
    ]);
    expect(ws.authors).toEqual([{ person: tk, affiliations: ["newcastle", "hmri"], highlight: false }]);
    expect(ws.pending).toBe(true);
    expect(ws.published.authors[0].person).toBe(sk); // live until Publish
    expect(ts.affiliations.map((a: any) => a.key)).toEqual(["newcastle", "hmri"]);
    expect(ts.pending).toBe(true);
    expect(ss.unpublish).toBe(true);
  });

  test("applyMerge deletes a draft source", async () => {
    const s = await createDraft("researchers", { key: uniq("d").toLowerCase(), name: "Draft dup", affiliations: [] });
    const t = await published("researchers", { key: uniq("t").toLowerCase(), name: "Target", affiliations: [] });
    await applyMerge(s.id, t.id, {});
    await expect(su.collection("researchers").getOne(s.id)).rejects.toBeTruthy();
  });

  test("institution form", async () => {
    const i = await published("institutions", { key: uniq("inst").toLowerCase(), name: "Uni", short_name: "U", url: "https://u.example/", country: "TH", data: { logo: "images/institutions/u.png", fit: "fill", rights: "R" } });
    render(<PeopleScreen route={route("people", "institution", i.id)} />);
    expect((await screen.findByLabelText("Logo file") as HTMLInputElement).readOnly).toBe(false); // editable since 2026-12-05: it points at a Media file
    fireEvent.input(screen.getByLabelText("Short name"), { target: { value: "UU" } });
    fireEvent.change(screen.getByLabelText("Logo fit"), { target: { value: "contain" } });
    await userEvent.click(saveBtn());
    await waitFor(async () => {
      const after = await su.collection("institutions").getOne(i.id);
      expect(after).toMatchObject({ short_name: "UU", pending: true, data: { logo: "images/institutions/u.png", fit: "contain", rights: "R" } });
    });
  });
});

// ------------------------------------------------------------------ Home add-tile menu, post settings

describe("Add-tile gallery", () => {
  test("lists every registry type; a single type on the board cannot be added again; a card adds at the typical size", async () => {
    const onAdd = vi.fn();
    const data = { works: [], posts: [], files: [], unsplash: [], live: {}, now: new Date(), seed: 1 };
    render(<Library tiles={[{ id: "n", type: "Name" } as any]} busy={false} onAdd={onAdd} data={data} onClose={() => {}} />);
    const items = screen.getAllByRole("listitem");
    expect(items.map((li) => li.getAttribute("data-type")).sort()).toEqual(Object.keys(REGISTRY).sort());
    for (const [type, spec] of Object.entries(REGISTRY)) {
      const btn = screen.getByRole("button", { name: `Add ${spec.label}` });
      expect(btn.getAttribute("aria-disabled")).toBe(type === "Name" ? "true" : null);
    }
    expect(screen.getByText(/Already on the desktop board/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Add Name and hidden duck" }));
    expect(onAdd).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Add Clock" }));
    expect(onAdd).toHaveBeenCalledWith("Clock", undefined, undefined);
  });
});

describe("Post details", () => {
  test("cover choices use the body's image names", () => {
    const r = { images: ["cover_abc.webp", "x_def.png"], published: { image_names: { "cover.webp": "cover_abc.webp", "gone.png": "gone_1.png" } } } as any;
    expect(coverChoices(r, { "cover.webp": "u1", "x_def.png": "u2" })).toEqual([{ value: "cover.webp", url: "u1" }, { value: "x_def.png", url: "u2" }]);
  });

  test("summary and kind save with the post; no Mermaid or Math toggles (Phase 0: Mermaid is found in the text)", async () => {
    const t = uniq("settings-post");
    const post = await createDraft("posts", { title: t, url: `/posts/${t}/`, slug: t, kind: "essay", lang: "en", date: "2026-01-02 00:00:00.000Z" });
    render(<PostsScreen route={route("posts", post.id)} />);
    fireEvent.input(await screen.findByLabelText("Summary"), { target: { value: "A short summary." } });
    expect(screen.queryByLabelText("Mermaid diagrams")).toBeNull();
    expect(screen.queryByLabelText(/^Show math/)).toBeNull(); // only when the text has math or the flag is on
    fireEvent.change(screen.getByLabelText("Type"), { target: { value: "tool" } });
    expect((screen.getByLabelText("Cover image") as HTMLSelectElement).disabled).toBe(true); // no images yet
    await userEvent.click(saveBtn());
    await waitFor(async () => {
      const after = await su.collection("posts").getOne(post.id);
      expect(after).toMatchObject({ summary: "A short summary.", mermaid: false, kind: "tool", cover: "" });
    });
  });

  test("Duck (more ducks pass): Automatic by default; a kit duck saves to posts.duck; the Burmese version keeps it", async () => {
    const t = uniq("duck-post");
    const post = await createDraft("posts", { title: t, url: `/posts/${t}/`, slug: t, kind: "essay", lang: "en", date: "2026-01-02 00:00:00.000Z" });
    render(<PostsScreen route={route("posts", post.id)} />);
    const field = await waitFor(() => { const el = document.querySelector<HTMLElement>('.duck-pick[data-key="duck"]'); expect(el).toBeTruthy(); return el!; });
    expect(within(field).getByText("Automatic (duck)")).toBeTruthy();
    await userEvent.click(within(field).getByRole("button", { name: /Duck/ }));
    const panel = within(field).getByRole("group", { name: "Pick a duck" });
    expect(panel.querySelector('[data-duck="auto"]')!.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(panel.querySelector<HTMLButtonElement>('[data-duck="book"]')!);
    await waitFor(async () => expect((await su.collection("posts").getOne(post.id)).duck).toBe("book"), { timeout: 5000 });
    // "Hide the duck" hides the picker
    await userEvent.click(screen.getByRole("checkbox", { name: "Hide the duck" }));
    expect(document.querySelector('.duck-pick[data-key="duck"]')).toBeNull();
    await userEvent.click(screen.getByRole("checkbox", { name: "Hide the duck" }));
    await userEvent.click(screen.getByRole("button", { name: "Add Burmese version" }));
    await waitFor(async () => {
      const twins = await su.collection("posts").getFullList({ filter: su.filter("translation_of = {:id}", { id: post.id }) });
      expect(twins.map((x) => x.duck)).toEqual(["book"]);
    }, { timeout: 5000 });
    expect(postDuckProblem("no-such-duck")).toMatch(/not a kit duck/);
    expect(["", "auto", "duck", "book"].map(postDuckProblem)).toEqual(["", "", "", ""]);
  });
});
