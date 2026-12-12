// @pb
/** Work identifiers in the admin: DOI and PubMed ID fields, Fill from PubMed ID, no silent overwrite, links, badges. */
import { cleanup, render, screen, waitFor, within } from "@testing-library/preact";
import userEvent from "@testing-library/user-event";
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { createDraft, type WorkRec } from "../src/data";
import { login, logout, pb } from "../src/pb";
import { doiError, normaliseDoi, normalisePmid, pmidError } from "@site/lib/identifiers";
import { fromEfetch, journalName, lookupPmid } from "../src/screens/Works/pubmed";
import { linkErrors, linksForSave, linksFrom } from "../src/screens/Works/Links";
import { WorkEditor } from "../src/screens/Works/WorkEditor";
import { WorksList, idBadges } from "../src/screens/Works/WorksList";
import { identifierWarnings } from "../src/screens/Publish/warnings";
import { timing } from "../src/forms/editor";
import { EDITOR } from "./creds";

import EFETCH from "./fixtures/efetch-41660672.xml?raw";
import CROSSREF from "./fixtures/crossref-ch.2026.32.e5.json";

const run = Date.now().toString(36);
const PMID = "41660672";
const DOI = "10.5646/ch.2026.32.e5";

/** NCBI and Crossref answered from fixtures; PocketBase calls go through. */
function mockApis(efetch: string = EFETCH) {
  const real = globalThis.fetch;
  const calls: string[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation((input: any, init?: any) => {
    const url = String(input);
    if (/eutils\.ncbi\.nlm\.nih\.gov\/entrez\/eutils\/efetch/.test(url)) {
      calls.push(url);
      return Promise.resolve(new Response(efetch, { status: 200 }));
    }
    if (/eutils\.ncbi\.nlm\.nih\.gov/.test(url)) {
      calls.push(url);
      return Promise.resolve(new Response(JSON.stringify({ esearchresult: { idlist: [PMID] } }), { status: 200 }));
    }
    if (/api\.crossref\.org/.test(url)) { calls.push(url); return Promise.resolve(new Response(JSON.stringify(CROSSREF), { status: 200 })); }
    if (/api\.openalex\.org/.test(url)) return Promise.resolve(new Response("{}", { status: 404 }));
    return real(input, init);
  });
  return calls;
}

beforeAll(async () => {
  await login(EDITOR.email, EDITOR.password);
  timing.typingMs = 30; // the app waits 800 ms after typing
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
afterAll(() => { logout(); });

describe("identifier rules", () => {
  test("normalise and validate", () => {
    expect(normaliseDoi("https://doi.org/10.5646/CH.2026.32.E5")).toBe(DOI);
    expect(normaliseDoi("doi:10.2196/48351")).toBe("10.2196/48351");
    expect(doiError("")).toBe("");
    expect(doiError("10.5646")).toMatch(/looks like 10\.1234/);
    expect(normalisePmid(`https://pubmed.ncbi.nlm.nih.gov/${PMID}/`)).toBe(PMID);
    expect(normalisePmid(`https://www.ncbi.nlm.nih.gov/pubmed/${PMID}`)).toBe(PMID);
    expect(pmidError("")).toBe("");
    expect(pmidError("41x")).toMatch(/digits only/);
  });

  test("efetch maps title, journal, date, authors and the DOI", async () => {
    const { work, doi } = fromEfetch(EFETCH, PMID);
    expect(work.title).toBe("Incidence and prognosis of apparent-treatment resistant hypertension: a multi-state analysis using real world evidence");
    expect(work.venue).toBe("Clinical Hypertension");
    expect(work.date).toBe("2026-02-01");
    expect(work.authors[0]).toMatchObject({ given: "Htun", family: "Teza", orcid: "0000-0002-1076-9513" });
    expect(work.authors[6]).toMatchObject({ family: "McKay" });
    expect(doi).toBe(DOI);
    expect(journalName("BMJ Open")).toBe("BMJ Open");
    const none = (async () => new Response("<PubmedArticleSet></PubmedArticleSet>", { status: 200 })) as typeof fetch;
    await expect(lookupPmid("9", none)).rejects.toThrow(/no work for 9/);
    await expect(lookupPmid("12ab", none)).rejects.toThrow(/digits only/);
  });

  test("publish warnings: no DOI is fine, a malformed one is a warning", () => {
    const w = (extra: Record<string, unknown>) => ({ id: "x", title: "T", url: "/works/journal/t/", pending: true, ...extra }) as unknown as WorkRec;
    expect(identifierWarnings([w({ doi: "", pmid: "" })])).toEqual([]);
    expect(identifierWarnings([w({ doi: DOI, pmid: PMID })])).toEqual([]);
    const out = identifierWarnings([w({ doi: "10.12/x", pmid: "41x" })]);
    expect(out).toHaveLength(2);
    expect(out[0]).toMatch(/DOI “10.12\/x” looks wrong/);
    expect(out[1]).toMatch(/PubMed ID “41x” looks wrong/);
    expect(identifierWarnings([w({ doi: "bad", unpublish: true })])).toEqual([]);
  });

  test("links: presets, Other with label, no pubmed", () => {
    const rows = linksFrom([{ text: "mirror", url: "/docs/a.pdf" }, { text: "code", url: "https://github.com/x" }]);
    expect(rows.map((r) => [r.kind, r.label])).toEqual([["mirror", ""], ["other", "code"]]);
    expect(linksForSave(rows)).toEqual([{ text: "mirror", url: "/docs/a.pdf" }, { text: "code", url: "https://github.com/x" }]);
    const bad = linksFrom([{ text: "pubmed", url: "https://pubmed.ncbi.nlm.nih.gov/1/" }, { text: "poster", url: "" }, { text: "slides", url: "nope" }]);
    bad[1].label = "x";
    expect(Object.values(linkErrors(bad))).toHaveLength(3);
  });

  test("list badges mark papers without identifiers only", () => {
    expect(idBadges({ type: "journal", doi: "", pmid: "" } as unknown as WorkRec)).toEqual(["no DOI yet", "no PMID"]);
    expect(idBadges({ type: "journal", doi: DOI, pmid: PMID } as unknown as WorkRec)).toEqual([]);
    expect(idBadges({ type: "preprint", doi: "", pmid: "" } as unknown as WorkRec)).toEqual(["no DOI yet"]);
    expect(idBadges({ type: "conference", doi: "", pmid: "" } as unknown as WorkRec)).toEqual(["no DOI yet", "no PMID"]); // owner 2026-12-06: no strict type rule
    expect(idBadges({ type: "journal", doi: "10.1/x", pmid: "1a" } as unknown as WorkRec)).toEqual(["check DOI", "check PMID"]);
  });
});

describe("work editor", () => {
  test("Identifiers section: pasted links become bare values, Open links, the note, save without DOI", async () => {
    const rec = await createDraft("works", { type: "journal", title: `Ids ${run}`, url: `/works/journal/ids_${run}/` });
    render(<WorkEditor id={rec.id} />);
    await screen.findByDisplayValue(`Ids ${run}`);
    const box = screen.getByRole("group", { name: "Identifiers" });
    expect(within(box).getByText("No DOI: the site hides Cite and citation counts.")).toBeTruthy();
    // save with no identifiers at all
    // Q3: no Save button; the change saves by itself
    await waitFor(async () => expect((await pb.collection("works").getOne(rec.id)).pending).toBe(true));

    const doi = screen.getByLabelText("DOI") as HTMLInputElement;
    await userEvent.click(doi);
    await userEvent.paste("https://doi.org/10.5646/CH.2026.32.E5");
    expect(doi.value).toBe(DOI);
    const pmid = screen.getByLabelText("PubMed ID") as HTMLInputElement;
    await userEvent.click(pmid);
    await userEvent.paste(`https://pubmed.ncbi.nlm.nih.gov/${PMID}/`);
    expect(pmid.value).toBe(PMID);
    expect(screen.getByRole("link", { name: `Open DOI ${DOI} in a new tab` }).getAttribute("href")).toBe(`https://doi.org/${DOI}`);
    expect(screen.getByRole("link", { name: `Open PubMed ${PMID} in a new tab` }).getAttribute("href"))
      .toBe(`https://pubmed.ncbi.nlm.nih.gov/${PMID}/`);
    // Q3: no Save button; the change saves by itself
    await waitFor(async () => {
      const got = await pb.collection("works").getOne(rec.id);
      expect([got.doi, got.pmid]).toEqual([DOI, PMID]);
    });
  });

  test("malformed identifiers are refused with a message; typing does not shout", async () => {
    const rec = await createDraft("works", { type: "journal", title: `Bad ${run}`, url: `/works/journal/bad_${run}/` });
    render(<WorkEditor id={rec.id} />);
    await screen.findByDisplayValue(`Bad ${run}`);
    await userEvent.type(screen.getByLabelText("DOI"), "10.56");
    expect(screen.queryByText(/A DOI looks like/)).toBeNull(); // still typing
    await userEvent.type(screen.getByLabelText("PubMed ID"), "41x");
    expect(screen.getByText(/A DOI looks like 10.1234\/abcd/)).toBeTruthy(); // left the DOI field
    expect((screen.getByRole("button", { name: "Fill from DOI" }) as HTMLButtonElement).disabled).toBe(true);
    // Q3: no Save button; an error holds the save; leaving the field shows its message
    await userEvent.tab();
    expect(await screen.findByText(/A PubMed ID is digits only/)).toBeTruthy();
    expect(screen.getByText(/Not saved\. Fix the marked fields\./)).toBeTruthy();
    await new Promise((r) => setTimeout(r, 100));
    const got = await pb.collection("works").getOne(rec.id);
    expect([got.doi, got.pmid]).toEqual(["", ""]);
  });

  test("Fill from PubMed ID fills an empty form, takes the DOI from PubMed, and matches authors", async () => {
    // a family name only this test uses, so other test files' people cannot make the match ambiguous
    const calls = mockApis(EFETCH.replace("<LastName>Teza</LastName>", `<LastName>Teza${run}</LastName>`));
    await createDraft("researchers", { name: `Htun Teza${run}`, key: `pm-me-${run}`, self: true });
    render(<WorkEditor id="new" />);
    await userEvent.type(await screen.findByLabelText("PubMed ID"), PMID);
    await userEvent.click(screen.getByRole("button", { name: "Fill from PubMed ID" }));
    expect(await screen.findByText("Filled from PubMed, with its abstract and DOI")).toBeTruthy();
    expect(calls[0]).toBe(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pubmed&id=${PMID}&retmode=xml`);
    expect((screen.getByLabelText("Title") as HTMLInputElement).value).toMatch(/^Incidence and prognosis/);
    expect((screen.getByLabelText("Journal or venue") as HTMLInputElement).value).toBe("Clinical Hypertension");
    expect((screen.getByLabelText("Date") as HTMLInputElement).value).toBe("2026-02-01");
    expect((screen.getByLabelText("DOI") as HTMLInputElement).value).toBe(DOI);
    expect(screen.queryByText(/^Replace /)).toBeNull(); // nothing was typed, so nothing to ask
    expect(screen.getByRole("group", { name: new RegExp(`^Author 1: Htun Teza${run}`) })).toBeTruthy(); // PubMed gives the full given name
    await userEvent.clear(screen.getByLabelText("Title"));
    await userEvent.type(screen.getByLabelText("Title"), `From PubMed ${run}`);
    // Q3: no Save button; the change saves by itself
    await waitFor(async () => {
      const w = await pb.collection("works").getFirstListItem(`title = "From PubMed ${run}"`);
      expect([w.pmid, w.doi, w.pending]).toEqual([PMID, DOI, true]);
      expect(w.authors[0].person).toBe(`pm-me-${run}`);
      expect(w.authors).toHaveLength(9);
    });
  });

  test("a fill never overwrites typed fields without asking", async () => {
    mockApis();
    const rec = await createDraft("works", {
      type: "journal", title: `My title ${run}`, venue: "", url: `/works/journal/mine_${run}/`, doi: "10.9999/mine",
    });
    render(<WorkEditor id={rec.id} />);
    await screen.findByDisplayValue(`My title ${run}`);
    await userEvent.type(screen.getByLabelText("PubMed ID"), PMID);
    await userEvent.click(screen.getByRole("button", { name: "Fill from PubMed ID" }));
    await screen.findByText("Replace title?");
    expect(screen.getByText("Replace DOI?")).toBeTruthy();
    // typed values stay until the owner chooses; the empty journal filled at once
    expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe(`My title ${run}`);
    expect((screen.getByLabelText("DOI") as HTMLInputElement).value).toBe("10.9999/mine");
    expect((screen.getByLabelText("Journal or venue") as HTMLInputElement).value).toBe("Clinical Hypertension");
    await userEvent.click(screen.getByRole("button", { name: "Keep mine: title" }));
    await userEvent.click(screen.getByRole("button", { name: "Replace DOI" }));
    expect(screen.queryByText("Replace title?")).toBeNull();
    expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe(`My title ${run}`);
    expect((screen.getByLabelText("DOI") as HTMLInputElement).value).toBe(DOI);
  });

  test("links editor: add, reorder, remove; pubmed and fulltext are not offered", async () => {
    const rec = await createDraft("works", {
      type: "conference", title: `Links ${run}`, url: `/works/conference/links_${run}/`,
      sources: [{ text: "mirror", url: "/docs/a.pdf" }, { text: "schedule", url: "https://example.org/p" }],
    });
    render(<WorkEditor id={rec.id} />);
    await screen.findByDisplayValue(`Links ${run}`);
    expect(screen.queryByLabelText("Render a page for this work")).toBeNull(); // retired
    const links = screen.getByRole("group", { name: "Links" });
    const kinds = [...(within(links).getByLabelText("Type of link 1") as HTMLSelectElement).options].map((o) => o.textContent);
    expect(kinds).toEqual(["PDF mirror", "Poster", "Slides", "Other"]);
    expect((within(links).getByLabelText("Label of link 2") as HTMLInputElement).value).toBe("schedule");
    await userEvent.click(within(links).getByRole("button", { name: "Add link" }));
    await userEvent.selectOptions(within(links).getByLabelText("Type of link 3"), "slides");
    await userEvent.type(within(links).getByLabelText("Link 3"), "/docs/slides.pdf");
    await userEvent.click(within(links).getByRole("button", { name: "Move Slides up" }));
    await userEvent.click(within(links).getByRole("button", { name: "Remove PDF mirror" }));
    // Q3: no Save button; the change saves by itself
    await waitFor(async () => {
      const got = await pb.collection("works").getOne(rec.id);
      expect(got.sources).toEqual([{ text: "slides", url: "/docs/slides.pdf" }, { text: "schedule", url: "https://example.org/p" }]);
    });
  });
});

describe("works list", () => {
  test("shows no DOI yet / no PMID badges", async () => {
    await createDraft("works", { type: "journal", title: `Badge none ${run}`, url: `/works/journal/badge_none_${run}/`, date: "2031-01-01 00:00:00.000Z" });
    await createDraft("works", { type: "journal", title: `Badge both ${run}`, url: `/works/journal/badge_both_${run}/`, date: "2031-01-01 00:00:00.000Z", doi: "10.1234/b", pmid: "12" });
    render(<WorksList />);
    const none = (await screen.findByText(`Badge none ${run}`)).closest("a")!;
    expect(within(none).getByText("no DOI yet")).toBeTruthy();
    expect(within(none).getByText("no PMID")).toBeTruthy();
    const both = screen.getByText(`Badge both ${run}`).closest("a")!;
    expect(within(both).queryByText("no DOI yet")).toBeNull();
    expect(within(both).queryByText("no PMID")).toBeNull();
  });
});
