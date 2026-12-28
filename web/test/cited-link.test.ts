/**
 * Citation counts and the Cited by link from openalex.json (plan docs/plans/done/2026-12-05-hugo-tiles.md
 * H8, H9): no OpenAlex request at build time. lib/build-feeds.ts reads the mirrored file;
 * lib/works.ts citationCounts takes the per-work counts by DOI (no file: no counts); openalexLink
 * takes citing_url, else the author id, from the file; citingOf gives a work page its citing works.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { citationCounts, citingOf, citingUrl, countsOf, openalexLink, resetOpenAlexMemo } from "../src/lib/works";
import { readGithub, readOpenalex, staleFeed } from "../src/lib/build-feeds";

const ORCID = "0000-0002-1076-9513";
const site = (orcid: string | null, works: any[] = []) =>
  ({ researchers: orcid ? [{ self: true, orcid }] : [{ self: false, orcid: "x" }], works }) as any;
const FEED = { version: 1, updated_at: "2026-12-05T06:17:00Z", author_id: "A123", per_work: {
  "10.1234/a": { id: "W1", doi: "10.1234/a", cited_by_count: 5, by_year: { "2025": 5 } },
  W2: { id: "W2", doi: "", cited_by_count: 3, by_year: {} },
} };
let dir = "";
let file = "";

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "cited-link-"));
  file = join(dir, "openalex.json");
  vi.stubEnv("HTB_OPENALEX_FILE", file);
  vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("no network in the build"); }));
  vi.spyOn(console, "warn").mockImplementation(() => {});
  resetOpenAlexMemo();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

describe("readOpenalex and readGithub", () => {
  it("a missing, broken or wrong-version file reads as null", () => {
    expect(readOpenalex()).toBeNull();
    writeFileSync(file, "{oops");
    expect(readOpenalex()).toBeNull();
    writeFileSync(file, JSON.stringify({ ...FEED, version: 2 }));
    expect(readOpenalex()).toBeNull();
    writeFileSync(file, JSON.stringify(FEED));
    expect(readOpenalex()!.author_id).toBe("A123");
    expect(readGithub(join(dir, "none.json"))).toBeNull();
  });

  it("the checked-in fixtures are valid (vitest points every build at them)", () => {
    vi.unstubAllEnvs();
    expect(process.env.HTB_OPENALEX_FILE).toMatch(/fixtures\/openalex\.json$/);
    expect(readOpenalex()!.per_work!["10.1093/ajh/hpaf149"]).toBeTruthy();
    expect(Object.keys(readGithub()!.repos).length).toBeGreaterThan(5);
  });

  it("staleFeed: older than 2 days at the build clock", () => {
    expect(staleFeed(FEED, new Date("2026-12-06T00:00:00Z"))).toBe(false);
    expect(staleFeed(FEED, new Date("2026-12-08T00:00:00Z"))).toBe(true);
    expect(staleFeed(null)).toBe(false);
  });
});

describe("citationCounts", () => {
  it("per-work counts by DOI; a work without a DOI has no count; no request", async () => {
    writeFileSync(file, JSON.stringify(FEED));
    expect(await citationCounts(site(ORCID, [{ doi: "10.1234/a" }, { doi: "10.1234/missing" }]))).toEqual({ "10.1234/a": 5 });
    expect(fetch).not.toHaveBeenCalled();
    expect(String((console.warn as any).mock.calls.at(-1)[0])).toMatch(/1 site DOI\(s\) not in openalex\.json: 10\.1234\/missing/);
    expect(countsOf(null)).toEqual({});
  });

  it("per work the live citing_count; cited_by_count only when the feed has no citing_count", () => {
    const feed = { ...FEED, per_work: { "10.1234/a": { ...FEED.per_work["10.1234/a"], citing_count: 8 },
      "10.1234/b": { id: "W3", doi: "10.1234/b", cited_by_count: 4, by_year: {}, citing_count: 2 },
      "10.1234/c": { id: "W4", doi: "10.1234/c", cited_by_count: 6, by_year: {} } } } as any;
    expect(countsOf(feed)).toEqual({ "10.1234/a": 8, "10.1234/b": 2, "10.1234/c": 6 });
  });

  it("no file: no counts", async () => {
    expect(await citationCounts(site(ORCID))).toEqual({});
  });
});

describe("openalexLink", () => {
  it("/cited-by when the file has citing_url; else its author id; no file: the known page of the owner's ORCID", async () => {
    const list = "https://openalex.org/works?filter=cites:W1|W2";
    writeFileSync(file, JSON.stringify({ ...FEED, citing_url: list }));
    expect(await openalexLink(site(ORCID))).toBe("/cited-by");
    expect(citingUrl(site(ORCID))).toBe(list);
    expect(citingUrl(site("0000-0000-0000-0001"))).toBe("");
    writeFileSync(file, JSON.stringify({ ...FEED, citing_url: "https://evil.example/" }));
    expect(await openalexLink(site(ORCID))).toBe("https://openalex.org/authors/A123");
    writeFileSync(file, JSON.stringify(FEED));
    expect(await openalexLink(site(ORCID))).toBe("https://openalex.org/authors/A123");
    rmSync(file);
    expect(await openalexLink(site(ORCID))).toBe("https://openalex.org/authors/A5065083669");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("another ORCID or none: no OpenAlex page (the tile links to the works list)", async () => {
    writeFileSync(file, JSON.stringify(FEED));
    expect(await openalexLink(site("0000-0000-0000-0001"))).toBe("");
    expect(await openalexLink(site(null))).toBe("");
  });
});

describe("citingOf", () => {
  const c = (date: string) => ({ date, title: date, url: `https://doi.org/10.9/${date}`, venue: "", authors: "" });
  it("the citing works by DOI (any case), the larger count, and the OpenAlex list of all of them", () => {
    writeFileSync(file, JSON.stringify({ ...FEED, per_work: { ...FEED.per_work,
      "10.1234/a": { ...FEED.per_work["10.1234/a"], citing: [c("2026-01-01"), c("2025-01-01")], citing_count: 7 } } }));
    expect(citingOf("10.1234/A")).toEqual({ count: 7, works: [c("2026-01-01"), c("2025-01-01")],
      more: "https://openalex.org/works?filter=cites:W1&sort=publication_date:desc" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("no citing works, no entry, no DOI or no file: null", () => {
    writeFileSync(file, JSON.stringify(FEED));
    expect(citingOf("10.1234/a")).toBeNull();
    expect(citingOf("10.1234/zzz")).toBeNull();
    expect(citingOf("")).toBeNull();
    rmSync(file);
    expect(citingOf("10.1234/a")).toBeNull();
  });
});
