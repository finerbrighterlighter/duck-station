// @pb
/** Posts screen (Task 3) against the throwaway PocketBase (test/setup-pb.ts). */
import PocketBase from "pocketbase";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/preact";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, describe, expect, inject, test } from "vitest";
import PostsScreen from "../src/screens/Posts";
import { postUrl } from "../src/screens/Posts/slug";
import { login } from "../src/pb";
import { setImageDeps } from "../src/media/image";
import { timing } from "../src/forms/editor";
import { Toast } from "../src/ui";
import { EDITOR, SUPERUSER } from "./creds";
import { EditorView } from "@codemirror/view";
import { setPref } from "../src/writing/prefs";
import { loadRich } from "../src/writing/BodyEditor";

// jsdom has no layout; CodeMirror measures text ranges
const rect = { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() {} };
(Range.prototype as any).getClientRects ??= () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] });
(Range.prototype as any).getBoundingClientRect ??= () => rect;

const su = new PocketBase(inject("pbUrl"));
let n = 0;
const uniq = (p: string) => `${p}-${Date.now()}-${n++}`;

/** A post as the importer leaves it: fields + snapshot, nothing pending. */
async function publishedPost(title = "Old title") {
  const url = `/posts/${uniq("p")}/`;
  const f = { title, url, url_locked: true, kind: "essay", lang: "en", body: "old body", date: "2026-05-06 00:00:00.000Z" };
  return su.collection("posts").create({ ...f, published: f, published_at: "2026-05-06 00:00:00.000Z", pending: false });
}

const route = (...params: string[]) => ({ screen: "posts" as const, params });
const address = () => screen.getByLabelText(/^Address/) as HTMLInputElement;
const body = () => screen.getByLabelText("Body") as HTMLTextAreaElement;

beforeAll(async () => {
  // jsdom's File / FormData do not reach Node's fetch as multipart; uploads in this file
  // use Node's own classes (the browser has one consistent set, so the app needs no change).
  const nodeForm = (await new Response(new URLSearchParams()).formData()).constructor as typeof FormData;
  const { Blob: NodeBlob, File: NodeFile } = await import("node:buffer");
  Object.assign(globalThis, { FormData: nodeForm, Blob: NodeBlob, File: NodeFile });
  await su.collection("_superusers").authWithPassword(SUPERUSER.email, SUPERUSER.password);
  await login(EDITOR.email, EDITOR.password);
  timing.typingMs = 30; // the autosave waits 800 ms after typing in the app
});
afterEach(() => { cleanup(); location.hash = ""; });

describe("slug", () => {
  test("postUrl: YYMMDD and the first 6 words in kebab case", () => {
    expect(postUrl("Uncertainty imputation package", "2026-10-29")).toBe("/posts/261029-uncertainty-imputation-package/");
    expect(postUrl("The duck, the data, and the sceptic: part two", "2026-05-06 00:00:00.000Z"))
      .toBe("/posts/260506-the-duck-the-data-and-the/");
    expect(postUrl("Café   naïve ", "2026-01-02")).toBe("/posts/260102-cafe-naive/");
    expect(postUrl("ဘဲ", "2026-01-02")).toBe("/posts/260102-post/");
  });
});

