/**
 * Citation counts and the Cited by link from openalex.json (plan docs/plans/done/2026-12-05-hugo-tiles.md
 * H8, H9): no OpenAlex request at build time. lib/build-feeds.ts reads the mirrored file;
 * lib/works.ts citationCounts takes the per-work counts by DOI (no file: no counts); openalexAuthor
 * takes the author id from the file.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { citationCounts, countsOf, openalexAuthor, resetOpenAlexMemo } from "../src/lib/works";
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

  it("no file: no counts", async () => {
    expect(await citationCounts(site(ORCID))).toEqual({});
  });
});

describe("openalexAuthor", () => {
  it("the author id of the file; no file: the known page of the owner's ORCID", async () => {
    writeFileSync(file, JSON.stringify(FEED));
    expect(await openalexAuthor(site(ORCID))).toBe("https://openalex.org/authors/A123");
    rmSync(file);
    expect(await openalexAuthor(site(ORCID))).toBe("https://openalex.org/authors/A5065083669");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("another ORCID or none: no OpenAlex page (the tile links to the works list)", async () => {
    writeFileSync(file, JSON.stringify(FEED));
    expect(await openalexAuthor(site("0000-0000-0000-0001"))).toBe("");
    expect(await openalexAuthor(site(null))).toBe("");
  });
});
