// @pb
/**
 * Phase 0 bugs (docs/plans/done/2026-12-04-writing-and-tile-settings.md): Undo reverts the last
 * save burst and never deletes; non-stop typing saves; the local draft is written at once;
 * same title on the same day; server field errors; the cover alt; quiet writes and
 * "Publish now"; the toast's place; DOI-fill people (batch, no orphans); PDF rename;
 * unsafe tile links; readable key names. Against the throwaway PocketBase (setup-pb.ts).
 */
import PocketBase from "pocketbase";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/preact";
import userEvent from "@testing-library/user-event";
import { useEffect, useState } from "preact/hooks";
import { afterEach, beforeAll, beforeEach, describe, expect, inject, test, vi } from "vitest";
import { changed, createDraft, list } from "../src/data";
import { login, pb } from "../src/pb";
import { serverFieldErrors, timing, uniqueUrl } from "../src/forms/editor";
import { useAutosave } from "../src/ui/autosave";
import { quietWrites } from "../src/ui/quiet";
import { Toast, toastPlace } from "../src/ui/Toast";
import { Shell } from "../src/ui/Shell";
import { readDraft, useEditorSafety } from "../src/ui/safety";
import PostsScreen from "../src/screens/Posts";
import { bodyAlt, pickCover } from "../src/screens/Posts/PostEditor";
import { postUrl } from "../src/screens/Posts/slug";
import { WorkEditor } from "../src/screens/Works/WorkEditor";
import { freePdfPath } from "../src/screens/Works/saveWork";
import { storableSettings } from "../src/screens/Home/TileForms";
import { keyName, pairWarnings } from "../src/screens/Home/layout";
import { EDITOR, SUPERUSER } from "./creds";
import CROSSREF from "./fixtures/crossref-ch.2026.32.e5.json";

const su = new PocketBase(inject("pbUrl"));
const run = Date.now().toString(36);
let n = 0;
const uniq = (p: string) => `${p}${run}${n++}`;
const wait = (ms: number) => act(() => new Promise((ok) => setTimeout(ok, ms)));
const route = (...params: string[]) => ({ screen: "posts" as const, params });
const body = () => screen.getByLabelText("Body") as HTMLTextAreaElement;
const phone = (on: boolean) => {
  globalThis.matchMedia = ((q: string) => ({ matches: on && /max-width/.test(q) || !on && /min-width/.test(q), media: q, addEventListener() {}, removeEventListener() {} })) as any;
};
const realMatch = globalThis.matchMedia;

beforeAll(async () => {
  // jsdom's FormData does not reach Node's fetch as multipart (the SDK sends a batch as one; same shim as works.test.tsx)
  const nodeForm = (await new Response(new URLSearchParams()).formData()).constructor as typeof FormData;
  const { Blob: NodeBlob, File: NodeFile } = await import("node:buffer");
  Object.assign(globalThis, { FormData: nodeForm, Blob: NodeBlob, File: NodeFile });
  await su.collection("_superusers").authWithPassword(SUPERUSER.email, SUPERUSER.password);
  await login(EDITOR.email, EDITOR.password);
  timing.typingMs = 30;
});
beforeEach(async () => { if (!pb.authStore.isValid) await login(EDITOR.email, EDITOR.password); });
afterEach(() => { cleanup(); location.hash = ""; vi.restoreAllMocks(); globalThis.matchMedia = realMatch; localStorage.clear(); });

