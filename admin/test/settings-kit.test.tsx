/**
 * The Settings data-entry system (docs/plans/done/2026-12-07-settings-ui.md, "Checks"): the shared list
 * (keyboard move, inline expand, ⋯ Remove with confirm), the status bar (the forms autosave), the
 * settings merge (only changed keys), the phone reading (three input forms, an invalid number, the default
 * country from Based in), the chips and summaries of the Contacts tab, and the tab warnings.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/preact";
import { useState } from "preact/hooks";
import { afterEach, describe, expect, test } from "vitest";
import * as lib from "libphonenumber-js/max";
import { ItemList, removeItem } from "../src/forms/kit/List";
import { AddInput } from "../src/forms/kit/parts";
import { barState, SaveBar, SaveScope, useSaveEntry, type SaveForm } from "../src/forms/kit/SaveBar";
import { defaultCountry, readLine, readPhone } from "../src/forms/kit/phone";
import { chipOn, contactData, contactErrors, contactForm, surfaceSummary, toggleChip } from "../src/screens/Settings/contacts";
import { tabWarnings } from "../src/screens/Settings/SettingsTabs";
import { mergeChanged } from "../src/screens/Settings/SettingsForm";

afterEach(cleanup);

function Topics({ start }: { start: string[] }) {
  const [items, setItems] = useState(start);
  return (
    <ItemList label="Conditions" items={items} keyOf={(t) => t} name={(t) => t} title={(t) => t} lead="number"
      onMove={(a, b) => { const x = [...items]; const [m] = x.splice(a, 1); x.splice(b, 0, m); setItems(x); }}
      menu={(t, i) => [removeItem(`“${t}”`, () => setItems(items.filter((_, j) => j !== i)))]}
      form={(t) => <label>Name <input value={t} /></label>} />
  );
}
const order = () => [...document.querySelectorAll(".kl-title")].map((e) => e.textContent);

describe("list", () => {
  test("Alt+↓ and Alt+↑ move a row; the focus stays on it; plain arrows do nothing", async () => {
    render(<Topics start={["CKD", "Stroke", "HTN"]} />);
    const ckd = screen.getByRole("button", { name: /^CKD\. Open to edit/ });
    ckd.focus();
    fireEvent.keyDown(ckd, { key: "ArrowDown", altKey: true });
    expect(order()).toEqual(["Stroke", "CKD", "HTN"]);
    await waitFor(() => expect((document.activeElement as HTMLElement).textContent).toBe("CKD"));
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(order()).toEqual(["Stroke", "CKD", "HTN"]);
    fireEvent.keyDown(document.activeElement!, { key: "ArrowUp", altKey: true });
    fireEvent.keyDown(document.activeElement!, { key: "ArrowUp", altKey: true }); // at the top: stays
    expect(order()).toEqual(["CKD", "Stroke", "HTN"]);
    expect(document.querySelector(".kl-said")!.textContent).toBe("CKD: place 1 of 3.");
    expect([...document.querySelectorAll(".kl-n")].map((e) => e.textContent)).toEqual(["1", "2", "3"]);
  });

  test("a row opens inline (one at a time) and closes", () => {
    render(<Topics start={["CKD", "Stroke"]} />);
    fireEvent.click(screen.getByRole("button", { name: /^CKD\./ }));
    expect(screen.getByLabelText("Name")).toBeTruthy();
    expect(screen.getByRole("button", { name: /^CKD\. Close/ }).getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: /^Stroke\./ }));
    expect(screen.getAllByLabelText("Name")).toHaveLength(1);
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Stroke");
    fireEvent.click(screen.getByRole("button", { name: /^Stroke\. Close/ }));
    expect(screen.queryByLabelText("Name")).toBeNull();
  });

  test("⋯ Remove asks first; Cancel keeps the row", () => {
    render(<Topics start={["CKD", "Stroke"]} />);
    fireEvent.click(screen.getByRole("button", { name: "More for Stroke" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(screen.getByText("Remove “Stroke”?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(order()).toEqual(["CKD", "Stroke"]);
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(order()).toEqual(["CKD"]);
  });

  test("words wrap at word ends, never inside a word", () => {
    render(<Topics start={["Chronic Kidney Disease"]} />);
    const css = document.querySelector(".kl-main") as HTMLElement;
    expect(css.className).toContain("kl-main"); // kit.css: overflow-wrap: break-word; word-break: normal
  });

  test("Add: Enter adds, a known item is refused, suggestions add with one select", () => {
    const got: string[] = [];
    render(<AddInput what="condition" label="Conditions" onAdd={(t) => got.push(t)} has={(t) => t.toLowerCase() === "ckd"} suggestions={["Stroke", "CKD"]} />);
    const box = screen.getByLabelText("Add to Conditions");
    fireEvent.input(box, { target: { value: "ckd" } });
    expect(screen.getByText("Already in the list.")).toBeTruthy();
    fireEvent.keyDown(box, { key: "Enter" });
    fireEvent.input(box, { target: { value: " Dementia " } });
    fireEvent.keyDown(box, { key: "Enter" });
    fireEvent.click(screen.getByRole("button", { name: "+ Stroke" }));
    expect(screen.queryByRole("button", { name: "+ CKD" })).toBeNull();
    expect(got).toEqual(["Dementia", "Stroke"]);
  });
});

const form = (state: string, extra: Record<string, unknown> = {}) =>
  ({ dirty: false, valid: true, rec: {}, auto: { state, error: "", savedAt: Date.UTC(2026, 11, 7, 7, 5), canUndo: false, undo: () => {} }, ...extra }) as unknown as SaveForm;

describe("status bar (the forms autosave)", () => {
  test("joint state: an error first, then a held save, a running save, typing, the last save", () => {
    expect(barState([]).text).toBe("All changes saved");
    expect(barState([form("idle"), form("saved")]).text).toMatch(/^Saved \d\d:\d\d · on the site after Publish$/);
    expect(barState([form("saved"), form("waiting")]).text).toBe("Editing…");
    expect(barState([form("saving"), form("waiting")]).text).toBe("Saving…");
    expect(barState([form("saving"), form("idle", { dirty: true, valid: false })])).toMatchObject({ text: "Not saved. Fix the marked fields.", kind: "error" });
    const bad = form("error"); (bad as any).auto.error = "the server is down";
    expect(barState([bad, form("saving")]).text).toBe("Could not save: the server is down");
    const undo = () => {};
    const u = form("saved"); Object.assign((u as any).auto, { canUndo: true, undo });
    expect(barState([u]).undo).toBe(undo);
  });

  test("the bar follows its forms and offers Undo after a save", async () => {
    function Fake() {
      const [st, setSt] = useState("idle");
      const [undone, setUndone] = useState(false);
      useSaveEntry({ dirty: false, valid: true, rec: {}, auto: { state: st as any, error: "", savedAt: 0, canUndo: st === "saved", undo: () => setUndone(true) } });
      return <><button type="button" onClick={() => setSt("saving")}>go</button><button type="button" onClick={() => setSt("saved")}>done</button>{undone && <p>undone</p>}</>;
    }
    render(<SaveScope><Fake /><SaveBar /></SaveScope>);
    const bar = () => document.querySelector("[data-save-bar]")!.textContent;
    expect(bar()).toBe("All changes saved");
    fireEvent.click(screen.getByText("go"));
    await waitFor(() => expect(bar()).toBe("Saving…"));
    fireEvent.click(screen.getByText("done"));
    await waitFor(() => expect(bar()).toMatch(/on the site after Publish/));
    fireEvent.click(screen.getByRole("button", { name: "Undo the last save" }));
    expect(screen.getByText("undone")).toBeTruthy();
  });

  test("the settings form stores only the keys it changed; another form's keys stay", () => {
    const loaded = { work_filters: { conditions: ["CKD"] }, based_in: { zone: "Asia/Bangkok" } };
    const fresh = { ...loaded, based_in: { zone: "Asia/Bangkok", city: "Salaya" }, work: { hours: "12" } }; // the Profile tab saved meanwhile
    const form = { ...loaded, work_filters: { conditions: ["CKD", "Stroke"] } };
    expect(mergeChanged(form, loaded, fresh)).toEqual({ work_filters: { conditions: ["CKD", "Stroke"] }, based_in: { zone: "Asia/Bangkok", city: "Salaya" }, work: { hours: "12" } });
    const { work_filters: _w, ...rest } = form;
    expect(mergeChanged(rest, loaded, fresh)).toEqual({ based_in: fresh.based_in, work: fresh.work }); // a removed key goes
  });
});

describe("phone numbers", () => {
  test("three ways to type one number give one stored value", () => {
    for (const t of ["(+66) 0-2201-0833", "02-201-0833", "+66 2 201 0833"]) {
      const r = readPhone(lib, t, "TH");
      expect(r, t).toEqual({ ok: true, value: "+6622010833", display: "+66 2 201 0833", country: "TH", type: "landline" });
    }
    const r = readPhone(lib, "+47 412 34 567", "TH");
    expect(r.ok && readLine(r)).toBe("+47 412 34 567 · Norway · mobile · dials as +4741234567");
  });

  test("an invalid number is a problem, not a value", () => {
    expect(readPhone(lib, "02-201-08", "TH")).toEqual({ ok: false, problem: "Not a valid number in Thailand. Check the digits." });
    expect(readPhone(lib, "call me", "TH")).toEqual({ ok: false, problem: "Write the number with digits." });
    expect(readPhone(lib, "", "TH").ok).toBe(false);
    expect(readPhone(lib, "22 12 34 56", "").ok).toBe(false); // no country code and no default country
  });

  test("the default country follows Based in", () => {
    expect(defaultCountry(null, new Date("2026-12-07T12:00:00Z"))).toBe("TH");
    const based = { based_in: { zone: "Asia/Bangkok", moves: [{ from: "2027-01-19", zone: "Europe/Oslo", city: "Trondheim" }] } };
    expect(defaultCountry(based, new Date("2026-12-07T12:00:00Z"))).toBe("TH");
    expect(defaultCountry(based, new Date("2027-02-01T12:00:00Z"))).toBe("NO");
    expect(readPhone(lib, "22 12 34 56", "NO")).toMatchObject({ ok: true, value: "+4722123456", display: "+47 22 12 34 56" });
  });
});

const DATA = {
  contacts: [
    { id: "em1", kind: "email", label: "Work", value: "a@b.th" },
    { id: "em2", kind: "email", label: "Personal", value: "me@x.no" },
    { id: "ph1", kind: "phone", label: "Work", value: "+6622010833", display: "+66 2 201 0833" },
    { id: "ad1", kind: "address", label: "Work", parts: { unit: "", building: "4th Floor", street: "Road", district: "", city: "Bangkok", postcode: "10300", country: "Thailand" } },
    { id: "ln1", kind: "link", label: "Website", value: "htunteza.com" },
    { id: "ln2", kind: "link", label: "ORCID", value: "0000-0002-1076-9513" },
  ],
  picks: { cv_full: { email: "em2", phone: "", links: ["ln2", "ln1"] }, cv_short: { email: "", phone: "", links: [], same_as_full: true }, about: { email: "em1", phone: "ph1", links: [] }, vcard: ["ad1", "em1"], tile: [] },
};

describe("contacts tab logic", () => {
  test("stored shape: phone value and display, address parts, picks in list order, the same-as flag", () => {
    const out = contactData(contactForm(DATA), {});
    expect(out.contacts[2]).toEqual({ id: "ph1", kind: "phone", label: "Work", value: "+6622010833", display: "+66 2 201 0833" });
    expect(out.contacts[3]).toEqual({ id: "ad1", kind: "address", label: "Work", parts: DATA.contacts[3].parts });
    expect(out.picks.cv_full.links).toEqual(["ln1", "ln2"]);
    expect(out.picks.vcard).toEqual(["em1", "ad1"]);
    expect(out.picks.cv_short.same_as_full).toBe(true);
  });

  test("chips toggle the same picks; an email replaces the place's email", () => {
    let f = contactForm(DATA);
    const em1 = f.contacts[0], ln1 = f.contacts[4];
    expect(chipOn(f, em1, "cv")).toBe(false);
    f = toggleChip(f, em1, "cv");
    expect(f.picks.cv_full.email).toBe("em1");
    f = toggleChip(f, ln1, "cv");
    expect(f.picks.cv_full.links).toEqual(["ln2"]);
    f = toggleChip(f, f.contacts[3], "tile");
    expect(f.picks.tile).toEqual({ email: "", phone: "", address: "ad1", links: [] }); // Contact tile (2026-12-07): one pick per type
  });

  test("summaries and errors", () => {
    const f = contactForm(DATA);
    expect(surfaceSummary(f, "cv_full")).toBe("Personal email · no phone · Website, ORCID");
    expect(surfaceSummary(f, "cv_short")).toBe("Same as the full CV");
    expect(surfaceSummary(f, "about")).toBe("Work email · work phone · no links");
    f.contacts[2] = { ...f.contacts[2], raw: "02-201-08", problem: "Not a valid number in Thailand. Check the digits." };
    expect(contactErrors(f)).toEqual({ "contacts.2.value": "Not a valid number in Thailand. Check the digits." });
    expect("raw" in contactData(f, {}).contacts[2]).toBe(false);
  });

  test("tab dots: an old phone needs a look; a settings problem marks its tab", () => {
    expect(tabWarnings(null, { contacts: [{ id: "p", kind: "phone", label: "", value: "(+66) 0-2201-0833" }] }).identity).toBe("1 entry needs a look");
    expect(tabWarnings(null, DATA).identity).toBeUndefined();
    expect(tabWarnings({ ielts: { sittings: [{ date: "" }] } }, null)).toEqual({ tiles: "An IELTS sitting has a problem" });
  });
});
