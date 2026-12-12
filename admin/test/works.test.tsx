// @pb
/** Works screen (Task 4): DOI fill, facts, commas, PDF upload, steps, address lock. */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/preact";
import userEvent from "@testing-library/user-event";
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { createDraft, list } from "../src/data";
import { login, logout, pb } from "../src/pb";
import { commas, lookupDoi, workUrl } from "../src/screens/Works/doi";
import { toggleShow } from "../src/screens/Works/FactsSlots";
import { WorkEditor, workErrors } from "../src/screens/Works/WorkEditor";
import { WorksList } from "../src/screens/Works/WorksList";
import { timing } from "../src/forms/editor";
import { EDITOR } from "./creds";

import CROSSREF from "./fixtures/crossref-ch.2026.32.e5.json";
const run = Date.now().toString(36);
/** A valid work form for workErrors (only the fields it reads matter). */
const BASE_FORM: any = { title: "T", date: "", url: "/works/journal/t/", doi: "", pmid: "", links: [], exhibition_label: "" };

function fakeFetch(): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.startsWith("https://api.crossref.org/works/")) {
      return new Response(JSON.stringify(CROSSREF), { status: 200, headers: { "content-type": "application/json" } });
    }
    return new Response("{}", { status: 404 });
  }) as typeof fetch;
}

/** A published work (snapshot set by the superuser path is not needed: editors may write `published`). */
async function publishedWork(fields: Record<string, unknown>) {
  const rec = await createDraft("works", fields);
  return pb.collection("works").update(rec.id, { published: { ...fields }, pending: false, url_locked: true });
}

