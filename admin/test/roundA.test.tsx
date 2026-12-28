// @pb
/**
 * Admin upgrade Round A (docs/plans/done/2026-12-03-admin-upgrade.md) against the throwaway
 * PocketBase: unsaved-change guard, local autosave and restore, Ctrl/Cmd+S, session
 * expiry (log-in dialog, then the save runs again), the conflict dialog, Pocket ID login,
 * dates, placeholders, CV labels, the Burmese-text label and the disabled-button style.
 */
import PocketBase, { BaseAuthStore } from "pocketbase";
import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/preact";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, inject, test, vi } from "vitest";
import { asker } from "../src/ui/ask";
import { App } from "../src/App";
import { cvLabel } from "../src/data";
import { login, nav, pb } from "../src/pb";
import PostsScreen from "../src/screens/Posts";
import { langLabel } from "../src/screens/Posts/PostsList";
import WorksScreen from "../src/screens/Works";
import { Login } from "../src/Login";
import { Shell } from "../src/ui/Shell";
import { Field } from "../src/ui/Field";
import { fmtDay } from "../src/ui/date";
import { AUTOSAVE_MS, anyDirty, confirmLeave, readDraft } from "../src/ui/safety";
import { timing } from "../src/forms/editor";
import { EDITOR, SUPERUSER } from "./creds";

// its own auth store: the app client keeps its login in localStorage, which these tests clear
const su = new PocketBase(inject("pbUrl"), new BaseAuthStore());
let n = 0;
const uniq = (p: string) => `${p}-${Date.now()}-${n++}`;
const route = (...params: string[]) => ({ screen: "posts" as const, params });
const title = () => screen.getByLabelText("Title") as HTMLInputElement;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function publishedPost(t = "Old title") {
  const url = `/posts/${uniq("ra")}/`;
  const f = { title: t, url, url_locked: true, kind: "essay", lang: "en", body: "old body", date: "2026-05-06 00:00:00.000Z" };
  return su.collection("posts").create({ ...f, published: f, published_at: "2026-05-06 00:00:00.000Z", pending: false });
}

