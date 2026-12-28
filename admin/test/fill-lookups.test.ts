// @pb
/** Fill from DOI / PubMed ID: efetch mapping, abstract, electronic date, Crossref journal name, the other id (best effort). */
import { describe, expect, test } from "vitest";
import { esearchDoiUrl, lookupDoi, pmidForDoi } from "../src/screens/Works/doi";
import { efetchUrl, fromEfetch, lookupPmid } from "../src/screens/Works/pubmed";
import { pmidMessage } from "../src/screens/Works/Identifiers";

import CH from "./fixtures/efetch-41660672.xml?raw";
import NEJM from "./fixtures/efetch-32109013.xml?raw";
import CROSSREF from "./fixtures/crossref-ch.2026.32.e5.json";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

/** A fetch that answers by URL prefix; anything else is a 404. Records every URL. */
function fake(routes: Record<string, () => Response | Promise<Response>>) {
  const calls: string[] = [];
  const f = (async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    for (const [prefix, answer] of Object.entries(routes)) if (url.startsWith(prefix)) return answer();
    return new Response("{}", { status: 404 });
  }) as typeof fetch;
  return { f, calls };
}

const EFETCH = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi";
const ESEARCH = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi";
const NEJM_CR = { message: { "container-title": ["New England Journal of Medicine"], title: ["Clinical Characteristics"] } };

describe("efetch mapping", () => {
  test("structured abstract becomes labelled Markdown paragraphs", () => {
    const { work, doi } = fromEfetch(CH, "41660672");
    expect(doi).toBe("10.5646/ch.2026.32.e5");
    const paras = work.abstract!.split("\n\n");
    expect(paras.map((p) => /^\*\*(\w+):\*\* /.exec(p)?.[1])).toEqual(["Background", "Methods", "Results", "Conclusions"]);
    expect(work.abstract).toContain("≥ 3 antihypertensive"); // &#x2265; decoded
    expect(work.authors).toHaveLength(9);
    expect(work.authors[0].affiliations?.[0]).toMatch(/^Department of Clinical Epidemiology/);
    expect(work.venue).toBe("Clinical Hypertension"); // PubMed "Clinical hypertension", title-cased
  });

  test("electronic date wins over the print date", () => {
    const { work } = fromEfetch(NEJM, "32109013");
    expect(work.date).toBe("2020-02-28"); // print issue is 2020 Apr 30
    expect(work.title).toBe("Clinical Characteristics of Coronavirus Disease 2019 in China");
    expect(work.authors[0]).toMatchObject({ given: "Wei-Jie", family: "Guan", orcid: "0000-0001-5463-391X" });
  });

  test("print date when PubMed has no electronic date; MedlineDate; collective author", () => {
    const xml = NEJM.replace(/<ArticleDate[\s\S]*?<\/ArticleDate>/, "")
      .replace(/<PubDate>[\s\S]*?<\/PubDate>/, "<PubDate><MedlineDate>2019 Nov-Dec</MedlineDate></PubDate>")
      .replace(/<Author ValidYN="Y">[\s\S]*?<\/Author>/, '<Author ValidYN="Y"><CollectiveName>COVID Group</CollectiveName></Author>');
    const { work } = fromEfetch(xml, "32109013");
    expect(work.date).toBe("2019-11-01");
    expect(work.authors[0]).toMatchObject({ given: "", family: "COVID Group" });
  });

  test("unknown PMID is a readable error", () => {
    expect(() => fromEfetch("<PubmedArticleSet></PubmedArticleSet>", "9")).toThrow(/no work for 9/);
  });
});

