// @pb
/**
 * About timeline settings (owner, 2026-12-05): the Pages editor's "Timeline" section for /about/
 * (screens/Pages/Timeline.tsx). Scan of the draft body (no save, no publish needed), defaults,
 * settings saved to data.timeline, missing headings, the empty config left out of the record.
 */
import PocketBase, { BaseAuthStore } from "pocketbase";
import { EditorView } from "@codemirror/view";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/preact";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, inject, test, vi } from "vitest";
import * as data from "../src/data";
import { invalidate } from "../src/data";
import { login, pb } from "../src/pb";
import { timing } from "../src/forms/editor";
import PagesScreen from "../src/screens/Pages";
import { withTimeline } from "../src/screens/Pages/PageForm";
import { timelineScan } from "../src/screens/Pages/Timeline";
import { EDITOR, SUPERUSER } from "./creds";

const rect = { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() {} };
(Range.prototype as any).getClientRects ??= () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] });
(Range.prototype as any).getBoundingClientRect ??= () => rect;

const su = new PocketBase(inject("pbUrl"), new BaseAuthStore());
const BODY = "## Yangon, 2012–2019\n\nI trained as a dentist.\n\n## Bangkok, 2019–2021\n\nData work.\n\n## What I am working on\n\nThings.\n";

/** The /about/ record with `body` and `data` (made once, then reset for each test). */
async function aboutPage(body: string, data: Record<string, unknown> = {}) {
  const f = { slug: "about", url: "/about/", lang: "en", title: "About", body, data };
  const got = await su.collection("pages").getList(1, 1, { filter: 'url = "/about/"' });
  if (got.items[0]) return su.collection("pages").update(got.items[0].id, { ...f, published: f, pending: false });
  return su.collection("pages").create({ ...f, published: f, published_at: "2026-01-01 00:00:00.000Z", pending: false });
}
const rowOf = (id: string) => document.querySelector(`.tl-row[data-id="${id}"]`) as HTMLElement;
const rowIds = () => [...document.querySelectorAll(".tl-row")].map((r) => (r as HTMLElement).dataset.id);
/** The Markdown body's CodeMirror view (it loads after the form). */
const bodyView = async () => {
  await waitFor(() => expect(document.querySelector(".cm-editor")).toBeTruthy());
  return EditorView.findFromDOM(document.querySelector(".cm-editor") as HTMLElement)!;
};
const stored = async (id: string) => (await su.collection("pages").getOne(id)).data;

beforeAll(async () => {
  await su.collection("_superusers").authWithPassword(SUPERUSER.email, SUPERUSER.password);
  timing.typingMs = 30;
});
beforeEach(async () => {
  localStorage.clear();
  invalidate();
  if (!pb.authStore.isValid) await login(EDITOR.email, EDITOR.password);
});
afterEach(() => { cleanup(); location.hash = ""; timelineScan.ms = 1000; vi.restoreAllMocks(); });

