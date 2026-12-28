/**
 * JSON-LD in the built pages (crossover plan C5): every application/ld+json block in the plain
 * fixtures build parses as JSON, each type has its required fields, every URL is absolute on
 * https://htunteza.com, and the right pages carry the right types.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { parse } from "node-html-parser";
import { loadAll, type Site } from "../src/lib/pb";
import { plainDist } from "./kit";
import { jobTitle, worksFor } from "../src/lib/jsonld";

type Ld = Record<string, any>;
let dist = "";
let site: Site;
/** url ("/posts/x/") -> the top-level nodes of its blocks (a @graph counts as its items) */
const blocks = new Map<string, Ld[]>();

function htmlFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? htmlFiles(join(dir, e.name)) : e.name === "index.html" ? [join(dir, e.name)] : []);
}

beforeAll(async () => {
  dist = plainDist();
  site = await loadAll({ source: "fixtures" });
  for (const f of htmlFiles(dist)) {
    const url = `/${relative(dist, f).split(sep).slice(0, -1).join("/")}/`.replace(/^\/\/$/, "/");
    const raw = readFileSync(f, "utf-8");
    const nodes: Ld[] = [];
    for (const s of parse(raw).querySelectorAll('script[type="application/ld+json"]')) {
      const text = s.textContent;
      expect(text, `${url}: no raw "<" in a block`).not.toContain("<");
      let data: Ld;
      try { data = JSON.parse(text); } catch (e) { throw new Error(`${url}: ld+json does not parse: ${e}`); }
      expect(data["@context"], url).toBe("https://schema.org");
      nodes.push(...(data["@graph"] ?? [data]));
    }
    if (nodes.length) blocks.set(url, nodes);
  }
}, 300_000);

const REQUIRED: Record<string, string[]> = {
  Person: ["name", "url"],
  WebSite: ["name", "url", "publisher"],
  BlogPosting: ["headline", "url", "author", "inLanguage"],
  ScholarlyArticle: ["name", "headline", "url", "author", "inLanguage"],
  BreadcrumbList: ["itemListElement"],
};

/** Every string under a key that holds a URL. */
function urls(o: unknown, key = ""): string[] {
  if (typeof o === "string") return /^(url|item|@id|image|mainEntityOfPage|contentUrl|sameAs)$/.test(key) ? [o] : [];
  if (Array.isArray(o)) return o.flatMap((x) => urls(x, key));
  if (o && typeof o === "object") return Object.entries(o).flatMap(([k, v]) => urls(v, k));
  return [];
}

const ofType = (url: string, type: string) => (blocks.get(url) ?? []).filter((n) => n["@type"] === type);

