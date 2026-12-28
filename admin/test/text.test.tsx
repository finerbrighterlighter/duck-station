// @pb
/** Text screen (Task 7): YAML round trip, protected keys, errors, Markdown tab, compare, address lock. */
import PocketBase from "pocketbase";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/preact";
import { EditorView } from "@codemirror/view";
import { afterEach, beforeAll, describe, expect, inject, test, vi } from "vitest";
import { SUPERUSER, EDITOR } from "./creds";
import { login } from "../src/pb";
import { list } from "../src/data";
import { changedKeys, editableFields, fromYaml, template, toYaml } from "../src/screens/Text/yamlRecord";
import { fieldsOf } from "../src/records";
import { RecordEditor } from "../src/screens/Text/RecordEditor";
import TextScreen from "../src/screens/Text";
import { timing } from "../src/forms/editor";

// jsdom has no layout; CodeMirror measures text ranges
const rect = { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() {} };
(Range.prototype as any).getClientRects ??= () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] });
(Range.prototype as any).getBoundingClientRect ??= () => rect;

const su = new PocketBase(inject("pbUrl"));
let n = 0;
const uniq = (p: string) => `${p}-${Date.now()}-${n++}`;

beforeAll(async () => {
  await su.collection("_superusers").authWithPassword(SUPERUSER.email, SUPERUSER.password);
  await login(EDITOR.email, EDITOR.password);
  timing.typingMs = 30; // the app waits 800 ms after typing
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

/** A published page, as the importer leaves it. */
async function publishedPage(title = "About") {
  const url = `/${uniq("page")}/`;
  const f = { slug: url.slice(1, -1), url, lang: "en", title, body: "# Hello\n\nSome *text*.", data: { a: 1 } };
  return su.collection("pages").create({ ...f, published: f, published_at: "2026-01-01 00:00:00.000Z", pending: false });
}

function yamlView(): EditorView {
  const el = document.querySelector("#panel-yaml .cm-editor") as HTMLElement;
  return EditorView.findFromDOM(el)!;
}
function setYaml(text: string) {
  const v = yamlView();
  v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: text } });
}
/** The save state line (ui/autosave.tsx SaveState, forms/editor.tsx SaveLine). */
const saveState = () => document.querySelector(".save-state")?.textContent ?? "";

const fixture = {
  id: "abc", collectionId: "c1", collectionName: "works", created: "x", updated: "y",
  pending: true, published: { title: "Old" }, published_at: "", unpublish: false,
  type: "journal", slug: "s", url: "/works/journal/2026_x/", url_locked: true, title: "Title: with colon",
  short_title: "", venue: "123", date: "2026-01-02 00:00:00.000Z", doi: "10.1/x", institution: "",
  authors: [{ given: "A", family: "B" }, { given: "C", family: null }],
  abstract: "Line one\n  indented\n\ntrailing  \n# not a comment\n",
  sources: null, pdf_path: "", conditions: ["dementia"], datasource: [], methods: ["cohort", 2],
  facts: { show: ["period", "subjects"], period: { value: "2010 to 2024", label: "period" }, subjects: { value: 114364, ok: true } },
  steps: [], subtype: "yes",
} as any;