/** A token that looks expired to the client (exp in the past). */
function expiredToken(): string {
  const b64 = (o: object) => btoa(JSON.stringify(o)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
  return `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ id: "x", type: "auth", collectionId: "x", exp: 1000 })}.sig`;
}

beforeAll(async () => {
  await su.collection("_superusers").authWithPassword(SUPERUSER.email, SUPERUSER.password);
});
beforeEach(async () => {
  document.body.innerHTML = ""; // a question the last test left open (its hash reset met a dirty form)
  localStorage.clear();
  if (!pb.authStore.isValid) await login(EDITOR.email, EDITOR.password);
});
afterEach(() => { cleanup(); location.hash = ""; vi.restoreAllMocks(); });

describe("no lost work", () => {
  // Q3 (UX redesign): a valid edit saves by itself; only an edit that cannot save yet
  // (a field error) keeps the leave guard and the local copy busy.
  beforeAll(() => { timing.typingMs = 30; });

  test("unsaved guard: an edit that cannot save asks before leaving; beforeunload is stopped", async () => {
    const p = await publishedPost();
    render(<PostsScreen route={route(p.id)} />);
    await waitFor(() => expect(title().value).toBe("Old title"));
    expect(anyDirty()).toBe(false);
    await userEvent.clear(title()); // no title: the save waits
    expect(anyDirty()).toBe(true);

    const ask = vi.spyOn(asker, "ask").mockResolvedValue(false);
    expect(await confirmLeave()).toBe(false);
    expect(ask).toHaveBeenCalledOnce();
    const ev = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
  });

  test("a valid edit does not ask: leaving saves it", async () => {
    const p = await publishedPost();
    timing.typingMs = 60_000; // the save still waits when the owner leaves
    try {
      render(<PostsScreen route={route(p.id)} />);
      await waitFor(() => expect(title().value).toBe("Old title"));
      await userEvent.type(title(), " leaving");
      const ask = vi.spyOn(asker, "ask").mockResolvedValue(false);
      expect(confirmLeave()).toBe(true);
      expect(ask).not.toHaveBeenCalled();
      await waitFor(async () => expect((await su.collection("posts").getOne(p.id)).title).toBe("Old title leaving"));
    } finally {
      timing.typingMs = 30;
    }
  });

  test("the app keeps the route when the owner stays", async () => {
    const p = await publishedPost();
    location.hash = `#/posts/${p.id}`;
    render(<App />);
    await waitFor(() => expect(title().value).toBe("Old title"));
    await userEvent.clear(title());
    vi.spyOn(asker, "ask").mockResolvedValue(false);
    location.hash = "#/works";
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    await sleep(50);
    expect(document.querySelector('[data-screen="posts"]')).toBeTruthy();
    expect(location.hash).toBe(`#/posts/${p.id}`);
    expect(title().value).toBe("");
  });

  test("local copy of an edit that cannot save; restore on return; cleared after the save", async () => {
    const p = await publishedPost();
    const first = render(<PostsScreen route={route(p.id)} />);
    await waitFor(() => expect(title().value).toBe("Old title"));
    await userEvent.clear(title()); // the save waits for a title
    fireEvent.input(screen.getByLabelText("Body"), { target: { value: "old body kept" } });
    // wait for the local copy itself, not a fixed time (AUTOSAVE_MS plus a margin flaked under load)
    await waitFor(() => expect(readDraft<any>(`posts/${p.id}`)?.value.body).toBe("old body kept"), { timeout: AUTOSAVE_MS + 5000 });
    first.unmount();
    expect((await su.collection("posts").getOne(p.id)).body).toBe("old body");

    render(<PostsScreen route={route(p.id)} />);
    expect(await screen.findByText(/Restore local copy from \d\d:\d\d, \d{1,2} \w{3} \d{4}\?/)).toBeTruthy();
    expect(title().value).toBe("Old title");
    await userEvent.click(screen.getByRole("button", { name: "Restore" }));
    expect(title().value).toBe("");
    await userEvent.type(title(), "New title");
    await waitFor(async () => {
      const r = await su.collection("posts").getOne(p.id);
      expect([r.title, r.body]).toEqual(["New title", "old body kept"]);
    });
    await waitFor(() => expect(readDraft(`posts/${p.id}`)).toBeNull());
    expect(anyDirty()).toBe(false);
  });

  test("Discard local copy drops it", async () => {
    const p = await publishedPost();
    localStorage.setItem(`htb-draft:posts/${p.id}`, JSON.stringify({ at: Date.now(), value: { title: "x" } }));
    render(<PostsScreen route={route(p.id)} />);
    await userEvent.click(await screen.findByRole("button", { name: "Discard local copy" }));
    expect(readDraft(`posts/${p.id}`)).toBeNull();
    expect(title().value).toBe("Old title");
  });

  test("Ctrl+S and Cmd+S save what waits at once", async () => {
    const p = await publishedPost();
    timing.typingMs = 60_000; // only the keys save here
    try {
      render(<PostsScreen route={route(p.id)} />);
      await waitFor(() => expect(title().value).toBe("Old title"));
      await userEvent.type(title(), " by key");
      const ev = new KeyboardEvent("keydown", { key: "s", ctrlKey: true, cancelable: true, bubbles: true });
      window.dispatchEvent(ev);
      expect(ev.defaultPrevented).toBe(true);
      await waitFor(async () => expect((await su.collection("posts").getOne(p.id)).title).toBe("Old title by key"));

      await userEvent.type(title(), " mac");
      fireEvent.keyDown(window, { key: "S", metaKey: true });
      await waitFor(async () => expect((await su.collection("posts").getOne(p.id)).title).toBe("Old title by key mac"));
    } finally {
      timing.typingMs = 30;
    }
  });
});

describe("session expiry", () => {
  beforeAll(() => { timing.typingMs = 30; });

  test("an expired login opens the log-in dialog over the form; the save runs after it", async () => {
    const p = await publishedPost();
    render(<Shell route={route(p.id)}><PostsScreen route={route(p.id)} /></Shell>);
    await waitFor(() => expect(title().value).toBe("Old title"));
    pb.authStore.save(expiredToken(), pb.authStore.record);
    expect(pb.authStore.isValid).toBe(false);
    // one input event, not key by key: under load a gap between two keys was longer than the
    // 30 ms autosave wait, so the dialog opened mid-word and took the rest of the keys
    fireEvent.input(title(), { target: { value: "Old title after expiry" } }); // the autosave meets the expired login

    const dialog = await screen.findByRole("dialog", { name: "Sign in to save" });
    expect(dialog).toBeTruthy();
    expect(title().value).toBe("Old title after expiry"); // the form is still there
    await userEvent.type(screen.getByLabelText("Email"), EDITOR.email);
    await userEvent.type(screen.getByLabelText("Password"), EDITOR.password);
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(async () => expect((await su.collection("posts").getOne(p.id)).title).toBe("Old title after expiry"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(pb.authStore.isValid).toBe(true);
  });

  test("Cancel keeps the form and does not save", async () => {
    const p = await publishedPost();
    render(<Shell route={route(p.id)}><PostsScreen route={route(p.id)} /></Shell>);
    await waitFor(() => expect(title().value).toBe("Old title"));
    pb.authStore.save(expiredToken(), pb.authStore.record);
    fireEvent.input(title(), { target: { value: "Old title nope" } }); // one event, as above
    await screen.findByRole("dialog");
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(title().value).toBe("Old title nope");
    expect(await screen.findByText(/Could not save: You did not sign in/)).toBeTruthy();
    expect((await su.collection("posts").getOne(p.id)).title).toBe("Old title");
    await login(EDITOR.email, EDITOR.password);
  });

  test("Pocket ID: with an OAuth2 provider the main button is Pocket ID; the password is folded", async () => {
    vi.spyOn(pb.collection("_superusers"), "listAuthMethods").mockResolvedValue({
      mfa: { enabled: false, duration: 0 }, otp: { enabled: false, duration: 0 },
      password: { enabled: true, identityFields: ["email"] },
      oauth2: { enabled: true, providers: [{ name: "oidc", displayName: "OpenID Connect", state: "S", codeVerifier: "V", authURL: "https://id.example/authorize?state=S&redirect_uri=" } as any] },
    } as any);
    const went = vi.spyOn(nav, "go").mockImplementation(() => {});
    render(<Login />);
    const btn = await screen.findByRole("button", { name: "Sign in with Pocket ID" });
    expect(btn.className).toContain("btn-main");
    const fold = screen.getByText("Use a password").closest("details")!;
    expect(fold.open).toBe(false);
    expect(fold.querySelector('input[type="password"]')).toBeTruthy();
    await userEvent.click(btn);
    await waitFor(() => expect(went).toHaveBeenCalledTimes(1)); // same-tab code flow (test/signin.test.tsx)
    sessionStorage.removeItem("htb.oauth");
  });

  test("no OAuth2 provider: the password form", async () => {
    render(<Login />);
    expect(screen.getByLabelText("Password")).toBeTruthy();
    await sleep(100);
    expect(screen.queryByRole("button", { name: /Sign in with/ })).toBeNull();
  });
});

describe("conflict check", () => {
  beforeAll(() => { timing.typingMs = 30; });
  const ctrlS = () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "s", ctrlKey: true, cancelable: true, bubbles: true }));

  test("someone else saved: both versions shown; Keep mine overwrites", async () => {
    const p = await publishedPost();
    render(<PostsScreen route={route(p.id)} />);
    await waitFor(() => expect(title().value).toBe("Old title"));
    await su.collection("posts").update(p.id, { title: "Their title" });
    fireEvent.input(title(), { target: { value: "My title" } });
    const dialog = await screen.findByRole("dialog", { name: "Saved somewhere else" });
    expect(dialog.textContent).toContain("Their title");
    expect(dialog.textContent).toContain("My title");
    expect(dialog.textContent).not.toContain("body"); // only the fields that differ
    await userEvent.click(screen.getByRole("button", { name: "Keep mine" }));
    await waitFor(async () => expect((await su.collection("posts").getOne(p.id)).title).toBe("My title"));
  });

  test("Take theirs reloads; Cancel keeps the form unsaved", async () => {
    const p = await publishedPost();
    render(<PostsScreen route={route(p.id)} />);
    await waitFor(() => expect(title().value).toBe("Old title"));
    await su.collection("posts").update(p.id, { title: "Their title" });
    fireEvent.input(title(), { target: { value: "Old title mine" } });
    await screen.findByRole("dialog");
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(title().value).toBe("Old title mine");
    expect((await su.collection("posts").getOne(p.id)).title).toBe("Their title");

    ctrlS(); // save again: the dialog asks again
    await screen.findByRole("dialog");
    await userEvent.click(screen.getByRole("button", { name: "Use theirs" }));
    await waitFor(() => expect(title().value).toBe("Their title"));
    expect(anyDirty()).toBe(false);
  });

  test("a change to other fields only (e.g. a publish) is not a conflict", async () => {
    const p = await publishedPost();
    render(<PostsScreen route={route(p.id)} />);
    await waitFor(() => expect(title().value).toBe("Old title"));
    await su.collection("posts").update(p.id, { pending: true });
    await userEvent.type(title(), "!");
    await waitFor(async () => expect((await su.collection("posts").getOne(p.id)).title).toBe("Old title!"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("the next save right after an own save does not ask the server again", async () => {
    const p = await publishedPost();
    render(<PostsScreen route={route(p.id)} />);
    await waitFor(() => expect(title().value).toBe("Old title"));
    const getOne = vi.spyOn(pb.collection("posts"), "getOne");
    fireEvent.input(title(), { target: { value: "One" } });
    await waitFor(async () => expect((await su.collection("posts").getOne(p.id)).title).toBe("One"));
    const after1 = getOne.mock.calls.length;
    expect(after1).toBe(1); // the first save checks
    fireEvent.input(title(), { target: { value: "Two" } });
    await waitFor(async () => expect((await su.collection("posts").getOne(p.id)).title).toBe("Two"));
    expect(getOne.mock.calls.length).toBe(after1); // `updated` is ours: no GET
  });
});

describe("rough edges", () => {
  test("dates read 3 Dec 2026", () => {
    expect(fmtDay("2026-12-03 00:00:00.000Z")).toBe("3 Dec 2026");
    expect(fmtDay("2027-01-15")).toBe("15 Jan 2027");
    expect(fmtDay("")).toBe("");
    render(<Field label="When" type="date" value="2026-12-03" onInput={() => {}} />);
    expect((screen.getByLabelText("When") as HTMLInputElement).type).toBe("date");
    expect(screen.getByText("3 Dec 2026")).toBeTruthy();
  });

  test("DOI and PubMed ID placeholders are hints, not real-looking values", async () => {
    render(<WorksScreen route={{ screen: "works", params: ["new"] }} />);
    const doi = (await screen.findByLabelText("DOI")) as HTMLInputElement;
    expect(doi.placeholder).toBe("e.g. 10.xxxx/…");
    expect((screen.getByLabelText("PubMed ID") as HTMLInputElement).placeholder).toBe("digits only");
    expect(screen.getByText("Featured paper")).toBeTruthy();
    expect(screen.queryByText("Latest paper")).toBeNull();
  });

  test("CV entries have human labels", () => {
    const r = (section: string, fields: object, order = 0) => ({ section, order, fields }) as any;
    expect(cvLabel(r("projects", { role: "Data Manager", title: "Dementia Theme" }))).toBe("Projects · Data Manager, Dementia Theme");
    expect(cvLabel(r("additional", { title: "Datathon 2023", institution: "KKU" }))).toBe("Additional experience · Datathon 2023");
    expect(cvLabel(r("education", { degree: "Dental Surgery", university: "UDM Yangon" }))).toBe("Education · Dental Surgery, UDM Yangon");
    expect(cvLabel(r("skills", { area: "Methods", items: ["a"] }))).toBe("Skills · Methods");
    expect(cvLabel(r("interests", { text: "Epidemiology" }))).toBe("Research interests · Epidemiology");
    expect(cvLabel(r("additional", {}, 0))).toBe("Additional experience · entry 1");
  });

  test("Burmese text on the English site is labelled so, not 'English'", () => {
    expect(langLabel({ lang: "en", title: "အဖေ့ အိမ်" } as any)).toBe("Burmese text on the English site");
    expect(langLabel({ lang: "en", title: "Growth" } as any)).toBe("English");
    expect(langLabel({ lang: "mm", title: "အဖေ့ အိမ်" } as any)).toBe("Burmese");
  });

  test("a disabled button is grey, never pale yellow", () => {
    const css = readFileSync(`${process.cwd()}/src/styles.css`, "utf8");
    const rule = css.match(/\.btn:disabled[^{]*\{([^}]*)\}/)?.[1] ?? "";
    expect(rule).not.toMatch(/opacity/);
    expect(rule).toMatch(/background:\s*var\(--quiet-2\)/);
    expect(rule).toMatch(/border-color:\s*var\(--edge\)/);
    expect(rule).not.toMatch(/yellow/);
  });
});
