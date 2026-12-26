// @pb
/**
 * UX redesign (2026-12-03) for the editors: save at once (Q3), Preview tab and
 * "Publish at" (Q8), sections, required marks and day-month-year dates (Q9), and the
 * link from the work PDF to Media. Against the throwaway PocketBase (test/setup-pb.ts).
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/preact";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { createDraft } from "../src/data";
import { login, pb } from "../src/pb";
import { timing } from "../src/forms/editor";
import { bangkokParts, bangkokToUtc, fmtBangkok } from "../src/ui/date";
import { Toast } from "../src/ui";
import WorksScreen from "../src/screens/Works";
import PeopleScreen from "../src/screens/People";
import { EDITOR } from "./creds";

const run = Date.now().toString(36);
let n = 0;
const uniq = (p: string) => `${p}${run}${n++}`;

beforeAll(() => { timing.typingMs = 30; }); // the app waits 800 ms after typing
beforeEach(async () => { if (!pb.authStore.isValid) await login(EDITOR.email, EDITOR.password); });
afterEach(() => { cleanup(); location.hash = ""; vi.restoreAllMocks(); });

describe("Bangkok time", () => {
  test("UTC is stored, Bangkok is shown", () => {
    expect(bangkokToUtc("2026-12-05", "14:05")).toBe("2026-12-05 07:05:00.000Z");
    expect(bangkokToUtc("2026-12-05", "")).toBeNull();
    expect(fmtBangkok("2026-12-05 07:05:00.000Z")).toBe("14:05, 5 Dec 2026");
    expect(bangkokParts("2026-12-04 20:30:00.000Z")).toEqual({ day: "2026-12-05", time: "03:30" });
  });
});

describe("work editor", () => {
  test("content first, folded sections, Preview tab, PDF links to Media, no Save button", async () => {
    const w = await createDraft("works", { type: "journal", title: `UX ${run}`, url: `/works/journal/ux_${run}/`, pdf_path: `/docs/ux_${run}.pdf` });
    render(<WorksScreen route={{ screen: "works", params: [w.id] }} />);
    await screen.findByDisplayValue(`UX ${run}`);
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    for (const h of ["Identifiers and links", "PDF", "Address and tile", "Facts", "Topics"]) {
      expect(screen.getByRole("heading", { name: h })).toBeTruthy();
    }
    expect(screen.getByText("Content")).toBeTruthy(); // the first fieldset has a visible name
    expect(screen.getByRole("link", { name: "Open in Media" }).getAttribute("href")).toBe(`#/media?q=ux_${run}.pdf`);
    expect(screen.getByLabelText("Title").getAttribute("aria-required")).toBe("true");
    expect(screen.getAllByText("required").length).toBeGreaterThanOrEqual(2); // Title, Address
    expect(screen.getByRole("heading", { name: "Publish at" })).toBeTruthy();
    await userEvent.click(screen.getByRole("tab", { name: "Preview" }));
    expect(screen.queryByLabelText("Title")).toBeNull();
  });

  test("a date shows as day-month-year next to the picker", async () => {
    const w = await createDraft("works", { type: "journal", title: `Date ${run}`, url: `/works/journal/date_${run}/`, date: "2026-12-03 00:00:00.000Z" });
    render(<WorksScreen route={{ screen: "works", params: [w.id] }} />);
    await screen.findByDisplayValue(`Date ${run}`);
    expect(screen.getByText("3 Dec 2026")).toBeTruthy();
  });

  test("new work: made once the title is in; no Undo for that save (Undo never deletes a record)", async () => {
    location.hash = "#/works/new";
    render(<><WorksScreen route={{ screen: "works", params: ["new"] }} /><Toast /></>);
    const t = uniq("Undo work ");
    fireEvent.input(await screen.findByLabelText("Title"), { target: { value: t } });
    await waitFor(() => expect(location.hash).toMatch(/^#\/works\/[a-z0-9]{15}$/));
    const id = location.hash.split("/")[2];
    expect((await pb.collection("works").getOne(id)).title).toBe(t);
    await screen.findAllByText(/^Saved \d\d:\d\d$/);
    expect(screen.queryByRole("button", { name: "Undo the last save" })).toBeNull();
    expect(screen.queryByText(/Saved\. Not live/)).toBeNull(); // no toast for an ordinary save
    expect((await pb.collection("works").getOne(id)).title).toBe(t);
  });
});

describe("record forms (forms/record.tsx)", () => {
  test("new person: nothing is made until Name and Key are valid; then one record", async () => {
    render(<PeopleScreen route={{ screen: "people", params: ["new"] }} />);
    const name = await screen.findByLabelText("Name");
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    expect(screen.getByText("Not saved. Fill the required fields.")).toBeTruthy();
    expect(name.getAttribute("aria-required")).toBe("true");
    const last = uniq("Zed");
    fireEvent.input(name, { target: { value: `Ann ${last}` } });
    const key = last.toLowerCase();
    await waitFor(async () => {
      const got = await pb.collection("researchers").getFullList({ filter: pb.filter("key = {:k}", { k: key }) });
      expect(got.map((r) => [r.name, r.pending, r.published])).toEqual([[`Ann ${last}`, true, null]]);
    });
    fireEvent.input(screen.getByLabelText("Short name (family name)"), { target: { value: last } });
    await waitFor(async () => {
      const got = await pb.collection("researchers").getFullList({ filter: pb.filter("key = {:k}", { k: key }) });
      expect(got.map((r) => r.short_name)).toEqual([last]); // the same record, saved again
    });
  });
});