beforeAll(async () => {
  // jsdom's File / FormData do not reach Node's fetch as multipart (same shim as posts.test.tsx);
  // the browser has one consistent set, so the app needs no change.
  const nodeForm = (await new Response(new URLSearchParams()).formData()).constructor as typeof FormData;
  const { Blob: NodeBlob, File: NodeFile } = await import("node:buffer");
  Object.assign(globalThis, { FormData: nodeForm, Blob: NodeBlob, File: NodeFile });
  await login(EDITOR.email, EDITOR.password);
  timing.typingMs = 30; // the app waits 800 ms after typing
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
afterAll(() => { logout(); });

describe("doi.ts", () => {
  test("fill from DOI maps crossref fields", async () => {
    const w = await lookupDoi("https://doi.org/10.5646/ch.2026.32.e5", fakeFetch());
    expect(w.title).toBe(
      "Incidence and prognosis of apparent-treatment resistant hypertension: a multi-state analysis using real world evidence",
    );
    expect(w.venue).toBe("Clinical Hypertension");
    expect(w.date).toBe("2026-01-01"); // Crossref gives only the year; OpenAlex is down in this test
    expect(w.authors[0]).toMatchObject({ given: "Htun", family: "Teza", orcid: "0000-0002-1076-9513" });
    expect(w.authors[0].affiliations?.[0]).toMatch(/^Department of Clinical Epidemiology/);
    expect(w.authors.length).toBe(CROSSREF.message.author.length);
  });

  test("lookup fails with a readable message", async () => {
    const none = (async () => new Response("{}", { status: 404 })) as typeof fetch;
    await expect(lookupDoi("10.9999/nothing", none)).rejects.toThrow(/no work for 10.9999\/nothing/);
  });

  test("commas formats only integers", () => {
    expect(commas("114364")).toBe("114,364");
    expect(commas("2086")).toBe("2,086");
    expect(commas("114364 adults")).toBe("114,364 adults");
    expect(commas("2.61")).toBe("2.61");
    expect(commas("2.61 per 100 PY")).toBe("2.61 per 100 PY");
    expect(commas("2010 to 2024")).toBe("2010 to 2024");
    expect(commas("12345.6")).toBe("12345.6");
    expect(commas("114,364")).toBe("114,364");
    expect(commas("34.4%")).toBe("34.4%");
    expect(commas("")).toBe("");
  });

  test("workUrl uses the year and the first 8 words", () => {
    expect(workUrl("journal", "Incidence and prognosis of apparent-treatment resistant hypertension: a multi-state analysis", "2026-02-01"))
      .toBe("/works/journal/2026_incidence_and_prognosis_of_apparent_treatment_resistant_hypertension/");
    expect(workUrl("conference", "Café Über data", "2022-07-20")).toBe("/works/conference/2022_cafe_uber_data/");
  });
});

describe("facts", () => {
  const filled = { period: true, subjects: true, outcome: true, analysis: false };
  test("facts allow at most two shown", () => {
    expect(toggleShow([], "period", filled)).toEqual(["period"]);
    expect(toggleShow(["period"], "subjects", filled)).toEqual(["period", "subjects"]);
    expect(toggleShow(["period", "subjects"], "outcome", filled)).toEqual(["period", "subjects"]); // refused
    expect(toggleShow(["period", "subjects"], "period", filled)).toEqual(["subjects"]);
    expect(toggleShow([], "analysis", filled)).toEqual([]); // empty slot cannot be shown
  });

  test("editor refuses a third shown fact and saves values with commas", async () => {
    const rec = await createDraft("works", { type: "journal", title: `Facts ${run}`, url: `/works/journal/facts_${run}/` });
    render(<WorkEditor id={rec.id} />);
    await screen.findByDisplayValue(`Facts ${run}`);
    await userEvent.type(screen.getByLabelText("Subjects value"), "114364");
    await userEvent.type(screen.getByLabelText("Subjects label"), "adults");
    await userEvent.type(screen.getByLabelText("Period value"), "2010 to 2024");
    await userEvent.type(screen.getByLabelText("Outcome value"), "2.61 per 100 PY");
    await userEvent.click(screen.getByRole("button", { name: "Show Subjects" }));
    await userEvent.click(screen.getByRole("button", { name: "Show Period" }));
    await userEvent.click(screen.getByRole("button", { name: "Show Outcome" }));
    expect(screen.getByRole("button", { name: "Show Outcome" }).getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByText("2 facts show. Hide one first.")).toBeTruthy();
    // Q3: no Save button; the change saves by itself
    await waitFor(async () => {
      const got = await pb.collection("works").getOne(rec.id);
      expect(got.facts.show).toEqual(["subjects", "period"]);
      expect(got.facts.subjects).toEqual({ value: "114,364", label: "adults" });
      expect(got.facts.period.value).toBe("2010 to 2024");
      expect(got.facts.analysis).toBeNull();
      expect(got.pending).toBe(true);
    });
  });
});

describe("editor", () => {
  test("new work: fill from DOI fills the form and saves a draft with resolved authors", async () => {
    const real = globalThis.fetch;
    const fake = fakeFetch();
    vi.spyOn(globalThis, "fetch").mockImplementation((input: any, init?: any) =>
      /api\.(crossref|openalex)\.org|eutils\.ncbi\.nlm\.nih\.gov/.test(String(input)) ? fake(input) : real(input, init),
    );
    // one known researcher, matched by name, highlighted because `self`
    await createDraft("researchers", { name: "Htun Teza", key: `me-${run}`, self: true });
    render(<WorkEditor id="new" />);
    await userEvent.type(await screen.findByLabelText("DOI"), "10.5646/ch.2026.32.e5");
    await userEvent.click(screen.getByRole("button", { name: "Fill from DOI" }));
    expect(await screen.findByText("Filled from Crossref (no PubMed ID found)")).toBeTruthy();
    expect((screen.getByLabelText("Title") as HTMLInputElement).value).toMatch(/^Incidence and prognosis/);
    expect((screen.getByLabelText("Journal or venue") as HTMLInputElement).value).toBe("Clinical Hypertension");
    expect((screen.getByLabelText("Date") as HTMLInputElement).value).toBe("2026-01-01");
    expect((screen.getByLabelText("Address") as HTMLInputElement).value)
      .toBe("/works/journal/2026_incidence_and_prognosis_of_apparent_treatment_resistant_hypertension/");
    // fields stay editable
    await userEvent.clear(screen.getByLabelText("Title"));
    await userEvent.type(screen.getByLabelText("Title"), `Resistant hypertension ${run}`);
    // Q3: no Save button; the change saves by itself
    await waitFor(async () => {
      const [w] = await list("works", { filter: `title = "Resistant hypertension ${run}"` });
      expect(w).toBeTruthy();
      expect(w.published).toBeNull();
      expect(w.pending).toBe(true);
      expect(w.doi).toBe("10.5646/ch.2026.32.e5");
      expect(w.venue).toBe("Clinical Hypertension");
      expect(w.date?.slice(0, 10)).toBe("2026-01-01");
      expect(w.url).toBe(`/works/journal/2026_resistant_hypertension_${run}/`);
      expect(w.slug).toBe(`2026_resistant_hypertension_${run}`);
      expect(w).not.toHaveProperty("render"); // the retired flag is gone (migration 1700000043, 2026-12-08)
      expect(w.authors[0]).toEqual({ person: `me-${run}`, affiliations: ["rama"], highlight: true });
      expect(w.authors.every((a: any) => a.person && a.affiliations.length === 1)).toBe(true);
      expect(w.authors.length).toBe(CROSSREF.message.author.length);
    });
  });

  test("pdf upload sets pdf_path to /docs/<name>", async () => {
    const rec = await createDraft("works", { type: "journal", title: `Pdf ${run}`, url: `/works/journal/pdf_${run}/` });
    render(<WorkEditor id={rec.id} />);
    await screen.findByDisplayValue(`Pdf ${run}`);
    const name = `paper_${run}.pdf`;
    const file = new File(["%PDF-1.4 test"], name, { type: "application/pdf" });
    await userEvent.upload(screen.getByLabelText("Upload PDF"), file);
    expect(await screen.findByText(`/docs/${name}`)).toBeTruthy();
    // Q3: no Save button; the change saves by itself
    await waitFor(async () => {
      const got = await pb.collection("works").getOne(rec.id);
      expect(got.pdf_path).toBe(`/docs/${name}`);
    });
    const files = await list("files", { filter: `path = "/docs/${name}"` });
    expect(files.length).toBe(1);
    expect(files[0].pending).toBe(true);
    expect(files[0].file).toBeTruthy();
  });

  test("pdf upload with another work's file name: stored under this work's address name", async () => {
    const path = `/docs/taken_${run}.pdf`;
    await createDraft("works", { type: "journal", title: `Owner ${run}`, url: `/works/journal/owner_${run}/`, pdf_path: path });
    const rec = await createDraft("works", { type: "journal", title: `Thief ${run}`, url: `/works/journal/thief_${run}/` });
    render(<WorkEditor id={rec.id} />);
    await screen.findByDisplayValue(`Thief ${run}`);
    await userEvent.upload(screen.getByLabelText("Upload PDF"), new File(["%PDF-1.4 x"], `taken_${run}.pdf`, { type: "application/pdf" }));
    // Phase 0 bug 9: renamed, never refused, never another work's file
    await waitFor(async () => expect((await pb.collection("works").getOne(rec.id)).pdf_path).toBe(`/docs/thief_${run}.pdf`));
    expect((await pb.collection("works").getOne(rec.id)).pending).toBe(true);
    const owner = await list("works", { filter: `pdf_path = "${path}"` });
    expect(owner.length).toBe(1);
  });

  test("the editor has no data-steps block (removed 2026-12-03)", async () => {
    const rec = await createDraft("works", { type: "journal", title: `Steps ${run}`, url: `/works/journal/steps_${run}/` });
    render(<WorkEditor id={rec.id} />);
    await screen.findByDisplayValue(`Steps ${run}`);
    expect(screen.queryByRole("button", { name: "Add step" })).toBeNull();
    expect(screen.queryByText(/How the data was made/)).toBeNull();
  });

  test("Exhibition label: 18 characters at most, a live count, saved trimmed", async () => {
    const rec = await createDraft("works", { type: "journal", title: `Exhibit ${run}`, url: `/works/journal/exhibit_${run}/` });
    render(<WorkEditor id={rec.id} />);
    await screen.findByDisplayValue(`Exhibit ${run}`);
    const box = screen.getByLabelText("Exhibition label") as HTMLInputElement;
    expect(box.maxLength).toBe(18);
    expect(screen.getByText("0 of 18 characters. Empty: the short title, else the title.")).toBeTruthy();
    fireEvent.input(box, { target: { value: "Thesis poster " } });
    expect(await screen.findByText("13 of 18 characters. Empty: the short title, else the title.")).toBeTruthy();
    await waitFor(async () => expect((await pb.collection("works").getOne(rec.id)).exhibition_label).toBe("Thesis poster"));
    expect(workErrors({ ...BASE_FORM, exhibition_label: "x".repeat(19) }).exhibition_label).toBe("Use 18 characters or fewer.");
    expect(workErrors({ ...BASE_FORM, exhibition_label: "x".repeat(18) }).exhibition_label).toBeUndefined();
  });

  test("published address is read-only until Unlock; url change creates redirect once", async () => {
    const url = `/works/journal/locked_${run}/`;
    const rec = await publishedWork({ type: "journal", title: `Locked ${run}`, url, slug: `locked_${run}` });
    render(<WorkEditor id={rec.id} />);
    await screen.findByDisplayValue(`Locked ${run}`);
    const addr = screen.getByLabelText("Address") as HTMLInputElement;
    expect(addr.readOnly).toBe(true);
    expect(screen.getByText("A change adds a redirect.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Unlock" }));
    expect(addr.readOnly).toBe(false);
    const next = `/works/journal/moved_${run}/`;
    fireEvent.input(addr, { target: { value: next } });
    // Q3: the change saves by itself; the address stays open while the owner edits
    await waitFor(async () => expect((await pb.collection("works").getOne(rec.id)).url).toBe(next));
    expect((screen.getByLabelText("Address") as HTMLInputElement).readOnly).toBe(false);
    await waitFor(async () => {
      const reds = await list("redirects", { filter: `from = "${url}"` });
      expect(reds.length).toBe(1);
      expect(reds[0]).toMatchObject({ to: next, code: 301, pending: true });
    });
    const got = await pb.collection("works").getOne(rec.id);
    expect(got.slug).toBe(`moved_${run}`);
    expect(got.published.url).toBe(url); // live site unchanged until Publish
  });
});

describe("list", () => {
  test("groups by year with short title and status", async () => {
    await createDraft("works", {
      type: "preprint", title: `A very long full title ${run}`, short_title: `Short ${run}`,
      url: `/works/preprint/list_${run}/`, date: "2019-03-01 00:00:00.000Z",
    });
    render(<WorksList />);
    const link = await screen.findByRole("link", { name: new RegExp(`Short ${run}`) });
    expect(link.textContent).toMatch(/Preprint/);
    expect(link.textContent).toMatch(/New/);
    expect(screen.getByRole("heading", { name: "2019" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "New work" })).toBeTruthy();
  });
});

describe("authors: one row per person, affiliations per work", () => {
  const RAMA = "Department of Clinical Epidemiology and Biostatistics, Faculty of Medicine Ramathibodi Hospital, Mahidol University, Bangkok, Thailand";
  const CHULA = "Research Affairs, Faculty of Medicine, Chulalongkorn University, Bangkok, Thailand";
  let n = 0;
  /** A person at two universities, with a unique name and ORCID for this test run. */
  async function twoUniPerson() {
    n += 1;
    const key = `twouni-${run}-${n}`;
    const orcid = `0000-0009-${run.slice(-4).padStart(4, "0")}-${String(n).padStart(4, "0")}`;
    const name = `Amarit Tw${run}${n}`;
    await createDraft("researchers", {
      key, name, orcid, affiliations: [{ key: "rama", text: RAMA }, { key: "chula", text: CHULA }],
    });
    return { key, orcid, name };
  }
  const work = (title: string, authors: unknown[]) =>
    createDraft("works", { type: "journal", title, url: `/works/journal/${title.replace(/\W+/g, "_").toLowerCase()}/`, authors });
  const row = (label: RegExp) => screen.getByRole("group", { name: label });

  test("a person at two universities shows one row with both affiliations", async () => {
    const p = await twoUniPerson();
    const q = await twoUniPerson();
    const rec = await work(`Two uni ${run}`, [{ person: p.key, affiliations: ["rama", "chula"], highlight: false }]);
    render(<WorkEditor id={rec.id} />);
    await screen.findByDisplayValue(`Two uni ${run}`);
    expect(screen.getAllByRole("group", { name: /^Author \d+:/ }).length).toBe(1);
    const r = row(new RegExp(`^Author 1: ${p.name}$`));
    const boxes = within(r).getAllByRole("checkbox", { name: /Ramathibodi|Chulalongkorn/ }) as HTMLInputElement[];
    expect(boxes.length).toBe(2);
    expect(boxes.every((b) => b.checked)).toBe(true);
    // the search lists the person once, not once per affiliation
    await userEvent.type(screen.getByLabelText("Add author"), "Amarit");
    const found = screen.getByRole("list", { name: "People found" });
    expect(within(found).queryAllByRole("button", { name: new RegExp(p.name) }).length).toBe(0); // already a row
    // another two-university person is listed once
    await userEvent.clear(screen.getByLabelText("Add author"));
    await userEvent.type(screen.getByLabelText("Add author"), q.name);
    const hits = within(screen.getByRole("list", { name: "People found" })).getAllByRole("button");
    expect(hits.map((h) => h.textContent)).toEqual([`${q.name} (2 affiliations)`]);
    await userEvent.click(hits[0]);
    expect(screen.getAllByRole("group", { name: /^Author \d+:/ }).length).toBe(2);
  });

  test("fill from DOI pre-ticks Chulalongkorn for a Crossref author with 'Chulalongkorn University'", async () => {
    const p = await twoUniPerson();
    const doi = `10.9999/chula.${run}`;
    const msg = { message: { title: [`Chula paper ${run}`], "container-title": ["J"], issued: { "date-parts": [[2025, 3, 1]] },
      author: [
        { given: "Amarit", family: p.name.split(" ")[1], ORCID: `https://orcid.org/${p.orcid}`, affiliation: [{ name: "Chulalongkorn University" }] },
        { given: "Nobody", family: `Noaff${run}`, affiliation: [] },
      ] } };
    const real = globalThis.fetch;
    vi.spyOn(globalThis, "fetch").mockImplementation((input: any, init?: any) =>
      String(input).startsWith("https://api.crossref.org/")
        ? Promise.resolve(new Response(JSON.stringify(msg), { status: 200 }))
        : /api\.openalex\.org|eutils\.ncbi\.nlm\.nih\.gov|ncbi\.nlm\.nih\.gov/.test(String(input)) ? Promise.resolve(new Response("{}", { status: 404 })) : real(input, init),
    );
    render(<WorkEditor id="new" />);
    await userEvent.type(await screen.findByLabelText("DOI"), doi);
    await userEvent.click(screen.getByRole("button", { name: "Fill from DOI" }));
    const r = await screen.findByRole("group", { name: new RegExp(`^Author 1: ${p.name}$`) });
    expect((within(r).getByRole("checkbox", { name: /Chulalongkorn/ }) as HTMLInputElement).checked).toBe(true);
    expect((within(r).getByRole("checkbox", { name: /Ramathibodi/ }) as HTMLInputElement).checked).toBe(false);
    expect(within(r).getByText("Review")).toBeTruthy();
    const r2 = row(new RegExp(`^Author 2: Nobody Noaff${run}$`));
    expect(within(r2).getByText("Choose affiliation")).toBeTruthy();
    expect(within(r2).getByText(/No affiliation ticked\. Publish shows a warning\./)).toBeTruthy();
    // Save is still allowed with an author without affiliation
    // Q3: no Save button; the change saves by itself
    await waitFor(async () => {
      const [w] = await list("works", { filter: `title = "Chula paper ${run}"` });
      expect(w.authors).toEqual([
        { person: p.key, affiliations: ["chula"], highlight: false },
        { person: `nobody-noaff${run}`, affiliations: [], highlight: false },
      ]);
    });
    const [made] = await list("researchers", { filter: `key = "nobody-noaff${run}"` });
    expect(made.pending).toBe(true);
  });

  test("reorder authors with Earlier / Later", async () => {
    const a = await twoUniPerson();
    const b = await twoUniPerson();
    const rec = await work(`Reorder ${run}`, [
      { person: a.key, affiliations: ["rama"], highlight: false },
      { person: b.key, affiliations: ["chula"], highlight: true },
    ]);
    render(<WorkEditor id={rec.id} />);
    await screen.findByDisplayValue(`Reorder ${run}`);
    await userEvent.click(screen.getByRole("button", { name: "Move author 2 earlier" }));
    expect(row(/^Author 1:/).getAttribute("aria-label")).toBe(`Author 1: ${b.name}`);
    // Q3: no Save button; the change saves by itself
    await waitFor(async () => {
      const got = await pb.collection("works").getOne(rec.id);
      expect(got.authors.map((x: any) => x.person)).toEqual([b.key, a.key]);
      expect(got.authors[0]).toEqual({ person: b.key, affiliations: ["chula"], highlight: true });
    });
  });

  test("+ New affiliation adds {key, text} to the person and ticks it for this work", async () => {
    const p = await twoUniPerson();
    const rec = await work(`New aff ${run}`, [{ person: p.key, affiliations: ["rama"], highlight: false }]);
    render(<WorkEditor id={rec.id} />);
    await screen.findByDisplayValue(`New aff ${run}`);
    await userEvent.click(screen.getByRole("button", { name: `New affiliation for ${p.name}` }));
    await userEvent.type(screen.getByLabelText("Affiliation text"), "Department of Surgery, Faculty of Medicine Vajira Hospital, Navamindradhiraj University");
    expect((screen.getByLabelText("Short ID") as HTMLInputElement).value).toBe("vajira");
    await userEvent.click(screen.getByRole("button", { name: "Add affiliation" }));
    expect((screen.getByRole("checkbox", { name: /Vajira/ }) as HTMLInputElement).checked).toBe(true);
    // Q3: no Save button; the change saves by itself
    await waitFor(async () => {
      const got = await pb.collection("works").getOne(rec.id);
      expect(got.authors[0].affiliations).toEqual(["rama", "vajira"]);
    });
    const [person] = await list("researchers", { filter: `key = "${p.key}"` });
    expect(person.affiliations.map((x: any) => x.key)).toEqual(["rama", "chula", "vajira"]);
  });

  test("old-shape {id, highlight} authors load with every affiliation of the person", async () => {
    const p = await twoUniPerson();
    const rec = await work(`Old shape ${run}`, [{ id: p.key, highlight: true }]);
    render(<WorkEditor id={rec.id} />);
    await screen.findByDisplayValue(`Old shape ${run}`);
    const r = row(new RegExp(`^Author 1: ${p.name}$`));
    const boxes = within(r).getAllByRole("checkbox", { name: /Ramathibodi|Chulalongkorn/ }) as HTMLInputElement[];
    expect(boxes.map((b) => b.checked)).toEqual([true, true]);
    expect((within(r).getByLabelText("Highlight") as HTMLInputElement).checked).toBe(true);
    // Q3: the next edit saves by itself and writes the new shape
    await userEvent.type(screen.getByLabelText("Journal or venue"), "J");
    await waitFor(async () => {
      const got = await pb.collection("works").getOne(rec.id);
      expect(got.authors).toEqual([{ person: p.key, affiliations: ["rama", "chula"], highlight: true }]);
    });
  });
});