describe("About timeline settings", () => {
  test("withTimeline drops the key when no row is left", () => {
    expect(withTimeline({ description: "d", timeline: [{ id: "a" }] }, [])).toEqual({ description: "d" });
    expect(withTimeline({ description: "d" }, [{ id: "a", sup: "x" }])).toEqual({ description: "d", timeline: [{ id: "a", sup: "x" }] });
  });

  test("scan: one row per h2 in body order, automatic values as placeholders, default show", async () => {
    const r = await aboutPage(BODY);
    render(<PagesScreen route={{ screen: "pages", params: [r.id] } as any} />);
    await screen.findByRole("list", { name: "Timeline stops" });
    expect(rowIds().slice(0, 3)).toEqual(["yangon-2012-2019", "bangkok-2019-2021", "what-i-am-working-on"]);
    const y = within(rowOf("yangon-2012-2019"));
    expect((y.getByLabelText("Show Yangon, 2012–2019") as HTMLInputElement).checked).toBe(true);
    expect(y.getByLabelText("Sup label of Yangon, 2012–2019").getAttribute("placeholder")).toBe("2012–2019");
    expect(y.getByLabelText("Label of Yangon, 2012–2019").getAttribute("placeholder")).toBe("Yangon");
    expect((within(rowOf("what-i-am-working-on")).getByLabelText("Show What I am working on") as HTMLInputElement).checked).toBe(false);
    // the automatic duck of the dentist section
    expect(y.getByText("Automatic (dentist)")).toBeTruthy();
    // the preview lists the two automatic stops (plus the Next stop when a tile shows one)
    const prev = within(screen.getByRole("complementary", { name: "Timeline preview" }));
    expect(prev.getByText("Yangon")).toBeTruthy();
    expect(prev.queryByText("What I am working on")).toBeNull();
  });

  test("a new heading typed in the body appears on Rescan, without saving or publishing; other rows keep their edits", async () => {
    timelineScan.ms = 60_000; // only the button scans in this test
    const r = await aboutPage(BODY);
    render(<PagesScreen route={{ screen: "pages", params: [r.id] } as any} />);
    await screen.findByRole("list", { name: "Timeline stops" });
    const label = within(rowOf("yangon-2012-2019")).getByLabelText("Label of Yangon, 2012–2019") as HTMLInputElement;
    fireEvent.input(label, { target: { value: "Yangon (dentistry)" } });
    const view = await bodyView();
    view.dispatch({ changes: { from: view.state.doc.length, insert: "\n## Oslo, 2030–2031\n\nLater.\n" }, userEvent: "input.type" });
    await screen.findByText("The body changed: rescanning…");
    expect(rowOf("oslo-2030-2031")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Rescan headings" }));
    await waitFor(() => expect(rowOf("oslo-2030-2031")).toBeTruthy());
    expect(rowIds().slice(0, 4)).toEqual(["yangon-2012-2019", "bangkok-2019-2021", "what-i-am-working-on", "oslo-2030-2031"]);
    expect((within(rowOf("oslo-2030-2031")).getByLabelText("Show Oslo, 2030–2031") as HTMLInputElement).checked).toBe(true);
    expect((within(rowOf("yangon-2012-2019")).getByLabelText("Label of Yangon, 2012–2019") as HTMLInputElement).value).toBe("Yangon (dentistry)");
    // nothing was published: the published body has no Oslo heading
    expect((await su.collection("pages").getOne(r.id)).published.body).not.toMatch(/Oslo/);
  });

  test("the scan follows the body by itself after a pause", async () => {
    timelineScan.ms = 50;
    const r = await aboutPage(BODY);
    render(<PagesScreen route={{ screen: "pages", params: [r.id] } as any} />);
    await screen.findByRole("list", { name: "Timeline stops" });
    const view = await bodyView();
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: "## Trondheim, from 2027\n\nNext.\n" }, userEvent: "input.type" });
    await waitFor(() => expect(rowOf("trondheim-from-2027")).toBeTruthy());
    expect(rowOf("yangon-2012-2019")).toBeNull();
  });

  test("settings save to data.timeline: hide, texts, duck; back to automatic removes the key", async () => {
    const r = await aboutPage(BODY, { description: "D" });
    render(<PagesScreen route={{ screen: "pages", params: [r.id] } as any} />);
    await screen.findByRole("list", { name: "Timeline stops" });
    await userEvent.click(within(rowOf("bangkok-2019-2021")).getByLabelText("Show Bangkok, 2019–2021"));
    fireEvent.input(within(rowOf("yangon-2012-2019")).getByLabelText("Sub label of Yangon, 2012–2019"), { target: { value: "Dental school" } });
    const duck = within(rowOf("yangon-2012-2019"));
    await userEvent.click(duck.getByRole("button", { name: /Duck/ }));
    await userEvent.click(rowOf("yangon-2012-2019").querySelector('.duck-pick-b[data-duck="book"]') as HTMLElement);
    await waitFor(async () => expect(await stored(r.id)).toEqual({
      description: "D",
      timeline: [{ id: "bangkok-2019-2021", show: false }, { id: "yangon-2012-2019", sub: "Dental school", duck: "book" }],
    }));
    const prev = within(screen.getByRole("complementary", { name: "Timeline preview" }));
    expect(prev.queryByText("Bangkok")).toBeNull();
    expect(prev.getByText("Dental school")).toBeTruthy();
    // back to automatic
    await userEvent.click(within(rowOf("bangkok-2019-2021")).getByLabelText("Show Bangkok, 2019–2021"));
    fireEvent.input(within(rowOf("yangon-2012-2019")).getByLabelText("Sub label of Yangon, 2012–2019"), { target: { value: "" } });
    await userEvent.click(duck.getByRole("button", { name: /Duck/ }));
    await userEvent.click(rowOf("yangon-2012-2019").querySelector('.duck-pick-b[data-duck="auto"]') as HTMLElement);
    await waitFor(async () => expect(await stored(r.id)).toEqual({ description: "D" }));
  });

  test("a saved row whose heading is gone shows as Missing heading with Remove; an unknown duck is flagged", async () => {
    const r = await aboutPage(BODY, { timeline: [{ id: "gone-heading", label: "Old" }, { id: "yangon-2012-2019", duck: "no-such-duck" }] });
    render(<PagesScreen route={{ screen: "pages", params: [r.id] } as any} />);
    await screen.findByRole("list", { name: "Timeline stops" });
    expect(within(rowOf("gone-heading")).getByText("Missing heading")).toBeTruthy();
    expect(within(rowOf("yangon-2012-2019")).getByText("“no-such-duck” is not a kit duck; the site uses Automatic.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Remove the row of missing heading gone-heading" }));
    await waitFor(async () => expect((await stored(r.id)).timeline).toEqual([{ id: "yangon-2012-2019", duck: "no-such-duck" }]));
    expect(rowOf("gone-heading")).toBeNull();
  });

  test("two quick edits in different rows, before any render, both save", async () => {
    const r = await aboutPage(BODY);
    render(<PagesScreen route={{ screen: "pages", params: [r.id] } as any} />);
    await screen.findByRole("list", { name: "Timeline stops" });
    const a = within(rowOf("yangon-2012-2019")).getByLabelText("Sup label of Yangon, 2012–2019");
    const b = within(rowOf("bangkok-2019-2021")).getByLabelText("Sup label of Bangkok, 2019–2021");
    fireEvent.input(a, { target: { value: "A" } });
    fireEvent.input(b, { target: { value: "B" } });
    await waitFor(async () => expect((await stored(r.id)).timeline).toEqual([{ id: "yangon-2012-2019", sup: "A" }, { id: "bangkok-2019-2021", sup: "B" }]));
  });

  test("the field keeps typed spaces; the record stores trimmed text and no whitespace-only value", async () => {
    const r = await aboutPage(BODY, { description: "D" });
    render(<PagesScreen route={{ screen: "pages", params: [r.id] } as any} />);
    await screen.findByRole("list", { name: "Timeline stops" });
    const lab = within(rowOf("yangon-2012-2019")).getByLabelText("Label of Yangon, 2012–2019") as HTMLInputElement;
    fireEvent.input(lab, { target: { value: "Yangon " } });
    await waitFor(async () => expect((await stored(r.id)).timeline).toEqual([{ id: "yangon-2012-2019", label: "Yangon" }]));
    expect(lab.value).toBe("Yangon ");
    fireEvent.input(lab, { target: { value: "   " } });
    await waitFor(async () => expect(await stored(r.id)).toEqual({ description: "D" }));
    expect(lab.value).toBe("   ");
  });

  test("a renamed heading: the Missing row offers to move its settings to the one new heading", async () => {
    timelineScan.ms = 60_000;
    const r = await aboutPage(BODY, { timeline: [{ id: "bangkok-2019-2021", label: "BKK", duck: "book" }] });
    render(<PagesScreen route={{ screen: "pages", params: [r.id] } as any} />);
    await screen.findByRole("list", { name: "Timeline stops" });
    const view = await bodyView();
    const doc = view.state.doc.toString();
    const at = doc.indexOf("Bangkok, 2019–2021");
    view.dispatch({ changes: { from: at, to: at + "Bangkok, 2019–2021".length, insert: "Bangkok, 2019–2022" }, userEvent: "input.type" });
    await userEvent.click(screen.getByRole("button", { name: "Rescan headings" }));
    await waitFor(() => expect(within(rowOf("bangkok-2019-2021")).getByText("Missing heading")).toBeTruthy());
    expect(await screen.findByText("Rescanned: 3 headings.")).toBeTruthy();
    await userEvent.click(within(rowOf("bangkok-2019-2021")).getByRole("button", { name: "Move row to “Bangkok, 2019–2022”" }));
    await waitFor(async () => expect((await stored(r.id)).timeline).toEqual([{ id: "bangkok-2019-2022", label: "BKK", duck: "book" }]));
    expect(rowOf("bangkok-2019-2021")).toBeNull();
    expect((within(rowOf("bangkok-2019-2022")).getByLabelText("Label of Bangkok, 2019–2022") as HTMLInputElement).value).toBe("BKK");
  });

  test("no move offer when two new headings came in", async () => {
    timelineScan.ms = 60_000;
    const r = await aboutPage(BODY, { timeline: [{ id: "bangkok-2019-2021", label: "BKK" }] });
    render(<PagesScreen route={{ screen: "pages", params: [r.id] } as any} />);
    await screen.findByRole("list", { name: "Timeline stops" });
    const view = await bodyView();
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: "## Oslo, 2030–2031\n\na\n\n## Bergen, 2032–2033\n\nb\n" }, userEvent: "input.type" });
    await userEvent.click(screen.getByRole("button", { name: "Rescan headings" }));
    await waitFor(() => expect(within(rowOf("bangkok-2019-2021")).getByText("Missing heading")).toBeTruthy());
    expect(within(rowOf("bangkok-2019-2021")).queryByRole("button", { name: /Move row/ })).toBeNull();
  });

  test("tiles that fail to load: a note, and the saved Next stop settings are neither listed as missing nor removable", async () => {
    const real = data.list;
    vi.spyOn(data, "list").mockImplementation(((coll: string, ...rest: any[]) => (coll === "tiles" ? Promise.reject(new Error("offline")) : (real as any)(coll, ...rest))) as any);
    const r = await aboutPage(BODY, { timeline: [{ id: "@next", sub: "Soon" }] });
    render(<PagesScreen route={{ screen: "pages", params: [r.id] } as any} />);
    expect(await screen.findByText("Could not load the Next stop tile. Reload the page.")).toBeTruthy();
    expect(rowOf("@next")).toBeNull();
    expect(screen.queryByRole("button", { name: "Remove the Next stop row" })).toBeNull();
    expect((await stored(r.id)).timeline).toEqual([{ id: "@next", sub: "Soon" }]);
  });

  test("tiles loaded: saved Next stop settings show as Next stop settings, not as a missing heading", async () => {
    const r = await aboutPage(BODY, { timeline: [{ id: "@next", sub: "Soon" }] });
    render(<PagesScreen route={{ screen: "pages", params: [r.id] } as any} />);
    await screen.findByRole("list", { name: "Timeline stops" });
    // with a Next stop tile in the test data the row is the tile's; without one it says so
    await waitFor(() => expect(rowOf("@next")).toBeTruthy());
    expect(within(rowOf("@next")).queryByText("Missing heading")).toBeNull();
  });

  test("duplicate heading text: both rows say the settings follow the position", async () => {
    const r = await aboutPage(BODY + "\n## What I am working on\n\nAgain.\n");
    render(<PagesScreen route={{ screen: "pages", params: [r.id] } as any} />);
    await screen.findByRole("list", { name: "Timeline stops" });
    for (const id of ["what-i-am-working-on", "what-i-am-working-on-2"]) {
      expect(within(rowOf(id)).getByText("Heading used 2 times. The row follows the position.")).toBeTruthy();
    }
    expect(within(rowOf("yangon-2012-2019")).queryByText(/Heading used 2 times/)).toBeNull();
  });

  test("a heading called Constructor gets its own row and automatic duck", async () => {
    const r = await aboutPage("## Constructor\n\nText.\n");
    render(<PagesScreen route={{ screen: "pages", params: [r.id] } as any} />);
    await screen.findByRole("list", { name: "Timeline stops" });
    expect(within(rowOf("constructor")).getByText("Automatic (duck)")).toBeTruthy();
  });

  test("the scan after typing is quiet; only Rescan is read out", async () => {
    timelineScan.ms = 30;
    const r = await aboutPage(BODY);
    render(<PagesScreen route={{ screen: "pages", params: [r.id] } as any} />);
    await screen.findByRole("list", { name: "Timeline stops" });
    const live = () => document.querySelector(".tl-set [aria-live]")!;
    const view = await bodyView();
    view.dispatch({ changes: { from: view.state.doc.length, insert: "\n## Oslo, 2030–2031\n\nx\n" }, userEvent: "input.type" });
    await waitFor(() => expect(rowOf("oslo-2030-2031")).toBeTruthy());
    expect(live().textContent).toBe("");
    expect(document.querySelectorAll(".tl-set [aria-live]").length).toBe(1);
    await userEvent.click(screen.getByRole("button", { name: "Rescan headings" }));
    expect(live().textContent).toBe("Rescanned: 4 headings.");
  });
});