describe("JSON-LD blocks", () => {
  it("every block: known type, required fields, absolute site URLs", () => {
    expect(blocks.size).toBeGreaterThan(10);
    for (const [url, nodes] of blocks) {
      for (const n of nodes) {
        const need = REQUIRED[n["@type"]];
        expect(need, `${url}: type ${n["@type"]}`).toBeTruthy();
        for (const k of need) expect(n[k], `${url} ${n["@type"]}.${k}`).toBeTruthy();
        for (const u of urls(n)) expect(/^https:\/\/\S+$/.test(u), `${url}: ${u}`).toBe(true);
        // alumniOf and worksFor name each organisation's own web address (institutions.url, 2026-12-08/09)
        const schools = new Set(([...(n.alumniOf ?? []), ...(n.worksFor ?? []), ...(n.publisher?.alumniOf ?? []), ...(n.publisher?.worksFor ?? [])] as any[])
          .map((x) => x.url).filter(Boolean));
        for (const u of urls(n).filter((x) => !schools.has(x) && !/(orcid\.org|scholar\.google|doi\.org|pubmed|wikipedia)/.test(x)))
          expect(u.startsWith("https://htunteza.com/"), `${url}: ${u}`).toBe(true);
        // the profile holds an email and a phone: no block may carry contact details
        expect(JSON.stringify(n), url).not.toMatch(/@[a-z0-9-]+\.|telephone|"email"|\+66/i);
      }
    }
  });

  it("home: WebSite with the owner as publisher; About: the full Person", () => {
    const ws = ofType("/", "WebSite")[0];
    expect(ws.publisher["@type"]).toBe("Person");
    expect(ws.publisher.sameAs).toContain("https://orcid.org/0000-0002-1076-9513");
    const me = ofType("/about/", "Person")[0];
    expect(me.jobTitle).toBeTruthy();
    expect(me.affiliation.parentOrganization.name).toBe("Mahidol University");
    expect(me.alumniOf.length).toBeGreaterThan(0);
    // home Person (2026-12-09): job, employer now, schools; no description in the fixtures (no setting)
    // (the build reads the real clock: the values follow jobsNow, unit-tested with fixed days in jsonld.test.ts)
    expect(ws.publisher.jobTitle).toEqual(jobTitle(site));
    expect(ws.publisher.worksFor).toEqual(worksFor(site));
    if (new Date() < new Date("2027-01-15T00:00:00Z"))
      expect(ws.publisher.worksFor).toEqual([{ "@type": "Organization", name: "Mahidol University", url: "https://mahidol.ac.th/" }]);
    expect(ws.publisher.alumniOf.map((x: Ld) => x.name)).toEqual(["Mahidol University", "University of Dental Medicine, Yangon"]);
    expect(me.worksFor).toEqual(ws.publisher.worksFor);
    // the home has a 38 KB weight budget: keep its block small (raw bytes; the search description adds up to 160)
    expect(Buffer.byteLength(JSON.stringify(blocks.get("/")))).toBeLessThan(900);
  });

  it("every public post: BlogPosting + BreadcrumbList; private posts: none", () => {
    for (const p of site.posts) {
      if (p.private) { expect(blocks.has(p.url), p.url).toBe(false); continue; }
      const [bp] = ofType(p.url, "BlogPosting");
      expect(bp, p.url).toBeTruthy();
      expect(bp.url).toBe(`https://htunteza.com${p.url}`);
      expect(bp.author["@id"]).toBe("https://htunteza.com/#person");
      if (p.lang === "mm") expect(bp.inLanguage, p.url).toBe("my");
      if ((p as any).archive) expect([bp.datePublished, bp.dateModified], p.url).toEqual([undefined, undefined]);
      else expect(bp.datePublished, p.url).toBe(p.date!.slice(0, 10));
      if (bp.datePublished) expect(bp.dateModified >= bp.datePublished, p.url).toBe(true);
      const crumbs = ofType(p.url, "BreadcrumbList")[0].itemListElement;
      expect(crumbs.map((c: Ld) => c.position)).toEqual([1, 2, 3]);
      expect(crumbs[2].item).toBe(bp.url);
    }
  });

  it("a post with a cover names it as image", () => {
    const p = site.posts.find((x) => x.cover && !x.private)!;
    expect(ofType(p.url, "BlogPosting")[0].image).toMatch(/^https:\/\/htunteza\.com\/posts\//);
  });

  it("every work: ScholarlyArticle with its identifiers + BreadcrumbList", () => {
    for (const w of site.works) {
      const [a] = ofType(w.url, "ScholarlyArticle");
      expect(a, w.url).toBeTruthy();
      expect(a.author.length, w.url).toBe(w.authors.length);
      if (w.date) expect(a.datePublished).toBe(w.date.slice(0, 10));
      if (w.doi) {
        expect(a.sameAs).toContain(`https://doi.org/${w.doi}`);
        expect(a.identifier).toContainEqual({ "@type": "PropertyValue", propertyID: "DOI", value: w.doi });
      }
      if (w.pmid) expect(a.identifier).toContainEqual({ "@type": "PropertyValue", propertyID: "PMID", value: w.pmid });
      if (w.venue) expect(a.isPartOf.name).toBe(w.venue);
      expect(ofType(w.url, "BreadcrumbList")[0].itemListElement[1].item).toBe("https://htunteza.com/works/");
    }
  });
});