describe("bug 1: Undo reverts the last save burst, never deletes", () => {
  function Ed({ save }: { save: (v: string) => Promise<boolean | "made"> }) {
    const [v, setV] = useState("a");
    const auto = useAutosave({ value: v, ready: true, save, onUndo: setV, delay: 40, maxWait: 150 });
    useEffect(() => auto.reset("a"), []);
    return <div><label>Text <input value={v} onInput={(e) => setV((e.target as HTMLInputElement).value)} /></label>{auto.indicator}<button type="button" onClick={auto.undo}>Undo now</button><Toast /></div>;
  }

  test("three bursts: Undo goes back one burst only (the save line; no toast)", async () => {
    const save = vi.fn(async () => true);
    render(<Ed save={save} />);
    const box = screen.getByLabelText("Text") as HTMLInputElement;
    for (const v of ["ab", "abc", "abcd"]) { fireEvent.input(box, { target: { value: v } }); await wait(90); }
    expect(save).toHaveBeenCalledTimes(3);
    fireEvent.click(screen.getByRole("button", { name: "Undo the last save" }));
    expect(box.value).toBe("abc");
    await wait(90);
    expect(save).toHaveBeenLastCalledWith("abc");
  });

  test("the save that made a record offers no Undo", async () => {
    const save = vi.fn(async () => "made" as const);
    render(<Ed save={save} />);
    fireEvent.input(screen.getByLabelText("Text"), { target: { value: "x" } });
    await wait(90);
    expect(save).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/^Saved \d\d:\d\d$/)).toBeTruthy();
    expect(screen.queryByText(/Saved\. Not live/)).toBeNull(); // no toast for an ordinary save
    expect(screen.queryByRole("button", { name: "Undo the last save" })).toBeNull();
  });

  test("Undo while edits wait: they save first, nothing is dropped", async () => {
    const save = vi.fn(async () => true);
    render(<Ed save={save} />);
    const box = screen.getByLabelText("Text") as HTMLInputElement;
    fireEvent.input(box, { target: { value: "ab" } });
    await wait(90);
    fireEvent.input(box, { target: { value: "abc" } }); // waits for the pause (the save line hides Undo meanwhile)
    expect(screen.queryByRole("button", { name: "Undo the last save" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Undo now" }));
    expect(box.value).toBe("abc");
    await wait(90);
    expect(save).toHaveBeenLastCalledWith("abc");
  });

  test("a save that stored another value (an address made unique) needs no second save", async () => {
    function Ed2({ save }: { save: (v: string) => Promise<any> }) {
      const [v, setV] = useState("a");
      const auto = useAutosave({ value: v, ready: true, save: async (x: string) => { const r = await save(x); setV(x + "-2"); return r; }, onUndo: setV, delay: 30 });
      useEffect(() => auto.reset("a"), []);
      return <label>Text <input value={v} onInput={(e) => setV((e.target as HTMLInputElement).value)} /></label>;
    }
    const save = vi.fn(async (x: string) => ({ stored: x + "-2" }));
    render(<Ed2 save={save} />);
    fireEvent.input(screen.getByLabelText("Text"), { target: { value: "b" } });
    await wait(150);
    expect(save).toHaveBeenCalledTimes(1);
  });

  test("non-stop typing saves within maxWait", async () => {
    const save = vi.fn(async () => true);
    render(<Ed save={save} />);
    const box = screen.getByLabelText("Text");
    let v = "a";
    for (let i = 0; i < 12; i++) { v += "x"; fireEvent.input(box, { target: { value: v } }); await wait(25); } // 300 ms, a key every 25 ms
    expect(save.mock.calls.length).toBeGreaterThanOrEqual(1);
  });

  test("a new post: no Undo after the first save; the post stays; a published post's Undo keeps earlier bursts", async () => {
    location.hash = "#/posts/new";
    render(<><PostsScreen route={route("new")} /><Toast /></>);
    const t = uniq("Burst post ");
    fireEvent.input(await screen.findByLabelText("Title"), { target: { value: t } });
    await waitFor(() => expect(location.hash).toMatch(/^#\/posts\/[a-z0-9]{15}$/));
    const id = location.hash.split("/")[2];
    await screen.findByText(/^Saved \d\d:\d\d$/);
    expect(screen.queryByRole("button", { name: "Undo the last save" })).toBeNull();
    for (const s of ["One.", "One. Two.", "One. Two. Three."]) {
      fireEvent.input(body(), { target: { value: s } });
      await waitFor(async () => expect((await su.collection("posts").getOne(id)).body).toBe(s));
    }
    await userEvent.click(await screen.findByRole("button", { name: "Undo the last save" }));
    await waitFor(async () => expect((await su.collection("posts").getOne(id)).body).toBe("One. Two."));
    expect(body().value).toBe("One. Two.");
    expect((await su.collection("posts").getOne(id)).title).toBe(t); // never deleted
  });
});

describe("never lose: the local draft", () => {
  function Ed() {
    const [v, setV] = useState("a");
    const safe = useEditorSafety({ key: `p0/${run}`, value: v, onRestore: setV });
    useEffect(() => safe.loaded("a"), []);
    return <label>Text <input value={v} onInput={(e) => setV((e.target as HTMLInputElement).value)} /></label>;
  }
  test("a change is in localStorage within ~300 ms, and on pagehide", async () => {
    render(<Ed />);
    fireEvent.input(screen.getByLabelText("Text"), { target: { value: "typed" } });
    await wait(400);
    expect(readDraft<string>(`p0/${run}`)?.value).toBe("typed");
    fireEvent.input(screen.getByLabelText("Text"), { target: { value: "typed more" } });
    dispatchEvent(new Event("pagehide"));
    expect(readDraft<string>(`p0/${run}`)?.value).toBe("typed more");
  });
});

describe("bug 2: same title, same day; server field errors", () => {
  test("uniqueUrl and serverFieldErrors", () => {
    expect(uniqueUrl("/posts/a/", ["/posts/b/"])).toBe("/posts/a/");
    expect(uniqueUrl("/posts/a/", ["/posts/a/", "/posts/a-2/"])).toBe("/posts/a-3/");
    const err = { response: { data: { slug: { code: "validation_not_unique", message: "Value must be unique." }, title: { code: "x", message: "Too long." } } } };
    expect(serverFieldErrors(err, { url: "Taken." }, { slug: "url" })).toEqual({ url: "Taken.", title: "Too long." });
    expect(serverFieldErrors(new Error("offline"))).toEqual({});
  });

  test("a second post with the same title on the same day gets -2", async () => {
    const t = uniq("Same title ");
    const day = new Date().toISOString().slice(0, 10);
    const first = postUrl(t, day);
    await createDraft("posts", { title: t, url: first, slug: first.split("/")[2], kind: "essay", lang: "en", date: `${day} 00:00:00.000Z` });
    location.hash = "#/posts/new";
    render(<><PostsScreen route={route("new")} /><Toast /></>);
    fireEvent.input(await screen.findByLabelText("Title"), { target: { value: t } });
    await waitFor(() => expect(location.hash).toMatch(/^#\/posts\/[a-z0-9]{15}$/));
    const r = await su.collection("posts").getOne(location.hash.split("/")[2]);
    expect(r.url).toBe(first.replace(/\/$/, "-2/"));
    // the -2 address is what was stored: no second save, and the Undo of the next edit keeps it
    fireEvent.input(body(), { target: { value: "Some text." } });
    await waitFor(async () => expect((await su.collection("posts").getOne(r.id)).body).toBe("Some text."));
    await userEvent.click(await screen.findByRole("button", { name: "Undo the last save" }));
    await waitFor(async () => expect((await su.collection("posts").getOne(r.id)).body).toBe(""));
    expect((await su.collection("posts").getOne(r.id)).url).toBe(r.url);
    expect(screen.queryByText(/already uses this address/)).toBeNull();
    await waitFor(() => expect((screen.getByLabelText(/^Address/) as HTMLInputElement).value).toBe(r.url));
    expect(screen.queryByText(/Not saved/)).toBeNull();
  });

  test("an address typed by hand that another post has: the error is at the field, its section opens", async () => {
    const other = await createDraft("posts", { title: uniq("Other "), url: `/posts/${uniq("taken-")}/`, kind: "essay", lang: "en" });
    const mine = await createDraft("posts", { title: uniq("Mine "), url: `/posts/${uniq("mine-")}/`, kind: "essay", lang: "en" });
    render(<><PostsScreen route={route(mine.id)} /><Toast /></>);
    const addr = (await screen.findByLabelText(/^Address/)) as HTMLInputElement;
    fireEvent.input(addr, { target: { value: other.url } });
    expect(await screen.findByText("Another post already uses this address. Change the address.")).toBeTruthy();
    expect(addr.closest("details")!.open).toBe(true);
    expect(screen.getAllByText(/Could not save: fix the marked field/).length).toBeGreaterThan(0);
    expect((await su.collection("posts").getOne(mine.id)).url).toBe(mine.url);
  });
});

describe("bug 3: a body image as cover brings its alt text", () => {
  test("pickCover", () => {
    const b = "Text\n\n![A rice field at dawn](rice.webp)\n\n![Duck](duck.webp \"A caption\")";
    expect(bodyAlt(b, "rice.webp")).toBe("A rice field at dawn");
    expect(bodyAlt(b, "duck.webp")).toBe("Duck");
    expect(pickCover({ body: b, cover: "", cover_alt: "" }, "rice.webp")).toEqual({ cover: "rice.webp", cover_alt: "A rice field at dawn" });
    // the old cover's body alt follows the new pick; an alt the owner wrote stays
    expect(pickCover({ body: b, cover: "rice.webp", cover_alt: "A rice field at dawn" }, "duck.webp").cover_alt).toBe("Duck");
    expect(pickCover({ body: b, cover: "rice.webp", cover_alt: "My own words" }, "duck.webp").cover_alt).toBe("My own words");
    expect(pickCover({ body: b, cover: "rice.webp", cover_alt: "A rice field at dawn" }, "").cover_alt).toBe("");
    // an image without alt in the body: no alt carried over from the old cover (the check asks for one)
    expect(pickCover({ body: b + "\n\n![](bare.webp)", cover: "rice.webp", cover_alt: "A rice field at dawn" }, "bare.webp").cover_alt).toBe("");
  });
});

describe("bug 5: Publish now and the toast on the phone", () => {
  test("Publish now only after a deliberate write, never while a field has the focus", async () => {
    phone(true);
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(JSON.stringify({ count: 2, items: [], scheduled: [] }), { status: 200, headers: { "content-type": "application/json" } }));
    render(<Shell route={{ screen: "posts", params: [] } as any}><input aria-label="Field" /></Shell>);
    quietWrites.n = 1; changed("posts"); quietWrites.n = 0; // a keystroke save
    await wait(500);
    expect(screen.queryByText(/^Publish \(\d+\)$/)).toBeNull();
    changed("posts"); // a pick
    await waitFor(() => expect(screen.getByText(/^Publish \(\d+\)$/)).toBeTruthy());
    screen.getByLabelText("Field").focus();
    await waitFor(() => expect(screen.queryByText(/^Publish \(\d+\)$/)).toBeNull());
    screen.getByLabelText("Field").blur();
    await waitFor(() => expect(screen.getByText(/^Publish \(\d+\)$/)).toBeTruthy());
  });

  test("toastPlace: default place, or away from a focused field", () => {
    phone(false);
    expect(toastPlace()).toBeUndefined();
    phone(true);
    expect(toastPlace()).toBeUndefined(); // nothing focused, no keyboard
    const low = document.createElement("textarea");
    document.body.append(low);
    low.getBoundingClientRect = () => ({ top: 500, bottom: 600, left: 0, right: 300, height: 100, width: 300 }) as DOMRect;
    low.focus();
    expect(toastPlace()?.top).toBe("112px"); // the field is low: the toast goes under the header
    low.getBoundingClientRect = () => ({ top: 120, bottom: 160, left: 0, right: 300, height: 40, width: 300 }) as DOMRect;
    expect(toastPlace()?.top).toBe("auto"); // the field is high: the toast stays low, above the keyboard
    low.getBoundingClientRect = () => ({ top: 120, bottom: innerHeight - 10, left: 0, right: 300, height: innerHeight - 130, width: 300 }) as DOMRect;
    expect(toastPlace()?.top).toBe("112px"); // a tall field down to the keyboard: the caret is low, the toast goes up
    low.remove();
  });
});

describe("bug 8: people from a DOI fill", () => {
  test("new people in one batch request; Undo of the fill deletes them again", { timeout: 30000 }, async () => {
    // this test's own DOI answer, with people no other test made: the fill always creates them all
    // (a fill reuses a person it finds by name or ORCID, which needs no request at all)
    const doi = `10.5646/${uniq("bug8.")}`;
    const answer = structuredClone(CROSSREF);
    answer.message.DOI = doi;
    answer.message.author = answer.message.author.map((a: any) => {
      const { ORCID: _o, ...rest } = a;
      return { ...rest, given: uniq("Given"), family: uniq("Family") };
    });
    const real = globalThis.fetch;
    const calls: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation((input: any, init?: any) => {
      const url = String(input);
      if (/api\.crossref\.org\/works\//.test(url)) return Promise.resolve(new Response(JSON.stringify(answer), { status: 200, headers: { "content-type": "application/json" } }));
      if (/crossref|openalex|ncbi/.test(url)) return Promise.resolve(new Response("{}", { status: 404 }));
      if ((init?.method ?? "GET") !== "GET") calls.push(`${init.method} ${url.replace(/^https?:\/\/[^/]+/, "")}`);
      return real(input, init);
    });
    const url = `/works/journal/${uniq("fill_")}/`;
    const w = await createDraft("works", { type: "journal", title: uniq("Fill "), url });
    await su.collection("works").update(w.id, { published: { title: w.title, url }, pending: false, url_locked: true });
    render(<><WorkEditor id={w.id} /><Toast /></>);
    await userEvent.type(await screen.findByLabelText("DOI"), doi);
    await userEvent.click(screen.getByRole("button", { name: "Fill from DOI" }));
    await waitFor(async () => expect(((await su.collection("works").getOne(w.id)).authors ?? []).length).toBe(answer.message.author.length), { timeout: 5000 });
    const keys: string[] = (await su.collection("works").getOne(w.id)).authors.map((a: any) => a.person);
    // the people are made after the work (a refused work leaves none behind)
    await waitFor(async () => expect((await list("researchers", { filter: keys.map((k) => `key = "${k}"`).join(" || ") })).length).toBe(keys.length));
    expect(calls.filter((c) => c.startsWith("POST /api/collections/researchers"))).toEqual([]);
    // the rule: no per-record POSTs; the new people go in a batch request
    expect(calls.filter((c) => c === "POST /api/batch").length).toBe(1);
    await userEvent.click(await screen.findByRole("button", { name: "Undo the last save" }));
    await waitFor(async () => expect(((await su.collection("works").getOne(w.id)).authors ?? []).length).toBe(0), { timeout: 5000 });
    await waitFor(async () => expect((await list("researchers", { filter: keys.map((k) => `key = "${k}"`).join(" || ") })).length).toBe(0), { timeout: 8000 });
  });
});

describe("bug 9: a PDF name another work has", () => {
  test("freePdfPath renames after the work's address", async () => {
    const name = `${uniq("paper_")}.pdf`;
    await createDraft("works", { type: "journal", title: uniq("Has "), url: `/works/journal/${uniq("has_")}/`, pdf_path: `/docs/${name}` });
    expect(await freePdfPath(`free_${name}`, "2026_x", null)).toEqual({ path: `/docs/free_${name}`, renamed: false });
    const slug = uniq("2026_my_work_");
    expect(await freePdfPath(name, slug, null)).toEqual({ path: `/docs/${slug}.pdf`, renamed: true });
  });
});

describe("bug 10: unsafe tile links and key names", () => {
  test("an unsafe link is not stored: the stored one stays, or none", () => {
    expect(storableSettings("Text", { title: "Hi", href: "javascript:alert(1)" }, { href: "/about/" })).toEqual({ title: "Hi", href: "/about/" });
    expect(storableSettings("Text", { title_href: "http://x.org/" }, {})).toEqual({});
    // trailing white space goes on save (the stray new line of the contact tile, 2026-12-06)
    expect(storableSettings("Text", { title: "Hi \n", text: "(+66) 0-2201\n" }, {})).toEqual({ title: "Hi", text: "(+66) 0-2201" });
    expect(storableSettings("Text", { text_href: "mailto:me@example.com" }, {})).toEqual({ text_href: "mailto:me@example.com" });
    // Unsplash tile links (2026-12-05): a wrong pasted link is not stored either
    expect(storableSettings("Unsplash", { photo_url: "https://unsplash.com/@jane" }, { photo_url: "https://unsplash.com/photos/abcdefghijk" })).toEqual({ photo_url: "https://unsplash.com/photos/abcdefghijk" });
    expect(storableSettings("Unsplash", { user_url: "https://unsplash.com/photos/abcdefghijk" }, undefined)).toEqual({});
    const s = { a: 1 };
    expect(storableSettings("Clock", s, {})).toBe(s);
  });
  test("pair warnings name the settings in words", () => {
    expect(keyName("Text", "title_href")).toBe("title link");
    expect(keyName("WorkHours", "tz")).toMatch(/time zone/i);
    expect(keyName("Text", "some_key")).toBe("some key");
    const d = { id: "d1", type: "Text", layout_name: "desktop", layout: { desktop: { position: 0, size: "small" } }, settings: { title_href: "/a/" } } as any;
    const p = { id: "p1", type: "Text", layout_name: "phone", layout: { phone: { position: 0, size: "small" } }, settings: { title_href: "/b/" }, pair: "d1" } as any;
    const [w] = pairWarnings([d, p], () => "Text");
    expect(w?.text).toMatch(/differ in title link\./);
  });
});