describe("Posts screen", () => {
  test("new post: made at the first save with a title, then the address has its id", async () => {
    render(<PostsScreen route={route("new")} />);
    const date = (await screen.findByLabelText("Date")) as HTMLInputElement;
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull(); // Q3: no Save button
    expect(screen.getByText(/Not saved\. Fill the required fields\./)).toBeTruthy();
    fireEvent.input(date, { target: { value: "2026-11-30" } });
    await new Promise((r) => setTimeout(r, 80));
    expect(location.hash).not.toMatch(/^#\/posts\/[a-z0-9]+$/); // no title: nothing is made
    await userEvent.type(screen.getByLabelText("Title"), "Growth as a researcher");
    await waitFor(() => expect(address().value).toBe("/posts/261130-growth-as-a-researcher/"));
    expect(address().readOnly).toBe(false);

    await waitFor(() => expect(location.hash).toMatch(/^#\/posts\/[a-z0-9]+$/));
    const id = location.hash.split("/")[2];
    await waitFor(async () => {
      const rec = await su.collection("posts").getOne(id);
      expect(rec.title).toBe("Growth as a researcher");
      expect(rec.url).toBe("/posts/261130-growth-as-a-researcher/");
      expect(rec.slug).toBe("261130-growth-as-a-researcher");
      expect(rec.pending).toBe(true);
      expect(rec.published).toBeNull();
    });
    // one record only: the later keys saved into the same draft
    const all = await su.collection("posts").getFullList({ filter: su.filter("title ~ {:t}", { t: "Growth as a resear" }) });
    expect(all.map((r) => r.id)).toEqual([id]);
    await su.collection("posts").delete(id);
  });

  test("published address is read-only until Unlock", async () => {
    const p = await publishedPost();
    render(<PostsScreen route={route(p.id)} />);
    await waitFor(() => expect(address().value).toBe(p.url));
    expect(address().readOnly).toBe(true);
    expect(screen.getByText(/A change adds a redirect\./)).toBeTruthy();
    // the title change does not move a published address
    await userEvent.type(screen.getByLabelText("Title"), " more");
    expect(address().value).toBe(p.url);
    await userEvent.click(screen.getByRole("button", { name: "Unlock" }));
    expect(address().readOnly).toBe(false);
  });

  test("url change creates redirect once (each change saves by itself)", async () => {
    const p = await publishedPost();
    render(<PostsScreen route={route(p.id)} />);
    await waitFor(() => expect(address().value).toBe(p.url));
    await userEvent.click(screen.getByRole("button", { name: "Unlock" }));
    const reds = () => su.collection("redirects").getFullList({ filter: su.filter("from = {:f}", { f: p.url }) });
    const first = `/posts/${uniq("moved")}/`;
    fireEvent.input(address(), { target: { value: first } });
    await waitFor(async () => expect((await reds()).map((r) => r.to)).toEqual([first]));
    // a second change of the same unlocked address retargets the same redirect
    const second = `/posts/${uniq("moved2")}/`;
    fireEvent.input(address(), { target: { value: second } });

    await waitFor(async () => {
      const r = await reds();
      expect(r).toHaveLength(1);
      expect(r[0].to).toBe(second);
      expect(r[0].code).toBe(301);
      expect(r[0].pending).toBe(true);
    });
    await waitFor(async () => expect((await su.collection("posts").getOne(p.id)).url).toBe(second));
    const rec = await su.collection("posts").getOne(p.id);
    expect(rec.pending).toBe(true);
    expect(rec.published.url).toBe(p.url); // the live site keeps the old address until publish

    // back to the old address: the draft redirect goes away
    fireEvent.input(address(), { target: { value: p.url } });
    await waitFor(async () => expect(await reds()).toHaveLength(0));
  });

  test("an edit saves by itself; the save line's Undo puts the old value back and saves it", async () => {
    const p = await publishedPost("Undo me");
    render(<><PostsScreen route={route(p.id)} /><Toast /></>);
    const title = (await screen.findByLabelText("Title")) as HTMLInputElement;
    await waitFor(() => expect(title.value).toBe("Undo me"));
    fireEvent.input(title, { target: { value: "Undo me later" } });
    await waitFor(async () => expect((await su.collection("posts").getOne(p.id)).title).toBe("Undo me later"));
    expect(await screen.findByText(/^Saved \d\d:\d\d$/)).toBeTruthy();
    expect(screen.queryByText(/Saved\. Not live until you publish\./)).toBeNull(); // no toast
    expect(screen.getByText(/Edits save automatically/)).toBeTruthy();
    await userEvent.click(await screen.findByRole("button", { name: "Undo the last save" }));
    await waitFor(() => expect(title.value).toBe("Undo me"));
    await waitFor(async () => expect((await su.collection("posts").getOne(p.id)).title).toBe("Undo me"));
  });

  test("a field error holds the save and marks the field", async () => {
    const p = await publishedPost("Keep me");
    render(<PostsScreen route={route(p.id)} />);
    const title = (await screen.findByLabelText("Title")) as HTMLInputElement;
    await waitFor(() => expect(title.value).toBe("Keep me"));
    fireEvent.input(title, { target: { value: "" } });
    expect(await screen.findByText("Write a title.")).toBeTruthy();
    expect(title.getAttribute("aria-invalid")).toBe("true");
    expect(title.getAttribute("aria-required")).toBe("true");
    expect(screen.getByText(/Not saved\. Fix the marked fields\./)).toBeTruthy();
    await new Promise((r) => setTimeout(r, 120));
    expect((await su.collection("posts").getOne(p.id)).title).toBe("Keep me");
  });

  test("Publish at: schedule in Bangkok time (stored UTC), then Clear", async () => {
    const p = await publishedPost("Schedule me");
    render(<PostsScreen route={route(p.id)} />);
    await screen.findByLabelText("Title");
    // a Live post has nothing to publish
    expect(screen.getByText("Live, with no changes. Change it to schedule.")).toBeTruthy();
    fireEvent.input(screen.getByLabelText("Title"), { target: { value: "Schedule me now" } });
    const day = (await screen.findByLabelText("Day")) as HTMLInputElement;
    fireEvent.input(day, { target: { value: "2030-12-05" } });
    fireEvent.input(screen.getByLabelText("Time (Bangkok)"), { target: { value: "14:05" } });
    expect(screen.getByText("5 Dec 2030")).toBeTruthy(); // the day as day-month-year
    await userEvent.click(screen.getByRole("button", { name: "Schedule" }));
    expect(await screen.findByText("Scheduled for 14:05, 5 Dec 2030 (Bangkok).")).toBeTruthy();
    const rec = await su.collection("posts").getOne(p.id);
    expect(rec.publish_at).toBe("2030-12-05 07:05:00.000Z");
    expect(rec.title).toBe("Schedule me now"); // the waiting edit saved first
    expect(rec.published.title).toBe("Schedule me"); // publish_at is not content
    await userEvent.click(screen.getByRole("button", { name: "Clear" }));
    await waitFor(async () => expect((await su.collection("posts").getOne(p.id)).publish_at).toBe(""));
    expect(await screen.findByRole("button", { name: "Schedule" })).toBeTruthy();
  });

  test("desktop: Edit | Preview tabs; Preview shows the preview pane", async () => {
    const p = await publishedPost();
    render(<PostsScreen route={route(p.id)} />);
    const tab = await screen.findByRole("tab", { name: "Preview" });
    expect(screen.getByRole("tab", { name: "Edit" }).getAttribute("aria-selected")).toBe("true");
    await userEvent.click(tab);
    expect(screen.queryByLabelText("Body")).toBeNull();
    expect(screen.getByRole("tabpanel")).toBeTruthy();
    await userEvent.click(screen.getByRole("tab", { name: "Edit" }));
    expect(screen.getByLabelText("Body")).toBeTruthy();
  });

  test("preview renders :::gallery and math (the math chip ticks the flag)", async () => {
    const p = await publishedPost();
    const png = new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], "duck.png", { type: "image/png" });
    await su.collection("posts").update(p.id, { "images+": png });
    // phone width: the quick Markdown preview (desktop has the Preview tab instead)
    const mm = globalThis.matchMedia;
    globalThis.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as any;
    try {
      render(<PostsScreen route={route(p.id)} />);
    } finally {
      globalThis.matchMedia = mm;
    }
    await waitFor(() => expect(body().value).toBe("old body"));
    expect(screen.queryByRole("tab", { name: "Preview" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Quick preview" }));
    fireEvent.input(body(), { target: { value: ':::gallery{match="*.png"}\n:::\n\nArea $a^2$' } });
    // math in the text: a chip offers to show it (Phase 0 bug 4); the flag stays the owner's choice
    await userEvent.click(await screen.findByRole("button", { name: "Show math" }));
    await waitFor(async () => expect((await su.collection("posts").getOne(p.id)).math).toBe(true));
    expect(screen.queryByRole("button", { name: "Show math" })).toBeNull();
    const preview = screen.getByRole("region", { name: "Preview" });
    await waitFor(() => {
      expect(preview.querySelector(".gallery img")).toBeTruthy();
      expect(preview.querySelector(".katex")).toBeTruthy();
    });
    expect(preview.querySelector(".gallery img")!.getAttribute("src")).toContain("/api/files/");
  });

  test("image upload inserts markdown", async () => {
    const p = await publishedPost();
    render(<PostsScreen route={route(p.id)} />);
    await waitFor(() => expect(body().value).toBe("old body"));
    const png = new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], "pocket chart.png", { type: "image/png" });
    // the WebP pipeline (canvas replaced: jsdom has none)
    const old = setImageDeps({
      decode: async () => ({ width: 3000, height: 1000, source: {} as CanvasImageSource }),
      encode: async () => new Blob([new Uint8Array([0x52, 0x49, 0x46, 0x46, 40, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20, 1, 2, 3, 4])], { type: "image/webp" }),
    });
    try {
      // Writing Phase 1: no dialog; a placeholder at the cursor, then the image, and the alt text in a row under the text
      body().setSelectionRange(0, 0);
      await userEvent.upload(screen.getByLabelText("Image"), png);
      // the placeholder (![Uploading…](pending-N)) is replaced as soon as the upload ends: a paragraph of its own
      await waitFor(() => expect(body().value).toMatch(/^!\[\]\(pocket_chart_\w+\.webp\)\n\nold body$/));
      fireEvent.input(await screen.findByLabelText("Alt text for pocket chart.png"), { target: { value: "A pocket chart" } });
      await userEvent.click(screen.getByRole("button", { name: "Set" }));
      await waitFor(() => expect(body().value).toMatch(/!\[A pocket chart\]\(pocket_chart_\w+\.webp\)/));
      expect(screen.queryByLabelText("Alt text for pocket chart.png")).toBeNull();
    } finally {
      setImageDeps(old);
    }
    const rec = await su.collection("posts").getOne(p.id);
    expect(rec.images).toHaveLength(1);
    expect(body().value).toContain(rec.images[0]);
  });

  test("toolbar wraps the selection", async () => {
    render(<PostsScreen route={route("new")} />);
    const b = (await screen.findByLabelText("Body")) as HTMLTextAreaElement;
    fireEvent.input(b, { target: { value: "make this bold" } });
    b.setSelectionRange(10, 14);
    await userEvent.click(screen.getByRole("button", { name: "Bold" }));
    expect(b.value).toBe("make this **bold**");
  });

  test("Rich editor: a new post focuses the title, Enter moves to the body, typing saves; status line counts", async () => {
    setPref("rich");
    await loadRich();
    location.hash = "#/posts/new";
    render(<PostsScreen route={route("new")} />);
    const title = (await screen.findByLabelText("Title")) as HTMLInputElement;
    await waitFor(() => expect(document.activeElement).toBe(title));
    const content = await waitFor(() => document.querySelector(".cm-content") as HTMLElement);
    expect(content.getAttribute("aria-label")).toBe("Body");
    const t = uniq("Rich post");
    fireEvent.input(title, { target: { value: t } });
    fireEvent.keyDown(title, { key: "Enter" });
    await waitFor(() => expect(content.contains(document.activeElement) || document.activeElement === content).toBe(true));
    await waitFor(() => expect(location.hash).toMatch(/^#\/posts\/[a-z0-9]{15}$/));
    const id = location.hash.split("/")[2];
    const view = EditorView.findFromDOM(document.querySelector(".cm-editor") as HTMLElement)!;
    view.dispatch({ changes: { from: 0, insert: "Three short words." }, userEvent: "input.type" });
    await waitFor(async () => expect((await su.collection("posts").getOne(id)).body).toBe("Three short words."));
    await waitFor(() => expect(screen.getByText("3 words · 1 min")).toBeTruthy());
    // the save line's Undo: an outside change for CodeMirror (not in its own history)
    await userEvent.click(await screen.findByRole("button", { name: "Undo the last save" }));
    await waitFor(() => expect(view.state.doc.toString()).toBe(""));
    await waitFor(async () => expect((await su.collection("posts").getOne(id)).body).toBe(""));
    setPref("plain");
  });

  test("list: newest first by real date, status filter", async () => {
    const tag = uniq("L");
    const mk = (title: string, date: string, extra: Record<string, unknown> = {}) =>
      su.collection("posts").create({ title: `${tag} ${title}`, url: `/posts/${uniq("l")}/`, kind: "essay", lang: "en", date, pending: true, ...extra });
    await mk("archive", "2026-09-24 00:00:00.000Z", { archive: true });
    await mk("newest", "2026-11-01 00:00:00.000Z");
    await mk("older", "2024-03-01 00:00:00.000Z");
    render(<PostsScreen route={route()} />);
    await waitFor(() => expect(screen.getAllByText(new RegExp(tag)).length).toBe(3));
    const order = screen.getAllByText(new RegExp(tag)).map((e) => e.textContent!.replace(`${tag} `, ""));
    expect(order).toEqual(["newest", "older", "archive"]);
    await userEvent.click(screen.getByRole("button", { name: /^Filters/ }));
    await userEvent.selectOptions(screen.getByLabelText("Status"), "Live");
    await waitFor(() => expect(screen.queryAllByText(new RegExp(tag))).toHaveLength(0));
    expect(screen.getByRole("button", { name: "New post" })).toBeTruthy();
  });
});