describe("yamlRecord", () => {
  test("round trip keeps types", () => {
    const text = toYaml(fixture);
    expect(text).not.toMatch(/^(id|published|pending|created):/m);
    expect(text).toMatch(/^abstract: \|/m); // long text as a literal block
    expect(text.indexOf("type:")).toBeLessThan(text.indexOf("title:")); // schema order
    const r = fromYaml(text, fixture);
    expect("fields" in r).toBe(true);
    expect((r as any).fields).toEqual(editableFields(fixture));
    expect((r as any).fields.venue).toBe("123");
    expect((r as any).fields.subtype).toBe("yes");
  });

  test("protected keys rejected", () => {
    const r = fromYaml("title: A\npublished:\n  title: B\n", fixture) as any;
    expect(r.error).toMatch(/published/);
    expect(r.line).toBe(2);
    expect((fromYaml("nope: 1\n", fixture) as any).error).toMatch(/nope/);
    expect((fromYaml("url_locked: maybe\n", fixture) as any).error).toMatch(/url_locked/);
  });

  test("invalid yaml reports line", () => {
    expect(fromYaml("title: A\ndata:\n b: 2\n  c: 3\n", fixture)).toMatchObject({ line: 4 });
    expect(fromYaml("title: A\nurl: /x/\n   lang: en\n", fixture)).toMatchObject({ line: 3 });
  });

  test("changedKeys is deep and treats empty values alike", () => {
    expect(changedKeys({ a: { b: [1, 2] }, c: "", d: 1 }, { a: { b: [1, 2] }, c: null, d: 2 })).toEqual(["d"]);
    expect(changedKeys({ a: { b: [1, 2] } }, { a: { b: [1, 3] }, e: 1 })).toEqual(["a", "e"]);
  });
});

describe("RecordEditor", () => {
  test("invalid yaml reports line and holds the save", async () => {
    const p = await publishedPage();
    render(<RecordEditor coll="pages" id={p.id} />);
    await waitFor(() => expect(yamlView().state.doc.toString()).toContain("title: About"));
    setYaml("title: About\nlang: en\n   url: /x/\n");
    const err = await screen.findByRole("alert");
    expect(err.getAttribute("data-line")).toBe("3");
    expect(err.textContent).toMatch(/Line 3/);
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull(); // Q3: no Save button
    expect(saveState()).toMatch(/Not saved/);
    await new Promise((r) => setTimeout(r, 100));
    expect((await su.collection("pages").getOne(p.id)).pending).toBe(false);
  });

  test("markdown field moves to its own tab", async () => {
    const p = await publishedPage();
    render(<RecordEditor coll="pages" id={p.id} />);
    await waitFor(() => expect(yamlView().state.doc.toString()).toContain("title: About"));
    expect(yamlView().state.doc.toString()).not.toMatch(/^body:/m);
    fireEvent.click(screen.getByRole("tab", { name: "Markdown" }));
    const md = EditorView.findFromDOM(document.querySelector("#panel-md .cm-editor") as HTMLElement)!;
    expect(md.state.doc.toString()).toContain("# Hello");
    const preview = screen.getByRole("region", { name: "Preview" });
    expect(preview.innerHTML).toContain("<em>text</em>");
    md.dispatch({ changes: { from: md.state.doc.length, insert: "\n\n**bold**" } });
    await waitFor(() => expect(preview.innerHTML).toContain("<strong>bold</strong>"));
  });

  test("compare lists changed keys", async () => {
    const p = await publishedPage("Old title");
    render(<RecordEditor coll="pages" id={p.id} />);
    await waitFor(() => expect(yamlView().state.doc.toString()).toContain("title: Old title"));
    fireEvent.click(screen.getByRole("button", { name: "Compare with live" }));
    expect(screen.getByRole("region", { name: /Changes against/ }).textContent).toContain("No changes.");
    setYaml(yamlView().state.doc.toString().replace("title: Old title", "title: New title"));
    await waitFor(() => expect(screen.getByRole("region", { name: /Changes against/ }).textContent).toContain("title: Old title → New title"));
    expect(screen.getByRole("region", { name: /Changes against/ }).querySelectorAll("li").length).toBe(1);
    // Q3: the change saves by itself
    await waitFor(async () => {
      const r = await su.collection("pages").getOne(p.id);
      expect(r.title).toBe("New title");
      expect(r.pending).toBe(true);
      expect(r.published.title).toBe("Old title"); // live version unchanged
    });
  });

  test("locked url refused without unlock; unlock adds one redirect", async () => {
    const p = await publishedPage();
    render(<RecordEditor coll="pages" id={p.id} />);
    await waitFor(() => expect(yamlView().state.doc.toString()).toContain(`url: ${p.url}`));
    const newUrl = `/${uniq("moved")}/`;
    setYaml(yamlView().state.doc.toString().replace(`url: ${p.url}`, `url: ${newUrl}`));
    const err = await screen.findByRole("alert");
    expect(err.textContent).toMatch(/locked/);
    await new Promise((r) => setTimeout(r, 100));
    expect((await su.collection("pages").getOne(p.id)).url).toBe(p.url); // the error held the save

    fireEvent.click(screen.getByRole("button", { name: "Unlock address" }));
    await waitFor(async () => expect((await su.collection("pages").getOne(p.id)).url).toBe(newUrl));
    await waitFor(() => expect(document.querySelector("h1 .pill")?.textContent).toBe("Changed"));
    // save a second time (another edit): still one redirect; the text stays as typed
    expect(yamlView().state.doc.toString()).toContain(`url: ${newUrl}`);
    setYaml(yamlView().state.doc.toString().replace("title: About", "title: About me"));
    await waitFor(async () => expect((await su.collection("pages").getOne(p.id)).title).toBe("About me"));
    const reds = await list("redirects", { filter: `from = "${p.url}"` });
    expect(reds.map((r) => [r.from, r.to, r.code, r.pending])).toEqual([[p.url, newUrl, 301, true]]);
  });

  test("file fields are read-only and refused in yaml", async () => {
    const r = fromYaml("images: [a.jpg]\n", { collectionName: "posts", images: [] } as any) as any;
    expect(r.error).toMatch(/images/);
  });
});

