// @pb
/** Owner-efficiency part C (admin speed and friction): the post editor's list request,
 *  the new-work DOI box on top, the folded Ducks rules. */
import PocketBase from "pocketbase";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/preact";
import { useState } from "preact/hooks";
import { afterEach, beforeAll, describe, expect, inject, test, vi } from "vitest";
import PostsScreen from "../src/screens/Posts";
import { WorkEditor } from "../src/screens/Works/WorkEditor";
import { DuckRulesSection } from "../src/screens/Settings/DuckRules";
import { invalidate } from "../src/data";
import { thumbUrl } from "../src/screens/Media";
import { login } from "../src/pb";
import { timing } from "../src/forms/editor";
import { EDITOR, SUPERUSER } from "./creds";

const su = new PocketBase(inject("pbUrl"));
const uniq = (p: string) => `${p}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

beforeAll(async () => {
  await su.collection("_superusers").authWithPassword(SUPERUSER.email, SUPERUSER.password);
  await login(EDITOR.email, EDITOR.password);
  timing.typingMs = 30;
});
afterEach(() => { cleanup(); location.hash = ""; vi.restoreAllMocks(); });

/** The GET requests to `coll`'s record list (not one record), from the fetch spy. */
const listCalls = (spy: { mock: { calls: unknown[][] } }, coll: string) =>
  spy.mock.calls.map((c) => String(c[0])).filter((u) => u.includes(`/api/collections/${coll}/records?`));

describe("C3: the post editor lists posts without their bodies, from the list cache", () => {
  test("one list request with `fields` (no body); none on the second open", async () => {
    invalidate();
    const url = `/posts/${uniq("p")}/`;
    const f = { title: "Lists", url, url_locked: true, kind: "essay", lang: "en", body: "a long body", date: "2026-05-06 00:00:00.000Z" };
    const p = await su.collection("posts").create({ ...f, published: f, published_at: "2026-05-06 00:00:00.000Z", pending: false });
    const spy = vi.spyOn(globalThis, "fetch");
    render(<PostsScreen route={{ screen: "posts", params: [p.id] }} />);
    await screen.findByDisplayValue("Lists");
    await waitFor(() => expect(listCalls(spy, "posts").length).toBe(1));
    const q = new URL(listCalls(spy, "posts")[0]).searchParams.get("fields") ?? "";
    expect(q.split(",")).toEqual(expect.arrayContaining(["id", "url", "title", "lang", "translation_of"]));
    expect(q.split(",")).not.toContain("body");
    cleanup();
    spy.mockClear();
    render(<PostsScreen route={{ screen: "posts", params: [p.id] }} />);
    await screen.findByDisplayValue("Lists");
    expect(listCalls(spy, "posts")).toEqual([]);
  });
});

describe("C5: a new work shows the DOI box first", () => {
  const order = () => {
    const ids = screen.getByText("Identifiers and links");
    const content = screen.getByText("Content");
    return ids.compareDocumentPosition(content) & Node.DOCUMENT_POSITION_FOLLOWING ? "ids first" : "content first";
  };
  test("new: identifiers above the content; an existing work: below", async () => {
    render(<WorkEditor id="new" />);
    await screen.findByLabelText("DOI");
    expect(order()).toBe("ids first");
    cleanup();
    const w = await su.collection("works").create({ type: "journal", title: uniq("Has "), url: `/works/journal/${uniq("w")}/`, pending: true });
    render(<WorkEditor id={w.id} />);
    await screen.findByDisplayValue(w.title);
    expect(order()).toBe("content first");
  });
});

describe("C4: Ducks rules fold to one line", () => {
  const show = (onChange = (_: unknown) => {}) =>
    render(<DuckRulesSection data={{}} errors={{}} now={new Date(2026, 11, 5)} onChange={onChange} />).container;
  test("folded groups, then folded lines with the days, the duck and the label; Edit opens, Done folds", () => {
    const c = show();
    expect(c.querySelectorAll(".dr-row").length).toBe(0);
    expect([...c.querySelectorAll(".dr-group")].map((h) => h.textContent)).toContain("Myanmar 5 rules");
    fireEvent.click(screen.getByRole("button", { name: /^Myanmar / }));
    expect(screen.getByRole("button", { name: /^Myanmar / }).getAttribute("aria-expanded")).toBe("true");
    expect(c.querySelectorAll(".dr-set").length).toBe(0);
    const line = c.querySelector('[data-rule="4"] .dr-line')!;
    expect(line.textContent).toContain("04-13 – 04-16");
    expect(line.textContent).toContain("Thingyan, the Myanmar water festival");
    expect(line.querySelector("img")!.getAttribute("src")).toMatch(/ducks\/thingyan\.svg$/);
    fireEvent.click(screen.getByRole("button", { name: "Edit rule 5 · Thingyan, the Myanmar water festival" }));
    expect(screen.getByRole("group", { name: "Rule 5 · Thingyan, the Myanmar water festival" })).toBeTruthy();
    expect(document.activeElement?.closest('[data-rule="4"]')).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Fold rule 5" }));
    expect(c.querySelectorAll(".dr-set").length).toBe(0);
    expect(document.activeElement?.getAttribute("aria-label")).toMatch(/^Edit rule 5/);
  });
  test("the filter shows the matching rules under their group headings", () => {
    const c = show();
    fireEvent.input(screen.getByLabelText("Find a rule"), { target: { value: "norway" } });
    const labels = [...c.querySelectorAll(".dr-line-label")].map((e) => e.textContent);
    expect(labels).toContain("17 May, Norway's Constitution Day");
    expect(labels).not.toContain("Halloween");
    expect(new Set([...c.querySelectorAll(".dr-group .dr-name")].map((h) => h.textContent))).toEqual(new Set(["Norway"]));
    expect(screen.getByText(/rules match\.$/)).toBeTruthy();
  });
  test("an added rule opens; an open rule follows its rule when it moves", () => {
    function Live() {
      const [d, setD] = useState<Record<string, any>>({});
      return <DuckRulesSection data={d} errors={{}} now={new Date(2026, 11, 5)} onChange={(r) => setD({ duck_rules: r })} />;
    }
    const c = render(<Live />).container;
    fireEvent.click(screen.getByRole("button", { name: /^Myanmar / }));
    fireEvent.click(screen.getByRole("button", { name: "Edit rule 5 · Thingyan, the Myanmar water festival" }));
    fireEvent.click(screen.getByRole("button", { name: "Move rule 5 later" }));
    expect(screen.getByRole("group", { name: "Rule 6 · Thingyan, the Myanmar water festival" })).toBeTruthy();
    expect(c.querySelectorAll(".dr-set").length).toBe(1);
    fireEvent.click(screen.getByRole("button", { name: "Add date" }));
    expect(screen.getByRole("group", { name: "Rule 1" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "Rule 7 · Thingyan, the Myanmar water festival" })).toBeTruthy();
    expect(c.querySelectorAll(".dr-set").length).toBe(2);
  });
});

describe("C6: Media cards ask PocketBase for a 320x320 thumbnail", () => {
  const item = (stored: string, extra: Record<string, unknown> = {}) =>
    ({ type: "image", coll: "posts", stored, rec: { id: "r1", collectionId: "c1", collectionName: "posts" }, ...extra }) as any;
  test("JPEG and PNG get the thumbnail; WebP (PNG thumbnails are larger), GIF and live-only files stay full", () => {
    expect(thumbUrl(item("a_x1.jpg"), "")).toMatch(/\/api\/files\/c1\/r1\/a_x1\.jpg\?thumb=320x320$/);
    expect(thumbUrl(item("a.PNG"), "tok")).toMatch(/thumb=320x320/);
    expect(thumbUrl(item("a.PNG"), "tok")).toMatch(/token=tok/);
    expect(thumbUrl(item("a.webp"), "")).not.toMatch(/thumb=/);
    expect(thumbUrl(item("a.gif"), "")).not.toMatch(/thumb=/);
    expect(thumbUrl(item("a.jpg", { liveOnly: true, path: "/docs/a.jpg" }), "")).not.toMatch(/thumb=/);
    expect(thumbUrl(item("a.pdf", { type: "pdf" }), "")).toBe("");
  });
});

describe("C4: focus stays on a control", () => {
  test("Done on a new rule keeps its group open and focuses its Edit button; a group toggle keeps focus", async () => {
    function Live() {
      const [d, setD] = useState<Record<string, any>>({});
      return <DuckRulesSection data={d} errors={{}} now={new Date(2026, 11, 5)} onChange={(r) => setD({ duck_rules: r })} />;
    }
    render(<Live />);
    const ue = (await import("@testing-library/user-event")).default;
    await ue.click(screen.getByRole("button", { name: /^Myanmar / }));
    expect(document.activeElement?.textContent).toMatch(/^Myanmar /);
    await ue.click(screen.getByRole("button", { name: "Add yearly rule" }));
    await ue.click(screen.getByRole("button", { name: /^Fold rule \d+$/ }));
    expect(document.activeElement?.getAttribute("aria-label")).toMatch(/^Edit rule \d+$/);
  });
});