describe("lookupPmid", () => {
  test("one efetch, then the journal name from Crossref", async () => {
    const { f, calls } = fake({
      [EFETCH]: () => new Response(NEJM),
      "https://api.crossref.org/works/10.1056/nejmoa2002032": () => json(NEJM_CR),
    });
    const r = await lookupPmid("https://pubmed.ncbi.nlm.nih.gov/32109013/", f);
    expect(calls[0]).toBe(efetchUrl("32109013"));
    expect(r.work.venue).toBe("New England Journal of Medicine"); // PubMed: "The New England journal of medicine"
    expect([r.doi, r.doiFrom]).toEqual(["10.1056/nejmoa2002032", "PubMed"]);
    expect(r.work.abstract!.length).toBeGreaterThan(1000);
  });

  test("Crossref down: PubMed's journal name, no error", async () => {
    const { f } = fake({ [EFETCH]: () => new Response(NEJM), "https://api.crossref.org/": () => { throw new TypeError("offline"); } });
    const r = await lookupPmid("32109013", f);
    expect(r.work.venue).toBe("The New England journal of medicine");
  });

  test("no DOI at PubMed: OpenAlex gives it; neither: still filled", async () => {
    const noDoi = CH.replace(/<ArticleId IdType="doi">[^<]*<\/ArticleId>/, "").replace(/<ELocationID EIdType="doi"[^>]*>[^<]*<\/ELocationID>/, "");
    const { f, calls } = fake({
      [EFETCH]: () => new Response(noDoi),
      "https://api.openalex.org/works/pmid:41660672": () => json({ doi: "https://doi.org/10.5646/ch.2026.32.e5" }),
      "https://api.crossref.org/": () => json(CROSSREF),
    });
    const r = await lookupPmid("41660672", f);
    expect([r.doi, r.doiFrom]).toEqual(["10.5646/ch.2026.32.e5", "OpenAlex"]);
    expect(calls.some((u) => u.startsWith("https://api.openalex.org/works/pmid:41660672"))).toBe(true);

    const bare = fake({ [EFETCH]: () => new Response(noDoi) });
    const r2 = await lookupPmid("41660672", bare.f);
    expect([r2.doi, r2.doiFrom, r2.work.venue]).toEqual(["", "", "Clinical Hypertension"]);
  });

  test("PubMed down is an error", async () => {
    const { f } = fake({});
    await expect(lookupPmid("41660672", f)).rejects.toThrow(/PubMed did not answer \(HTTP 404\)/);
  });
});

describe("lookupDoi finds the PubMed ID", () => {
  test("from NCBI esearch", async () => {
    const { f, calls } = fake({
      "https://api.crossref.org/": () => json(CROSSREF),
      [ESEARCH]: () => json({ esearchresult: { count: "1", idlist: ["41660672"] } }),
    });
    const w = await lookupDoi("10.5646/ch.2026.32.e5", f);
    expect(w.pmid).toBe("41660672");
    expect(calls).toContain(esearchDoiUrl("10.5646/ch.2026.32.e5"));
    expect(esearchDoiUrl("10.5646/ch.2026.32.e5")).toContain("term=10.5646%2Fch.2026.32.e5%5Bdoi%5D");
  });

  test("from OpenAlex when esearch has none; no PMID is not an error", async () => {
    const oa = { title: "T", ids: { pmid: "https://pubmed.ncbi.nlm.nih.gov/41660672" } };
    const { f } = fake({ "https://api.crossref.org/": () => json(CROSSREF), "https://api.openalex.org/": () => json(oa),
      [ESEARCH]: () => json({ esearchresult: { count: "0", idlist: [] } }) });
    expect((await lookupDoi("10.5646/ch.2026.32.e5", f)).pmid).toBe("41660672");
    const none = fake({ "https://api.crossref.org/": () => json(CROSSREF), [ESEARCH]: () => { throw new TypeError("offline"); } });
    const w = await lookupDoi("10.5646/ch.2026.32.e5", none.f);
    expect(w.pmid).toBeUndefined();
    expect(w.venue).toBe("Clinical Hypertension");
  });

  test("two hits are not a match; a slow NCBI is given up", async () => {
    const two = fake({ [ESEARCH]: () => json({ esearchresult: { idlist: ["1", "2"] } }) });
    expect(await pmidForDoi("10.1/x", two.f)).toBe("");
    const slow = ((_: unknown, init?: RequestInit) => new Promise<Response>((_r, reject) =>
      init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))))) as typeof fetch;
    expect(await pmidForDoi("10.1/x", slow, 20)).toBe("");
  });
});

test("ok messages say what was found", () => {
  expect(pmidMessage("10.1/x", "PubMed", true)).toBe("Filled from PubMed, with its abstract and DOI");
  expect(pmidMessage("10.1/x", "OpenAlex", false)).toBe("Filled from PubMed, with its DOI (DOI from OpenAlex)");
  expect(pmidMessage("", "", true)).toBe("Filled from PubMed, with its abstract (no DOI found yet)");
});