describe("Text screen", () => {
  test("collections, record list, new record template", async () => {
    const p = await publishedPage("Listed page");
    const { rerender } = render(<TextScreen route={{ screen: "text", params: [] }} />);
    for (const l of ["Pages", "CV entries", "Profile", "Settings", "Blood centres", "Institutions", "People", "Redirects", "Tiles", "Works", "Posts"]) {
      expect(screen.getByRole("link", { name: l })).toBeTruthy();
    }
    rerender(<TextScreen route={{ screen: "text", params: ["pages"] }} />);
    const link = await screen.findByRole("link", { name: new RegExp(p.url.replace(/[/-]/g, ".")) });
    expect(link.querySelector(".pill")).toBeNull(); // Live: no chip (Q4)
    expect(screen.getByRole("link", { name: "New item" }).getAttribute("href")).toBe("#/text/pages/new");

    rerender(<TextScreen route={{ screen: "text", params: ["redirects", "new"] }} />);
    await waitFor(() => expect(yamlView().state.doc.toString()).toMatch(/^from: ""\nto: ""\ncode: 301/));
  });

  test("new record: made at the first save that reads well, then the address has its id", async () => {
    location.hash = "#/text/redirects/new";
    render(<TextScreen route={{ screen: "text", params: ["redirects", "new"] }} />);
    await waitFor(() => expect(yamlView().state.doc.toString()).toMatch(/^from: ""/));
    const from = `/${uniq("old")}/`;
    setYaml(`from: ${from}\nto: /new/\ncode: 301\n`);
    await waitFor(() => expect(location.hash).toMatch(/^#\/text\/redirects\/[a-z0-9]{15}$/));
    const id = location.hash.split("/")[3];
    const r = await su.collection("redirects").getOne(id);
    expect([r.from, r.to, r.pending, r.published]).toEqual([from, "/new/", true, null]);
    await su.collection("redirects").delete(id);
    location.hash = "";
  });

  test("new researcher and work templates use the people model", () => {
    const r = template("researchers");
    expect(fieldsOf(r).affiliations).toEqual([{ key: "", text: "" }]);
    expect(toYaml(r)).toMatch(/affiliations:\n {2}- key: ""\n {4}text: ""/);
    expect(fieldsOf(template("works")).authors).toEqual([{ person: "", affiliations: [], highlight: false }]);
  });
});
